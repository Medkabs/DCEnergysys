/**
 * Fuel procurement engine — valuation, forecasting, accrual and lookups.
 * Reuses the monthly structure des prix, POSTES ayants droit and péréquation
 * already managed in Comptabilité; does not replace GAPD, intentions or BL.
 */
import { DATA } from "@/store/data";
import { postesAyantsDroit, posteValeur } from "@/lib/statuts";

export const REGIMES_CANON = [
  { id: "ttc_reseau", nom: "Réseau TTC", famille: "reseau_ttc" },
  { id: "ttc_hors_reseau", nom: "Réseau Hors TTC", famille: "reseau_hors_ttc" },
  { id: "minier", nom: "Minier", famille: "minier" },
] as const;

export type ProduitCarburant = "Gasoil" | "Essence";

export function regimesActifs(): { id: string; nom: string; essence: number | null; gasoil: number | null; custom?: boolean }[] {
  const list = DATA.structurePrixCarburant?.regimes || [];
  if (list.length) return list;
  return REGIMES_CANON.map((r) => ({ id: r.id, nom: r.nom, essence: null, gasoil: null }));
}

export function trouverRegime(idOrNom: string | null | undefined) {
  if (!idOrNom) return null;
  const cle = String(idOrNom).trim().toLowerCase();
  return regimesActifs().find((r) => r.id === cle || r.nom.toLowerCase() === cle
    || (cle.includes("hors") && r.id === "ttc_hors_reseau")
    || (cle.includes("réseau") && !cle.includes("hors") && r.id === "ttc_reseau")
    || (cle.includes("reseau") && !cle.includes("hors") && r.id === "ttc_reseau")
    || (cle.includes("minier") && r.id === "minier")) || null;
}

/** Official GNF/L for a product under a regime (monthly structure). */
export function prixOfficielLitre(regimeIdOrNom: string | null | undefined, produit: string): number {
  const r = trouverRegime(regimeIdOrNom);
  if (!r) return 0;
  if (produit === "Essence") return Number(r.essence) || 0;
  return Number(r.gasoil) || 0;
}

/** Péréquation / transport GNF/L for a destination (existing tarifsTransport). */
export function perequationLitre(destination: string | null | undefined, depotOrigine?: string): number {
  const dest = String(destination || "").trim().toLowerCase();
  if (!dest) return 0;
  const tarifs = DATA.tarifsTransport || [];
  const hit = tarifs.find((t: any) => String(t.destination || "").toLowerCase() === dest
    && (!depotOrigine || String(t.depotOrigine || "").toLowerCase() === depotOrigine.toLowerCase()))
    || tarifs.find((t: any) => String(t.destination || "").toLowerCase() === dest);
  return hit ? Number(hit.prix) || 0 : 0;
}

export function margeDistributeurLitre(regimeId: string): number {
  const p = postesAyantsDroit().find((x) => x.id === "marge_distributeur");
  return p ? posteValeur(p, regimeId, "Gasoil") : 0;
}

export function margeDetailLitre(regimeId: string): number {
  const p = postesAyantsDroit().find((x) => x.id === "marge_detail");
  return p ? posteValeur(p, regimeId, "Gasoil") : 0;
}

/** Full client valuation (GNF) = qty × official price. Used when validating an order. */
export function valoriserCommande(input: {
  quantite: number | string;
  produit: string;
  regime: string | null | undefined;
  destination?: string | null;
  inclurePerequation?: boolean;
}) {
  const litres = typeof input.quantite === "number" ? input.quantite : parseInt(String(input.quantite).replace(/\D/g, ""), 10) || 0;
  const regime = trouverRegime(input.regime);
  const regimeId = regime?.id || String(input.regime || "");
  const prixL = prixOfficielLitre(regimeId, input.produit);
  const pereq = input.inclurePerequation ? perequationLitre(input.destination) : 0;
  const postes = postesAyantsDroit();
  const montant = Math.round(litres * (prixL + pereq));
  return {
    litres,
    regimeId,
    regimeNom: regime?.nom || regimeId || "—",
    produit: input.produit,
    prixUnitaire: prixL,
    perequationUnitaire: pereq,
    montant,
    margeDistributeur: Math.round(litres * margeDistributeurLitre(regimeId)),
    margeDetail: Math.round(litres * margeDetailLitre(regimeId)),
    detailPostes: postes.map((poste) => ({
      id: poste.id,
      label: poste.label,
      ayantDroit: poste.ayantDroit,
      unitaire: posteValeur(poste, regimeId, input.produit),
      total: Math.round(litres * posteValeur(poste, regimeId, input.produit)),
    })),
  };
}

function parseLitres(q: any): number {
  if (typeof q === "number") return q;
  return parseInt(String(q || "").replace(/\D/g, ""), 10) || 0;
}

/** Validated fuel volumes that should drive SONAP/SGP forecasts. */
export function volumesValidesPourPrevision(): {
  source: string; ref: string; produit: string; regimeId: string; litres: number; partenaire: "SONAP" | "SGP";
}[] {
  const out: { source: string; ref: string; produit: string; regimeId: string; litres: number; partenaire: "SONAP" | "SGP" }[] = [];
  for (const it of DATA.intentionsCommande || []) {
    if (!["validee", "envoyee_sonap", "validee_sonap"].includes(it.statut)) continue;
    const litres = parseLitres(it.quantiteValideeSonap || it.quantite);
    if (!litres) continue;
    out.push({
      source: "intention",
      ref: it.ref,
      produit: it.produit || "Gasoil",
      regimeId: it.regimeId || "ttc_reseau",
      litres,
      partenaire: "SONAP",
    });
  }
  for (const c of DATA.commandesClients || []) {
    if (c.type && c.type !== "produit") continue;
    if (!c.produitCarburant) continue;
    const litres = parseLitres(c.quantite);
    if (!litres) continue;
    const regime = trouverRegime(c.regime);
    out.push({
      source: "commande",
      ref: c.ref,
      produit: c.produitCarburant,
      regimeId: regime?.id || "ttc_reseau",
      litres,
      partenaire: String(c.depotChargement || "").toUpperCase().includes("SGP") ? "SGP" : "SONAP",
    });
  }
  return out;
}

