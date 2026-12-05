import { useEffect, useRef, useState } from "react";
import { Intro } from "@/app/Intro";
import { OUVERT_PAR_LIEN_RECUPERATION } from "@/lib/supabase";
import { Login } from "@/app/Login";
import { ThemeChoice } from "@/app/ThemeChoice";
import { Shell } from "@/app/Shell";
import { SupabaseTest } from "@/pages/SupabaseTest";
import { isModalOpen, ModalHost, ToastHost, toast } from "@/lib/ui";
import { commit, dateTick, loadAll, refreshHotTables, startRealtime, stopRealtime } from "@/store/data";
import { restoreSession, useSession } from "@/store/session";

export default function App() {
  const { status } = useSession();
  const booted = useRef(false);
  const [hash, setHash] = useState(() => location.hash);
  const [accueil, setAccueil] = useState<"theme" | "intro" | null>(() => (OUVERT_PAR_LIEN_RECUPERATION ? null : "theme"));

  useEffect(() => {
    const onHash = () => setHash(location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    (async () => {
      localStorage.removeItem("dce_db_v1");
      localStorage.removeItem("dce_session");
      await restoreSession();
    })();
  }, []);

  useEffect(() => {
    if (status !== "authenticated") {
      stopRealtime();
      return;
    }
    let cancelled = false;
    (async () => {
      const loaded = await loadAll();
      if (cancelled) return;
      if (!loaded) toast("Certaines données essentielles ou les profils n'ont pas pu être chargés depuis Supabase. Vérifiez la connexion et les droits d'accès.");
      startRealtime(() => {
        if (!isModalOpen()) commit();
      });
    })();
    const clock = setInterval(() => dateTick(), 60_000);
    const poll = setInterval(() => {
      if (isModalOpen()) return;
      refreshHotTables();
    }, 25_000);
    return () => {
      cancelled = true;
      clearInterval(clock);
      clearInterval(poll);
      stopRealtime();
    };
  }, [status]);

  if (hash === "#/supabase-test") return <SupabaseTest />;

  if (accueil === "theme") return <ThemeChoice onChoisi={() => setAccueil("intro")} />;
  if (accueil === "intro") return <Intro onFin={() => setAccueil(null)} />;

  if (status === "loading") {
    return (
      <div className="auth-stage auth-splash">
        <div className="auth-glow" aria-hidden="true" />
        <img src="/dc-energy-logo-clear.png" alt="DC Energy" />
        <span className="auth-splash-bar" aria-label="Chargement" />
      </div>
    );
  }

  return (
    <>
      {status === "authenticated" ? <Shell /> : <Login onRevoirIntro={() => setAccueil("intro")} />}
      <ModalHost />
      <ToastHost />
    </>
  );
}
