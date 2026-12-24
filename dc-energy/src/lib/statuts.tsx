/* Shared business vocabulary: categories, status labels, tags. Ported from the original tool. */
import type { CSSProperties, ReactNode } from "react";
import { DATA } from "@/store/data";
import { todayISOGuinee } from "./format";

export const CATEGORIES: Record<string, { label: string; cls: string }> = {
  immobilisations: { label: "Immobilisations", cls: "immobilisations" },
  consommations: { label: "Consommations", cls: "consommations" },
  fournitures: { label: "Fournitures", cls: "fournitures" },
  marchandises: { label: "Marchandises", cls: "marchandises" },
  transport: { label: "Transport", cls: "transport" },
  maintenance_citernes: { label: "Maintenance camions citernes", cls: "maintenance" },
  maintenance_suv: { label: "Maintenance SUV", cls: "maintenance" },
  divers: { label: "Divers (petits achats)", cls: "neutral" },
};
export const CAT_COLOR: Record<string, string> = {
  immobilisations: "var(--blue)", consommations: "var(--gold2)", fournitures: "var(--purple)", marchandises: "var(--green)",
  transport: "var(--gold)", maintenance_citernes: "var(--red)", maintenance_suv: "var(--red)", divers: "var(--text-3)",
};
export function repartitionCategorie(list: any[]): { label: string; pct: number; color: string }[] {
  const totals: Record<string, number> = { immobilisations: 0, consommations: 0, fournitures: 0, marchandises: 0, transport: 0 };
  (list || []).forEach((r) => { totals[r.categorie] = (totals[r.categorie] || 0) + (Number(r.montant) || 0); });
  const total = Object.values(totals).reduce((a, b) => a + b, 0) || 1;
  return Object.keys(totals).filter((k) => CATEGORIES[k]).map((k) => ({ label: CATEGORIES[k].label, pct: Math.round((totals[k] / total) * 100), color: CAT_COLOR[k] }));
}
/** Single-subsidiary system: everything belongs to DC Energy. */
export function repartitionFiliale(): { label: string; pct: number; color: string }[] {
  return [{ label: "DC Energy", pct: 100, color: "var(--blue)" }];
}
/** Expense categories only visible in the "Expression de besoin" form of the given direction. */
export const CATEGORIES_RESERVEES_ROLE: Record<string, string> = { maintenance_citernes: "operations", maintenance_suv: "operations" };

export function CatTag({ cat }: { cat: string }) {
  const c = CATEGORIES[cat];
  if (!c) return <span className="tag tag-neutral">{cat || "—"}</span>;
  return <span className={`tag tag-${c.cls}`}>{c.label}</span>;
}

/** Inline-styled tag (original: `<span class="tag" style="background:…;color:…">`). */
export function Tag({ children, bg, color, className, style, title }: { children: ReactNode; bg?: string; color?: string; className?: string; style?: CSSProperties; title?: string }) {
  return <span className={`tag ${className || ""}`} title={title} style={{ ...(bg ? { background: bg } : {}), ...(color ? { color } : {}), ...style }}>{children}</span>;
}
export const TONES = {
  green: { bg: "var(--green-bg)", color: "var(--green-dark)" },
  red: { bg: "var(--red-bg)", color: "var(--red-dark)" },
  blue: { bg: "var(--blue-bg)", color: "var(--blue-dark)" },
  gold: { bg: "var(--gold2-bg)", color: "var(--gold2-dark)" },
  warning: { bg: "var(--gold2-bg)", color: "var(--status-yellow)" },
  purple: { bg: "var(--purple-bg)", color: "var(--purple-dark)" },
  gray: { bg: "var(--gray-100)", color: "var(--gray-600)" },
};

/** "En attente depuis N jours" line, red when overdue (original: lateHtml). */
export function Late({ jours, seuil }: { jours: number; seuil: number }) {
  if (jours == null) return null;
  if (jours >= seuil) return <div className="lateflag">En attente depuis {jours} jour{jours > 1 ? "s" : ""}</div>;
  return <div className="rowsub">En attente depuis {jours} jour{jours > 1 ? "s" : ""}</div>;
}

