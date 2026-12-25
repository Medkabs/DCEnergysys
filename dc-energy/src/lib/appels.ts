/*
 * Appels audio / vidéo, individuels et de groupe (WebRTC en maillage).
 * Signalisation : canaux « broadcast » Supabase Realtime ; historique : table appel_logs.
 *  - appel-inbox:<profil>  : sonnerie (invitation, annulation, refus) d'un utilisateur
 *  - appel-room:<salle>    : échanges SDP / ICE entre les participants d'une salle
 * Le média passe directement de poste à poste lorsque possible ; TURN Cloudflare sert de relais.
 */
import { FunctionsHttpError, type RealtimeChannel } from "@supabase/supabase-js";
import { sb } from "@/lib/db";
import { toast } from "@/lib/ui";
import { creerJournauxAppel, marquerAppelRecu, mettreAJourJournalAppel } from "@/lib/appelLogs";

export type AppelKind = "audio" | "video";
export type AppelPeer = { id: string; nom: string; stream: MediaStream | null; etat: "connexion" | "connecte" | "echec" };
export type AppelEtat = {
  phase: "idle" | "entrant" | "sortant" | "actif";
  roomId: string;
  titre: string;
  kind: AppelKind;
  de: { id: string; nom: string } | null;
  invites: { id: string; nom: string }[];
  reponsesRecues: string[];
  peers: AppelPeer[];
  local: MediaStream | null;
  muet: boolean;
  camOff: boolean;
  debut: number | null;
};

const IDLE: AppelEtat = {
  phase: "idle", roomId: "", titre: "", kind: "audio", de: null, invites: [], reponsesRecues: [], peers: [],
  local: null, muet: false, camOff: false, debut: null,
};

let etat: AppelEtat = IDLE;
const listeners = new Set<() => void>();
function set(patch: Partial<AppelEtat>) {
  etat = { ...etat, ...patch };
  listeners.forEach((l) => l());
}
export function appelSubscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
export function appelSnapshot() {
  return etat;
}

/* ------------------------------------------------------------------ */
const ICE: RTCConfiguration = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  ],
};
let iceConfiguration = ICE;
const DELAI_SONNERIE_MS = 45_000;

type PeerEntry = { pc: RTCPeerConnection; nom: string; pending: RTCIceCandidateInit[]; remote: boolean; chain: Promise<void>; quitte: boolean; timeout: ReturnType<typeof setTimeout> };
const pcs = new Map<string, PeerEntry>();
const DELAI_CONNEXION_MS = 45_000;
let room: RealtimeChannel | null = null;
let roomHelloTimer: ReturnType<typeof setInterval> | null = null;
let inbox: RealtimeChannel | null = null;
let moi = { id: "", nom: "" };
const senders = new Map<string, { ch: RealtimeChannel; ready: Promise<void> }>();
let timeoutSonnerie: ReturnType<typeof setTimeout> | null = null;
let aDejaEuUnPair = false;
const pairsConnectes = new Set<string>();
const expirationsInvitations = new Map<string, { roomId: string; timeout: ReturnType<typeof setTimeout> }>();

function annulerExpirationInvitation(id: string) {
  const expiration = expirationsInvitations.get(id);
  if (!expiration) return;
  clearTimeout(expiration.timeout);
  expirationsInvitations.delete(id);
}

function programmerExpirationInvitation(id: string, roomId: string) {
  annulerExpirationInvitation(id);
  const timeout = setTimeout(() => {
    const expiration = expirationsInvitations.get(id);
    if (expiration?.roomId !== roomId) return;
    expirationsInvitations.delete(id);
    if (
      etat.roomId !== roomId
      || (etat.phase !== "sortant" && etat.phase !== "actif")
      || pairsConnectes.has(id)
      || etat.reponsesRecues.includes(id)
      || !etat.invites.some((invite) => invite.id === id)
    ) return;

    journaliserSansBloquer(mettreAJourJournalAppel({
      roomId,
      callerId: moi.id,
      calleeIds: [id],
      status: "missed",
      endedAt: new Date().toISOString(),
      durationSeconds: 0,
      onlyIfStatus: "ringing",
    }));
    void envoyerInbox(id, "cancel", { roomId });
    const invites = etat.invites.filter((invite) => invite.id !== id);
    set({ invites });
    if (etat.phase === "sortant" && !aDejaEuUnPair && invites.every((invite) => invite.id === moi.id)) {
      toast("Pas de réponse — appel manqué.");
      reinitialiser();
    }
  }, DELAI_SONNERIE_MS);
  expirationsInvitations.set(id, { roomId, timeout });
}

