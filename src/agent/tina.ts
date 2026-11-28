import { Agent, AgentSession, AgentSessionEventTypes, ServerOptions, cli, defineAgent } from "@livekit/agents";
import { ParticipantKind, RoomEvent } from "@livekit/rtc-node";
import * as google from "@livekit/agents-plugin-google";
import { createClient } from "@supabase/supabase-js";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { appendCallTranscriptLine, buildCallRealtimeInstructions, buildCallSummaryPrompt, callSummarySchema, callSummaryJsonSchema, mapCallTasksToParticipants, type CallParticipant, type CallTranscriptLine } from "../lib/calls/summary.js";
import { canPrepareCallReview } from "../lib/calls/lifecycle.js";
import { decodeTinaRequest, encodeTinaStatus, tinaReplyInstructions, TINA_REQUEST_TOPIC, TINA_STATUS_TOPIC, voiceTinaIntent, type TinaRequest } from "../lib/calls/tina-control.js";

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require("@next/env") as typeof import("@next/env");
loadEnvConfig(process.cwd());

const dispatchMetadataSchema = z.object({
  callId: z.string().uuid(),
  sessionId: z.string().uuid(),
  title: z.string().max(100),
  brief: z.string().max(4000),
  participants: z.array(z.object({ userId: z.string().uuid(), displayName: z.string().min(1).max(48) }).strict()).min(2).max(6),
}).strict();

type DispatchMetadata = z.infer<typeof dispatchMetadataSchema>;
const ephemeralConversations = new Map<string, CallTranscriptLine[]>();

function metadataFromContext(ctx: { job: { metadata: string } }): DispatchMetadata {
  return dispatchMetadataSchema.parse(JSON.parse(ctx.job.metadata));
}

function spokenTranscript(lines: CallTranscriptLine[]) {
  return lines.map((line) => `${line.role === "assistant" ? "Tina" : "Teammate"}: ${line.text}`).join("\n").slice(-24_000);
}

async function persistReviewDraft(metadata: DispatchMetadata, lines: CallTranscriptLine[]) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!url || !serviceKey || !geminiKey) throw new Error("Tina's review draft is not configured on the agent worker.");

  const supabase = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: call, error: callReadError } = await supabase.from("call_sessions")
    .select("id,session_id,status").eq("id", metadata.callId).eq("session_id", metadata.sessionId).maybeSingle();
  if (callReadError || !call) throw new Error("The completed call could not be found.");
  if (!canPrepareCallReview(call.status)) {
    console.warn(`[Tina] Skipping review draft because the call is still ${call.status}; only a host can end a call.`);
    return;
  }

  const teammateLines = lines.filter((line) => line.role === "user");
  const transcript = spokenTranscript(teammateLines);
  let parsed: z.infer<typeof callSummarySchema> = {
    summary: "Tina did not capture enough teammate conversation to prepare a reliable task draft.",
    openQuestions: ["What work did each teammate agree to take on?"],
    tasks: [],
  };
  if (transcript.trim()) {
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    const model = process.env.GEMINI_TEXT_MODEL || "gemini-3.8-flash";
    console.info(`[Tina] Preparing the post-call review from ${teammateLines.length} teammate utterances.`);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents: buildCallSummaryPrompt(metadata, transcript),
          config: { responseMimeType: "application/json", responseJsonSchema: callSummaryJsonSchema, temperature: 0.1, maxOutputTokens: 4096 },
        }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error("Tina's summary took too long; saving a clearly marked review-needed note instead.")), 20_000);
        }),
      ]);
      if (!response.text) throw new Error("Tina did not return a review draft.");
      parsed = callSummarySchema.parse(JSON.parse(response.text));
    } catch (error) {
      console.warn("[Tina] Could not prepare a reliable AI summary; saving an explicitly unconfirmed review note.", error instanceof Error ? error.message : "unknown error");
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const safeTasks = mapCallTasksToParticipants(parsed, metadata.participants).map((task, index) => ({
    ...task,
    evidence: parsed.tasks[index].evidence && transcript.includes(parsed.tasks[index].evidence) ? parsed.tasks[index].evidence : "",
    certainty: parsed.tasks[index].evidence && transcript.includes(parsed.tasks[index].evidence) ? task.certainty : "unclear",
  }));
  const { error: saveError } = await supabase.rpc("save_call_task_draft", {
    p_call_id: metadata.callId,
    p_session_id: metadata.sessionId,
    p_summary: parsed.summary,
    p_open_questions: parsed.openQuestions,
    p_model: process.env.GEMINI_TEXT_MODEL || "gemini-3.8-flash",
    p_tasks: safeTasks,
  });
  if (saveError) throw new Error("Tina's draft could not be saved.");
  console.info("[Tina] Post-call review draft saved.");
}