export function statutLabel(s: string): string {
  const m: Record<string, string> = {
    attente_achats: "En attente Achats", attente_dg: "En attente DG", consultation_fournisseurs: "Consultation fournisseurs",
    attente_validation_fournisseur: "En attente Contrôle Interne (fournisseur > 10M)", attente_validation_dg_fournisseur: "En attente Direction (fournisseur > 10M)",
    bc_emis: "BC émis", cloture_achat: "Clôturé — AP créée",
    attente_comptable_pm: "Transmis directement à la Comptabilité", transmis_paiement: "Transmis en paiement — AP créée",
    attente_comptable: "En attente Comptable", attente_controle: "En attente Contrôle Interne", attente_controle_interne: "En attente Contrôle Interne",
    attente_decaissement: "En attente de décaissement", decaisse: "Décaissé", autorisee: "Autorisée, prête à payer", payee: "Payée",
    attente_achats_justificatif: "Facture manquante — chez les Achats",
  };
  return m[s] || s;
}
export function statutTagClass(s: string): string {
  const statut = String(s ?? "").trim().toLowerCase();
  if ([
    "rejetee", "rejete", "rejetee_client", "refuse", "refusee", "refusee_seuil", "refusee_bc", "refusee_dg",
    "annule", "annulee", "bloquee", "suspendu", "inactif", "desactive", "expire", "echoue", "failed", "rejected",
    "incomplet", "incomplete", "a_completer", "non_complet", "non_complete", "not_completed", "non_conforme",
    "manquant", "retard", "en_retard", "late", "litige", "attente_achats_justificatif", "facture_manquante",
    "non_facture", "non_facturee", "sans_justificatif",
  ].includes(statut)) return "tag-danger";
  if ([
    "decaisse", "payee", "livree", "liquidee", "actif", "active", "valide", "validee", "approuve", "approuvee",
    "cloture_achat", "exempt_admin", "complete", "completed", "approved", "accepted", "livre", "encaissee",
    "signe", "validee_sonap",
  ].includes(statut)) return "tag-complete";
  if (statut.startsWith("attente") || statut.startsWith("waiting") || statut.startsWith("pending") || [
    "attente", "en_attente", "pending", "en_cours", "en_cours_de_traitement", "en_route", "chargee", "en_livraison",
    "consultation_fournisseurs", "envoyee_sonap", "transmis_paiement", "autorisee", "a_declarer", "a_payer",
    "a_facturer", "in_progress",
  ].includes(statut)) return "tag-warning";
  return "tag-neutral";
}
export function paiementLiePourDemande(d: any) {
  return (DATA.paiements || []).find((p: any) => p.dossierRef === d.ref);
}
export function demandeStatutDetaille(d: any): string {
  if (d.statut === "cloture_achat" || d.statut === "transmis_paiement" || d.statut === "attente_comptable_pm") {
    const p = paiementLiePourDemande(d);
    if (p) return `${statutLabel(d.statut)} → ${statutLabel(p.statut)}`;
  }
  return statutLabel(d.statut);
}
export function demandeStatutDetailleClass(d: any): string {
  if (d.statut === "cloture_achat" || d.statut === "transmis_paiement" || d.statut === "attente_comptable_pm") {
    const p = paiementLiePourDemande(d);
    if (p) return statutTagClass(p.statut);
  }
  return statutTagClass(d.statut);
}
export function statutDecaissementLabel(s: string): string {
  const m: Record<string, string> = {
    attente_comptable: "En attente Comptabilité", attente_controle: "En attente Contrôle Interne", attente_dg: "En attente DG/DGA",
    attente_decaissement: "En attente décaissement (Comptabilité)", decaisse: "Décaissé", attente_achats_justificatif: "Facture manquante — chez les Achats",
  };
  return m[s] || s;
}
export function statutCommandeLabel(s: string): string {
  const m: Record<string, string> = {
    attente_commercial: "En attente Commercial", attente_comptable_seuil: "En attente Comptable (seuil)",
    attente_controle_seuil: "Dépassement de seuil — justification Comptabilité", attente_stock: "En attente confirmation stock",
    attente_operations: "En attente de prise en charge par les Opérations",
    attente_controle_interne_vente: "En attente Contrôle Interne",
    attente_dg_final: "En attente DG/DGA (validation finale)", en_cours: "En cours de traitement", livree: "Livrée / réalisée",
    rejetee_client: "Rejetée — retour client", refusee_seuil: "Refusée — seuil dépassé", refusee_bc: "Refusée — bon de commande non conforme",
    refusee_dg: "Refusée — Direction Générale",
    rupture_stock: "Rupture de stock — action requise",
  };
  return m[s] || s;
}
export function TypeTag({ type }: { type: string }) {
  return type === "produit"
    ? <span className="tag" style={TONES.blue}>Produit</span>
    : <span className="tag" style={TONES.purple}>Service</span>;
}
export function stageLabel(s: string): string {
  return ({ prospection: "Prospection", devis_envoye: "Devis envoyé", negociation: "Négociation", gagne: "Gagné", perdu: "Perdu" } as any)[s] || s;
}