function journaliserSansBloquer(operation: Promise<void>) {
  void operation.catch((error) => {
    console.error("[appel history]", error);
    toast("L'historique d'appel n'a pas pu être enregistré.");
  });
}

export function appelsSupportes() {
  return typeof RTCPeerConnection !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

function estListeServeursIce(value: unknown): value is RTCIceServer[] {
  return Array.isArray(value)
    && value.length > 0
    && value.every((server) => {
      if (!server || typeof server !== "object" || !("urls" in server)) return false;
      const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
      return urls.length > 0 && urls.every((url) => typeof url === "string");
    })
    && value.some((server) => {
      const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
      return urls.some((url) => /^(turn|turns):/i.test(url));
    });
}

async function chargerConfigurationIce() {
  let result;
  try {
    result = await sb.functions.invoke("turn-credentials", { body: {} });
  } catch (error) {
    console.error("[appel] TURN credentials request failed", error);
    iceConfiguration = ICE;
    toast("Relais TURN indisponible — tentative de connexion directe.");
    return;
  }

  if (result.error) {
    let status: number | undefined;
    let detail = result.error.message;
    if (result.error instanceof FunctionsHttpError) {
      status = result.error.context.status;
      try {
        const body = await result.error.context.clone().json();
        if (typeof body?.error === "string") detail = body.error;
      } catch (error) {
        console.warn("[appel] TURN error response was not JSON", error);
      }
    }
    console.error("[appel] TURN credentials request failed", { status, detail, error: result.error });
    iceConfiguration = ICE;
    toast(`Relais TURN indisponible${status ? ` (${status})` : ""} : ${detail} — tentative de connexion directe.`);
    return;
  }

  if (!estListeServeursIce(result.data?.iceServers)) {
    console.error("[appel] TURN credentials response is invalid", result.data);
    iceConfiguration = ICE;
    toast("Configuration TURN invalide — tentative de connexion directe.");
    return;
  }

  iceConfiguration = { iceServers: result.data.iceServers };
}

/* Inbox ----------------------------------------------------------------- */
export function installerAppels(id: string, nom: string) {
  if (moi.id === id && inbox) return;
  desinstallerAppels();
  moi = { id, nom };
  inbox = sb.channel(`appel-inbox:${id}`, { config: { broadcast: { self: false } } });
  inbox
    .on("broadcast", { event: "invite" }, ({ payload }) => recevoirInvitation(payload))
    .on("broadcast", { event: "accept" }, ({ payload }) => {
      const id = payload?.id;
      if (
        etat.phase !== "sortant"
        || etat.roomId !== payload?.roomId
        || !etat.invites.some((invite) => invite.id === id)
        || etat.reponsesRecues.includes(id)
      ) return;
      annulerExpirationInvitation(id);
      set({ reponsesRecues: [...etat.reponsesRecues, id] });
    })
    .on("broadcast", { event: "cancel" }, ({ payload }) => {
      if (
        etat.roomId === payload?.roomId
        && (etat.phase === "entrant" || (etat.phase === "actif" && etat.de && !pairsConnectes.has(etat.de.id)))
      ) {
        journaliserSansBloquer(marquerAppelRecu({ roomId: etat.roomId, calleeId: moi.id, status: "missed" }));
        toast(`Appel manqué de ${etat.de?.nom || "—"}.`);
        reinitialiser();
      }
    })
    .on("broadcast", { event: "decline" }, ({ payload }) => {
      if (etat.roomId !== payload?.roomId || etat.phase === "idle") return;
      if (payload?.id) annulerExpirationInvitation(payload.id);
      toast(payload?.occupe
        ? `${payload.nom} est déjà en communication.`
        : payload?.manque
          ? `${payload?.nom || "Un correspondant"} n'a pas répondu.`
          : `${payload?.nom || "Un correspondant"} a refusé l'appel.`);
      if (payload?.id) {
        journaliserSansBloquer(mettreAJourJournalAppel({
          roomId: etat.roomId,
          callerId: moi.id,
          calleeIds: [payload.id],
          status: payload.manque || payload.occupe ? "missed" : "declined",
          endedAt: new Date().toISOString(),
          durationSeconds: 0,
          onlyIfStatus: "ringing",
        }));
      }
      const restants = etat.invites.filter((i) => i.id !== payload?.id);
      set({ invites: restants });
      if (etat.phase === "sortant" && restants.length === 0 && !aDejaEuUnPair) {
        void cloreAppelSansReponse();
      }
    })
    .subscribe();
}

export function desinstallerAppels() {
  if (etat.phase !== "idle") void terminerAppel();
  if (inbox) void sb.removeChannel(inbox);
  inbox = null;
  senders.forEach((s) => void sb.removeChannel(s.ch));
  senders.clear();
  moi = { id: "", nom: "" };
}

function canalEnvoi(id: string) {
  let e = senders.get(id);
  if (!e) {
    const ch = sb.channel(`appel-inbox:${id}`, { config: { broadcast: { self: false } } });
    const ready = new Promise<void>((res) => {
      ch.subscribe((s) => { if (s === "SUBSCRIBED") res(); });
      setTimeout(res, 6000);
    });
    e = { ch, ready };
    senders.set(id, e);
  }
  return e;
}
async function envoyerInbox(id: string, event: string, payload: any) {
  const e = canalEnvoi(id);
  await e.ready;
  try { await e.ch.send({ type: "broadcast", event, payload }); } catch { /* destinataire hors ligne */ }
}

/* Médias ---------------------------------------------------------------- */
async function capturer(kind: AppelKind): Promise<{ stream: MediaStream; kind: AppelKind } | null> {
  if (!appelsSupportes()) {
    toast("Les appels demandent un navigateur récent et une connexion sécurisée (https).");
    return null;
  }
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  let stream: MediaStream;
  let kindEffectif = kind;
  try {
    if (kind === "video") {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio, video: { width: { ideal: 640 }, height: { ideal: 480 } } });
      } catch {
        toast("Caméra indisponible — l'appel continue en audio.");
        stream = await navigator.mediaDevices.getUserMedia({ audio, video: false });
        kindEffectif = "audio";
      }
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ audio, video: false });
    }
  } catch (error) {
    console.error("[appel] media capture failed", error);
    toast("Microphone inaccessible. Autorise le micro dans le navigateur pour passer un appel.");
    return null;
  }
  return { stream, kind: kindEffectif };
}