export function prevoirFacturesPartenaires() {
  const lignes = volumesValidesPourPrevision();
  const agregat = new Map<string, any>();
  for (const l of lignes) {
    const key = `${l.partenaire}|${l.produit}|${l.regimeId}`;
    const v = valoriserCommande({ quantite: l.litres, produit: l.produit, regime: l.regimeId });
    const cur = agregat.get(key) || {
      partenaire: l.partenaire, produit: l.produit, regimeId: l.regimeId, regimeNom: v.regimeNom,
      litres: 0, montant: 0, margeDistributeur: 0, refs: [] as string[],
    };
    cur.litres += l.litres;
    cur.montant += v.montant;
    cur.margeDistributeur += v.margeDistributeur;
    cur.refs.push(l.ref);
    agregat.set(key, cur);
  }
  const facturees = (DATA.facturesSonap || []).reduce((s: number, f: any) => s + (Number(f.montantTotal) || 0), 0);
  const rows = Array.from(agregat.values());
  const totalAttendu = rows.reduce((s, r) => s + r.montant, 0);
  return {
    rows,
    totalAttendu,
    totalFactureSonap: facturees,
    ecart: totalAttendu - facturees,
    mois: DATA.structurePrixCarburant?.moisEnCours || "—",
  };
}

/** Daily liftings (sorties) from liquidated/charged/delivered tanks. Pass "" for every day. */
export function sortiesJournalieres(jour?: string) {
  const filtreJour = jour === undefined ? DATA.today : jour;
  const lignes: any[] = [];
  for (const c of DATA.commandesClients || []) {
    (c.citernes || []).forEach((ct: any, idx: number) => {
      const dateSortie = ct.dateLiquidation || ct.dateChargement || null;
      if (!dateSortie) return;
      if (filtreJour && dateSortie !== filtreJour) return;
      const litres = parseLitres(ct.quantite);
      const regime = trouverRegime(c.regime);
      const val = valoriserCommande({ quantite: litres, produit: c.produitCarburant || "Gasoil", regime: regime?.id || c.regime, destination: c.destination, inclurePerequation: true });
      lignes.push({
        date: dateSortie,
        commandeRef: c.ref,
        blRef: ct.numeroBLReel || ct.ref,
        citerneIdx: idx,
        client: c.client,
        clientPredestine: ct.clientPredestine || c.client,
        clientFinal: ct.clientFinal || c.client,
        regimeId: val.regimeId,
        regimeNom: val.regimeNom,
        produit: c.produitCarburant || "Gasoil",
        destination: c.destination,
        perequation: val.perequationUnitaire,
        litres,
        montantDu: val.montant,
        statut: ct.statut,
        dateExpressionBesoin: c.dateCreation || c.dateSouhaitee || null,
        dateDeclaration: ct.dateDeclaration || null,
        dateLiquidationDouane: ct.dateLiquidationDouane || null,
        dateChargement: ct.dateChargement || null,
        dateLivraison: ct.dateLivraison || null,
      });
    });
  }
  return lignes.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

/** GNF owed to SONAP/SGP for lifted product before their official invoice. */
export function passifAvantFacture() {
  const sorties = sortiesJournalieres("");
  const litresFactures = (DATA.facturesSonap || []).reduce((s: number, f: any) => s + (Number(f.quantite) || 0), 0);
  let litresSortis = 0;
  let montantSortis = 0;
  for (const s of sorties) {
    litresSortis += s.litres;
    montantSortis += s.montantDu;
  }
  const litresNonFactures = Math.max(0, litresSortis - litresFactures);
  const prixMoyen = litresSortis ? montantSortis / litresSortis : 0;
  return {
    litresSortis,
    litresFactures,
    litresNonFactures,
    montantEstime: Math.round(litresNonFactures * prixMoyen),
    montantSortis,
    sorties,
  };
}

/** Suggest Caution + GAPD amounts from a SONAP proforma total. */
export function suggestionGaranties(montantProforma: number, tauxCautionPct = 100, tauxGapdPct = 10) {
  const caution = Math.round(montantProforma * (tauxCautionPct / 100));
  const gapd = Math.round(montantProforma * (tauxGapdPct / 100));
  const fraisCaution = Math.round(caution * 0.01);
  const fraisGapd = Math.round(gapd * 0.015);
  return { caution, gapd, fraisCaution, fraisGapd, fraisBancaires: fraisCaution + fraisGapd };
}

export function totauxGaranties(proformas: any[], cautions: any[], gapds: any[]) {
  const totalProformas = (proformas || []).reduce((s, p) => s + (Number(p.montant) || 0), 0);
  const totalCautions = (cautions || []).reduce((s, c) => s + (Number(c.montant) || 0), 0);
  const totalGapd = (gapds || []).reduce((s, g) => s + (Number(g.montant) || Number(g.montantGarantie) || 0), 0);
  const frais = (cautions || []).reduce((s, c) => s + (Number(c.fraisBancaires) || 0), 0)
    + (gapds || []).reduce((s, g) => s + Math.round((Number(g.montant) || Number(g.montantGarantie) || 0) * (Number(g.tauxPct) || 0) / 100), 0);
  return { totalProformas, totalCautions, totalGapd, fraisBancaires: frais };
}
