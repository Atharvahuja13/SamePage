import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/admin-supabase";
import { authenticateRequest, isAuthenticatedRequest } from "@/lib/server-auth";

export async function authenticateCallMember(request: Request, callId: string) {
  const auth = await authenticateRequest(request);
  if (!isAuthenticatedRequest(auth)) return auth;
  const admin = getAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Private call services are not configured on this server." }, { status: 503 });
  const { data: call, error: callError } = await admin.from("call_sessions")
    .select("id,session_id,created_by,room_name,status").eq("id", callId).maybeSingle();
  if (callError || !call) return NextResponse.json({ error: "This call could not be found." }, { status: 404 });
  const { data: myMembership, error: memberError } = await auth.supabase.from("session_members")
    .select("session_id,display_name,role").eq("session_id", call.session_id).eq("user_id", auth.user.id).maybeSingle();
  if (memberError) return NextResponse.json({ error: "Your session access could not be verified." }, { status: 503 });
  if (!myMembership) return NextResponse.json({ error: "Only teammates in this session can join its call." }, { status: 403 });
  return { auth, admin, call, member: myMembership };
}

export function isCallContext(value: Awaited<ReturnType<typeof authenticateCallMember>>): value is Exclude<Awaited<ReturnType<typeof authenticateCallMember>>, Response> {
  return !(value instanceof Response);
}