/* Salle ----------------------------------------------------------------- */
function entrerSalle(roomId: string) {
  if (roomHelloTimer) clearInterval(roomHelloTimer);
  room = sb.channel(`appel-room:${roomId}`, { config: { broadcast: { self: false } } });
  const currentRoom = room;
  const annoncerPresence = () => {
    if (room !== currentRoom || etat.roomId !== roomId || etat.phase === "idle") {
      if (roomHelloTimer) clearInterval(roomHelloTimer);
      roomHelloTimer = null;
      return;
    }
    const autres = etat.invites.filter((invite) => invite.id !== moi.id);
    if (autres.every((invite) => pairsConnectes.has(invite.id))) {
      if (roomHelloTimer) clearInterval(roomHelloTimer);
      roomHelloTimer = null;
      return;
    }
    void currentRoom.send({ type: "broadcast", event: "hello", payload: { id: moi.id, nom: moi.nom } });
  };
  currentRoom
    .on("broadcast", { event: "hello" }, ({ payload }) => {
      if (!payload?.id || payload.id === moi.id) return;
      // Les présents répondent au nouvel arrivant, puis chacun applique la même règle d'offre.
      void currentRoom.send({ type: "broadcast", event: "present", payload: { id: moi.id, nom: moi.nom, to: payload.id } });
      considerer(payload.id, payload.nom);
    })
    .on("broadcast", { event: "present" }, ({ payload }) => {
      if (payload?.to === moi.id) considerer(payload.id, payload.nom);
    })
    .on("broadcast", { event: "signal" }, ({ payload }) => {
      if (payload?.to === moi.id) void recevoirSignal(payload.from, payload.nom, payload.data);
    })
    .on("broadcast", { event: "bye" }, ({ payload }) => retirerPeer(payload?.id))
    .subscribe((s) => {
      if (s === "SUBSCRIBED") {
        annoncerPresence();
        roomHelloTimer = setInterval(annoncerPresence, 2500);
      }
    });
}

