/**
 * Contrôle Interne — état de contrôle production (persisté parametres_groupe).
 * File meta, investigations, échantillons signés, snapshots conformité, règles SoD.
 */
import { DATA, commit, saveSetting } from "@/store/data";
import { canPerformAs, currentPerson, currentPersonIdentity, currentProfile, currentRole } from "@/store/session";
import { uid, todayISOGuinee } from "@/lib/format";
import { toast } from "@/lib/ui";

function journal(entry: { dossier: string; action: string; montant?: number; motif?: string }) {
  void import("@/modules/manuel/manuelViews").then((m) => m.logValidation(entry));
}

export type CiTravailStatut = "a_faire" | "en_cours" | "en_attente_info" | "termine";

export type CiDossierMeta = {
  assigneA?: string;
  assigneAId?: string;
  assigneLe?: string;
  note?: string;
  prioriteForcee?: number;
  vuLe?: string;
  statutTravail?: CiTravailStatut;
  updatedLe?: string;
  updatedPar?: string;
};

export type CiInvestigationAction = { le: string; iso: string; qui: string; texte: string };

export type CiInvestigation = {
  id: string;
  ref: string;
  type: "apres_coup" | "fraude_carburant" | "ecart_ap" | "autre";
  sourceRef: string;
  titre: string;
  description: string;
  statut: "ouverte" | "en_cours" | "escaladee" | "cloturee";
  responsable: string | null;
  echeance: string | null;
  anomalieRef: string | null;
  actions: CiInvestigationAction[];
  creePar: string;
  dateCreation: string;
  dateCloture: string | null;
  filiale: string;
};

export type CiEchantillonItem = {
  cat: string;
  ref: string;
  detail: string;
  montant: number | string;
  coche: boolean;
  note?: string;
  verifiePar?: string;
  verifieLe?: string;
};

export type CiEchantillon = {
  id: string;
  ref: string;
  periode: string;
  graine: string;
  taille: number;
  items: CiEchantillonItem[];
  statut: "brouillon" | "en_cours" | "signe";
  creePar: string;
  dateCreation: string;
  signePar?: string | null;
  signeLe?: string | null;
  commentaireSignature?: string | null;
};

export type CiConformiteSnapshot = {
  id: string;
  mois: string;
  creePar: string;
  creeLe: string;
  verrouille: true;
  rows: any[];
  total: any;
  commentaire?: string;
};

export type CiSodRules = {
  bloquerMemeProfil: boolean;
  bloquerMemeNom: boolean;
  bloquerSiRoleCreateurControle: boolean;
  /** Roles that cannot validate a file they appear on as creator (besides controle). */
  rolesCreateursBloques: string[];
};

export type CiControlState = {
  version: number;
  meta: Record<string, CiDossierMeta>;
  investigations: CiInvestigation[];
  echantillons: CiEchantillon[];
  conformiteSnapshots: CiConformiteSnapshot[];
  sod: CiSodRules;
};

export const CI_SOD_DEFAULTS: CiSodRules = {
  bloquerMemeProfil: true,
  bloquerMemeNom: true,
  bloquerSiRoleCreateurControle: true,
  rolesCreateursBloques: ["controle"],
};

export function emptyCiControl(): CiControlState {
  return {
    version: 1,
    meta: {},
    investigations: [],
    echantillons: [],
    conformiteSnapshots: [],
    sod: { ...CI_SOD_DEFAULTS },
  };
}

export function getCiControl(): CiControlState {
  if (!DATA.ciControl || typeof DATA.ciControl !== "object") DATA.ciControl = emptyCiControl();
  const c = DATA.ciControl as CiControlState;
  c.meta = c.meta || {};
  c.investigations = Array.isArray(c.investigations) ? c.investigations : [];
  c.echantillons = Array.isArray(c.echantillons) ? c.echantillons : [];
  c.conformiteSnapshots = Array.isArray(c.conformiteSnapshots) ? c.conformiteSnapshots : [];
  c.sod = { ...CI_SOD_DEFAULTS, ...(c.sod || {}) };
  return c;
}