const tina = defineAgent({
  entry: async (ctx) => {
    const metadata = metadataFromContext(ctx);
    await ctx.connect();
    // An agent entrypoint returning tells LiveKit the job is finished. Keep the
    // worker attached for the full call and let a real room disconnect end it.
    let resolveRoomDisconnect!: () => void;
    const roomDisconnected = new Promise<void>((resolve) => { resolveRoomDisconnect = resolve; });
    const onRoomDisconnected = () => resolveRoomDisconnect();
    ctx.room.on(RoomEvent.Disconnected, onRoomDisconnected);
    await ctx.agent?.updateName("Executive Assistant Tina");

    const instructions = buildCallRealtimeInstructions(metadata, process.env.GEMINI_LIVE_VOICE || "Leda");
    const model = new google.realtime.RealtimeModel({
      model: process.env.GEMINI_LIVE_MODEL || "gemini-3.1-flash-live-preview",
      voice: process.env.GEMINI_LIVE_VOICE || "Leda",
      apiKey: process.env.GEMINI_API_KEY,
      instructions,
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    });
    const session = new AgentSession({ llm: model });
    const lines: CallTranscriptLine[] = [];
    const finalizedTeammateLines: CallTranscriptLine[] = [];
    let finalBriefingDone = false;
    let finalBriefingPromise: Promise<void> | undefined;
    let quizReplyPromise: Promise<void> | undefined;
    const handledVoiceIntents = new Set<string>();
    const recentVoiceIntentAt = new Map<string, number>();
    const voiceResponsesInFlight = new Map<TinaRequest["action"], Promise<void>>();
    ephemeralConversations.set(metadata.callId, finalizedTeammateLines);
    const publishTinaStatus = async (status: { type: "started" | "complete" | "failed"; requestId: string; action: "quiz" | "final-briefing"; message?: string }) => {
      try {
        const localParticipant = ctx.room.localParticipant;
        if (!localParticipant) throw new Error("Tina is not connected to the room.");
        await localParticipant.publishData(encodeTinaStatus(status), { reliable: true, topic: TINA_STATUS_TOPIC });
      } catch (error) {
        console.warn("[Tina] Could not publish request status to the room:", error instanceof Error ? error.message.slice(0, 240) : "unknown error");
      }
    };
    const runQuizReply = async () => {
      const transcript = spokenTranscript(lines.filter((line) => line.role === "user"));
      await session.generateReply({ instructions: tinaReplyInstructions("quiz", transcript), allowInterruptions: true });
    };
    const runFinalBriefing = async () => {
      if (finalBriefingDone) return;
      if (!finalBriefingPromise) {
        const transcript = spokenTranscript(lines.filter((line) => line.role === "user"));
        finalBriefingPromise = session.generateReply({
          instructions: tinaReplyInstructions("final-briefing", transcript),
          allowInterruptions: true,
        }).then(() => { finalBriefingDone = true; }).finally(() => { finalBriefingPromise = undefined; });
      }
      await finalBriefingPromise;
    };
    const handleTinaRequest = async (request: TinaRequest, source: "button" | "voice" | "transcription") => {
      await publishTinaStatus({ type: "started", requestId: request.requestId, action: request.action });
      try {
        // Replace Gemini's generic automatic response with Tina's deliberate
        // readback so a callout cannot result in silence or overlapping replies.
        try { await session.interrupt({ force: true }); } catch { /* Continue if there is no active speech to interrupt. */ }
        if (request.action === "final-briefing") {
          await runFinalBriefing();
        } else {
          if (!quizReplyPromise) quizReplyPromise = runQuizReply().finally(() => { quizReplyPromise = undefined; });
          await quizReplyPromise;
        }
        await publishTinaStatus({ type: "complete", requestId: request.requestId, action: request.action });
        console.info(`[Tina] Completed ${request.action} request (${source}).`);
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 240) : "unknown error";
        console.error(`[Tina] Could not complete ${request.action} request:`, message);
        await publishTinaStatus({ type: "failed", requestId: request.requestId, action: request.action, message: "Tina could not finish that reply. Keep the call open and try again." });
      }
    };
    const handleVoiceIntentRequest = async (request: TinaRequest, source: "voice" | "transcription") => {
      const previousAt = recentVoiceIntentAt.get(request.action) ?? 0;
      if (Date.now() - previousAt < 8_000) {
        await voiceResponsesInFlight.get(request.action);
        await publishTinaStatus({ type: "complete", requestId: request.requestId, action: request.action });
        return;
      }
      recentVoiceIntentAt.set(request.action, Date.now());
      const response = handleTinaRequest(request, source);
      voiceResponsesInFlight.set(request.action, response);
      try { await response; }
      finally {
        if (voiceResponsesInFlight.get(request.action) === response) voiceResponsesInFlight.delete(request.action);
      }
    };
    session.on(AgentSessionEventTypes.Error, (event) => {
      const err = event.error as { label?: string; recoverable?: boolean; error?: Error };
      const providerError = err.error;
      console.error("[Tina] Realtime provider error", {
        label: err.label ?? providerError?.name ?? "unknown",
        recoverable: err.recoverable ?? false,
        message: providerError?.message?.slice(0, 320) ?? "Provider returned an unspecified error.",
      });
    });
    session.on(AgentSessionEventTypes.Close, (event) => {
      console.warn(`[Tina] Call assistant session closed (reason: ${event.reason}${event.error ? `, error: ${event.error.type}` : ""}).`);
    });
    session.on(AgentSessionEventTypes.ConversationItemAdded, (event) => {
      const item = event.item;
      if (!("textContent" in item) || !item.textContent) return;
      if (item.role !== "assistant") return;
      lines.splice(0, lines.length, ...appendCallTranscriptLine(lines, { role: "assistant", text: item.textContent.slice(0, 1800) }));
      const overflow = spokenTranscript(lines).length - 24_000;
      if (overflow > 0) {
        while (lines.length > 1 && spokenTranscript(lines).length > 24_000) lines.shift();
      }
    });
    session.on(AgentSessionEventTypes.UserInputTranscribed, (event) => {
      const transcript = event.transcript.trim();
      if (!transcript) return;
      console.info(`[Tina] Received a ${event.isFinal ? "final" : "streaming"} speech transcript (${transcript.length} characters).`);
      const line: CallTranscriptLine = {
        role: "user",
        text: transcript.slice(0, 1800),
        ...(event.itemId ? { itemId: event.itemId } : {}),
      };
      lines.splice(0, lines.length, ...appendCallTranscriptLine(lines, line));
      if (event.isFinal) {
        finalizedTeammateLines.splice(0, finalizedTeammateLines.length, ...appendCallTranscriptLine(finalizedTeammateLines, line));
        console.info("[Tina] Captured a completed teammate speech transcript for the private review draft.");
      }
      const action = voiceTinaIntent(line.text, event.isFinal);
      const intentKey = action ? `${event.itemId ?? action}:${action}` : "";
      if (action && !handledVoiceIntents.has(intentKey)) {
        handledVoiceIntents.add(intentKey);
        if (handledVoiceIntents.size > 120) handledVoiceIntents.delete(handledVoiceIntents.values().next().value!);
        const previousIntentAt = recentVoiceIntentAt.get(action) ?? 0;
        const duplicateBrowserIntent = Date.now() - previousIntentAt < 8_000;
        if (!duplicateBrowserIntent && action === "final-briefing" && !finalBriefingDone && !finalBriefingPromise) {
          console.info("[Tina] Heard a teammate signing off; starting the final readback.");
          void handleVoiceIntentRequest({ type: "request", requestId: `voice-${crypto.randomUUID()}`, action }, "transcription");
        } else if (!duplicateBrowserIntent && action === "quiz" && !quizReplyPromise && !finalBriefingPromise) {
          console.info("[Tina] Heard a teammate call on Tina; starting her readback.");
          void handleVoiceIntentRequest({ type: "request", requestId: `voice-${crypto.randomUUID()}`, action }, "transcription");
        }
      }
      const overflow = spokenTranscript(lines).length - 24_000;
      if (overflow > 0) {
        while (lines.length > 1 && spokenTranscript(lines).length > 24_000) lines.shift();
      }
    });

    const firstHuman = [...ctx.room.remoteParticipants.values()].find((person) => person.kind === ParticipantKind.STANDARD);
    try {
      await session.start({
        agent: new Agent({ instructions }),
        room: ctx.room,
        inputOptions: { audioEnabled: true, videoEnabled: false, participantKinds: [ParticipantKind.STANDARD], participantIdentity: firstHuman?.identity },
        outputOptions: { audioEnabled: true, transcriptionEnabled: false },
        record: false,
      });
    } catch (error) {
      console.error("[Tina] Could not start the realtime session:", error instanceof Error ? error.message.slice(0, 320) : "unknown error");
      throw error;
    }
    const roomIo = session._roomIO;
    ctx.room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
      if (topic !== TINA_REQUEST_TOPIC || !participant || participant.identity === ctx.agent?.identity) return;
      const request = decodeTinaRequest(payload);
      if (!request) return;
      const userId = participant.attributes?.samepageUserId ?? participant.identity;
      if (!metadata.participants.some((member) => member.userId === userId)) {
        console.warn(`[Tina] Ignored an in-call request from a non-member participant: ${participant.identity}`);
        return;
      }
      console.info(`[Tina] Received ${request.action} request from ${participant.identity}.`);
      if (request.source === "voice") void handleVoiceIntentRequest(request, "voice");
      else void handleTinaRequest(request, "button");
    });
    ctx.room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      const speaker = speakers.find((person) => person.identity !== ctx.agent?.identity && person.kind === ParticipantKind.STANDARD);
      roomIo?.setParticipant(speaker?.identity ?? null);
    });
    try {
      const greeting = session.generateReply({
        instructions: "Introduce yourself to the team in two short, natural sentences. Explain that you listen only to prepare an unconfirmed task draft and that SamePage does not save call audio or a transcript.",
      });
      void greeting.then(
        () => console.info("[Tina] Realtime greeting finished."),
        (error) => console.error("[Tina] Could not deliver the call introduction:", error instanceof Error ? error.message.slice(0, 320) : "unknown error"),
      );
    } catch (error) {
      console.error("[Tina] Could not deliver the call introduction:", error instanceof Error ? error.message.slice(0, 320) : "unknown error");
    }
    console.info("[Tina] Staying in the room and listening for teammate requests.");
    try {
      await roomDisconnected;
    } finally {
      ctx.room.off(RoomEvent.Disconnected, onRoomDisconnected);
      ephemeralConversations.delete(metadata.callId);
      console.info("[Tina] Room disconnected; ending the assistant job.");
    }
  },
  onSessionEnd: async (ctx) => {
    console.info("[Tina] Preparing the post-call review.");
    let callId: string | undefined;
    try {
      const metadata = metadataFromContext(ctx);
      callId = metadata.callId;
      const lines = ephemeralConversations.get(metadata.callId) ?? [];
      await persistReviewDraft(metadata, lines);
    } catch (error) {
      console.error("Tina could not save the call review draft:", error instanceof Error ? error.message : "unknown error");
    } finally {
      if (callId) ephemeralConversations.delete(callId);
    }
  },
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: "samepage-tina" }));
}

export default tina;
