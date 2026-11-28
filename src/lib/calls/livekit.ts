import "server-only";
import { AgentDispatchClient, RoomServiceClient } from "livekit-server-sdk";

export function configuredLiveKit() {
  const url = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.protocol === "wss:" ? `https://${parsed.host}` : parsed.protocol === "ws:" ? `http://${parsed.host}` : parsed.origin;
    const clientUrl = parsed.protocol === "https:" ? `wss://${parsed.host}` : parsed.protocol === "http:" ? `ws://${parsed.host}` : url;
    if (!/^https?:$/.test(new URL(host).protocol)) return null;
    return {
      url: clientUrl,
      service: new RoomServiceClient(host, apiKey, apiSecret),
      dispatch: new AgentDispatchClient(host, apiKey, apiSecret),
    };
  } catch {
    return null;
  }
}