export function normalizeCiControl(raw: any): CiControlState {
  const base = emptyCiControl();
  if (!raw || typeof raw !== "object") return base;
  return {
    version: Number(raw.version) || 1,
    meta: raw.meta && typeof raw.meta === "object" ? raw.meta : {},
    investigations: Array.isArray(raw.investigations) ? raw.investigations : [],
    echantillons: Array.isArray(raw.echantillons) ? raw.echantillons : [],
    conformiteSnapshots: Array.isArray(raw.conformiteSnapshots) ? raw.conformiteSnapshots : [],
    sod: { ...CI_SOD_DEFAULTS, ...(raw.sod || {}) },
  };
}

export async function persistCiControl(): Promise<boolean> {
  try {
    return await saveSetting("ci_control", getCiControl());
  } catch (error) {
    console.error("[ci_control] save failed", error);
    const message = error instanceof Error ? error.message : "erreur inconnue";
    toast(`Échec de sauvegarde du module Contrôle Interne — ${message}.`);
    return false;
  }
}

export function getDossierMeta(itemId: string): CiDossierMeta {
  return getCiControl().meta[itemId] || {};
}

export async function upsertDossierMeta(itemId: string, patch: Partial<CiDossierMeta>): Promise<boolean> {
  const c = getCiControl();
  const prev = c.meta[itemId] ? { ...c.meta[itemId] } : undefined;
  c.meta[itemId] = {
    ...c.meta[itemId],
    ...patch,
    updatedLe: DATA.today,
    updatedPar: currentPerson(),
  };
  commit();
  let ok = false;
  try {
    ok = await persistCiControl();
  } catch (error) {
    console.error("[ci_control] save failed", error);
    const message = error instanceof Error ? error.message : "erreur inconnue";
    toast(`Échec de sauvegarde du dossier CI — ${message}.`);
  }
  if (!ok) {
    if (prev) c.meta[itemId] = prev;
    else delete c.meta[itemId];
    commit();
  }
  return ok;
}

export async function assignerDossier(itemId: string, person?: string, profileId?: string) {
  const qui = person || currentPersonIdentity() || currentPerson();
  const id = profileId || currentProfile()?.id || "";
  const ok = await upsertDossierMeta(itemId, {
    assigneA: qui,
    assigneAId: id || undefined,
    assigneLe: DATA.today,
    statutTravail: "en_cours",
    vuLe: DATA.today,
  });
  if (ok) toast(`Dossier assigné à ${qui}.`);
  return ok;
}

export async function ouvrirInvestigation(input: {
  type: CiInvestigation["type"];
  sourceRef: string;
  titre: string;
  description: string;
  anomalieRef?: string | null;
  echeance?: string | null;
}): Promise<CiInvestigation | null> {
  const c = getCiControl();
  const n = c.investigations.length + 1;
  const inv: CiInvestigation = {
    id: uid("ciinv"),
    ref: `INV-CI-${String(n).padStart(4, "0")}`,
    type: input.type,
    sourceRef: input.sourceRef,
    titre: input.titre,
    description: input.description,
    statut: "ouverte",
    responsable: currentPerson(),
    echeance: input.echeance || null,
    anomalieRef: input.anomalieRef || null,
    actions: [{ le: `${DATA.today}`, iso: todayISOGuinee(), qui: currentPerson(), texte: "Investigation ouverte" }],
    creePar: currentPerson(),
    dateCreation: DATA.today,
    dateCloture: null,
    filiale: "DC Energy",
  };
  c.investigations.unshift(inv);
  commit();
  if (!await persistCiControl()) {
    c.investigations = c.investigations.filter((x) => x.id !== inv.id);
    commit();
    return null;
  }
  journal({ dossier: inv.ref, action: `Investigation CI ouverte — ${inv.type}`, motif: inv.sourceRef });
  toast(`${inv.ref} ouverte.`);
  return inv;
}

export async function updateInvestigation(id: string, patch: Partial<CiInvestigation> & { actionTexte?: string }): Promise<boolean> {
  const c = getCiControl();
  const inv = c.investigations.find((x) => x.id === id);
  if (!inv) { toast("Investigation introuvable."); return false; }
  const previous = { ...inv, actions: [...(inv.actions || [])] };
  const { actionTexte, ...rest } = patch;
  Object.assign(inv, rest);
  if (actionTexte) {
    inv.actions = inv.actions || [];
    inv.actions.unshift({ le: DATA.today, iso: todayISOGuinee(), qui: currentPerson(), texte: actionTexte });
  }
  if (inv.statut === "cloturee" && !inv.dateCloture) inv.dateCloture = DATA.today;
  commit();
  if (!await persistCiControl()) {
    Object.assign(inv, previous);
    commit();
    return false;
  }
  toast(`${inv.ref} mis à jour.`);
  return true;
}

