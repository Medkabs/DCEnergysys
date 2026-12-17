/*
 * Reference date of the dashboards ("Tableau de bord" date button).
 * null means today. Rows created after the chosen date are left out of the
 * dashboard figures; the six-month charts end on the chosen month.
 */
import { useSyncExternalStore } from "react";
import { maintenantGuinee, parseFrenchDateObj } from "@/lib/format";
import { DATA, useData } from "./data";

let choisie: Date | null = null;
let toutes = false;
const listeners = new Set<() => void>();
function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

export function setDatePeriode(d: Date | null) {
  choisie = d && !isNaN(d.getTime()) ? new Date(d.getFullYear(), d.getMonth(), d.getDate()) : null;
  const today = maintenantGuinee();
  if (choisie && choisie.toDateString() === today.toDateString()) choisie = null;
  toutes = false;
  listeners.forEach((l) => l());
}

/** Every record, with charts spanning the whole history instead of six months. */
export function setToutesDates() {
  choisie = null;
  toutes = true;
  listeners.forEach((l) => l());
}

/** The chosen date, or null for today. */
export function usePeriode(): Date | null {
  return useSyncExternalStore(subscribe, () => choisie);
}

export function useToutesDates(): boolean {
  return useSyncExternalStore(subscribe, () => toutes);
}

export function toutesDates(): boolean {
  return toutes;
}

export function datePeriode(): Date {
  return choisie ? new Date(choisie) : maintenantGuinee();
}

export function libelleDate(d: Date): string {
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    .replace(/^\w/, (c) => c.toUpperCase());
}

const CHAMPS_DATE = ["dateCreation", "date", "dateDebut", "dateFacturation", "dateEmission", "dateDetection", "createdAt", "created_at"];

/** Creation date of a row, from the French ("5 décembre 2026") or ISO text the tables store. */
export function dateLigne(row: any): Date | null {
  if (!row || typeof row !== "object") return null;
  for (const champ of CHAMPS_DATE) {
    const v = row[champ];
    if (!v) continue;
    if (v instanceof Date && !isNaN(v.getTime())) return v;
    const fr = parseFrenchDateObj(v);
    if (fr) return fr;
    const iso = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  }
  return null;
}

/** Rows dated on or before the chosen date; undated rows are kept. */
export function avantPeriode<T = any>(rows: T[]): T[] {
  if (!choisie) return rows;
  const fin = new Date(choisie.getFullYear(), choisie.getMonth(), choisie.getDate() + 1).getTime();
  return (rows || []).filter((row) => {
    const d = dateLigne(row);
    return !d || d.getTime() < fin;
  });
}

/* ---------------------------------------------------------------------- */
/* Partner ("Tous les partenaires" button)                                  */
/* ---------------------------------------------------------------------- */
export type TypePartenaire = "client" | "fournisseur" | "transporteur";
export type Partenaire = { type: TypePartenaire; nom: string };

let partenaire: Partenaire | null = null;

export function setPartenaire(p: Partenaire | null) {
  partenaire = p && p.nom ? { type: p.type, nom: p.nom } : null;
  listeners.forEach((l) => l());
}

/** The chosen partner, or null for every partner. */
export function usePartenaire(): Partenaire | null {
  return useSyncExternalStore(subscribe, () => partenaire);
}

const nomPropre = (v: any) => (typeof v === "string" ? v.trim() : "");
const cleNom = (v: string) => v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

/** Partner names carried by a row, by type. */
function partenairesLigne(row: any): Record<TypePartenaire, string[]> {
  const out: Record<TypePartenaire, string[]> = { client: [], fournisseur: [], transporteur: [] };
  if (!row || typeof row !== "object") return out;
  if (nomPropre(row.client)) out.client.push(row.client);
  if (nomPropre(row.fournisseur)) out.fournisseur.push(row.fournisseur);
  if (row.offreRetenue && nomPropre(row.offreRetenue.fournisseur)) out.fournisseur.push(row.offreRetenue.fournisseur);
  if (nomPropre(row.transporteur)) out.transporteur.push(row.transporteur);
  if (Array.isArray(row.transporteursNoms)) row.transporteursNoms.forEach((n: any) => { if (nomPropre(n)) out.transporteur.push(n); });
  return out;
}

