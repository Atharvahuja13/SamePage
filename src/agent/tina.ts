import { Agent, AgentSession, AgentSessionEventTypes, ServerOptions, cli, defineAgent, inference } from "@livekit/agents";
import { AccessToken } from "livekit-server-sdk";
import { ParticipantKind, RoomEvent } from "@livekit/rtc-node";
import { z } from "zod";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { appendCallTranscriptLine, buildCallRealtimeInstructions, type CallParticipant, type CallTranscriptLine } from "../lib/calls/summary.js";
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
  siteUrl: z.string().url().optional(),
}).strict();

type DispatchMetadata = z.infer<typeof dispatchMetadataSchema>;
const ephemeralConversations = new Map<string, CallTranscriptLine[]>();

function metadataFromContext(ctx: { job: { metadata: string } }): DispatchMetadata {
  return dispatchMetadataSchema.parse(JSON.parse(ctx.job.metadata));
}

function spokenTranscript(lines: CallTranscriptLine[]) {
  return lines.map((line) => `${line.role === "assistant" ? "Tina" : "Teammate"}: ${line.text}`).join("\n").slice(-24_000);
}

async function submitReviewDraft(metadata: DispatchMetadata, lines: CallTranscriptLine[]) {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!apiKey || !apiSecret) throw new Error("LiveKit signing credentials are unavailable to Tina.");

  const siteUrl = metadata.siteUrl || process.env.SAMEPAGE_SITE_URL || "https://samepage-ivory.vercel.app";
  const token = new AccessToken(apiKey, apiSecret, { identity: "samepage-tina", ttl: "2m" });
  token.addGrant({ roomJoin: true, room: `samepage-${metadata.callId}` });
  const authorization = await token.toJwt();
  const response = await fetch(new URL(`/api/calls/${metadata.callId}/review`, siteUrl), {
    method: "POST",
    headers: { Authorization: `Bearer ${authorization}`, "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId: metadata.sessionId, lines: lines.filter((line) => line.role === "user") }),
    signal: AbortSignal.timeout(35_000),
  });
  if (!response.ok) throw new Error(`SamePage could not save Tina's review draft (HTTP ${response.status}).`);
  console.info("[Tina] Post-call review draft saved by SamePage.");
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

    const instructions = buildCallRealtimeInstructions({
      callId: metadata.callId,
      sessionId: metadata.sessionId,
      title: metadata.title,
      brief: metadata.brief,
      participants: metadata.participants,
    }, process.env.GEMINI_LIVE_VOICE || "Leda");
    const model = new inference.RealtimeModel({
      model: process.env.GEMINI_LIVE_MODEL || "google/gemini-3.8-live",
      voice: process.env.GEMINI_LIVE_VOICE || "Leda",
      inputAudioTranscription: { model: "whisper-1" },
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

    try {
      await session.start({
        agent: new Agent({ instructions }),
        room: ctx.room,
        // Keep every teammate's microphone in Tina's input stream. Selecting
        // the first participant made voice requests from other teammates invisible.
        inputOptions: { audioEnabled: true, videoEnabled: false, participantKinds: [ParticipantKind.STANDARD] },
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
      console.info("[Tina] Room disconnected; ending the assistant job.");
      // Submit the review while the job still owns the ephemeral transcript.
      // LiveKit can close the realtime transport before its onSessionEnd hook
      // runs, which skips that hook and leaves the review page polling forever.
      try {
        await submitReviewDraft(metadata, finalizedTeammateLines);
      } catch (error) {
        console.error("Tina could not save the call review draft:", error instanceof Error ? error.message : "unknown error");
      }
    }
  },
  onSessionEnd: async (ctx) => {
    console.info("[Tina] Preparing the post-call review.");
    let callId: string | undefined;
    try {
      const metadata = metadataFromContext(ctx);
      callId = metadata.callId;
      const lines = ephemeralConversations.get(metadata.callId) ?? [];
      await submitReviewDraft(metadata, lines);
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
