import { NextResponse } from "next/server";
import { z } from "zod";
import { createGeminiClient, geminiFailureMessage, geminiTextModel, GEMINI_LOW_THINKING, logGeminiFailure } from "@/lib/ai/gemini";
import { getAdminSupabaseClient } from "@/lib/admin-supabase";
import { authenticateRequest, isAuthenticatedRequest } from "@/lib/server-auth";
import { buildSessionChatPrompt } from "@/lib/session-chat/tina";
import { presentSessionChatMessage, type SessionChatMember, type SessionChatMessage } from "@/lib/session-chat/server";

export const runtime = "nodejs";
export const maxDuration = 30;

const requestSchema = z.object({ messageId: z.string().uuid() }).strict();
const uuidSchema = z.string().uuid();

function boundedApprovedAgreement(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const text = (key: string) => typeof record[key] === "string" ? String(record[key]).slice(0, 900) : "";
  const list = (key: string) => Array.isArray(record[key])
    ? (record[key] as unknown[]).filter((item): item is string => typeof item === "string").slice(0, 8).map((item) => item.slice(0, 260))
    : [];
  return {
    objective: text("objective"),
    primaryDeliverable: text("primaryDeliverable"),
    requirements: list("requirements"),
    exclusions: list("exclusions"),
    responsibilities: list("responsibilities"),
    dependencies: list("dependencies"),
    deadlines: list("deadlines"),
    acceptanceCriteria: list("acceptanceCriteria"),
    openQuestions: list("openQuestions"),
  };
}