function envoyerSignal(to: string, data: any) {
  void room?.send({ type: "broadcast", event: "signal", payload: { from: moi.id, nom: moi.nom, to, data } });
}

function majPeer(id: string, nom: string, patch: Partial<AppelPeer>) {
  const existant = etat.peers.find((p) => p.id === id);
  const peers = existant
    ? etat.peers.map((p) => (p.id === id ? { ...p, ...patch } : p))
    : [...etat.peers, { id, nom, stream: null, etat: "connexion" as const, ...patch }];
  set({ peers });
}

function signalerProblemeReseau(nom: string) {
  toast(`Problème de réseau avec ${nom}. Vérifiez votre connexion internet et réessayez.`);
}

function creerPeer(id: string, nom: string): PeerEntry {
  const deja = pcs.get(id);
  if (deja) return deja;
  const pc = new RTCPeerConnection(iceConfiguration);
  const entry: PeerEntry = {
    pc, nom, pending: [], remote: false, chain: Promise.resolve(), quitte: false,
    timeout: setTimeout(() => {
      if (pc.connectionState === "connected" || pc.connectionState === "closed") return;
      majPeer(id, nom, { etat: "echec" });
      signalerProblemeReseau(nom);
    }, DELAI_CONNEXION_MS),
  };
  pcs.set(id, entry);
  etat.local?.getTracks().forEach((t) => pc.addTrack(t, etat.local!));
  pc.onicecandidate = (e) => { if (e.candidate) envoyerSignal(id, { candidate: e.candidate.toJSON() }); };
  pc.ontrack = (e) => {
    majPeer(id, nom, { stream: e.streams[0] || null });
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") {
      clearTimeout(entry.timeout);
      aDejaEuUnPair = true;
      pairsConnectes.add(id);
      annulerExpirationInvitation(id);
      majPeer(id, nom, { etat: "connecte" });
      if (etat.de?.id === moi.id) {
        journaliserSansBloquer(mettreAJourJournalAppel({
          roomId: etat.roomId,
          callerId: moi.id,
          calleeIds: [id],
          status: "answered",
          onlyIfStatus: "ringing",
        }));
      }
      if (etat.phase === "sortant") {
        set({ phase: "actif", debut: Date.now() });
      } else if (etat.phase === "actif" && etat.debut === null) {
        set({ debut: Date.now() });
      }
    } else if (pc.connectionState === "failed") {
      clearTimeout(entry.timeout);
      majPeer(id, nom, { etat: "echec" });
      signalerProblemeReseau(nom);
    } else if (pc.connectionState === "closed") {
      clearTimeout(entry.timeout);
      retirerPeer(id);
    }
  };
  majPeer(id, nom, {});
  return entry;
}

