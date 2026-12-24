/* Lookups, labels and computed statuses of the Direction des Projets & Marchés. */
import { getAppConfig } from "@/store/appConfig";
import { DATA } from "@/store/data";
import { parseFrenchDateObj, parseFrenchDateSort, todayISOGuinee, uid } from "@/lib/format";

/* ---- Marchés ---- */
export const MARCHE_TYPE_LABELS: Record<string, string> = { appel_offre: "Appel d'offre", cotation: "Cotation", exceptionnel: "Activité exceptionnelle" };
export const MARCHE_STATUT_LABELS: Record<string, { l: string; bg: string; c: string }> = {
  negociation: { l: "En négociation", bg: "var(--gold2-bg)", c: "var(--status-yellow)" },
  evaluation: { l: "En évaluation", bg: "var(--gold2-bg)", c: "var(--status-yellow)" },
  attribue: { l: "Attribué", bg: "var(--green-bg)", c: "var(--green-dark)" },
  en_cours: { l: "En cours d'exécution", bg: "var(--gold2-bg)", c: "var(--status-yellow)" },
  execute_attente_paiement: { l: "Exécuté — attente paiement", bg: "var(--gold2-bg)", c: "var(--status-yellow)" },
  paye_integralement: { l: "Payé intégralement", bg: "var(--green-bg)", c: "var(--green-dark)" },
  bloque: { l: "Bloqué", bg: "var(--red-bg)", c: "var(--red-dark)" },
  perdu: { l: "Perdu", bg: "var(--red-bg)", c: "var(--red-dark)" },
};
export function marcheStatutBadge(m: any) {
  const x = MARCHE_STATUT_LABELS[m.statut] || MARCHE_STATUT_LABELS.negociation;
  return <span className="tag" style={{ background: x.bg, color: x.c }}>{x.l}</span>;
}
export function marcheTypeTag(type: string) {
  const colors: Record<string, string> = { appel_offre: "var(--blue-dark)", cotation: "var(--gold2-dark)", exceptionnel: "var(--red-dark)" };
  const bgs: Record<string, string> = { appel_offre: "var(--blue-bg)", cotation: "var(--gold2-bg)", exceptionnel: "var(--red-bg)" };
  return <span className="tag" style={{ background: bgs[type], color: colors[type] }}>{MARCHE_TYPE_LABELS[type]}</span>;
}
export function findMarche(idOrRef: any): any {
  return (DATA.marches || []).find((m: any) => (m.id && m.id === idOrRef) || m.ref === idOrRef);
}
export function marchesPourActivite(filiale: string): any[] {
  return (DATA.marches || []).filter((m: any) => m.financePar === filiale || m.attributaire === filiale);
}

/* ---- Projets d'extension ---- */
export const PROJET_STATUT_LABELS: Record<string, { l: string; bg: string; c: string }> = {
  prospect: { l: "Prospect", bg: "var(--gold2-bg)", c: "var(--status-yellow)" },
  planification: { l: "Prospect / planification", bg: "var(--gold2-bg)", c: "var(--status-yellow)" },
  en_cours: { l: "En cours", bg: "var(--gold2-bg)", c: "var(--status-yellow)" },
  suspendu: { l: "Suspendu", bg: "var(--red-bg)", c: "var(--red-dark)" },
  termine: { l: "Terminé", bg: "var(--green-bg)", c: "var(--green-dark)" },
};
export function projetStatutBadge(p: any) {
  const x = PROJET_STATUT_LABELS[p.statut] || PROJET_STATUT_LABELS.planification;
  return <span className="tag" style={{ background: x.bg, color: x.c }}>{x.l}</span>;
}
export const PHASE_STATUT_LABELS: Record<string, string> = { a_venir: "À venir", en_cours: "En cours", termine: "Terminée" };

/** Modèle standard de gestion de projet (phases + étapes cochables). */
export const PROJET_PHASES_TEMPLATE: { nom: string; etapes: string[] }[] = [
  { nom: "Études & conception", etapes: ["Cahier des charges", "Plans validés", "Budget figé"] },
  { nom: "Autorisations & marchés", etapes: ["Autorisations obtenues", "Consultation lancée", "Marché attribué"] },
  { nom: "Exécution des travaux", etapes: ["Mobilisation chantier", "Travaux principaux", "Contrôles qualité"] },
  { nom: "Réception & clôture", etapes: ["Réception provisoire", "Levée des réserves", "Réception définitive", "Clôture budgétaire"] },
];