export async function POST(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  const auth = await authenticateRequest(request);
  if (!isAuthenticatedRequest(auth)) return auth;
  const { sessionId } = await context.params;
  if (!uuidSchema.safeParse(sessionId).success) return NextResponse.json({ error: "Choose a valid session." }, { status: 400 });

  let input: z.infer<typeof requestSchema>;
  try { input = requestSchema.parse(await request.json()); }
  catch { return NextResponse.json({ error: "Choose the message you want Tina to answer." }, { status: 400 }); }

  const { data: member, error: memberError } = await auth.supabase.from("session_members")
    .select("user_id,display_name,role").eq("session_id", sessionId).eq("user_id", auth.user.id).maybeSingle();
  if (memberError) return NextResponse.json({ error: "Your session membership could not be checked. Your message is saved." }, { status: 503, headers: { "Retry-After": "60" } });
  if (!member) return NextResponse.json({ error: "This session chat is not available to your account." }, { status: 404 });

  const { data: question, error: questionError } = await auth.supabase.from("session_messages")
    .select("id,session_id,author_id,author_role,content,created_at,reply_to_message_id")
    .eq("id", input.messageId).eq("session_id", sessionId).eq("author_id", auth.user.id).eq("author_role", "member").maybeSingle();
  if (questionError) return NextResponse.json({ error: "Tina could not verify that message. It is still in the chat." }, { status: 503 });
  if (!question) return NextResponse.json({ error: "Choose one of your own saved messages to ask Tina about." }, { status: 404 });

  const { data: priorReply, error: priorReplyError } = await auth.supabase.from("session_messages")
    .select("id,session_id,author_id,author_role,content,created_at,reply_to_message_id")
    .eq("session_id", sessionId).eq("author_role", "tina").eq("reply_to_message_id", question.id).maybeSingle();
  if (priorReplyError) return NextResponse.json({ error: "Tina’s earlier reply could not be checked. Your message is saved." }, { status: 503 });
  if (priorReply) {
    return NextResponse.json({ message: presentSessionChatMessage(priorReply as SessionChatMessage, [member as SessionChatMember]), reused: true });
  }

  if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: "Tina’s text assistant is not configured on this server. Your message is saved.", questionSaved: true }, { status: 503 });
  const admin = getAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Secure Tina replies are not configured on this server. Your message is saved.", questionSaved: true }, { status: 503 });

  const { data: withinLimit, error: limitError } = await admin.rpc("claim_session_chat_tina_request", {
    p_session_id: sessionId,
    p_user_id: auth.user.id,
  });
  if (limitError) return NextResponse.json({ error: "Tina could not start a secure reply. Your message is saved; try again shortly.", questionSaved: true }, { status: 503 });
  if (!withinLimit) return NextResponse.json({ error: "Tina has reached the short-term question limit for this session. Your message is saved; try again in a minute.", questionSaved: true }, { status: 429, headers: { "Retry-After": "60" } });

  const [{ data: session, error: sessionError }, { data: members, error: membersError }, { data: recent, error: recentError }] = await Promise.all([
    auth.supabase.from("sessions").select("id,title,project_brief,phase").eq("id", sessionId).maybeSingle(),
    auth.supabase.from("session_members").select("user_id,display_name,role").eq("session_id", sessionId).order("joined_at"),
    auth.supabase.from("session_messages").select("id,session_id,author_id,author_role,content,created_at,reply_to_message_id")
      .eq("session_id", sessionId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(20),
  ]);
  if (sessionError || !session || membersError || !members || recentError || !recent) {
    return NextResponse.json({ error: "Tina could not load this session’s shared context. Your message is saved.", questionSaved: true }, { status: 503 });
  }

  let approvedAgreement: Record<string, unknown> | null = null;
  if (session.phase === "approving") {
    const { data: version, error: versionError } = await auth.supabase.from("agreement_versions")
      .select("id,body").eq("session_id", sessionId).order("version", { ascending: false }).limit(1).maybeSingle();
    if (versionError) return NextResponse.json({ error: "Tina could not verify the current agreement. Your message is saved.", questionSaved: true }, { status: 503 });
    if (version && members.length > 0) {
      const { data: approvals, error: approvalsError } = await auth.supabase.from("agreement_approvals")
        .select("user_id,approved").eq("agreement_version_id", version.id);
      if (approvalsError) return NextResponse.json({ error: "Tina could not verify team approval. Your message is saved.", questionSaved: true }, { status: 503 });
      const approvedUsers = new Set((approvals ?? []).filter((approval) => approval.approved).map((approval) => approval.user_id));
      if (members.every((participant) => approvedUsers.has(participant.user_id))) approvedAgreement = boundedApprovedAgreement(version.body);
    }
  }

  let prompt: string;
  try {
    const memberRows = members as SessionChatMember[];
    prompt = buildSessionChatPrompt({
      sessionId,
      title: session.title,
      brief: session.project_brief,
      triggeringQuestion: {
        id: question.id,
        content: question.content,
        createdAt: question.created_at,
      },
      recentMessages: [...recent].reverse().map((message) => ({
        speaker: message.author_role === "tina"
          ? "Executive Assistant Tina"
          : memberRows.find((participant) => participant.user_id === message.author_id)?.display_name ?? "Former teammate",
        role: message.author_role,
        content: message.content.slice(-1200),
        createdAt: message.created_at,
      })),
      approvedAgreement,
    });
  } catch {
    return NextResponse.json({ error: "Tina could not validate this session’s context. Your message is saved.", questionSaved: true }, { status: 503 });
  }

  let reply: string;
  const model = geminiTextModel();
  let startedAt = Date.now();
  try {
    startedAt = Date.now();
    const ai = createGeminiClient(22_000);
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: { temperature: 0.35, maxOutputTokens: 500, ...GEMINI_LOW_THINKING, abortSignal: AbortSignal.timeout(22_000) },
    });
    reply = response.text?.trim() ?? "";
    if (!reply || reply.length > 2000) throw new Error("The assistant reply was empty or too long.");
  } catch (error) {
    logGeminiFailure("Tina session chat", model, error, Date.now() - startedAt);
    return NextResponse.json({ error: geminiFailureMessage("Tina’s reply", error), questionSaved: true, messageId: question.id }, { status: 502 });
  }

  const { data: savedReply, error: saveError } = await admin.from("session_messages").insert({
    session_id: sessionId,
    author_id: null,
    author_role: "tina",
    content: reply,
    reply_to_message_id: question.id,
  }).select("id,session_id,author_id,author_role,content,created_at,reply_to_message_id").single();
  if (saveError || !savedReply) {
    const { data: concurrentReply } = await auth.supabase.from("session_messages")
      .select("id,session_id,author_id,author_role,content,created_at,reply_to_message_id")
      .eq("session_id", sessionId).eq("author_role", "tina").eq("reply_to_message_id", question.id).maybeSingle();
    if (concurrentReply) return NextResponse.json({ message: presentSessionChatMessage(concurrentReply as SessionChatMessage, [member as SessionChatMember]), reused: true });
    return NextResponse.json({ error: "Tina’s reply could not be saved. Your message is still in the chat; try again.", questionSaved: true, messageId: question.id }, { status: 503 });
  }

  return NextResponse.json({ message: presentSessionChatMessage(savedReply as SessionChatMessage, [member as SessionChatMember]) });
}
