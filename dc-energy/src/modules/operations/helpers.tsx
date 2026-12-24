import type { ReactNode } from "react";
import { DATA, scoped } from "@/store/data";
import { FILIALE } from "@/lib/config";
import { parseLitres, parseFrenchDateObj } from "@/lib/format";
import { contratActifPour } from "@/modules/commercial";

/* ---------------------------------------------------------------------- */
/* Stock & dispatching carburant                                            */
/* ---------------------------------------------------------------------- */
export function volumeLivreMoisPourClient(client: string): number {
  return (DATA.commandesClients || []).filter((c: any) => c.client === client && c.filiale === FILIALE)
    .reduce((s: number, c: any) => s + (c.citernes || []).filter((ct: any) => ct.livre).reduce((s2: number, ct: any) => s2 + (parseInt(ct.quantite, 10) || 0), 0), 0);
}

export function pctExecutionContrat(client: string): { engagement: number; livre: number; pct: number | null } {
  const contrat = contratActifPour(client);
  const engagement = contrat ? (contrat.volumeMensuelEngage || 0) : 0;
  if (engagement <= 0) return { engagement: 0, livre: 0, pct: null };
  const livre = volumeLivreMoisPourClient(client);
  return { engagement, livre, pct: Math.min(100, Math.round(livre / engagement * 100)) };
}

export function commandesCarburantEligibles(produit?: string | null) {
  return scoped<any>(DATA.commandesClients).filter((c) =>
    c.filiale === FILIALE && c.type === "produit" && c.objet.toLowerCase().includes("carburant") &&
    (!produit || c.produitCarburant === produit) &&
    ["attente_operations", "en_cours"].includes(c.statut),
  ).map((c) => {
    const demande = parseLitres(c.quantite);
    const dejaAlloue = (c.citernes || []).reduce((s: number, ct: any) => s + (parseInt(ct.quantite, 10) || 0), 0);
    return { commande: c, demande, dejaAlloue, restant: Math.max(0, demande - dejaAlloue) };
  }).filter((x) => x.restant > 0);
}

export function stockEnAttentePar(): Record<string, number> {
  const totaux: Record<string, number> = { Gasoil: 0, Essence: 0 };

  (DATA.gapd || []).forEach((g: any) => {
    if (
      g.lettreStatut !== "signee" ||
      !g.typeProduit ||
      totaux[g.typeProduit] == null
    ) return;

    const restant =
      Number(g.quantiteLitres || 0) -
      Number(g.quantiteMiseADispositionCumulee || 0);

    if (restant > 0) {
      totaux[g.typeProduit] += restant;
    }
  });

  return totaux;
}

export function findGapdById(idOrRef: any) {
  return (DATA.gapd || []).find((x: any) => (x.id && x.id === idOrRef) || x.ref === idOrRef);
}

/* ---------------------------------------------------------------------- */
/* Audit anti-fraude carburant (Contrôle Interne)                           */
/* ---------------------------------------------------------------------- */
export function isCommandeCarburantStock(c: any): boolean {
  return !!c && c.filiale === FILIALE && !!c.produitCarburant;
}

/** Date and author of the archive entry created when the document was uploaded. */
export function docJoinInfo(fichierRaw: any): { date: string | null; par: string | null } | null {
  if (!fichierRaw) return null;
  const arc = (DATA.archives || []).find((a: any) => a.fichier === fichierRaw);
  return arc ? { date: arc.dateCreation || null, par: arc.creePar || null } : null;
}

/** Positive = document joined AFTER the operation it covers. */
export function ecartJoursDocument(dateDocumentFr: any, dateOperationFr: any): number | null {
  const d1 = parseFrenchDateObj(dateDocumentFr), d2 = parseFrenchDateObj(dateOperationFr);
  if (!d1 || !d2) return null;
  return Math.round((d1.getTime() - d2.getTime()) / 86400000);
}

