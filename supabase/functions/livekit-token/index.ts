// Supabase Edge Function: mints a LiveKit access token for the Minason Chat call.
// Secrets required (Supabase Dashboard > Edge Functions > Secrets):
//   LIVEKIT_API_KEY, LIVEKIT_API_SECRET
// The LiveKit secret never leaves the server. Clients can only join the group room, or a private
// direct-call room whose name matches dm-<id>-<id> (the room is created on first join).
// Deploy with "Verify JWT" OFF (new sb_publishable_ keys are not JWTs).
import { AccessToken } from "npm:livekit-server-sdk@2.6.1";

const ROOM = "minason-call";
const DM_ROOM = /^dm-[a-z0-9]{12,24}-[a-z0-9]{12,24}$/;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const key = Deno.env.get("LIVEKIT_API_KEY");
    const secret = Deno.env.get("LIVEKIT_API_SECRET");
    if (!key || !secret) return json({ error: "LiveKit secrets are not set" }, 500);

    const body = await req.json().catch(() => ({}));
    const identity = String(body.identity ?? "").replace(/[^\w-]/g, "").slice(0, 64);
    const name = String(body.name ?? "Guest").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 24) || "Guest";
    if (!identity) return json({ error: "identity required" }, 400);

    const wanted = String(body.room ?? "");
    const room = DM_ROOM.test(wanted) ? wanted : ROOM;

    const at = new AccessToken(key, secret, { identity, name, ttl: "2h" });
    at.addGrant({
      room,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
    });
    return json({ token: await at.toJwt(), room });
  } catch (e) {
    return json({ error: String(e?.message ?? e) }, 500);
  }
});
