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
  if (["cloture_achat", "transmis_paiement", "decaisse", "payee", "autorisee"].includes(s)) return "tag-marchandises";
  if (["attente_achats", "attente_dg", "attente_comptable", "attente_comptable_pm", "attente_controle", "attente_controle_interne", "attente_decaissement", "consultation_fournisseurs", "attente_achats_justificatif"].includes(s)) return "tag-transport";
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
    attente_controle_seuil: "En attente Contrôle Interne (dépassement de seuil)", attente_stock: "En attente confirmation stock",
    attente_operations: "En attente de prise en charge par les Opérations",
    attente_controle_interne_vente: "En attente Contrôle Interne", attente_controle_bc: "En attente Contrôle Interne (visa bon de commande)",
    attente_dg_final: "En attente DG/DGA (validation finale)", en_cours: "En cours de traitement", livree: "Livrée / réalisée",
    rejetee_client: "Rejetée — retour client", refusee_seuil: "Refusée — seuil dépassé", refusee_bc: "Refusée — bon de commande non conforme",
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
  return ({ en_attente: "En attente", liquidee: "Liquidée", chargee: "Chargée — en cours de livraison", livree: "Livrée" } as any)[ctStatut(ct)] || ctStatut(ct);
}
export function ctStatutColor(ct: any): string {
  return ({ en_attente: "var(--text-2)", liquidee: "var(--gold-dark)", chargee: "var(--blue-dark)", livree: "var(--green-dark)" } as any)[ctStatut(ct)] || "var(--text-2)";
}
/** Due date "dd/mm/yyyy" = start date + payment delay. */
export function calculerEcheance(delaiJours?: number, dateDepartISO?: string): string {
  const d = new Date((dateDepartISO || todayISOGuinee()) + "T00:00:00");
  d.setDate(d.getDate() + (delaiJours || 30));
  return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
}

/* ---------------------------------------------------------------------- */
/* SONAP price structure — beneficiaries of each litre (GNF/L, per regime)  */
/* ---------------------------------------------------------------------- */
export const POSTES_AYANTS_DROIT = [
  { id: "droits_douane", label: "Droits de porte (Taxe d'entreposage, Droit de Douane, RTL, RCE, Prélèvement communautaire, Centime additionnel)",
    ayantDroit: "Direction Générale des Douanes",
    parRegime: { ttc_reseau: 172.72, ttc_hors_reseau: 172.72, exonere_soutage_local: 2206.06, minier: 827.74, ambassades: 2177.77, soutage_intl: 96.68, edg: 100.30, seg: 288.05, produits_saisis: 2181.93 },
    essence: { ttc_reseau: 1380.33, ambassades: 1797.98, produits_saisis: 1801.65 } as Record<string, number> },
  { id: "rer", label: "Redevance d'Entretien Routier (RER)", ayantDroit: "Fonds d'Entretien Routier (FER)",
    parRegime: { ttc_reseau: 500, ttc_hors_reseau: 500, exonere_soutage_local: 500, minier: 500, ambassades: 500, soutage_intl: 500, edg: 500, seg: 500, produits_saisis: 0 } },
  { id: "perequation", label: "Péréquation transport", ayantDroit: "Fonds de péréquation transport",
    parRegime: { ttc_reseau: 550, ttc_hors_reseau: 550, exonere_soutage_local: 450, minier: 1000, ambassades: 450, soutage_intl: 450, edg: 590, seg: 590, produits_saisis: 0 } },
  { id: "fonds_reserve", label: "Fonds de réserve (Apurement)", ayantDroit: "Fonds de réserve national",
    parRegime: { ttc_reseau: 19, ttc_hors_reseau: 177, exonere_soutage_local: 177, minier: 177, ambassades: 177, soutage_intl: 177, edg: 177, seg: 177, produits_saisis: 0 } },
  { id: "gaz_butane", label: "Appui à la promotion du Gaz butane", ayantDroit: "Fonds Gaz Butane",
    parRegime: { ttc_reseau: 5, ttc_hors_reseau: 147, exonere_soutage_local: 147, minier: 147, ambassades: 147, soutage_intl: 147, edg: 147, seg: 147, produits_saisis: 0 } },
  { id: "marge_distributeur", label: "Marge distributeur", ayantDroit: "DC Energy (conservé — non reversé)",
    parRegime: { ttc_reseau: 555, ttc_hors_reseau: 555, exonere_soutage_local: 555, minier: 555, ambassades: 555, soutage_intl: 555, edg: 555, seg: 555, produits_saisis: 0 } },
  { id: "marge_detail", label: "Marge détail (réseau uniquement)", ayantDroit: "Détaillants stations-service",
    parRegime: { ttc_reseau: 300, ttc_hors_reseau: 0, exonere_soutage_local: 0, minier: 0, ambassades: 0, soutage_intl: 0, edg: 0, seg: 0, produits_saisis: 0 } },
] as { id: string; label: string; ayantDroit: string; parRegime: Record<string, number>; essence?: Record<string, number> }[];

export function posteValeur(poste: any, regimeId: string, produit: string): number {
  if (produit === "Essence" && poste.essence && poste.essence[regimeId] != null) return poste.essence[regimeId];
  return poste.parRegime[regimeId] || 0;
}
export function regimeLabel(regimeId: string): string {
  const r = (DATA.structurePrixCarburant.regimes || []).find((x: any) => x.id === regimeId);
  return r ? r.nom : regimeId;
}
