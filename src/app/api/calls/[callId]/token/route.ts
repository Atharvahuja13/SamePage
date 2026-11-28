import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { AccessToken } from "livekit-server-sdk";
import { configuredLiveKit } from "@/lib/calls/livekit";
import { authenticateCallMember, isCallContext } from "@/lib/calls/server";
import { createCallParticipantIdentity } from "@/lib/calls/participants";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ callId: string }> }) {
  const { callId } = await context.params;
  const result = await authenticateCallMember(request, callId);
  if (!isCallContext(result)) return result;
  if (result.call.status !== "active") return NextResponse.json({ error: "This team call has ended." }, { status: 409 });
  const livekit = configuredLiveKit();
  const key = process.env.LIVEKIT_API_KEY;
  const secret = process.env.LIVEKIT_API_SECRET;
  if (!livekit || !key || !secret) return NextResponse.json({ error: "LiveKit is not configured on this server." }, { status: 503 });

  const token = new AccessToken(key, secret, {
    identity: createCallParticipantIdentity(randomUUID()),
    name: result.member.display_name,
    ttl: "2h",
    attributes: { samepageSessionId: result.call.session_id, samepageUserId: result.auth.user.id },
  });
  token.addGrant({ roomJoin: true, room: result.call.room_name, canPublish: true, canSubscribe: true, canPublishData: true });
  return NextResponse.json({ token: await token.toJwt(), serverUrl: livekit.url, displayName: result.member.display_name });
}