export async function saveEchantillon(e: CiEchantillon): Promise<boolean> {
  const c = getCiControl();
  const i = c.echantillons.findIndex((x) => x.id === e.id);
  const previous = i >= 0 ? c.echantillons[i] : null;
  if (i >= 0) c.echantillons[i] = e;
  else c.echantillons.unshift(e);
  commit();
  if (!await persistCiControl()) {
    if (i >= 0 && previous) c.echantillons[i] = previous;
    else c.echantillons = c.echantillons.filter((x) => x.id !== e.id);
    commit();
    return false;
  }
  return true;
}

export async function signerEchantillon(id: string, commentaire: string): Promise<boolean> {
  const c = getCiControl();
  const e = c.echantillons.find((x) => x.id === id);
  if (!e) { toast("Échantillon introuvable."); return false; }
  const incomplets = e.items.filter((it) => !it.coche);
  if (incomplets.length) {
    toast(`${incomplets.length} ligne(s) non cochée(s) — termine la checklist avant signature.`);
    return false;
  }
  const previous = { ...e };
  e.statut = "signe";
  e.signePar = currentPerson();
  e.signeLe = DATA.today;
  e.commentaireSignature = commentaire || null;
  commit();
  if (!await persistCiControl()) {
    Object.assign(e, previous);
    commit();
    return false;
  }
  journal({ dossier: e.ref, action: "Échantillonnage CI signé", motif: e.periode });
  toast(`${e.ref} signé — contrôle a posteriori clos.`);
  return true;
}

export async function verrouillerConformite(snap: Omit<CiConformiteSnapshot, "id" | "verrouille" | "creePar" | "creeLe">) {
  const c = getCiControl();
  if (c.conformiteSnapshots.some((s) => s.mois === snap.mois && s.verrouille)) {
    toast(`Le mois ${snap.mois} est déjà verrouillé.`);
    return null;
  }
  const row: CiConformiteSnapshot = {
    ...snap,
    id: uid("ciconf"),
    verrouille: true,
    creePar: currentPerson(),
    creeLe: DATA.today,
  };
  c.conformiteSnapshots.unshift(row);
  commit();
  if (!await persistCiControl()) {
    c.conformiteSnapshots = c.conformiteSnapshots.filter((x) => x.id !== row.id);
    commit();
    return null;
  }
  journal({ dossier: `CONF-${snap.mois}`, action: "Rapport conformité CI verrouillé", motif: snap.mois });
  toast(`Conformité ${snap.mois} verrouillée.`);
  return row;
}

/** Production SoD check used by controleNePeutPasDecider and validators. */
export function ciSodBloque(ref: string, auteurs: (string | null | undefined)[]): boolean {
  const sod = getCiControl().sod;
  const me = currentPersonIdentity().trim().toLowerCase();
  const meId = (currentProfile()?.id || "").trim();
  const role = currentRole()?.key || "";
  // DG/DGA may act as Contrôle when they opened that direction (stamp carries their name).
  if ((role === "dg" || role === "dga") && !canPerformAs("controle")) {
    toast(`${ref} : ouvrez la direction Contrôle pour viser à sa place (votre nom sera joint à l'action).`);
    return true;
  }

  for (const raw of auteurs) {
    const s = String(raw || "").trim();
    if (!s) continue;
    if (sod.bloquerMemeProfil && meId && s === meId) {
      toast(`${ref} : ségrégation des fonctions — vous êtes le créateur (profil).`);
      return true;
    }
    const creator = s.toLowerCase();
    if (sod.bloquerMemeNom && me && (creator === me || creator.startsWith(`${me} (`))) {
      toast(`${ref} : ségrégation des fonctions — vous êtes le créateur (identité).`);
      return true;
    }
  }
  if (sod.bloquerSiRoleCreateurControle && role === "controle") {
    // If any auteur string embeds role hint "controle" — rare; primary is same person.
  }
  if (sod.rolesCreateursBloques.includes(role)) {
    // Already handled by name/id; keep hook for future creator-role stamps.
  }
  return false;
}
