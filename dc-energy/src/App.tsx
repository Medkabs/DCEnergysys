import { useEffect, useRef, useState } from "react";
import { Intro } from "@/app/Intro";
import { OUVERT_PAR_LIEN_RECUPERATION } from "@/lib/supabase";
import { Login } from "@/app/Login";
import { LoadingScreen } from "@/app/LoadingScreen";
import { ThemeChoice } from "@/app/ThemeChoice";
import { Shell } from "@/app/Shell";
import { SupabaseTest } from "@/pages/SupabaseTest";
import { isModalOpen, ModalHost, ToastHost, toast } from "@/lib/ui";
import {
  DATA, commit, dateTick, finishRealtimeBootstrap, loadAll, prepareNotificationsForProfile, refreshHotTables,
  startRealtime, stopRealtime,
} from "@/store/data";
import { restoreSession, useSession } from "@/store/session";

/**
 * Theme screen / logo intro: skip on refresh in this tab, but play again when
 * the tab or browser is closed (sessionStorage is cleared) or in a new browser.
 */
const ACCUEIL_VU = "dc-energy-accueil-vu";
function accueilDejaVu(): boolean {
  try { return sessionStorage.getItem(ACCUEIL_VU) === "1"; } catch { return false; }
}
function marquerAccueilVu() {
  try {
    sessionStorage.setItem(ACCUEIL_VU, "1");
    localStorage.removeItem(ACCUEIL_VU); // older builds used localStorage
  } catch { /* private mode */ }
}

export default function App() {
  const { status, profile } = useSession();
  const booted = useRef(false);
  const [hash, setHash] = useState(() => location.hash);
  const [accueil, setAccueil] = useState<"theme" | "intro" | null>(() => {
    if (OUVERT_PAR_LIEN_RECUPERATION || accueilDejaVu()) return null;
    return "theme";
  });
  const [donneesPretes, setDonneesPretes] = useState(false);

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
      prepareNotificationsForProfile(null);
      setDonneesPretes(false);
      return;
    }
    setDonneesPretes(false);
    prepareNotificationsForProfile(profile?.id || null);
    let cancelled = false;
    (async () => {
      await startRealtime(() => {
        if (!isModalOpen()) commit();
      });
      if (cancelled) return;
      let loaded = false;
      try {
        loaded = await loadAll();
      } catch (error) {
        console.error("[initial data load]", error);
      } finally {
        if (!cancelled) {
          finishRealtimeBootstrap();
          setDonneesPretes(true);
        }
      }
      if (cancelled) return;
      if (!loaded) toast("Certaines données essentielles ou les profils n'ont pas pu être chargés depuis Supabase. Vérifiez la connexion et les droits d'accès.");
      else if (DATA.notificationsError) toast(`Les notifications n'ont pas pu être chargées : ${DATA.notificationsError}`);
    })();
    const clock = setInterval(() => dateTick(), 60_000);
    // Safety net only — realtime covers hot tables. Keep this sparse to avoid UI jank.
    const poll = setInterval(() => {
      if (isModalOpen()) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      refreshHotTables();
    }, 90_000);
    return () => {
      cancelled = true;
      clearInterval(clock);
      clearInterval(poll);
      stopRealtime();
    };
  }, [status, profile?.id]);

  if (hash === "#/supabase-test") return <SupabaseTest />;

  if (accueil === "theme") {
    return (
      <ThemeChoice
        onChoisi={() => {
          marquerAccueilVu();
          setAccueil("intro");
        }}
      />
    );
  }
  if (accueil === "intro") {
    return (
      <Intro
        onFin={() => {
          marquerAccueilVu();
          setAccueil(null);
        }}
      />
    );
  }

  if (status === "loading" || (status === "authenticated" && !donneesPretes)) {
    return <LoadingScreen label={status === "authenticated" ? "Chargement des données" : "Chargement"} />;
  }

  return (
    <>
      {status === "authenticated" ? <Shell /> : <Login onRevoirIntro={() => setAccueil("intro")} />}
      <ModalHost />
      <ToastHost />
    </>
  );
}
