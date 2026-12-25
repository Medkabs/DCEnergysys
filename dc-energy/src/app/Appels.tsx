/* Interface des appels : sonnerie, fenêtre d'appel (audio / vidéo / groupe) et annuaire pour lancer un appel. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Calendar, Check, Clock, Maximize2, Mic, MicOff, Minus, Phone, PhoneOff, Trash2, UserPlus, Users, Video, VideoOff, Volume2, X } from "lucide-react";
import {
  accepterAppel, appelSnapshot, appelSubscribe, appelsSupportes, basculerCamera, basculerMicro, inviterAppel,
  installerAppels, desinstallerAppels, lancerAppel, refuserAppel, terminerAppel, type AppelKind, type AppelPeer,
} from "@/lib/appels";
import {
  creerReunion, labelReponse, reunionsAVenir, repondreReunion, resumeParticipants, supprimerReunion,
  type Reunion, type ReunionReponse,
} from "@/lib/reunions";
import { makeInitials } from "@/lib/format";
import {
  APPEL_LOG_UPDATED_EVENT,
  chargerJournalAppels,
  compterNotificationsAppels,
  marquerNotificationsAppelsLues,
  type AppelLog,
} from "@/lib/appelLogs";
import { DATA, loadProfiles, useData } from "@/store/data";
import { roleShortLabel } from "@/store/roles";
import { currentProfile, currentRole } from "@/store/session";

export function useAppel() {
  return useSyncExternalStore(appelSubscribe, appelSnapshot);
}

type Personne = { id: string; nom: string; label: string };
let contexteSonnerie: AudioContext | null = null;
function obtenirContexteSonnerie(): AudioContext {
  if (!contexteSonnerie) {
    const AudioContextConstructor = window.AudioContext || (window as any).webkitAudioContext;
    contexteSonnerie = new AudioContextConstructor();
  }
  return contexteSonnerie;
}

function deverrouillerAudioSonnerie() {
  try {
    const context = obtenirContexteSonnerie();
    if (context.state !== "running") {
      void context.resume().catch((error) => console.warn("[appel ringtone] audio unlock", error));
    }
  } catch (error) {
    console.warn("[appel ringtone] audio unlock", error);
  }
}

function jouerSonnerie(context: AudioContext) {
  [0, 0.55].forEach((delai) => {
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, context.currentTime + delai);
    gain.gain.exponentialRampToValueAtTime(0.24, context.currentTime + delai + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + delai + 0.42);
    for (const frequence of [440, 480]) {
      const oscillateur = context.createOscillator();
      oscillateur.frequency.value = frequence;
      oscillateur.connect(gain);
      oscillateur.start(context.currentTime + delai);
      oscillateur.stop(context.currentTime + delai + 0.44);
    }
    gain.connect(context.destination);
  });
}

function activerSonnerie() {
  try {
    const context = obtenirContexteSonnerie();
    void context.resume().then(() => {
      if (context.state === "running") jouerSonnerie(context);
    }).catch((error) => console.warn("[appel ringtone] audio unlock", error));
  } catch (error) {
    console.warn("[appel ringtone] audio unlock", error);
  }
}

function annuaire(): Personne[] {
  return (DATA.profilesComptes || [])
    .filter((c: any) => c.actif !== false && c.id !== currentProfile()?.id)
    .map((c: any) => ({ id: c.id, nom: c.full_name || c.email, label: roleShortLabel(c.role) }))
    .sort((a: Personne, b: Personne) => a.nom.localeCompare(b.nom));
}

/* Sonnerie -------------------------------------------------------------- */
function useSonnerie(actif: boolean) {
  const [bloquee, setBloquee] = useState(false);
  useEffect(() => {
    if (!actif) {
      setBloquee(false);
      return;
    }
    let active = true;
    let ctx: AudioContext;
    let timer: ReturnType<typeof setInterval> | null = null;
    const bip = () => {
      try {
        ctx = obtenirContexteSonnerie();
        if (ctx.state !== "running") {
          setBloquee(true);
          void ctx.resume().then(() => {
            if (!active) return;
            if (ctx?.state === "running") {
              setBloquee(false);
              jouerSonnerie(ctx);
            } else {
              setBloquee(true);
            }
          }).catch((error) => console.warn("[appel ringtone] audio resume", error));
          return;
        }
        setBloquee(false);
        jouerSonnerie(ctx);
      } catch (error) {
        console.warn("[appel ringtone] playback", error);
      }
    };
    bip();
    timer = setInterval(bip, 3000);
    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [actif]);
  return bloquee;
}

/* Tuile vidéo ------------------------------------------------------------ */
function Tuile({ nom, stream, local, video, etat }: { nom: string; stream: MediaStream | null; local?: boolean; video: boolean; etat?: AppelPeer["etat"] }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  const avecImage = video && !!stream?.getVideoTracks().some((t) => t.enabled && t.readyState === "live");
  return (
    <div className={`appel-tuile ${local ? "local" : ""}`}>
      <video ref={ref} autoPlay playsInline muted={!!local} className={avecImage ? "" : "appel-video-cachee"} />
      {!avecImage && <div className="appel-avatar">{makeInitials(nom)}</div>}
      <div className="appel-nom">
        {nom}{local ? " (moi)" : ""}
        {etat === "connexion" ? " — connexion…" : etat === "echec" ? " — problème de réseau" : ""}
      </div>
    </div>
  );
}

function Duree({ debut }: { debut: number | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  if (!debut) return <span>Appel en cours…</span>;
  const s = Math.floor((Date.now() - debut) / 1000);
  return <span>{String(Math.floor(s / 60)).padStart(2, "0")}:{String(s % 60).padStart(2, "0")}</span>;
}

/* Hôte monté une fois dans le Shell -------------------------------------- */
export function AppelsHost() {
  const a = useAppel();
  const data = useData();
  const [ajout, setAjout] = useState(false);
  const [appelMinimise, setAppelMinimise] = useState(false);
  const [appelPosition, setAppelPosition] = useState<{ left: number; top: number } | null>(null);
  const appelFenetre = useRef<HTMLDivElement>(null);
  const dragAppel = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
    width: number;
    height: number;
  } | null>(null);
  const video = a.kind === "video";
  const profil = currentProfile();
  const nomMoi = currentRole()?.person || profil?.full_name || profil?.email || "";

  useEffect(() => {
    if (!profil?.id) return;
    installerAppels(profil.id, nomMoi);
    return () => desinstallerAppels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil?.id]);

  useEffect(() => {
    window.addEventListener("pointerdown", deverrouillerAudioSonnerie, { capture: true, passive: true });
    window.addEventListener("keydown", deverrouillerAudioSonnerie, true);
    return () => {
      window.removeEventListener("pointerdown", deverrouillerAudioSonnerie, true);
      window.removeEventListener("keydown", deverrouillerAudioSonnerie, true);
    };
  }, []);

  const sonnerieSortante = a.phase === "sortant" && a.invites.some((i) => !a.reponsesRecues.includes(i.id));
  const sonnerieBloquee = useSonnerie(a.phase === "entrant" || sonnerieSortante);
  useEffect(() => {
    if (a.phase === "idle") {
      setAjout(false);
      setAppelMinimise(false);
      setAppelPosition(null);
      dragAppel.current = null;
    }
  }, [a.phase]);
  useEffect(() => {
    if (video || !appelPosition) return;
    const rect = appelFenetre.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.max(8, Math.min(Math.max(8, window.innerWidth - rect.width - 8), appelPosition.left));
    const top = Math.max(8, Math.min(Math.max(8, window.innerHeight - rect.height - 8), appelPosition.top));
    if (left !== appelPosition.left || top !== appelPosition.top) setAppelPosition({ left, top });
  }, [appelMinimise, appelPosition, video]);

  if (a.phase === "idle") return null;
  const dejaDans = new Set([...a.peers.map((p) => p.id), ...a.invites.map((i) => i.id)]);
  const candidats = annuaire().filter((p) => !dejaDans.has(p.id));
  void data;

  if (a.phase === "entrant") {
    return createPortal(
      <div className="appel-entrant" role="alertdialog" aria-label="Appel entrant">
        <div className="appel-entrant-av">{makeInitials(a.de?.nom || "?")}</div>
        <div className="appel-entrant-txt">
          <b>{a.de?.nom}</b>
          <span>
            {a.invites.length > 2 ? `Appel de groupe ${video ? "vidéo" : "vocal"}` : `Appel ${video ? "vidéo" : "vocal"}`}
            {a.titre && a.invites.length > 2 ? ` — ${a.titre}` : ""}
          </span>
        </div>
        <button type="button" className="appel-btn refuser" onClick={refuserAppel} title="Refuser"><PhoneOff size={18} /></button>
        {sonnerieBloquee && (
          <button type="button" className="appel-btn activer-sonnerie" onClick={activerSonnerie} title="Activer la sonnerie" aria-label="Activer la sonnerie">
            <Volume2 size={18} />
          </button>
        )}
        <button type="button" className="appel-btn accepter" onClick={() => void accepterAppel()} title="Répondre">
          {video ? <Video size={18} /> : <Phone size={18} />}
        </button>
      </div>,
      document.body,
    );
  }

  const enAttente = a.invites.filter((i) => i.id !== profil?.id && !a.peers.some((p) => p.id === i.id));
  const tuiles = a.peers.length + enAttente.length + 1;
  const colonnes = Math.min(3, Math.ceil(Math.sqrt(tuiles)));
  const lignes = Math.ceil(tuiles / colonnes);
  const audioMinimise = !video && appelMinimise;
  return createPortal(
    <div
      ref={appelFenetre}
      className={`appel-fenetre ${video ? "video" : "audio"}${audioMinimise ? " reduite" : ""}`}
      role="dialog"
      aria-label="Appel en cours"
      style={appelPosition ? { left: appelPosition.left, top: appelPosition.top, right: "auto", bottom: "auto" } : undefined}
      onPointerDown={(event) => {
        if (video || (event.target instanceof Element && event.target.closest("button"))) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
        const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
        const left = Math.max(8, Math.min(maxLeft, rect.left));
        const top = Math.max(8, Math.min(maxTop, rect.top));
        dragAppel.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startLeft: left,
          startTop: top,
          width: rect.width,
          height: rect.height,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        setAppelPosition({ left, top });
      }}
      onPointerMove={(event) => {
        const drag = dragAppel.current;
        if (video || !drag || drag.pointerId !== event.pointerId) return;
        const maxLeft = Math.max(8, window.innerWidth - drag.width - 8);
        const maxTop = Math.max(8, window.innerHeight - drag.height - 8);
        setAppelPosition({
          left: Math.max(8, Math.min(maxLeft, drag.startLeft + event.clientX - drag.startX)),
          top: Math.max(8, Math.min(maxTop, drag.startTop + event.clientY - drag.startY)),
        });
      }}
      onPointerUp={() => { dragAppel.current = null; }}
      onPointerCancel={() => { dragAppel.current = null; }}
    >
      <div className="appel-entete">
        <div>
          <b>{a.titre || "Appel"}</b>
          <div className="appel-sub">
            {a.phase === "sortant"
              ? a.reponsesRecues.length
                ? `Connexion avec ${a.invites.filter((i) => a.reponsesRecues.includes(i.id)).map((i) => i.nom).join(", ")}…`
                : `Appel de ${a.invites.map((i) => i.nom).join(", ")}…`
              : <Duree debut={a.debut} />}
            {tuiles > 2 ? ` · ${tuiles} participants` : ""}
          </div>
        </div>
        {!video ? (
          <button
            type="button"
            className="appel-btn appel-minimiser"
            onClick={() => { setAppelMinimise((value) => !value); setAjout(false); }}
            title={audioMinimise ? "Agrandir l'appel" : "Réduire l'appel"}
            aria-label={audioMinimise ? "Agrandir l'appel" : "Réduire l'appel"}
          >
            {audioMinimise ? <Maximize2 size={16} /> : <Minus size={18} />}
          </button>
        ) : null}
      </div>
      <div
        className="appel-grille"
        aria-hidden={audioMinimise}
        style={{
          gridTemplateColumns: `repeat(${colonnes}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${lignes}, minmax(0, 1fr))`,
        }}
      >
        <Tuile nom={nomMoi || "Moi"} stream={a.local} local video={video && !a.camOff} />
        {a.peers.map((p) => <Tuile key={p.id} nom={p.nom} stream={p.stream} video={video} etat={p.etat} />)}
        {enAttente.map((i) => (
          <div key={i.id} className="appel-tuile attente">
            <div className="appel-avatar">{makeInitials(i.nom)}</div>
            <div className="appel-nom">{i.nom} — {a.reponsesRecues.includes(i.id) ? "connexion…" : "sonnerie…"}</div>
          </div>
        ))}
      </div>
      {!audioMinimise && ajout && (
        <div className="appel-ajout">
          {candidats.length === 0 ? <div className="msg-empty">Personne d'autre à inviter.</div> : candidats.map((p) => (
            <button key={p.id} type="button" className="appel-ajout-ligne" onClick={() => { void inviterAppel([{ id: p.id, nom: p.nom }]); setAjout(false); }}>
              <span>{p.nom}</span><small>{p.label}</small>
            </button>
          ))}
        </div>
      )}
      <div className="appel-actions">
        <button type="button" className={`appel-btn ${a.muet ? "off" : ""}`} onClick={basculerMicro} title={a.muet ? "Réactiver le micro" : "Couper le micro"}>
          {a.muet ? <MicOff size={18} /> : <Mic size={18} />}
        </button>
        {video && (
          <button type="button" className={`appel-btn ${a.camOff ? "off" : ""}`} onClick={basculerCamera} title={a.camOff ? "Activer la caméra" : "Couper la caméra"}>
            {a.camOff ? <VideoOff size={18} /> : <Video size={18} />}
          </button>
        )}
        {!audioMinimise ? (
          <button type="button" className="appel-btn" onClick={() => setAjout((v) => !v)} title="Ajouter quelqu'un à l'appel">
            <UserPlus size={18} />
          </button>
        ) : null}
        <button type="button" className="appel-btn refuser raccrocher" onClick={() => void terminerAppel()} title="Raccrocher" aria-label="Raccrocher">
          <PhoneOff size={18} />
          <span>Raccrocher</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}

