import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { RoomAgentDispatch } from "@livekit/protocol";
import { z } from "zod";
import { getAdminSupabaseClient } from "@/lib/admin-supabase";
import { configuredLiveKit } from "@/lib/calls/livekit";
import { authenticateRequest, isAuthenticatedRequest } from "@/lib/server-auth";

export const runtime = "nodejs";
const inputSchema = z.object({ sessionId: z.string().uuid() }).strict();

export async function POST(request: Request) {
  const auth = await authenticateRequest(request);
  if (!isAuthenticatedRequest(auth)) return auth;
  let input: z.infer<typeof inputSchema>;
  try { input = inputSchema.parse(await request.json()); }
  catch { return NextResponse.json({ error: "Choose a valid team session." }, { status: 400 }); }

  const admin = getAdminSupabaseClient();
  const livekit = configuredLiveKit();
  if (!admin || !livekit || !process.env.GEMINI_API_KEY) {
    return NextResponse.json({ error: "Team calls need the private LiveKit and Gemini server settings. Add them, restart SamePage, and try again." }, { status: 503 });
  }

  const [{ data: session, error: sessionError }, { data: members, error: memberError }] = await Promise.all([
    auth.supabase.from("sessions").select("id,title,project_brief").eq("id", input.sessionId).maybeSingle(),
    auth.supabase.from("session_members").select("user_id,display_name,role,joined_at").eq("session_id", input.sessionId).order("joined_at"),
  ]);
  if (sessionError || !session) return NextResponse.json({ error: "That team session was not found." }, { status: 404 });
  if (memberError || !members || !members.some((member) => member.user_id === auth.user.id)) {
    return NextResponse.json({ error: "Your access to this team session could not be verified." }, { status: 403 });
  }
  if (members.length < 2 || members.length > 6) return NextResponse.json({ error: "A team call needs 2–6 session members." }, { status: 409 });

  const { data: existing } = await admin.from("call_sessions").select("id,status")
    .eq("session_id", input.sessionId).eq("status", "active").maybeSingle();
  if (existing) {
    await admin.from("sessions").update({ kickoff_status: "calling" }).eq("id", input.sessionId);
    return NextResponse.json({ callId: existing.id, existing: true });
  }

  const callId = randomUUID();
  const roomName = `samepage-${callId}`;
  const { error: insertError } = await admin.from("call_sessions").insert({
    id: callId, session_id: input.sessionId, created_by: auth.user.id, room_name: roomName, status: "active",
  });
  if (insertError) {
    const { data: raced } = await admin.from("call_sessions").select("id,status")
      .eq("session_id", input.sessionId).eq("status", "active").maybeSingle();
    if (raced) return NextResponse.json({ callId: raced.id, existing: true });
    return NextResponse.json({ error: "SamePage could not start the team call. Try again." }, { status: 503 });
  }

  const metadata = JSON.stringify({
    callId, sessionId: session.id, title: session.title, brief: session.project_brief,
    participants: members.map((member) => ({ userId: member.user_id, displayName: member.display_name })),
    siteUrl: `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || "samepage-ivory.vercel.app"}`,
  });
  try {
    await livekit.service.createRoom({
      name: roomName,
      maxParticipants: 7,
      emptyTimeout: 60,
      departureTimeout: 180,
      agents: [new RoomAgentDispatch({ agentName: "samepage-tina", metadata })],
    });
    const { error: kickoffError } = await admin.from("sessions").update({ kickoff_status: "calling" }).eq("id", input.sessionId);
    if (kickoffError) {
      await livekit.service.deleteRoom(roomName).catch(() => undefined);
      await admin.from("call_sessions").update({ status: "failed", ended_at: new Date().toISOString() }).eq("id", callId);
      return NextResponse.json({ error: "The kickoff room opened, but SamePage could not save its status. Try starting the call again." }, { status: 503 });
    }
    return NextResponse.json({ callId, existing: false }, { status: 201 });
  } catch {
    await admin.from("call_sessions").update({ status: "failed", ended_at: new Date().toISOString() }).eq("id", callId);
    return NextResponse.json({ error: "LiveKit could not open this room. Check its URL and server credentials, then try again." }, { status: 502 });
  }
}
