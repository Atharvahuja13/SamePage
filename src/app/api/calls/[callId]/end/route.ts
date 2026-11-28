import { NextResponse } from "next/server";
import { authenticateCallMember, isCallContext } from "@/lib/calls/server";
import { configuredLiveKit } from "@/lib/calls/livekit";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ callId: string }> }) {
  const { callId } = await context.params;
  const result = await authenticateCallMember(request, callId);
  if (!isCallContext(result)) return result;
  if (result.call.status !== "active" && result.call.status !== "ended") return NextResponse.json({ error: "This call could not be turned into a project because it did not finish normally." }, { status: 409 });
  const hostOrCreator = result.member.role === "owner" || result.auth.user.id === result.call.created_by;
  const livekit = configuredLiveKit();
  if (!livekit) return NextResponse.json({ error: "LiveKit is not configured on this server." }, { status: 503 });

  if (result.call.status === "active" && !hostOrCreator) {
    try {
      const participants = await livekit.service.listParticipants(result.call.room_name);
      const otherPeople = participants.filter((person) => person.identity !== result.auth.user.id && person.attributes?.samepageUserId !== result.auth.user.id && person.identity !== "samepage-tina");
      if (otherPeople.length) return NextResponse.json({ error: "The call is still in use. Ask the host to end it, or leave the room." }, { status: 403 });
    } catch {
      return NextResponse.json({ error: "SamePage could not check who is still in the call." }, { status: 503 });
    }
  }

  if (result.call.status === "active") {
    const { error: saveError } = await result.admin.from("call_sessions")
      .update({ status: "ended", ended_at: new Date().toISOString() }).eq("id", callId).eq("status", "active");
    if (saveError) return NextResponse.json({ error: "SamePage could not end this call yet. Try again." }, { status: 503 });
  }

  const [{ data: projectId, error: projectError }, { error: sessionError }] = await Promise.all([
    result.admin.rpc("ensure_project_from_call", { p_call_id: callId, p_session_id: result.call.session_id }),
    result.admin.from("sessions").update({ kickoff_status: "completed" }).eq("id", result.call.session_id),
  ]);
  if (projectError || !projectId || sessionError) {
    return NextResponse.json({ error: "The call ended, but SamePage could not create the shared project yet. Retry ending the call to finish setup." }, { status: 503 });
  }
  try { await livekit.service.deleteRoom(result.call.room_name); }
  catch { return NextResponse.json({ ended: true, projectId, note: "The project is ready; LiveKit is finishing the disconnect." }); }
  return NextResponse.json({ ended: true, projectId });
}