export function buildPhasesFromTemplate(template = PROJET_PHASES_TEMPLATE): any[] {
  return template.map((ph) => ({
    id: uid("phase"),
    nom: ph.nom,
    dateDebut: null,
    dateFin: null,
    statut: "a_venir",
    avancementPct: 0,
    etapes: ph.etapes.map((nom) => ({ id: uid("etp"), nom, fait: false, faitPar: null, faitLe: null })),
  }));
}

export function findProjetExtension(idOrRef: any): any {
  return (DATA.projetsExtension || []).find((p: any) => (p.id && p.id === idOrRef) || p.ref === idOrRef);
}

export function avancementPhase(ph: any): number {
  const etapes = ph?.etapes || [];
  if (etapes.length) {
    const faits = etapes.filter((e: any) => e.fait).length;
    return Math.round((faits / etapes.length) * 100);
  }
  return Math.max(0, Math.min(100, Number(ph?.avancementPct) || 0));
}

export function syncPhaseFromEtapes(ph: any) {
  const pct = avancementPhase(ph);
  ph.avancementPct = pct;
  ph.statut = pct === 0 ? "a_venir" : pct === 100 ? "termine" : "en_cours";
  return pct;
}

export function avancementProjet(p: any): number {
  const phases = p.phases || [];
  if (!phases.length) return 0;
  const total = phases.reduce((s: number, ph: any) => s + avancementPhase(ph), 0);
  return Math.round(total / phases.length);
}