/* ---- Fuel tank trucks (citernes) of a fuel order ---- */
export function ctStatut(ct: any): string { return ct.statut || (ct.livre ? "livree" : "en_attente"); }
export function ctStatutLabel(ct: any): string {
  return ({ en_attente: "En attente", liquidee: "Liquidé", chargee: "Chargé", en_livraison: "En cours de livraison", livree: "Livré" } as any)[ctStatut(ct)] || ctStatut(ct);
}
export function ctStatutColor(ct: any): string {
  const tone = statutTagClass(ctStatut(ct));
  if (tone === "tag-complete") return "var(--green-dark)";
  if (tone === "tag-danger") return "var(--red-dark)";
  return "var(--gold-dark)";
}
/** Citerne déjà chargée, en route ou livrée — elle ne revient plus dans « à charger ». */
export function citerneDejaChargee(ct: any): boolean {
  const s = ctStatut(ct);
  return s === "chargee" || s === "en_livraison" || s === "livree" || !!ct?.dateChargement;
}
/** Due date "dd/mm/yyyy" = start date + payment delay. */
export function calculerEcheance(delaiJours?: number, dateDepartISO?: string): string {
  const d = new Date((dateDepartISO || todayISOGuinee()) + "T00:00:00");
  d.setDate(d.getDate() + (delaiJours || 30));
  return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
}

/* ---------------------------------------------------------------------- */
/* SONAP price structure — beneficiaries loaded from the database          */
/* ---------------------------------------------------------------------- */
export interface PosteAyantDroit {
  id: string;
  label: string;
  ayantDroit: string;
  parRegime: Record<string, number>;
  essence?: Record<string, number>;
}

export function postesAyantsDroit(): PosteAyantDroit[] {
  const postes = DATA.structurePrixCarburant?.postesAyantsDroit;
  return Array.isArray(postes) ? postes : [];
}

export function hasPosteValeur(poste: PosteAyantDroit | undefined, regimeId: string, produit: string): boolean {
  if (!poste) return false;
  const valeur = produit === "Essence" ? poste.essence?.[regimeId] ?? poste.parRegime?.[regimeId] : poste.parRegime?.[regimeId];
  return typeof valeur === "number" && Number.isFinite(valeur);
}

export function referentielAyantsDroitComplet(regimeId: string, produit: string): boolean {
  const postes = postesAyantsDroit();
  return postes.length > 0 && postes.every((poste) => hasPosteValeur(poste, regimeId, produit));
}

export function posteValeur(poste: PosteAyantDroit | undefined, regimeId: string, produit: string): number {
  if (!poste) return 0;
  if (produit === "Essence" && poste.essence?.[regimeId] != null) return poste.essence[regimeId];
  return poste.parRegime?.[regimeId] ?? 0;
}

export function regimeLabel(regimeId: string): string {
  const r = (DATA.structurePrixCarburant.regimes || []).find((x: any) => x.id === regimeId);
  return r ? r.nom : regimeId;
}