/** Règle déterministe pour éviter les offres croisées : l'identifiant le plus petit propose. */
function considerer(id: string, nom: string) {
  if (!id || id === moi.id || pcs.has(id)) return;
  const e = creerPeer(id, nom);
  if (moi.id < id) {
    e.chain = e.chain.then(async () => {
      try {
        const offre = await e.pc.createOffer();
        await e.pc.setLocalDescription(offre);
        envoyerSignal(id, { sdp: e.pc.localDescription });
      } catch (err) {
        console.warn("[appel] offre", err);
      }
    });
  }
}

async function recevoirSignal(from: string, nom: string, data: any) {
  if (!from || etat.phase === "idle" || etat.phase === "entrant") return;
  const e = creerPeer(from, nom);
  e.chain = e.chain.then(async () => {
    try {
      if (data?.sdp) {
        await e.pc.setRemoteDescription(data.sdp);
        e.remote = true;
        for (const c of e.pending.splice(0)) await e.pc.addIceCandidate(c).catch(() => {});
        if (data.sdp.type === "offer") {
          const reponse = await e.pc.createAnswer();
          await e.pc.setLocalDescription(reponse);
          envoyerSignal(from, { sdp: e.pc.localDescription });
        }
      } else if (data?.candidate) {
        if (e.remote) await e.pc.addIceCandidate(data.candidate).catch(() => {});
        else e.pending.push(data.candidate);
      }
    } catch (err) {
      console.warn("[appel] signal", err);
    }
  });
}

function retirerPeer(id?: string) {
  if (!id) return;
  const e = pcs.get(id);
  if (e) {
    e.quitte = true;
    clearTimeout(e.timeout);
    try { e.pc.close(); } catch { /* déjà fermé */ }
  }
  pcs.delete(id);
  const nom = etat.peers.find((p) => p.id === id)?.nom;
  set({ peers: etat.peers.filter((p) => p.id !== id) });
  if (nom && etat.phase === "actif") toast(`${nom} a quitté l'appel.`);
  // Appel individuel : il se termine quand l'autre raccroche.
  if (etat.phase === "actif" && etat.peers.length === 0 && aDejaEuUnPair) {
    void terminerAppel();
  }
}

/* Invitations ----------------------------------------------------------- */
function recevoirInvitation(p: any) {
  if (!p?.roomId || !p?.de?.id) return;
  if (etat.phase !== "idle") {
    if (etat.roomId !== p.roomId) void envoyerInbox(p.de.id, "decline", { roomId: p.roomId, id: moi.id, nom: moi.nom, occupe: true });
    return;
  }
  set({ ...IDLE, phase: "entrant", roomId: p.roomId, titre: p.titre || "", kind: p.kind === "video" ? "video" : "audio", de: p.de, invites: p.invites || [] });
  if (timeoutSonnerie) clearTimeout(timeoutSonnerie);
  timeoutSonnerie = setTimeout(() => {
    if (etat.phase === "entrant") {
      toast(`Appel manqué de ${etat.de?.nom || "—"}.`);
      if (etat.de) {
        void envoyerInbox(etat.de.id, "decline", { roomId: etat.roomId, id: moi.id, nom: moi.nom, manque: true });
        journaliserSansBloquer(marquerAppelRecu({ roomId: etat.roomId, calleeId: moi.id, status: "missed" }));
      }
      reinitialiser();
    }
  }, DELAI_SONNERIE_MS);
  try {
    if ("Notification" in window && Notification.permission === "granted" && document.hidden) {
      new Notification(`Appel ${p.kind === "video" ? "vidéo" : "vocal"} — ${p.de.nom}`, { body: p.titre || "Appel entrant", tag: "appel-entrant" });
    }
  } catch { /* notification indisponible */ }
}

