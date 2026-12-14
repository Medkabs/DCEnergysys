import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-push-hook",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  const hook = Deno.env.get("PUSH_HOOK_SECRET") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const sentHook = req.headers.get("x-push-hook") || "";
  const auth = req.headers.get("Authorization") || "";
  if (!hook || (sentHook !== hook && !auth.includes(serviceKey))) return json({ error: "Non autorisé" }, 401);

  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
  if (!publicKey || !privateKey) return json({ error: "Clés de notification absentes" }, 500);

  const body = await req.json().catch(() => ({}));
  const roles = Array.isArray(body.roles) ? body.roles.map(String) : [];
  const profileIds = Array.isArray(body.profileIds) ? body.profileIds.map(String) : [];
  if (!roles.length && !profileIds.length) return json({ ok: true, sent: 0 });

  const sb = createClient(Deno.env.get("SUPABASE_URL") || "", serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await sb.from("push_subscriptions").select("endpoint, p256dh, auth, profile_id, role");
  if (error) return json({ error: error.message }, 500);

  const targets = (data || []).filter((row) => roles.includes(row.role) || profileIds.includes(row.profile_id));
  webpush.setVapidDetails("mailto:notifications@dcenergy.gn", publicKey, privateKey);
  const payload = JSON.stringify({
    title: String(body.title || "DC Energy"),
    body: String(body.body || "Nouvelle activité"),
    url: String(body.url || "/#/dashboard"),
    tag: String(body.tag || "dce-activity"),
  });

  let sent = 0;
  for (const row of targets) {
    try {
      await webpush.sendNotification({
        endpoint: row.endpoint,
        keys: { p256dh: row.p256dh, auth: row.auth },
      }, payload, { TTL: 12 * 60 * 60, urgency: "high" });
      sent += 1;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await sb.from("push_subscriptions").delete().eq("endpoint", row.endpoint);
      }
    }
  }
  return json({ ok: true, sent });
});