/** Parse ISO / FR / jj/mm/aaaa into a Date at local midnight. */
export function parseProjetDate(str: any): Date | null {
  if (!str) return null;
  const s = String(str).trim();
  if (!s) return null;
  const fr = parseFrenchDateObj(s);
  if (fr) return fr;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const slash = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/);
  if (slash) {
    const d = new Date(Number(slash[3]), Number(slash[2]) - 1, Number(slash[1]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const t = Date.parse(s);
  if (!Number.isNaN(t)) {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  return null;
}

/** Days until date (negative = overdue). Null if unparseable. */
export function joursAvantDate(str: any): number | null {
  const d = parseProjetDate(str);
  if (!d) return null;
  const today = new Date();
  const a = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const b = d.getTime();
  return Math.round((b - a) / 86400000);
}

export function projetEnRetard(p: any): boolean {
  if (!p?.dateFinPrevue || p.statut === "termine") return false;
  const left = joursAvantDate(p.dateFinPrevue);
  return left != null && left < 0;
}

/** Prospect = planification / non démarré (pipeline avant exécution). */
export function projetEstProspect(p: any): boolean {
  const st = String(p?.statut || "");
  if (st === "planification" || st === "prospect") return true;
  if (st === "termine" || st === "suspendu" || st === "en_cours") return false;
  return avancementProjet(p) === 0;
}

export type TimelineJalon = {
  kind: "debut" | "phase" | "fin" | "ao";
  label: string;
  date: string;
  left: number | null;
  projetRef?: string;
  projetNom?: string;
  late?: boolean;
  urgent?: boolean;
};

/** Flatten project + phase dates into a sorted deadline/timeline list. */
export function jalonsProjet(p: any, urgentJours = 14): TimelineJalon[] {
  const items: TimelineJalon[] = [];
  if (p.dateDebut) {
    items.push({
      kind: "debut", label: "Démarrage", date: p.dateDebut,
      left: joursAvantDate(p.dateDebut), projetRef: p.ref, projetNom: p.nom,
    });
  }
  for (const ph of p.phases || []) {
    if (ph.dateFin) {
      const left = joursAvantDate(ph.dateFin);
      items.push({
        kind: "phase", label: ph.nom, date: ph.dateFin, left,
        projetRef: p.ref, projetNom: p.nom,
        late: left != null && left < 0 && ph.statut !== "termine",
        urgent: left != null && left >= 0 && left <= urgentJours && ph.statut !== "termine",
      });
    }
  }
  if (p.dateFinPrevue) {
    const left = joursAvantDate(p.dateFinPrevue);
    items.push({
      kind: "fin", label: "Échéance projet", date: p.dateFinPrevue, left,
      projetRef: p.ref, projetNom: p.nom,
      late: left != null && left < 0 && p.statut !== "termine",
      urgent: left != null && left >= 0 && left <= urgentJours && p.statut !== "termine",
    });
  }
  return items;
}
/**
 * Everything attached to a project/marché reference: purchase requests and disbursements whose
 * "Projet lié" points to it — the costs actually committed, not only the forecast budget.
 */
export function coutsEngagesProjet(ref: string) {
  const achats = (DATA.demandes || []).filter((d: any) => d.projetRef === ref);
  const decaissements = (DATA.decaissements || []).filter((d: any) => d.projetRef === ref);
  const montantAchat = (d: any) => (d.offreRetenue ? d.offreRetenue.montant : d.montant || 0);
  const totalAchats = achats.reduce((s: number, d: any) => s + (montantAchat(d) || 0), 0);
  const totalDecaissements = decaissements.reduce((s: number, d: any) => s + (d.montant || 0), 0);
  return { achats, decaissements, totalAchats, totalDecaissements, total: totalAchats + totalDecaissements };
}

/* ---- Procédures d'appel d'offre ---- */
export const AO_ETAPES_STANDARD = [
  "Achat du dossier d'appel d'offre (DAO)",
  "Constitution & dépôt de l'offre",
  "Évaluation / Attribution",
  "Signature du contrat",
  "Exécution / Livraison",
  "Facturation",
  "Paiement de la facture reçu",
];
export function findProcedureAO(idOrRef: any): any {
  return (DATA.proceduresAO || []).find((p: any) => (p.id && p.id === idOrRef) || p.ref === idOrRef);
}
export function procedureAOAvancement(p: any): number {
  const etapes = p.etapes || [];
  if (!etapes.length) return 0;
  const termine = etapes.filter((e: any) => e.statut === "termine").length;
  return Math.round((termine / etapes.length) * 100);
}
export function procedureAOStatutGlobal(p: any): { l: string; bg: string; c: string } {
  const avg = procedureAOAvancement(p);
  if (avg === 100) return { l: "Terminée", bg: "var(--green-bg)", c: "var(--green-dark)" };
  if ((p.etapes || []).some((e: any) => e.resultat === "perdu")) return { l: "Perdue", bg: "var(--red-bg)", c: "var(--red-dark)" };
  if (avg === 0) return { l: "À démarrer", bg: "var(--gold2-bg)", c: "var(--status-yellow)" };
  return { l: "En cours", bg: "var(--gold2-bg)", c: "var(--status-yellow)" };
}

/* ---- Documents administratifs ---- */
export const DOCUMENT_TYPES_ADMIN = [
  "RCCM", "Quitus Fiscal", "Quitus Social", "Attestation de non-faillite", "Attestation inspection du travail",
  "Attestation de capacité financière", "Bilan financier", "Renseignements sur le candidat", "Catalogue",
  "Attestation de distributeur agréé", "Autre",
];
/** Sortable AAAAMMJJ key from "24 novembre 2026", "2026-11-24" or "24/11/2026" (0 when unparseable). */
export function parseDocAdminDateKey(str: any): number {
  const s = String(str || "").trim();
  if (!s) return 0;
  const fr = parseFrenchDateSort(s);
  if (fr) return fr;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return parseInt(m[1], 10) * 10000 + parseInt(m[2], 10) * 100 + parseInt(m[3], 10);
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) return parseInt(m[3], 10) * 10000 + parseInt(m[2], 10) * 100 + parseInt(m[1], 10);
  return 0;
}
/** Recomputed at every display from the real current date. */
export function docAdminStatut(d: any): { l: string; bg: string; c: string } {
  if (!d.dateExpiration) return { l: "Permanent", bg: "var(--gray-100)", c: "var(--text-2)" };
  const expKey = parseDocAdminDateKey(d.dateExpiration);
  const todayKey = Number(String(todayISOGuinee()).replace(/-/g, ""));
  if (!expKey) return { l: "Valide", bg: "var(--green-bg)", c: "var(--green-dark)" };
  if (expKey < todayKey) return { l: "Expiré", bg: "var(--red-bg)", c: "var(--red-dark)" };
  const y1 = Math.floor(todayKey / 10000), m1 = Math.floor((todayKey % 10000) / 100), j1 = todayKey % 100;
  const y2 = Math.floor(expKey / 10000), m2 = Math.floor((expKey % 10000) / 100), j2 = expKey % 100;
  const joursRestants = Math.round((new Date(y2, m2 - 1, j2).getTime() - new Date(y1, m1 - 1, j1).getTime()) / 86400000);
  const alerteJ = Math.max(1, Number(getAppConfig().pmDocExpireAlerteJours) || 30);
  if (joursRestants <= alerteJ) return { l: `Expire dans ${joursRestants}j`, bg: "var(--gold2-bg)", c: "var(--status-yellow)" };
  return { l: "Valide", bg: "var(--green-bg)", c: "var(--green-dark)" };
}
export function findDocAdmin(idOrType: any): any {
  return (DATA.documentsAdministratifs || []).find((d: any) => d.id === idOrType);
}
export function docsAdminParType(type: string | null): any[] {
  return (DATA.documentsAdministratifs || [])
    .filter((d: any) => d.type === type)
    .sort((a: any, b: any) => new Date(b.dateAjout).getTime() - new Date(a.dateAjout).getTime());
}
export function docAdminLePlusRecent(type: string | null): any {
  const list = docsAdminParType(type);
  return list.length ? list[0] : null;
}

/* ---- Contrats & rentabilité ---- */
export function findContrat(idOrRef: any): any {
  return (DATA.contrats || []).find((c: any) => (c.id && c.id === idOrRef) || c.ref === idOrRef);
}
export function margeContrat(c: any) {
  const lignes = c.lignesRentabilite || [];
  const produits = lignes.filter((l: any) => l.type === "produit").reduce((s: number, l: any) => s + (l.montant || 0), 0);
  const charges = lignes.filter((l: any) => l.type === "charge").reduce((s: number, l: any) => s + (l.montant || 0), 0);
  return { produits, charges, marge: produits - charges };
}

/* ---- Dossiers d'appel d'offre ---- */
export const SOMMAIRE_TEMPLATE_DEFAULT: Record<string, string[]> = {
  "Offre Financière": ["Lettre de soumission", "Bordereau de Prix", "Caution de Soumission", "Attestation de Capacité Financière",
    "Capacité de Financement", "Chiffres d'Affaires Moyens des Activités", "Situation Financière", "Bilans Financiers des 3 dernières Années"],
  "Documents Administratifs": ["Renseignements sur le candidat", "RCCM", "Quitus Fiscal", "Quitus Social", "Attestation de non-faillite", "Attestation inspection du travail"],
  "Offre Technique": ["Lettre d'habilitation et Signature", "Engagement Social et Environnemental", "Déclaration de lutte contre la corruption",
    "Expériences dans l'exécution des Marchés Similaires", "Attestations de Bonne fin d'exécution", "Autorisation du fabricant ou de revendeur",
    "Services après ventes", "Catalogue et Spécifications techniques"],
};
export function findDossierAO(idOrRef: any): any {
  return (DATA.dossiersAO || []).find((d: any) => (d.id && d.id === idOrRef) || d.ref === idOrRef);
}
export function dossierAOAvancement(dos: any): number {
  const sections = dos.sections || [];
  const total = sections.reduce((s: number, sec: any) => s + sec.pieces.length, 0);
  const remplies = sections.reduce((s: number, sec: any) => s + sec.pieces.filter((p: any) => p.fichier).length, 0);
  return total === 0 ? 0 : Math.round((remplies / total) * 100);
}
export function matchDocAdminType(pieceNom: string): string | null {
  const n = pieceNom.toLowerCase();
  if (n.includes("rccm")) return "RCCM";
  if (n.includes("quitus fiscal")) return "Quitus Fiscal";
  if (n.includes("quitus social")) return "Quitus Social";
  if (n.includes("non-faillite") || n.includes("non faillite")) return "Attestation de non-faillite";
  if (n.includes("inspection") || n.includes("travail")) return "Attestation inspection du travail";
  if (n.includes("capacité financière")) return "Attestation de capacité financière";
  if (n.includes("bilan")) return "Bilan financier";
  if (n.includes("renseignement")) return "Renseignements sur le candidat";
  if (n.includes("catalogue")) return "Catalogue";
  if (n.includes("distributeur") || n.includes("fabricant") || n.includes("revendeur")) return "Attestation de distributeur agréé";
  return null;
}