/** Lance un appel vers une ou plusieurs personnes (plus d'une personne = appel de groupe). */
export async function lancerAppel(cibles: { id: string; nom: string }[], kind: AppelKind, titre = ""): Promise<boolean> {
  if (!moi.id) { toast("Appels indisponibles : session non prête."); return false; }
  if (etat.phase !== "idle") { toast("Un appel est déjà en cours."); return false; }
  const liste = cibles.filter((c) => c.id && c.id !== moi.id);
  if (!liste.length) { toast("Choisis au moins un correspondant."); return false; }
  const cap = await capturer(kind);
  if (!cap) return false;
  await chargerConfigurationIce();
  const roomId = crypto.randomUUID();
  const groupe = liste.length > 1;
  const titreAffiche = titre || (groupe ? `Appel de groupe (${liste.length + 1})` : liste[0].nom);
  const startedAt = new Date().toISOString();
  try {
    await creerJournauxAppel({
      roomId,
      caller: { id: moi.id, nom: moi.nom },
      callees: liste,
      kind: cap.kind,
      startedAt,
    });
  } catch (error) {
    console.error("[appel history]", error);
    toast("L'appel est lancé, mais son historique n'a pas pu être enregistré.");
  }
  pairsConnectes.clear();
  aDejaEuUnPair = false;
  set({ ...IDLE, phase: "sortant", roomId, kind: cap.kind, titre: titreAffiche, invites: liste, local: cap.stream, de: { id: moi.id, nom: moi.nom } });
  entrerSalle(roomId);
  for (const c of liste) {
    programmerExpirationInvitation(c.id, roomId);
    void envoyerInbox(c.id, "invite", { roomId, kind: cap.kind, titre: titreAffiche, de: { id: moi.id, nom: moi.nom }, invites: [...liste, { id: moi.id, nom: moi.nom }] });
  }
  return true;
}

/** Fin d'appel sortant sans personne connectée → manqués + annulation des sonneries. */
async function cloreAppelSansReponse() {
  if (etat.phase !== "sortant") { await terminerAppel(); return; }
  const roomId = etat.roomId;
  const sansReponse = etat.invites.filter((i) => i.id !== moi.id && !pairsConnectes.has(i.id));
  journaliserSansBloquer(mettreAJourJournalAppel({
    roomId,
    callerId: moi.id,
    calleeIds: sansReponse.map((i) => i.id),
    status: "missed",
    endedAt: new Date().toISOString(),
    durationSeconds: 0,
    onlyIfStatus: "ringing",
  }));
  for (const i of sansReponse) {
    void envoyerInbox(i.id, "cancel", { roomId });
  }
  reinitialiser();
}

/** Ajoute des personnes à l'appel en cours (l'appel devient un appel de groupe). */
export async function inviterAppel(cibles: { id: string; nom: string }[]) {
  if (etat.phase !== "actif" && etat.phase !== "sortant") return;
  const nouveaux = cibles.filter((c) => c.id !== moi.id && !pcs.has(c.id));
  for (const c of nouveaux) {
    programmerExpirationInvitation(c.id, etat.roomId);
    void envoyerInbox(c.id, "invite", {
      roomId: etat.roomId, kind: etat.kind, titre: etat.titre, de: { id: moi.id, nom: moi.nom },
      invites: [...etat.invites, ...nouveaux, { id: moi.id, nom: moi.nom }],
    });
  }
  if (nouveaux.length) {
    journaliserSansBloquer(creerJournauxAppel({
      roomId: etat.roomId,
      caller: { id: moi.id, nom: moi.nom },
      callees: nouveaux,
      kind: etat.kind,
      startedAt: new Date().toISOString(),
    }));
  }
  set({ invites: [...etat.invites, ...nouveaux.filter((n) => !etat.invites.some((i) => i.id === n.id))] });
  if (nouveaux.length) toast(`Invitation envoyée à ${nouveaux.map((n) => n.nom).join(", ")}.`);
}

export async function accepterAppel() {
  if (etat.phase !== "entrant") return;
  const roomId = etat.roomId;
  const cap = await capturer(etat.kind);
  if (!cap) return;
  if (etat.phase !== "entrant" || etat.roomId !== roomId) {
    cap.stream.getTracks().forEach((track) => track.stop());
    return;
  }
  if (timeoutSonnerie) clearTimeout(timeoutSonnerie);
  aDejaEuUnPair = false;
  set({ phase: "actif", kind: cap.kind, local: cap.stream, debut: null });
  if (etat.de?.id) {
    void envoyerInbox(etat.de.id, "accept", { roomId, id: moi.id, nom: moi.nom });
  }
  await chargerConfigurationIce();
  const current = appelSnapshot();
  if (current.phase !== "actif" || current.roomId !== roomId) return;
  entrerSalle(roomId);
}