/* Annuaire d'appel (bouton de la barre) ----------------------------------- */
let setPickerExterne: ((v: boolean, ouvrirJournal?: boolean) => void) | null = null;
export function openAppelsPicker(ouvrirJournal = false) {
  setPickerExterne?.(true, ouvrirJournal);
}

export function AppelsPickerHost() {
  const [open, setOpen] = useState(false);
  const [ouvrirJournal, setOuvrirJournal] = useState(false);
  useEffect(() => {
    setPickerExterne = (value, journal) => {
      if (value) setOuvrirJournal(Boolean(journal));
      setOpen(value);
    };
    return () => { setPickerExterne = null; };
  }, []);
  if (!open) return null;
  return <AppelsPicker key={String(ouvrirJournal)} ouvrirJournal={ouvrirJournal} onClose={() => setOpen(false)} />;
}

function formatDebut(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toLocaleString("fr-FR", {
    timeZone: "Africa/Conakry",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDuree(secondes: number): string {
  if (secondes >= 3600) {
    const heures = Math.floor(secondes / 3600);
    const minutes = Math.floor((secondes % 3600) / 60);
    return `${heures} h ${minutes} min`;
  }
  const minutes = Math.floor(secondes / 60);
  const reste = secondes % 60;
  return minutes ? `${minutes} min ${reste} s` : `${reste} s`;
}

function toLocalInputValue(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function AppelsPicker({ onClose, ouvrirJournal }: { onClose: () => void; ouvrirJournal: boolean }) {
  const data = useData();
  const me = currentProfile()?.id || "";
  const [onglet, setOnglet] = useState<"appeler" | "reunions" | "journal">(ouvrirJournal ? "journal" : "appeler");
  const [filtreJournal, setFiltreJournal] = useState<"tous" | "recus" | "emis" | "manques" | "refuses">("tous");
  const [sel, setSel] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [chargement, setChargement] = useState(true);
  const [chargementJournal, setChargementJournal] = useState(false);
  const [erreurJournal, setErreurJournal] = useState("");
  const [journal, setJournal] = useState<AppelLog[]>([]);
  const [notificationsAppels, setNotificationsAppels] = useState(0);
  const [erreurLecture, setErreurLecture] = useState("");
  const [actualisationJournal, setActualisationJournal] = useState(0);
  const [appelDetailOuvert, setAppelDetailOuvert] = useState<string | null>(null);
  const [titre, setTitre] = useState("");
  const [debut, setDebut] = useState(() => {
    const d = new Date(Date.now() + 60 * 60_000);
    d.setMinutes(0, 0, 0);
    return toLocalInputValue(d);
  });
  const [dureeMin, setDureeMin] = useState(30);
  const [kindReu, setKindReu] = useState<AppelKind>("video");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadProfiles().finally(() => setChargement(false));
  }, []);

  const gens = useMemo(
    () => annuaire().filter((p) => p.nom.toLowerCase().includes(q.toLowerCase()) || p.label.toLowerCase().includes(q.toLowerCase())),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.profilesComptes, q],
  );
  const reunions = useMemo(() => reunionsAVenir(), [data.reunions, me]);
  useEffect(() => {
    if (!me) {
      setNotificationsAppels(0);
      return;
    }
    let active = true;
    let requestId = 0;
    const refresh = async () => {
      const currentRequestId = ++requestId;
      try {
        const count = await compterNotificationsAppels(me);
        if (active && currentRequestId === requestId) setNotificationsAppels(count);
      } catch (error) {
        console.error("[call notification tab badge]", error);
      }
    };
    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ callNotificationsCount?: number }>).detail;
      if (typeof detail?.callNotificationsCount === "number") {
        requestId++;
        setNotificationsAppels(detail.callNotificationsCount);
      } else {
        void refresh();
        if (onglet === "journal") {
          setActualisationJournal((version) => version + 1);
        }
      }
    };
    void refresh();
    window.addEventListener(APPEL_LOG_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(APPEL_LOG_UPDATED_EVENT, onUpdated);
    };
  }, [me, onglet]);
  useEffect(() => {
    if (onglet !== "journal") return;
    let active = true;
    setChargementJournal(true);
    setErreurJournal("");
    setErreurLecture("");
    void (async () => {
      try {
        const rows = await chargerJournalAppels();
        if (!active) return;
        setJournal(rows);
        setChargementJournal(false);
        try {
          await marquerNotificationsAppelsLues(me);
        } catch (error) {
          console.error("[mark call notifications read]", error);
          setErreurLecture(error instanceof Error ? error.message : "Les notifications d'appels n'ont pas pu être marquées comme lues.");
        }
      } catch (error) {
        console.error("[appel history load]", error);
        if (active) setErreurJournal(error instanceof Error ? error.message : "Le journal d'appels est indisponible.");
      } finally {
        if (active) setChargementJournal(false);
      }
    })();
    return () => { active = false; };
  }, [onglet, me, actualisationJournal]);
  const journalAffiche = journal.filter((row) => {
    if (filtreJournal === "recus") return row.callee_profile_id === me;
    if (filtreJournal === "emis") return row.caller_profile_id === me;
    if (filtreJournal === "manques") return row.status === "missed" && row.callee_profile_id === me;
    if (filtreJournal === "refuses") return row.status === "declined";
    return true;
  });

  const choisirFiltreJournal = (filtre: typeof filtreJournal) => {
    setFiltreJournal(filtre);
    setErreurLecture("");
  };

  const lancer = async (kind: AppelKind) => {
    const cibles = annuaire().filter((p) => sel.includes(p.id)).map((p) => ({ id: p.id, nom: p.nom }));
    if (await lancerAppel(cibles, kind)) onClose();
  };

  const planifier = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const participants = annuaire().filter((p) => sel.includes(p.id)).map((p) => ({ id: p.id, nom: p.nom }));
      const iso = debut ? new Date(debut).toISOString() : "";
      const row = await creerReunion({ titre, debut: iso, dureeMin, kind: kindReu, participants });
      if (row) {
        setTitre("");
        setSel([]);
        setOnglet("reunions");
      }
    } finally {
      setBusy(false);
    }
  };

  const demarrerReunion = async (r: Reunion) => {
    const ids = new Set([r.createurId, ...r.participantIds]);
    const cibles = annuaire().filter((p) => ids.has(p.id)).map((p) => ({ id: p.id, nom: p.nom }));
    if (!cibles.length) return;
    if (await lancerAppel(cibles, r.kind, r.titre)) onClose();
  };

  const repondre = async (id: string, reponse: ReunionReponse) => {
    await repondreReunion(id, reponse);
  };

  return createPortal(
    <div className="msg-overlay" onClick={onClose}>
      <div className="msg-modal appel-picker" onClick={(e) => e.stopPropagation()}>
        <div className="msg-modal-header">
          <div>
            <h3>Appels & réunions</h3>
            <div className="msg-sub">
              {onglet === "journal" ? "Journal complet : reçus, émis, manqués, refusés et terminés" : "Appels, réunions et appels manqués"}
            </div>
          </div>
          <button className="msg-close" onClick={onClose} aria-label="Fermer"><X size={18} /></button>
        </div>
        <div className="appel-onglets">
          <button type="button" data-onglet="appeler" className={onglet === "appeler" ? "actif" : ""} onClick={() => setOnglet("appeler")}>
            <Phone size={14} /> Appeler
          </button>
          <button type="button" data-onglet="reunions" className={onglet === "reunions" ? "actif" : ""} onClick={() => setOnglet("reunions")}>
            <Calendar size={14} /> Réunions
          </button>
          <button
            type="button"
            data-onglet="journal"
            title={notificationsAppels > 0 ? `${notificationsAppels} notification${notificationsAppels > 1 ? "s" : ""} non lue${notificationsAppels > 1 ? "s" : ""}` : "Journal d'appels"}
            aria-label={notificationsAppels > 0 ? `Journal, ${notificationsAppels} notification${notificationsAppels > 1 ? "s" : ""} non lue${notificationsAppels > 1 ? "s" : ""}` : undefined}
            className={onglet === "journal" ? "actif" : ""}
            onClick={() => setOnglet("journal")}
          >
            <Clock size={14} /> Journal
            {notificationsAppels > 0 && <span className="appel-notification-badge" aria-hidden="true">{notificationsAppels > 99 ? "99+" : notificationsAppels}</span>}
          </button>
        </div>
        {!appelsSupportes() && <div className="appel-alerte">Ce navigateur ne permet pas les appels (micro / https requis).</div>}

        {onglet === "appeler" && (
          <>
            <div style={{ padding: "10px 16px" }}>
              <input className="msg-input" placeholder="Rechercher un collègue…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="appel-picker-liste">
              {gens.length === 0 && <div className="msg-empty">{chargement ? "Chargement…" : "Aucun compte actif."}</div>}
              {gens.map((p) => (
                <label key={p.id} className="appel-picker-ligne">
                  <input type="checkbox" checked={sel.includes(p.id)} onChange={() => setSel((s) => (s.includes(p.id) ? s.filter((x) => x !== p.id) : [...s, p.id]))} />
                  <span>{p.nom}</span><small>{p.label}</small>
                </label>
              ))}
            </div>
            <div className="appel-picker-pied">
              <span className="msg-rowsub"><Users size={12} /> {sel.length} sélectionné{sel.length > 1 ? "s" : ""}</span>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="msg-btn-gold appel-action-vocal" disabled={!sel.length} onClick={() => void lancer("audio")}><Phone size={14} /> Appel vocal</button>
                <button type="button" className="msg-btn-gold appel-action-video" disabled={!sel.length} onClick={() => void lancer("video")}><Video size={14} /> Appel vidéo</button>
              </div>
            </div>
          </>
        )}

        {onglet === "journal" && (
          <>
            <div className="appel-journal-filtres" role="group" aria-label="Filtrer le journal d'appels">
              {([
                ["tous", "Tous"],
                ["recus", "Reçus"],
                ["emis", "Émis"],
                ["manques", "Manqués"],
                ["refuses", "Refusés"],
              ] as const).map(([filtre, label]) => (
                <button
                  key={filtre}
                  type="button"
                  data-filtre={filtre}
                  className={filtreJournal === filtre ? "actif" : ""}
                  aria-pressed={filtreJournal === filtre}
                  onClick={() => choisirFiltreJournal(filtre)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="appel-journal" aria-live="polite">
              {erreurLecture && <div className="msg-empty appel-journal-erreur" role="alert">{erreurLecture}</div>}
              {chargementJournal && <div className="msg-empty">Chargement du journal…</div>}
              {!chargementJournal && erreurJournal && (
                <div className="msg-empty appel-journal-erreur" role="alert">
                  Journal indisponible : {erreurJournal}
                  <button type="button" className="msg-btn-ghost-xs" onClick={() => setActualisationJournal((version) => version + 1)}>Réessayer</button>
                </div>
              )}
              {!chargementJournal && !erreurJournal && journalAffiche.length === 0 && (
                <div className="msg-empty">
                  {filtreJournal === "manques" ? "Aucun appel manqué."
                    : filtreJournal === "recus" ? "Aucun appel reçu."
                      : filtreJournal === "emis" ? "Aucun appel émis."
                        : filtreJournal === "refuses" ? "Aucun appel refusé."
                          : "Aucun appel dans l'historique."}
                </div>
              )}
              {!chargementJournal && !erreurJournal && journalAffiche.map((row) => {
                const entrant = row.callee_profile_id === me;
                const nom = entrant ? row.caller_name : row.callee_name;
                const statutAlerte = row.status === "missed" || row.status === "declined";
                const dateDebut = Date.parse(row.started_at);
                const historiqueIncomplet = row.status === "ringing"
                  && !Number.isNaN(dateDebut)
                  && Date.now() - dateDebut > 45_000;
                const statut = historiqueIncomplet ? "Historique incomplet"
                  : row.status === "missed" ? "Manqué"
                  : row.status === "declined" ? "Refusé"
                    : row.status === "completed" ? "Terminé"
                      : row.status === "answered" ? "Répondu"
                        : "Sonnerie";
                const detailId = `appel-detail-${row.id}`;
                const detailOuvert = appelDetailOuvert === row.id;
                return (
                  <div key={row.id}>
                    <button
                      type="button"
                      className={`appel-journal-ligne${row.status === "missed" ? " manque" : ""}`}
                      aria-expanded={detailOuvert}
                      aria-controls={detailId}
                      onClick={() => setAppelDetailOuvert(detailOuvert ? null : row.id)}
                    >
                      <span className="appel-journal-icone">
                        {row.status === "missed" ? <PhoneOff size={16} /> : row.kind === "video" ? <Video size={16} /> : <Phone size={16} />}
                      </span>
                      <span className="appel-journal-contact">
                        <b>{nom || "Correspondant"}</b>
                        <span>
                          {entrant ? "Appel reçu" : "Appel émis"} · {row.kind === "video" ? "Vidéo" : "Vocal"} ·
                          <span className={`appel-journal-statut${statutAlerte ? " alerte" : ""}`}>{statut}</span>
                        </span>
                      </span>
                      <time>{formatDebut(row.started_at)}</time>
                    </button>
                    {detailOuvert && (
                      <div id={detailId} className="appel-journal-detail">
                        <span><b>Appelant :</b> {row.caller_name || "Correspondant"}</span>
                        <span><b>Destinataire :</b> {row.callee_name || "Correspondant"}</span>
                        <span><b>Début :</b> {formatDebut(row.started_at)}</span>
                        <span><b>Fin :</b> {row.ended_at ? formatDebut(row.ended_at) : historiqueIncomplet ? "Non enregistrée" : "En cours"}</span>
                        <span><b>Durée :</b> {historiqueIncomplet ? "Non enregistrée" : row.status === "ringing" ? "En cours" : formatDuree(row.duration_seconds)}</span>
                        <span><b>Type :</b> {row.kind === "video" ? "Vidéo" : "Vocal"}</span>
                        <span><b>Statut :</b> {statut}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {onglet === "reunions" && (
          <div className="appel-reunions">
            <div className="appel-reu-form">
              <div className="appel-reu-titre">Planifier une réunion</div>
              <input className="msg-input" placeholder="Titre de la réunion" value={titre} onChange={(e) => setTitre(e.target.value)} />
              <div className="appel-reu-grille">
                <label>
                  <span>Date & heure</span>
                  <input className="msg-input" type="datetime-local" value={debut} onChange={(e) => setDebut(e.target.value)} />
                </label>
                <label>
                  <span>Durée (min)</span>
                  <input className="msg-input" type="number" min={15} step={15} value={dureeMin} onChange={(e) => setDureeMin(Number(e.target.value) || 30)} />
                </label>
                <label>
                  <span>Type</span>
                  <select className="msg-input" value={kindReu} onChange={(e) => setKindReu(e.target.value as AppelKind)}>
                    <option value="video">Vidéo</option>
                    <option value="audio">Audio</option>
                  </select>
                </label>
              </div>
              <div style={{ marginTop: 8 }}>
                <input className="msg-input" placeholder="Ajouter des participants…" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <div className="appel-picker-liste appel-reu-liste">
                {gens.map((p) => (
                  <label key={p.id} className="appel-picker-ligne">
                    <input type="checkbox" checked={sel.includes(p.id)} onChange={() => setSel((s) => (s.includes(p.id) ? s.filter((x) => x !== p.id) : [...s, p.id]))} />
                    <span>{p.nom}</span><small>{p.label}</small>
                  </label>
                ))}
              </div>
              <div className="appel-picker-pied" style={{ paddingInline: 0 }}>
                <span className="msg-rowsub"><Users size={12} /> {sel.length} participant{sel.length > 1 ? "s" : ""}</span>
                <button className="msg-btn-gold" disabled={busy || !sel.length || !debut} onClick={() => void planifier()}>
                  <Calendar size={14} /> {busy ? "Enregistrement…" : "Planifier"}
                </button>
              </div>
            </div>

            <div className="appel-reu-titre" style={{ marginTop: 8 }}>À venir</div>
            {reunions.length === 0 && <div className="msg-empty">Aucune réunion planifiée.</div>}
            {reunions.map((r) => {
              const maRep = (r.reponses[me] || "en_attente") as ReunionReponse;
              const orga = r.createurId === me;
              return (
                <div key={r.id} className="appel-reu-carte">
                  <div className="appel-reu-carte-tete">
                    <div>
                      <b>{r.titre}</b>
                      <div className="msg-rowsub">{formatDebut(r.debut)} · {r.dureeMin} min · {r.kind === "video" ? "Vidéo" : "Audio"}</div>
                      <div className="msg-rowsub">Organisateur : {r.createurNom}</div>
                    </div>
                    {orga && (
                      <button type="button" className="msg-btn-ghost-xs" title="Annuler" onClick={() => void supprimerReunion(r.id)}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                  <div className="appel-reu-parts">{resumeParticipants(r)}</div>
                  <div className="appel-reu-actions">
                    {!orga && (
                      <>
                        <button type="button" className={`msg-btn-ghost-xs${maRep === "accepte" ? " actif" : ""}`} onClick={() => void repondre(r.id, "accepte")}>
                          <Check size={12} /> Accepter
                        </button>
                        <button type="button" className={`msg-btn-ghost-xs${maRep === "peut_etre" ? " actif" : ""}`} onClick={() => void repondre(r.id, "peut_etre")}>
                          Peut-être
                        </button>
                        <button type="button" className={`msg-btn-ghost-xs${maRep === "refuse" ? " actif" : ""}`} onClick={() => void repondre(r.id, "refuse")}>
                          Refuser
                        </button>
                      </>
                    )}
                    {orga && <span className="msg-rowsub">Ta réponse : {labelReponse(maRep)}</span>}
                    {orga && (
                      <button type="button" className="msg-btn-gold" onClick={() => void demarrerReunion(r)}>
                        {r.kind === "video" ? <Video size={14} /> : <Phone size={14} />} Lancer l'appel
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