/**
 * Rows of the chosen partner. Rows tied to another partner (an order of another
 * client, a supplier payment while a client is chosen) are left out; rows tied to
 * no partner at all (staff, stock, journals) are kept.
 */
export function duPartenaire<T = any>(rows: T[]): T[] {
  if (!partenaire) return rows;
  const voulu = cleNom(partenaire.nom);
  const type = partenaire.type;
  return (rows || []).filter((row) => {
    const p = partenairesLigne(row);
    const lie = p.client.length + p.fournisseur.length + p.transporteur.length > 0;
    if (!lie) return true;
    return p[type].some((n) => cleNom(n) === voulu);
  });
}

/** Names that stand in for a partner not entered yet ("Fournisseur à compléter", "—"). */
const PROVISOIRE = /(a completer|a definir|a renseigner|non renseigne|inconnu|^n\/?a$|^[-—–.\s]*$)/;

/**
 * Tables read by the dashboard on screen. The partner list only offers names
 * from these, so each role sees the partners of its own records.
 */
const clesLues = new Set<string>();
const enregistrer = (vue: any) => new Proxy(vue, {
  get(cible, cle) {
    if (typeof cle === "string") clesLues.add(cle);
    return cible[cle];
  },
});
let vueDATA: any = null;
/* Dashboards rendered in the same pass (two on the administrator's page) add to one list. */
let passeEnCours = false;

/** Partner names found in the dashboard's records, grouped by type and sorted. */
export function listePartenaires(): Record<TypePartenaire, string[]> {
  const sets: Record<TypePartenaire, Map<string, string>> = { client: new Map(), fournisseur: new Map(), transporteur: new Map() };
  const ajouter = (type: TypePartenaire, nom: any) => {
    const n = nomPropre(nom);
    if (n && !PROVISOIRE.test(cleNom(n)) && !sets[type].has(cleNom(n))) sets[type].set(cleNom(n), n);
  };
  const vues = (cle: string) => clesLues.has(cle);
  if (vues("clients")) Object.keys(DATA.clients || {}).forEach((n) => ajouter("client", n));
  if (vues("fournisseurs")) (DATA.fournisseurs || []).forEach((f: any) => ajouter("fournisseur", f.nom));
  if (vues("fournisseursAutres")) (DATA.fournisseursAutres || []).forEach((f: any) => ajouter("fournisseur", f.nom));
  if (vues("fournisseursTransport")) (DATA.fournisseursTransport || []).forEach((f: any) => ajouter("transporteur", [f.prenom, f.nom].filter(Boolean).join(" ") || f.nom));
  for (const cle of clesLues) {
    const v = DATA[cle];
    if (!Array.isArray(v)) continue;
    v.forEach((row) => {
      const p = partenairesLigne(row);
      (Object.keys(p) as TypePartenaire[]).forEach((type) => p[type].forEach((n) => ajouter(type, n)));
    });
  }
  const tri = (m: Map<string, string>) => Array.from(m.values()).sort((a, b) => a.localeCompare(b, "fr"));
  return { client: tri(sets.client), fournisseur: tri(sets.fournisseur), transporteur: tri(sets.transporteur) };
}

/** DATA as it stood on the chosen date, for the chosen partner, for the dashboards. */
export function useDonneesAu(): any {
  useData();
  const ref = usePeriode();
  const p = usePartenaire();
  const tout = useToutesDates();
  if (!passeEnCours) {
    clesLues.clear();
    passeEnCours = true;
    queueMicrotask(() => { passeEnCours = false; });
  }
  if (!ref && !p) {
    if (tout) return enregistrer({ ...DATA });
    return (vueDATA ||= enregistrer(DATA));
  }
  const vue: any = { ...DATA, today: ref ? libelleDate(ref) : DATA.today };
  for (const cle of Object.keys(DATA)) {
    const v = DATA[cle];
    if (Array.isArray(v) && v.some((x) => x && typeof x === "object")) vue[cle] = duPartenaire(avantPeriode(v));
  }
  if (p?.type === "client" && DATA.clients) {
    const voulu = cleNom(p.nom);
    vue.clients = Object.fromEntries(Object.entries(DATA.clients).filter(([nom]) => cleNom(nom) === voulu));
  }
  return enregistrer(vue);
}
