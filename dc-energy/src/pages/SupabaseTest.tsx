import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/config";

/** Read-only Supabase connection and current-profile check. Open #/supabase-test. */
export function SupabaseTest() {
  const { user, loading } = useAuth();
  const [message, setMessage] = useState("Connexion à Supabase…");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch(`${SUPABASE_URL.replace(/\/$/, "")}/auth/v1/health`, {
          headers: { apikey: SUPABASE_ANON_KEY },
        });
        if (!response.ok) throw new Error(`Supabase a répondu HTTP ${response.status}.`);
        if (!active) return;
        if (!user) {
          setMessage("Supabase est joignable. Connectez-vous pour vérifier l'accès à votre profil.");
          return;
        }
        const { data, error } = await supabase
          .from("profiles")
          .select("id")
          .eq("id", user.id)
          .maybeSingle();
        if (!active) return;
        if (error) setMessage(`Supabase est joignable, mais la lecture du profil a échoué : ${error.message}`);
        else setMessage(data ? "Connexion et accès au profil Supabase établis." : "Connexion établie, mais aucun profil n'existe pour cet utilisateur Auth.");
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : "Connexion à Supabase impossible.");
      }
    })();
    return () => { active = false; };
  }, [user]);

  const who = loading
    ? "Session en cours de lecture…"
    : user
      ? user.email || "Utilisateur connecté."
      : "Aucun utilisateur connecté.";

  return (
    <main style={{ padding: 32, fontFamily: "var(--font), sans-serif", color: "var(--text-1)" }}>
      <h1>Test Supabase</h1>
      <p>{message}</p>
      <p>{who}</p>
    </main>
  );
}
