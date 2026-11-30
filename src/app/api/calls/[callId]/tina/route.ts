import { NextResponse } from "next/server";
import { JobStatus } from "@livekit/protocol";
import { authenticateCallMember, isCallContext } from "@/lib/calls/server";
import { configuredLiveKit } from "@/lib/calls/livekit";

export const runtime = "nodejs";

const tinaParticipant = (participant: { identity?: string; name?: string }) =>
  participant.identity === "samepage-tina" || /tina/i.test(participant.name ?? "");

export async function POST(request: Request, context: { params: Promise<{ callId: string }> }) {
  const { callId } = await context.params;
  const result = await authenticateCallMember(request, callId);
  if (!isCallContext(result)) return result;
  if (result.call.status !== "active") return NextResponse.json({ error: "This call has ended." }, { status: 409 });
  if (result.member.role !== "owner" && result.auth.user.id !== result.call.created_by) {
    return NextResponse.json({ error: "Only the call host can reconnect Tina." }, { status: 403 });
  }

  const livekit = configuredLiveKit();
  if (!livekit) return NextResponse.json({ error: "The call assistant is not configured on this server." }, { status: 503 });

  try {
    const participants = await livekit.service.listParticipants(result.call.room_name);
    if (participants.some(tinaParticipant)) return NextResponse.json({ status: "connected" });

    const dispatches = await livekit.dispatch.listDispatch(result.call.room_name);
    const alreadyJoining = dispatches
      .filter((dispatch) => dispatch.agentName === "samepage-tina")
      .some((dispatch) => dispatch.state?.jobs.some((job) =>
        job.state?.status === JobStatus.JS_PENDING || job.state?.status === JobStatus.JS_RUNNING,
      ));
    if (alreadyJoining) return NextResponse.json({ status: "starting" });

    const [{ data: session, error: sessionError }, { data: members, error: memberError }] = await Promise.all([
      result.admin.from("sessions").select("id,title,project_brief").eq("id", result.call.session_id).maybeSingle(),
      result.admin.from("session_members").select("user_id,display_name").eq("session_id", result.call.session_id).order("joined_at"),
    ]);
    if (sessionError || !session || memberError || !members || members.length < 2 || members.length > 6) {
      return NextResponse.json({ error: "SamePage could not prepare Tina for this call." }, { status: 503 });
    }

    const metadata = JSON.stringify({
      callId: result.call.id,
      sessionId: session.id,
      title: session.title,
      brief: session.project_brief ?? "",
      participants: members.map((member) => ({ userId: member.user_id, displayName: member.display_name })),
      siteUrl: `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || "samepage-ivory.vercel.app"}`,
    });
    await livekit.dispatch.createDispatch(result.call.room_name, "samepage-tina", { metadata });
    return NextResponse.json({ status: "starting" }, { status: 202 });
  } catch {
    return NextResponse.json({ error: "SamePage could not reconnect Tina. Keep the call open and try again." }, { status: 502 });
  }
}