export function refuserAppel() {
  if (etat.phase !== "entrant") return;
  journaliserSansBloquer(marquerAppelRecu({ roomId: etat.roomId, calleeId: moi.id, status: "declined" }));
  if (etat.de?.id) void envoyerInbox(etat.de.id, "decline", { roomId: etat.roomId, id: moi.id, nom: moi.nom });
  reinitialiser();
}

export async function terminerAppel() {
  if (etat.phase === "idle") return;
  if (etat.phase === "sortant" && !aDejaEuUnPair) {
    await cloreAppelSansReponse();
    return;
  }
  const callerId = etat.de?.id || moi.id;
  const callerIsMe = callerId === moi.id;
  const roomId = etat.roomId;
  const invitees = callerIsMe
    ? etat.invites.filter((i) => i.id !== callerId).map((i) => i.id)
    : [moi.id];
  const callerConnected = pairsConnectes.has(callerId);
  const answered = callerIsMe
    ? invitees.filter((id) => pairsConnectes.has(id))
    : callerConnected ? [moi.id] : [];
  const missed = callerIsMe
    ? invitees.filter((id) => !pairsConnectes.has(id))
    : callerConnected ? [] : [moi.id];
  const endedAt = new Date().toISOString();
  const durationSeconds = etat.debut ? Math.max(0, Math.floor((Date.now() - etat.debut) / 1000)) : 0;
  journaliserSansBloquer(Promise.all([
    mettreAJourJournalAppel({
      roomId,
      callerId,
      calleeIds: answered,
      status: "completed",
      endedAt,
      durationSeconds,
      requireMatch: callerIsMe,
    }),
    mettreAJourJournalAppel({
      roomId,
      callerId,
      calleeIds: missed,
      status: "missed",
      endedAt,
      durationSeconds: 0,
      onlyIfStatus: "ringing",
    }),
  ]).then(() => undefined));
  if (!callerIsMe && missed.length) {
    void envoyerInbox(callerId, "decline", { roomId, id: moi.id, nom: moi.nom, manque: true });
  }
  if (room) {
    try { await room.send({ type: "broadcast", event: "bye", payload: { id: moi.id } }); } catch { /* salle fermée */ }
  }
  // Stoppe la sonnerie des personnes qui n'ont pas répondu, même si d'autres sont déjà connectées.
  if (callerIsMe) for (const id of missed) void envoyerInbox(id, "cancel", { roomId });
  reinitialiser();
}

function reinitialiser() {
  if (timeoutSonnerie) clearTimeout(timeoutSonnerie);
  timeoutSonnerie = null;
  if (roomHelloTimer) clearInterval(roomHelloTimer);
  roomHelloTimer = null;
  expirationsInvitations.forEach(({ timeout }) => clearTimeout(timeout));
  expirationsInvitations.clear();
  pcs.forEach((e) => {
    clearTimeout(e.timeout);
    try { e.pc.close(); } catch { /* déjà fermé */ }
  });
  pcs.clear();
  etat.local?.getTracks().forEach((t) => t.stop());
  if (room) void sb.removeChannel(room);
  room = null;
  aDejaEuUnPair = false;
  pairsConnectes.clear();
  set({ ...IDLE });
}

export function basculerMicro() {
  const muet = !etat.muet;
  etat.local?.getAudioTracks().forEach((t) => { t.enabled = !muet; });
  set({ muet });
}
export function basculerCamera() {
  const camOff = !etat.camOff;
  etat.local?.getVideoTracks().forEach((t) => { t.enabled = !camOff; });
  set({ camOff });
}
