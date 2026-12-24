import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type CloudflareIceServer = {
  urls: string | string[];
  username?: string;
  credential?: string;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isIceServer(value: unknown): value is CloudflareIceServer {
  if (!value || typeof value !== "object" || !("urls" in value)) return false;
  const urls = Array.isArray(value.urls) ? value.urls : [value.urls];
  return urls.every((url) => typeof url === "string");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "Méthode refusée." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const authHeader = req.headers.get("Authorization") || "";
  const turnKeyId = Deno.env.get("CLOUDFLARE_TURN_KEY_ID") || "";
  const turnKeySecret = Deno.env.get("CLOUDFLARE_TURN_KEY_SECRET")
    || Deno.env.get("CLOUDFLARE_TURN_API_TOKEN")
    || "";

  if (!supabaseUrl || !anonKey || !serviceKey || !authHeader) {
    return json({ error: "Configuration du serveur ou session manquante." }, 500);
  }
  if (!turnKeyId || !turnKeySecret) {
    return json({ error: "Configuration Cloudflare TURN manquante." }, 503);
  }

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) return json({ error: "Session invalide." }, 401);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("actif")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("[turn-credentials] Profile lookup failed", profileError);
    return json({ error: "Impossible de vérifier le compte." }, 500);
  }
  if (!profile || profile.actif !== true) return json({ error: "Compte inactif ou introuvable." }, 403);

  let cloudflareResponse: Response;
  try {
    cloudflareResponse = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(turnKeyId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${turnKeySecret}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ttl: 86_400 }),
      },
    );
  } catch (error) {
    console.error("[turn-credentials] Cloudflare request failed", error);
    return json({ error: "Le service Cloudflare TURN est inaccessible." }, 502);
  }

  if (!cloudflareResponse.ok) {
    console.error("[turn-credentials] Cloudflare rejected credential request", {
      status: cloudflareResponse.status,
    });
    return json({
      error: `Cloudflare a refusé la clé TURN (HTTP ${cloudflareResponse.status}). Vérifiez l’identifiant et le secret de la clé TURN.`,
    }, 502);
  }

  let payload: { iceServers?: unknown };
  try {
    payload = await cloudflareResponse.json();
  } catch (error) {
    console.error("[turn-credentials] Invalid Cloudflare response", error);
    return json({ error: "Réponse Cloudflare TURN invalide." }, 502);
  }

  if (!Array.isArray(payload.iceServers)
    || !payload.iceServers.every(isIceServer)
    || !payload.iceServers.some((server) => {
      const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
      return urls.some((url) => /^(turn|turns):/i.test(url));
    })) {
    console.error("[turn-credentials] Cloudflare response contains no valid TURN server");
    return json({ error: "Cloudflare n’a retourné aucun serveur TURN valide." }, 502);
  }

  return json({ iceServers: payload.iceServers });
});
