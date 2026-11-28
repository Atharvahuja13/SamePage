import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { authenticateRequest, isAuthenticatedRequest } from "@/lib/server-auth";
import { presentSessionChatMessage, type SessionChatMember, type SessionChatMessage } from "@/lib/session-chat/server";

const pageSize = 50;
const messageInputSchema = z.object({ content: z.string().trim().min(1).max(2000) }).strict();
const uuidSchema = z.string().uuid();

async function getMember(supabase: SupabaseClient, sessionId: string, userId: string) {
  return supabase.from("session_members").select("user_id,display_name,role")
    .eq("session_id", sessionId).eq("user_id", userId).maybeSingle();
}

export async function GET(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  const auth = await authenticateRequest(request);
  if (!isAuthenticatedRequest(auth)) return auth;
  const { sessionId } = await context.params;
  if (!uuidSchema.safeParse(sessionId).success) return NextResponse.json({ error: "Choose a valid session." }, { status: 400 });

  const { data: member, error: memberError } = await getMember(auth.supabase, sessionId, auth.user.id);
  if (memberError) return NextResponse.json({ error: "This session chat could not be checked." }, { status: 503 });
  if (!member) return NextResponse.json({ error: "This session chat is not available to your account." }, { status: 404 });

  const url = new URL(request.url);
  const requestedLimit = Number(url.searchParams.get("limit") ?? pageSize);
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > pageSize) {
    return NextResponse.json({ error: "Choose a message page size from 1 to 50." }, { status: 400 });
  }
  const before = url.searchParams.get("before");
  const beforeId = url.searchParams.get("beforeId");
  if ((before && !beforeId) || (!before && beforeId) || (before && !Number.isFinite(Date.parse(before))) || (beforeId && !uuidSchema.safeParse(beforeId).success)) {
    return NextResponse.json({ error: "That chat history cursor is invalid." }, { status: 400 });
  }

  const [sessionResult, membersResult] = await Promise.all([
    auth.supabase.from("sessions").select("id,title,project_brief").eq("id", sessionId).maybeSingle(),
    auth.supabase.from("session_members").select("user_id,display_name,role").eq("session_id", sessionId).order("joined_at"),
  ]);
  if (sessionResult.error || !sessionResult.data || membersResult.error || !membersResult.data) {
    return NextResponse.json({ error: "This session chat could not be loaded." }, { status: 503 });
  }

  let query = auth.supabase.from("session_messages")
    .select("id,session_id,author_id,author_role,content,created_at,reply_to_message_id")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(requestedLimit + 1);
  if (before && beforeId) {
    const cursorTime = new Date(before).toISOString();
    query = query.or("created_at.lt." + cursorTime + ",and(created_at.eq." + cursorTime + ",id.lt." + beforeId + ")");
  }
  const { data, error } = await query;
  if (error || !data) return NextResponse.json({ error: "Messages could not be loaded. Try again." }, { status: 503 });
  const hasMore = data.length > requestedLimit;
  const messages = data.slice(0, requestedLimit).reverse().map((message) => presentSessionChatMessage(message as SessionChatMessage, membersResult.data as SessionChatMember[]));

  return NextResponse.json({
    session: { id: sessionResult.data.id, title: sessionResult.data.title, brief: sessionResult.data.project_brief },
    members: membersResult.data,
    messages,
    hasMore,
  });
}

export async function POST(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  const auth = await authenticateRequest(request);
  if (!isAuthenticatedRequest(auth)) return auth;
  const { sessionId } = await context.params;
  if (!uuidSchema.safeParse(sessionId).success) return NextResponse.json({ error: "Choose a valid session." }, { status: 400 });

  let input: z.infer<typeof messageInputSchema>;
  try { input = messageInputSchema.parse(await request.json()); }
  catch { return NextResponse.json({ error: "Write a message of 1–2,000 characters." }, { status: 400 }); }

  const { data: member, error: memberError } = await getMember(auth.supabase, sessionId, auth.user.id);
  if (memberError) return NextResponse.json({ error: "Your session membership could not be checked." }, { status: 503 });
  if (!member) return NextResponse.json({ error: "This session chat is not available to your account." }, { status: 404 });

  const { data, error } = await auth.supabase.from("session_messages").insert({
    session_id: sessionId,
    author_id: auth.user.id,
    author_role: "member",
    content: input.content,
  }).select("id,session_id,author_id,author_role,content,created_at,reply_to_message_id").single();
  if (error || !data) return NextResponse.json({ error: "Your message could not be sent. Try again." }, { status: 503 });

  return NextResponse.json({ message: presentSessionChatMessage(data as SessionChatMessage, [member as SessionChatMember]) }, { status: 201 });
}
