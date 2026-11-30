import { NextResponse } from "next/server";
import { TokenVerifier } from "livekit-server-sdk";
import { z } from "zod";
import { createGeminiClient, geminiFailureMessage, geminiTextModel, GEMINI_LOW_THINKING, logGeminiFailure } from "@/lib/ai/gemini";
import { getAdminSupabaseClient } from "@/lib/admin-supabase";
import { buildCallSummaryPrompt, callSummaryJsonSchema, callSummarySchema, mapCallTasksToParticipants, type CallTinaContext } from "@/lib/calls/summary";
import { canPrepareCallReview } from "@/lib/calls/lifecycle";

export const runtime = "nodejs";
export const maxDuration = 60;

const reviewSchema = z.object({
  sessionId: z.string().uuid(),
  lines: z.array(z.object({ role: z.literal("user"), text: z.string().trim().min(1).max(1800), itemId: z.string().max(200).optional() }).strict()).max(180),
}).strict();

export async function POST(request: Request, context: { params: Promise<{ callId: string }> }) {
  const { callId } = await context.params;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!apiKey || !apiSecret) return NextResponse.json({ error: "Call review is not configured." }, { status: 503 });

  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return NextResponse.json({ error: "Tina's call authorization is required." }, { status: 401 });
  try {
    const claims = await new TokenVerifier(apiKey, apiSecret).verify(token);
    const grant = claims.video as { room?: string; roomJoin?: boolean } | undefined;
    if (claims.sub !== "samepage-tina" || grant?.roomJoin !== true || grant.room !== `samepage-${callId}`) {
      return NextResponse.json({ error: "This request is not authorized for the call." }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ error: "Tina's call authorization is invalid or expired." }, { status: 401 });
  }

  let body: z.infer<typeof reviewSchema>;
  try { body = reviewSchema.parse(await request.json()); }
  catch { return NextResponse.json({ error: "The temporary call notes could not be read." }, { status: 400 }); }

  const admin = getAdminSupabaseClient();
  if (!admin || !process.env.GEMINI_API_KEY) return NextResponse.json({ error: "The private call review service is not configured." }, { status: 503 });

  const { data: call, error: callError } = await admin.from("call_sessions")
    .select("id,session_id,status").eq("id", callId).maybeSingle();
  if (callError || !call || call.session_id !== body.sessionId) return NextResponse.json({ error: "This call could not be found." }, { status: 404 });
  if (!canPrepareCallReview(call.status)) return NextResponse.json({ error: "The host must end the call before Tina can prepare notes." }, { status: 409 });

  const [{ data: session, error: sessionError }, { data: members, error: memberError }, { data: existingDraft, error: draftError }] = await Promise.all([
    admin.from("sessions").select("id,title,project_brief").eq("id", body.sessionId).maybeSingle(),
    admin.from("session_members").select("user_id,display_name").eq("session_id", body.sessionId).order("joined_at"),
    admin.from("call_task_drafts").select("id").eq("call_id", callId).maybeSingle(),
  ]);
  if (sessionError || !session || memberError || !members || members.length < 2 || members.length > 6 || draftError) {
    return NextResponse.json({ error: "SamePage could not load the session for Tina's review." }, { status: 503 });
  }
  if (existingDraft) return NextResponse.json({ saved: true, alreadySaved: true });

  const metadata: CallTinaContext = {
    callId,
    sessionId: session.id,
    title: session.title,
    brief: session.project_brief ?? "",
    participants: members.map((member) => ({ userId: member.user_id, displayName: member.display_name })),
  };
  const transcript = body.lines.map((line) => `Teammate: ${line.text}`).join("\n").slice(-24_000);
  const model = geminiTextModel();
  if (!transcript.trim()) return NextResponse.json({ error: "Tina did not capture teammate speech, so no call review was saved." }, { status: 422 });

  let parsed: z.infer<typeof callSummarySchema>;
  const requestStartedAt = Date.now();
  try {
    const ai = createGeminiClient(35_000);
    const response = await ai.models.generateContent({
      model,
      contents: buildCallSummaryPrompt(metadata, transcript),
      config: { responseMimeType: "application/json", responseJsonSchema: callSummaryJsonSchema, temperature: 0.1, maxOutputTokens: 4096, ...GEMINI_LOW_THINKING, abortSignal: AbortSignal.timeout(35_000) },
    });
    if (!response.text) throw new Error("Tina did not return a review draft.");
    parsed = callSummarySchema.parse(JSON.parse(response.text));
  } catch (error) {
    logGeminiFailure("Tina call review", model, error, Date.now() - requestStartedAt);
    return NextResponse.json({ error: geminiFailureMessage("Tina’s call review", error) }, { status: 502 });
  }

  const safeTasks = mapCallTasksToParticipants(parsed, metadata.participants).map((task, index) => ({
    ...task,
    evidence: parsed.tasks[index].evidence && transcript.includes(parsed.tasks[index].evidence) ? parsed.tasks[index].evidence : "",
    certainty: parsed.tasks[index].evidence && transcript.includes(parsed.tasks[index].evidence) ? task.certainty : "unclear",
  }));
  const { error: saveError } = await admin.rpc("save_call_task_draft", {
    p_call_id: callId,
    p_session_id: session.id,
    p_summary: parsed.summary,
    p_open_questions: parsed.openQuestions,
    p_model: model,
    p_tasks: safeTasks,
  });
  if (saveError) return NextResponse.json({ error: "Tina could not save the review draft." }, { status: 503 });
  return NextResponse.json({ saved: true });
}