export function docJoinLabel(fichierRaw: any, dateOperationFr?: any): ReactNode {
  const info = docJoinInfo(fichierRaw);
  if (!info) return <span className="rowsub">Date inconnue (document antérieur au journal d'archivage)</span>;
  const ecart = dateOperationFr ? ecartJoursDocument(info.date, dateOperationFr) : null;
  let badge: ReactNode = null;
  if (ecart != null) {
    if (ecart > 0) badge = <><br /><span style={{ color: "var(--red-dark)", fontWeight: 700 }}>⏱ joint {ecart} jour{ecart > 1 ? "s" : ""} après l'opération</span></>;
    else if (ecart < 0) badge = <><br /><span className="rowsub">joint {Math.abs(ecart)} jour{Math.abs(ecart) > 1 ? "s" : ""} avant l'opération</span></>;
    else badge = <><br /><span className="rowsub">joint le jour même</span></>;
  }
  return <><span className="rowsub">{info.date || "—"}{info.par ? ` — ${info.par}` : ""}</span>{badge}</>;
}

export function auditCarburantData() {
  const commandes = (DATA.commandesClients || []).filter(isCommandeCarburantStock);
  const citernesRefMap: Record<string, { c: any; ct: any }> = {};
  commandes.forEach((c: any) => (c.citernes || []).forEach((ct: any) => { if (ct.ref) citernesRefMap[ct.ref] = { c, ct }; }));

  const citernesSansVisa: { c: any; ct: any }[] = [];
  const citernesSansAucunBC: { c: any; ct: any }[] = [];
  const citernesSansBL: { c: any; ct: any }[] = [];
  const vuCommandesSansVisa = new Set<string>();
  commandes.forEach((c: any) => {
    (c.citernes || []).forEach((ct: any) => {
      const stockDejaSorti = ["liquidee", "chargee", "livree"].includes(ct.statut || "");
      if (stockDejaSorti && !c.bcVisePar && !vuCommandesSansVisa.has(c.id + "|" + ct.ref)) {
        vuCommandesSansVisa.add(c.id + "|" + ct.ref);
        if (!c.pieceJointe) citernesSansAucunBC.push({ c, ct });
        else citernesSansVisa.push({ c, ct });
      }
      if ((ct.statut || "") === "livree" && !ct.blSigneUrl) citernesSansBL.push({ c, ct });
    });
  });

  const sortiesDCEnergy = (DATA.mouvementsStock || []).filter((m: any) => m.type === "sortie" && (m.filiale === FILIALE || !m.filiale));
  const mouvementsOrphelins: any[] = [];
  const ajustementsManuels: any[] = [];
  sortiesDCEnergy.forEach((m: any) => {
    const match = /^Liquidation\s+(\S+)/.exec(m.reference || "");
    if (match) {
      if (!citernesRefMap[match[1]]) mouvementsOrphelins.push(m);
    } else {
      ajustementsManuels.push(m);
    }
  });

  const volumeTotalSorti = sortiesDCEnergy.reduce((s: number, m: any) => s + (m.quantite || 0), 0);
  const volumeSansVisa = citernesSansVisa.reduce((s, x) => s + (parseInt(x.ct.quantite, 10) || 0), 0);
  const volumeSansAucunBC = citernesSansAucunBC.reduce((s, x) => s + (parseInt(x.ct.quantite, 10) || 0), 0);
  const volumeOrphelin = mouvementsOrphelins.reduce((s, m) => s + (m.quantite || 0), 0) + ajustementsManuels.reduce((s, m) => s + (m.quantite || 0), 0);

  const blManquantRefs = new Set(citernesSansBL.map((x) => x.ct.ref));
  citernesSansAucunBC.sort((x, y) => {
    const scoreX = blManquantRefs.has(x.ct.ref) ? 10 : 0;
    const scoreY = blManquantRefs.has(y.ct.ref) ? 10 : 0;
    if (scoreX !== scoreY) return scoreY - scoreX;
    return new Date(y.ct.dateLiquidation || 0).getTime() - new Date(x.ct.dateLiquidation || 0).getTime();
  });

  const registreComplet: { c: any; ct: any }[] = [];
  commandes.forEach((c: any) => (c.citernes || []).forEach((ct: any) => { registreComplet.push({ c, ct }); }));
  const dateTri = (x: { ct: any }) => parseFrenchDateObj(x.ct.dateLiquidation || x.ct.dateChargement || x.ct.dateLivraison) || new Date(0);
  registreComplet.sort((x, y) => dateTri(y).getTime() - dateTri(x).getTime());

  const documentsJointsApresCoup: any[] = [];
  registreComplet.forEach(({ c, ct }) => {
    if (c.pieceJointe && ct.dateLiquidation) {
      const info = docJoinInfo(c.pieceJointe);
      if (info) {
        const ecart = ecartJoursDocument(info.date, ct.dateLiquidation);
        if (ecart != null && ecart > 0) documentsJointsApresCoup.push({ c, ct, type: "Bon de commande", ecart, dateJoint: info.date, par: info.par, dateOperation: ct.dateLiquidation, operationLabel: "liquidation (sortie de stock)" });
      }
    }
    if (ct.blSigneUrl && ct.dateLivraison) {
      const info = docJoinInfo(ct.blSigneUrl);
      if (info) {
        const ecart = ecartJoursDocument(info.date, ct.dateLivraison);
        if (ecart != null && ecart > 0) documentsJointsApresCoup.push({ c, ct, type: "BL signé", ecart, dateJoint: info.date, par: info.par, dateOperation: ct.dateLivraison, operationLabel: "livraison déclarée" });
      }
    }
  });
  documentsJointsApresCoup.sort((x, y) => y.ecart - x.ecart);

  return {
    citernesSansVisa, citernesSansAucunBC, citernesSansBL, mouvementsOrphelins, ajustementsManuels,
    volumeTotalSorti, volumeSansVisa, volumeSansAucunBC, volumeOrphelin, blManquantRefs, registreComplet,
    documentsJointsApresCoup,
  };
}

/* ---------------------------------------------------------------------- */
/* Intentions de commande                                                   */
/* ---------------------------------------------------------------------- */
export function intentionStatutBadge(it: any): ReactNode {
  const m: Record<string, { l: string; bg: string; c: string }> = {
    attente_dg: { l: "En attente DG/DGA", bg: "var(--gold2-bg)", c: "var(--status-yellow)" },
    rejetee: { l: "Rejetée", bg: "var(--red-bg)", c: "var(--red-dark)" },
    validee: { l: "Validée — à envoyer", bg: "var(--green-bg)", c: "var(--green-dark)" },
    envoyee_sonap: { l: "Envoyée à SONAP", bg: "var(--gold2-bg)", c: "var(--status-yellow)" },
    validee_sonap: { l: "Validée par SONAP", bg: "var(--green-bg)", c: "var(--green-dark)" },
  };
  const x = m[it.statut] || m.attente_dg;
  return <span className="tag" style={{ background: x.bg, color: x.c }}>{x.l}</span>;
}

export function findIntention(id: any) {
  return (DATA.intentionsCommande || []).find((x: any) => x.id === id);
}

/** Libellé "N° BL" d'une commande carburant : les n° de BL réels (SGP/SONAP) saisis par citerne. */
export function blReelsLabel(c: any): ReactNode {
  const citernesRenseignees = (c.citernes || []).filter((ct: any) => ct.quantite);
  const blReels: (string | null)[] = citernesRenseignees.map((ct: any) => ct.numeroBLReel || null);
  if (citernesRenseignees.length === 0) return <span style={{ color: "var(--gold-dark)" }}>⚠ aucune citerne paramétrée</span>;
  if (blReels.every((n) => !n)) return <span style={{ color: "var(--gold-dark)" }}>⚠ n° BL réel non renseigné</span>;
  return blReels.map((n, i) => (
    <span key={i}>{i > 0 ? ", " : ""}{n ? <b>{n}</b> : <span style={{ color: "var(--gold-dark)" }}>⚠ non renseigné</span>}</span>
  ));
}
