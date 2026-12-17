/**
 * Réunions planifiées (appels audio / vidéo à une date donnée).
 * Persistées dans parametres_groupe → dce_reunions (tous les rôles actifs).
 */
import { DATA, commit, saveSetting } from "@/store/data";
import { uid } from "@/lib/format";
import { toast } from "@/lib/ui";
import { currentProfile, currentPersonIdentity, currentRole } from "@/store/session";

export type ReunionReponse = "accepte" | "refuse" | "peut_etre" | "en_attente";
export type Reunion = {
  id: string;
  titre: string;
  debut: string; // ISO local datetime
  dureeMin: number;
  kind: "audio" | "video";
  createurId: string;
  createurNom: string;
  participantIds: string[];
  participantNoms: Record<string, string>;
  reponses: Record<string, ReunionReponse>;
  createdAt: string;
};

function store(): Reunion[] {
  if (!Array.isArray((DATA as any).reunions)) (DATA as any).reunions = [];
  return (DATA as any).reunions as Reunion[];
}

async function persist(): Promise<boolean> {
  const ok = await saveSetting("reunions", store());
  if (!ok) toast("⚠ Échec d'enregistrement de la réunion — réessaie.");
  return ok;
}

export function listReunions(): Reunion[] {
  return store()
    .slice()
    .sort((a, b) => String(a.debut).localeCompare(String(b.debut)));
}

export function reunionsPourMoi(): Reunion[] {
  const me = currentProfile()?.id || "";
  return listReunions().filter((r) => r.createurId === me || r.participantIds.includes(me));
}

export function reunionsAVenir(): Reunion[] {
  const now = Date.now() - 30 * 60_000; // encore visible 30 min après le début
  return reunionsPourMoi().filter((r) => {
    const t = Date.parse(r.debut);
    return !Number.isNaN(t) && t >= now;
  });
}

export async function creerReunion(input: {
  titre: string;
  debut: string;
  dureeMin: number;
  kind: "audio" | "video";
  participants: { id: string; nom: string }[];
}): Promise<Reunion | null> {
  const me = currentProfile();
  if (!me?.id) { toast("Session indisponible."); return null; }
  const titre = input.titre.trim() || "Réunion";
  const debut = input.debut;
  if (!debut || Number.isNaN(Date.parse(debut))) { toast("Indique une date et une heure valides."); return null; }
  const participants = input.participants.filter((p) => p.id && p.id !== me.id);
  if (!participants.length) { toast("Sélectionne au moins un participant."); return null; }
  const noms: Record<string, string> = {};
  const reponses: Record<string, ReunionReponse> = { [me.id]: "accepte" };
  for (const p of participants) {
    noms[p.id] = p.nom;
    reponses[p.id] = "en_attente";
  }
  noms[me.id] = currentPersonIdentity() || currentRole()?.person || me.full_name || me.email || "Moi";
  const row: Reunion = {
    id: uid("reu"),
    titre,
    debut,
    dureeMin: Math.max(15, Math.round(input.dureeMin) || 30),
    kind: input.kind,
    createurId: me.id,
    createurNom: noms[me.id],
    participantIds: participants.map((p) => p.id),
    participantNoms: noms,
    reponses,
    createdAt: new Date().toISOString(),
  };
  store().unshift(row);
  commit();
  if (!(await persist())) {
    (DATA as any).reunions = store().filter((r) => r.id !== row.id);
    commit();
    return null;
  }
  toast(`Réunion « ${titre} » planifiée.`);
  try {
    const { envoyerDm } = await import("@/app/Messagerie");
    const quand = new Date(debut).toLocaleString("fr-FR", {
      timeZone: "Africa/Conakry",
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    const corps = `📅 Invitation réunion — « ${titre} » le ${quand} (${input.kind === "video" ? "vidéo" : "audio"}, ${row.dureeMin} min). Organisateur : ${row.createurNom}. Réponds dans Appels → Réunions.`;
    for (const p of participants) void envoyerDm(p.id, corps);
  } catch (err) {
    console.warn("[reunion] invitation DM", err);
  }
  return row;
}

export async function repondreReunion(id: string, reponse: ReunionReponse): Promise<boolean> {
  const me = currentProfile()?.id || "";
  const r = store().find((x) => x.id === id);
  if (!r || !me) return false;
  if (r.createurId !== me && !r.participantIds.includes(me)) {
    toast("Tu ne fais pas partie de cette réunion.");
    return false;
  }
  const prev = r.reponses[me];
  r.reponses = { ...r.reponses, [me]: reponse };
  commit();
  if (!(await persist())) {
    r.reponses[me] = prev;
    commit();
    return false;
  }
  return true;
}

export async function supprimerReunion(id: string): Promise<boolean> {
  const me = currentProfile()?.id || "";
  const r = store().find((x) => x.id === id);
  if (!r) return false;
  if (r.createurId !== me) { toast("Seul l'organisateur peut annuler la réunion."); return false; }
  const prev = store().slice();
  (DATA as any).reunions = store().filter((x) => x.id !== id);
  commit();
  if (!(await persist())) {
    (DATA as any).reunions = prev;
    commit();
    return false;
  }
  toast("Réunion annulée.");
  return true;
}

export function resumeParticipants(r: Reunion): string {
  const ids = [r.createurId, ...r.participantIds];
  const parts = ids.map((id) => {
    const nom = r.participantNoms[id] || "?";
    const rep = r.reponses[id] || "en_attente";
    const tag = rep === "accepte" ? "✓" : rep === "refuse" ? "✗" : rep === "peut_etre" ? "?" : "…";
    return `${nom} (${tag})`;
  });
  return parts.join(" · ");
}

export function labelReponse(r: ReunionReponse): string {
  return r === "accepte" ? "Accepté" : r === "refuse" ? "Refusé" : r === "peut_etre" ? "Peut-être" : "En attente";
}
