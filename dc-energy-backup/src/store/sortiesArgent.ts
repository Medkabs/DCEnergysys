/*
 * Sorties d'argent — règle unique : TOUTE sortie passe Comptable → Contrôle Interne → DG / DGA avant exécution.
 * Les chèques fournisseurs, ordres de virement, sorties de caisse et approvisionnements de caisse
 * suivent ce circuit via des visas partagés (parametres_groupe → « visas_sorties »).
 * (Autorisations de paiement et décaissements ont leur propre statut qui impose déjà le même ordre.)
 */
import { DATA, commit, saveSetting } from "@/store/data";
import { canPerformAs, currentActingAs, currentPerson, currentPersonIdentity, currentRole } from "@/store/session";
import { toast } from "@/lib/ui";
import { prevenirDG } from "@/lib/notifierDG";

export type Visa = { par: string; role: string; le: string };
export type SortieVisas = {
  controle?: Visa; dg?: Visa;
  refus?: Visa & { motif: string; etape: "controle" | "dg" };
};
export type SortieEtat = "attente_controle" | "attente_dg" | "validee" | "refusee";
export type SortieKind = "cheque_fournisseur" | "ordre_virement" | "sortie_caisse" | "appro_caisse";

export const KIND_LABEL: Record<SortieKind, string> = {
  cheque_fournisseur: "Chèque fournisseur", ordre_virement: "Ordre de virement",
  sortie_caisse: "Sortie de caisse", appro_caisse: "Approvisionnement de caisse",
};

export interface SortieItem {
  kind: SortieKind; ref: string; libelle: string; tiers: string; montant: number; creePar: string; date: string;
  etat: SortieEtat; visas: SortieVisas; raw: any;
}

function store(): Record<string, SortieVisas> {
  const d = DATA as any;
  d.visasSorties = d.visasSorties || {};
  return d.visasSorties;
}

export function visasDe(ref: string): SortieVisas { return store()[ref] || {}; }

export function etatSortie(ref: string): SortieEtat {
  const v = visasDe(ref);
  if (v.refus) return "refusee";
  if (!v.controle) return "attente_controle";
  if (!v.dg) return "attente_dg";
  return "validee";
}
export const sortieValidee = (ref: string) => etatSortie(ref) === "validee";

export const ETAT_LABEL: Record<SortieEtat, string> = {
  attente_controle: "En attente du Contrôle interne",
  attente_dg: "Contrôlée — en attente DG / DGA",
  validee: "Validée — exécutable",
  refusee: "Refusée",
};

async function persist(): Promise<boolean> {
  commit();
  const ok = await saveSetting("visas_sorties", store());
  if (!ok) toast("⚠ Échec d'enregistrement du visa — réessaie.");
  return ok;
}

function moi(): Visa {
  const r = currentRole();
  const acting = currentActingAs();
  return {
    par: currentPerson(),
    role: acting?.direction || r.key,
    le: new Date().toISOString(),
  };
}

/** Visa Contrôle : rôle Contrôle, ou DG/DGA agissant dans la direction Contrôle. */
export function peutVisaControle(): boolean {
  if (canPerformAs("controle")) return true;
  toast("Ouvrez la direction Contrôle pour viser (DG/DGA : votre nom sera joint à l'action).");
  return false;
}
export function peutVisaDG(): boolean {
  const k = currentRole()?.key;
  if (k === "dg" || k === "dga" || k === "administrateur") return true;
  toast("Validation réservée au DG / DGA.");
  return false;
}

export async function viserControle(ref: string, createur?: string): Promise<boolean> {
  if (!peutVisaControle()) return false;
  const me = currentPersonIdentity().trim().toLowerCase();
  const creator = (createur || "").trim().toLowerCase();
  if (creator && me && (creator === me || creator.startsWith(`${me} (`))) {
    toast(`${ref} : ségrégation des fonctions — vous en êtes le créateur.`);
    return false;
  }
  const prev = store()[ref];
  store()[ref] = { ...visasDe(ref), controle: moi(), refus: undefined };
  if (!(await persist())) {
    if (prev) store()[ref] = prev; else delete store()[ref];
    commit();
    return false;
  }
  const item = collectSorties().find((x) => x.ref === ref);
  prevenirDG(`Sortie d'argent ${ref}${item ? ` — ${item.tiers} (${item.montant} GNF)` : ""} contrôlée : validation DG/DGA requise.`);
  return true;
}
export async function viserDG(ref: string): Promise<boolean> {
  if (!peutVisaDG()) return false;
  if (!visasDe(ref).controle) { toast(`${ref} : le Contrôle interne n'a pas encore visé ce dossier.`); return false; }
  const prev = store()[ref];
  store()[ref] = { ...visasDe(ref), dg: moi(), refus: undefined };
  if (!(await persist())) {
    if (prev) store()[ref] = prev; else delete store()[ref];
    commit();
    return false;
  }
  return true;
}
export async function refuserSortie(ref: string, etape: "controle" | "dg", motif: string): Promise<boolean> {
  if (!motif.trim()) { toast("Un refus exige un motif."); return false; }
  if (etape === "controle" ? !peutVisaControle() : !peutVisaDG()) return false;
  const prev = store()[ref];
  store()[ref] = { ...visasDe(ref), refus: { ...moi(), motif: motif.trim(), etape } };
  if (!(await persist())) {
    if (prev) store()[ref] = prev; else delete store()[ref];
    commit();
    return false;
  }
  return true;
}
/** Le Comptable corrige puis resoumet : on repart du Contrôle interne. */
export function resoumettreSortie(ref: string) {
  delete store()[ref];
  persist();
  toast(`${ref} resoumis au Contrôle interne.`);
}

/** Toutes les sorties d'argent « manuelles » encore à exécuter ou en cours de validation. */
export function collectSorties(): SortieItem[] {
  const out: SortieItem[] = [];
  const add = (kind: SortieKind, r: any, libelle: string, tiers: string, montant: number, creePar: string, date: string) => {
    out.push({ kind, ref: r.ref, libelle, tiers, montant: Number(montant) || 0, creePar: creePar || "", date: date || "", etat: etatSortie(r.ref), visas: visasDe(r.ref), raw: r });
  };
  for (const c of (DATA as any).chequesFournisseurs || []) {
    if (c.statut === "en_cours") add("cheque_fournisseur", c, `Chèque n° ${c.numeroCheque}`, c.fournisseur, c.montant, c.creePar, c.dateReception);
  }
  for (const c of (DATA as any).ordresVirement || []) {
    if (c.statut === "en_cours") add("ordre_virement", c, `Ordre n° ${c.numeroOrdre}`, c.fournisseur, c.montant, c.creePar, c.dateReception);
  }
  for (const s of (DATA as any).caisse?.sorties || []) {
    if (s.statut === "demandee") add("sortie_caisse", s, s.libelle, s.beneficiaire || "—", s.montant, s.par, s.date);
  }
  for (const a of (DATA as any).caisse?.appros || []) {
    if (a.statut === "attente_direction") add("appro_caisse", a, `Appro — ${a.prevu || ""}`, "Caisse", a.montant, a.par, a.date);
  }
  return out;
}

export function sortiesPourControle() { return collectSorties().filter((s) => s.etat === "attente_controle"); }
export function sortiesPourDG() { return collectSorties().filter((s) => s.etat === "attente_dg"); }
