import { fmtPct, pct } from "@/components/crmCharts";
import { RoleOverview, seriesByMonth, type RoleOverviewModel } from "@/components/roleOverview";
import { fmtGNF, fmtLitres, fmtM, parseLitres } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { DATA, scoped } from "@/store/data";
import { avantPeriode, useDonneesAu } from "@/store/periode";
import { go } from "@/store/session";
import { DIRECTION_LABELS } from "@/store/roles";
import { avancementProjet, marchesPourActivite } from "@/modules/projets/helpers";

const n = (v: number) => String(v);
const pad = (v: number) => n(v).padStart(2, "0");
const big = (v: number) => fmtPct(v, 1).replace("%", "");
const dateOf = (row: any) => row?.dateCreation || row?.date || row?.dateDebut || row?.dateFacturation || row?.echeance || row?.created_at;

function names(rows: any[], pick: (row: any) => string, onClick: () => void) {
  return Array.from(new Set(rows.map(pick).filter(Boolean))).slice(0, 6).map((label) => ({ key: label, label, onClick }));
}

export function ViewAchatsBoard() {
  const data = useDonneesAu();
  const demandes = scoped(data.demandes || []);
  const attente = demandes.filter((d: any) => d.statut === "attente_achats");
  const aComparer = demandes.filter((d: any) => d.statut === "consultation_fournisseurs");
  const bcEmis = demandes.filter((d: any) => d.statut === "bc_emis" || d.statut === "cloture_achat");
  const engage = bcEmis.reduce((t: number, d: any) => t + (d.offreRetenue ? d.offreRetenue.montant : d.montant || 0), 0);
  const litiges = bcEmis.filter((d: any) => d.receptionStatut === "non_conforme");
  const enRetard = [...attente, ...aComparer].filter((d: any) => (d.jours || 0) >= 4);
  const traites = pct(bcEmis.length, demandes.length);
  const retardPct = pct(enRetard.length + litiges.length, demandes.length);
  const montantMois = seriesByMonth(bcEmis, dateOf, (d) => d.offreRetenue?.montant || d.montant || 0);
  const retardMois = seriesByMonth(enRetard, dateOf);
  const volumeMois = seriesByMonth(bcEmis, dateOf);
  const model: RoleOverviewModel = {
    kicker: "Direction des achats",
    attention: attente.length
      ? `${attente.length} demande${attente.length > 1 ? "s" : ""} attend${attente.length > 1 ? "ent" : ""} une validation achats.`
      : aComparer.length
        ? `${aComparer.length} devis à comparer.`
        : `${bcEmis.length} bon${bcEmis.length > 1 ? "s" : ""} de commande émis.`,
    today: data.today,
    filterLabel: "Tous les fournisseurs",
    bar: retardPct,
    primary: {
      title: "Demandes traitées",
      good: traites >= 60,
      big: fmtPct(traites),
      sub: `Montant engagé ${fmtM(engage)} GNF`,
      progress: traites,
      leftLabel: "Bons émis",
      leftValue: bcEmis.length,
      rightLabel: "À valider",
      rightValue: attente.length,
    },
    gauge: {
      title: "Devis à comparer",
      value: pct(aComparer.length, attente.length + aComparer.length),
      leftLabel: "Devis reçus",
      leftValue: aComparer.length,
      rightLabel: "En attente",
      rightValue: attente.length,
    },
    trend: {
      title: "Retards d'achat",
      good: retardPct <= 25,
      big: big(retardPct),
      sideLabel: "Plus de 4 jours",
      sideValue: `${enRetard.length} demande${enRetard.length > 1 ? "s" : ""}`,
      values: retardMois.values,
      labels: retardMois.labels,
      formatValue: (v) => `${v} demande${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Retards", value: enRetard.length },
        { label: "Litiges", value: litiges.length },
        { label: "Devis", value: aComparer.length },
      ],
    },
    bars: {
      title: "Montant engagé",
      good: engage > 0,
      big: big(traites),
      sideLabel: "Engagé",
      sideValue: `${fmtM(engage)} GNF`,
      values: montantMois.values,
      labels: montantMois.labels,
      formatValue: (v) => `${fmtM(v)} GNF`,
      minis: [
        { label: "Bons", value: bcEmis.length },
        { label: "À comparer", value: aComparer.length },
        { label: "À valider", value: attente.length },
      ],
    },
    volumes: {
      title: "Bons de commande",
      good: litiges.length === 0,
      big: big(pct(Math.max(0, bcEmis.length - litiges.length), bcEmis.length)),
      sideLabel: "Émis",
      sideValue: `${bcEmis.length} bon${bcEmis.length > 1 ? "s" : ""}`,
      values: volumeMois.values,
      labels: volumeMois.labels,
      formatValue: (v) => `${v} bon${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Émis", value: bcEmis.length },
        { label: "Litiges", value: litiges.length },
        { label: "Retards", value: enRetard.length },
      ],
    },
    rows: [
      { label: "À valider", value: n(attente.length) },
      { label: "Devis à comparer", value: n(aComparer.length) },
      { label: "Montant engagé", value: `${fmtM(engage)} GNF` },
      { label: "Litiges", value: n(litiges.length), warn: litiges.length > 0 },
    ],
    suggestions: [
      { q: "Demandes en attente ?", a: `${attente.length} demande(s) attendent la validation achats.` },
      { q: "Devis à comparer ?", a: `${aComparer.length} consultation(s) fournisseur en cours.` },
      { q: "Litiges de livraison ?", a: litiges.length ? `${litiges.length} réception(s) non conforme(s).` : "Aucune réception non conforme." },
    ],
    chips: names(demandes, (d) => d.service, () => go("attente")),
    quick: [
      { label: "À valider", value: pad(attente.length), onClick: () => go("attente") },
      { label: "Devis", value: pad(aComparer.length), onClick: () => go("attente") },
      { label: "Engagé", value: fmtM(engage), onClick: () => go("bc") },
    ],
  };
  return <RoleOverview model={model} />;
}

export function ViewComptableBoard() {
  const data = useDonneesAu();
  const paiements = scoped(data.paiements || []);
  const creances = scoped(data.creances || []);
  const aValider = paiements.filter((p: any) => p.statut === "attente_comptable");
  const prets = paiements.filter((p: any) => p.statut === "autorisee");
  const payees = paiements.filter((p: any) => p.statut === "payee");
  const montantPaye = payees.reduce((s: number, p: any) => s + (p.montant || 0), 0);
  const ecarts = paiements.filter((p: any) => p.ecart);
  const ouvertes = creances.filter((c: any) => c.statut !== "encaissee");
  const retard = ouvertes.filter((c: any) => (c.retard || 0) > 0);
  const retardMontant = retard.reduce((s: number, c: any) => s + (c.montant || 0), 0);
  const payePct = pct(payees.length, paiements.length);
  const saines = pct(paiements.length - ecarts.length, paiements.length);
  const payeMois = seriesByMonth(payees, dateOf, (p) => p.montant || 0);
  const ecartMois = seriesByMonth(ecarts, dateOf);
  const volumeMois = seriesByMonth(payees, dateOf);
  const model: RoleOverviewModel = {
    kicker: "Direction comptable",
    attention: aValider.length
      ? `${aValider.length} autorisation${aValider.length > 1 ? "s" : ""} attend${aValider.length > 1 ? "ent" : ""} le contrôle comptable.`
      : retard.length
        ? `${retard.length} créance${retard.length > 1 ? "s" : ""} en retard, pour ${fmtM(retardMontant)} GNF.`
        : `${payees.length} paiement${payees.length > 1 ? "s" : ""} exécuté${payees.length > 1 ? "s" : ""}.`,
    today: data.today,
    filterLabel: "Trésorerie et créances",
    bar: pct(ecarts.length + retard.length, paiements.length + ouvertes.length),
    primary: {
      title: "Paiements exécutés",
      good: payePct >= 60,
      big: fmtPct(payePct),
      sub: `Montant payé ${fmtM(montantPaye)} GNF`,
      progress: payePct,
      leftLabel: "Payés",
      leftValue: payees.length,
      rightLabel: "À valider",
      rightValue: aValider.length,
    },
    gauge: {
      title: "Dossiers sans écart",
      value: saines,
      leftLabel: "Écarts",
      leftValue: ecarts.length,
      rightLabel: "Prêts à payer",
      rightValue: prets.length,
    },
    trend: {
      title: "Écarts facture / BC",
      good: ecarts.length === 0,
      big: big(pct(ecarts.length, paiements.length)),
      sideLabel: "Écarts ouverts",
      sideValue: `${ecarts.length} dossier${ecarts.length > 1 ? "s" : ""}`,
      values: ecartMois.values,
      labels: ecartMois.labels,
      formatValue: (v) => `${v} écart${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Écarts", value: ecarts.length },
        { label: "À valider", value: aValider.length },
        { label: "Prêts", value: prets.length },
      ],
    },
    bars: {
      title: "Montants payés",
      good: montantPaye > 0,
      big: big(payePct),
      sideLabel: "Payé",
      sideValue: `${fmtM(montantPaye)} GNF`,
      values: payeMois.values,
      labels: payeMois.labels,
      formatValue: (v) => `${fmtM(v)} GNF`,
      minis: [
        { label: "Payés", value: payees.length },
        { label: "À valider", value: aValider.length },
        { label: "Créances", value: ouvertes.length },
      ],
    },
    volumes: {
      title: "Créances clients",
      good: retard.length === 0,
      big: big(pct(ouvertes.length - retard.length, ouvertes.length)),
      sideLabel: "Ouvertes",
      sideValue: `${fmtM(ouvertes.reduce((s: number, c: any) => s + (c.montant || 0), 0))} GNF`,
      values: volumeMois.values,
      labels: volumeMois.labels,
      formatValue: (v) => `${v} paiement${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Ouvertes", value: ouvertes.length },
        { label: "En retard", value: retard.length },
        { label: "Payés", value: payees.length },
      ],
    },
    rows: [
      { label: "À valider", value: n(aValider.length) },
      { label: "Prêts à payer", value: n(prets.length) },
      { label: "Montant payé", value: `${fmtM(montantPaye)} GNF` },
      { label: "Créances en retard", value: `${fmtM(retardMontant)} GNF`, warn: retard.length > 0 },
    ],
    suggestions: [
      { q: "Paiements à contrôler ?", a: `${aValider.length} autorisation(s) attendent le contrôle initial.` },
      { q: "Créances en retard ?", a: retard.length ? `${retard.length} facture(s) pour ${fmtM(retardMontant)} GNF.` : "Aucune créance en retard." },
      { q: "Écarts de montant ?", a: ecarts.length ? `${ecarts.length} écart(s) facture / bon de commande.` : "Aucun écart détecté." },
    ],
    chips: names(ouvertes, (c) => c.client, () => go("factures_clients")),
    quick: [
      { label: "À valider", value: pad(aValider.length), onClick: () => go("attente") },
      { label: "Créances", value: fmtM(retardMontant), onClick: () => go("factures_clients") },
      { label: "Payé", value: fmtM(montantPaye), onClick: () => go("executes") },
    ],
  };
  return <RoleOverview model={model} />;
}

export function ViewControleBoard() {
  const data = useDonneesAu();
  const paiements = scoped(data.paiements || []);
  const aVerifier = paiements.filter((p: any) => p.statut === "attente_controle_interne");
  const conformes = paiements.filter((p: any) => ["attente_dg", "autorisee", "payee"].includes(p.statut));
  const ecarts = paiements.filter((p: any) => p.ecart);
  const enRetard = aVerifier.filter((p: any) => (p.jours || 0) >= 2);
  const montant = conformes.reduce((s: number, p: any) => s + (p.montant || 0), 0);
  const conformePct = pct(conformes.length, paiements.length);
  const anomaliePct = pct(ecarts.length + enRetard.length, paiements.length);
  const montantMois = seriesByMonth(conformes, dateOf, (p) => p.montant || 0);
  const ecartMois = seriesByMonth(ecarts, dateOf);
  const volumeMois = seriesByMonth(conformes, dateOf);
  const model: RoleOverviewModel = {
    kicker: "Contrôle interne",
    attention: aVerifier.length
      ? `${aVerifier.length} dossier${aVerifier.length > 1 ? "s" : ""} attend${aVerifier.length > 1 ? "ent" : ""} une vérification de conformité.`
      : ecarts.length
        ? `${ecarts.length} écart${ecarts.length > 1 ? "s" : ""} de montant à examiner.`
        : "Aucun dossier en attente de contrôle.",
    today: data.today,
    filterLabel: "Dossiers de conformité",
    bar: anomaliePct,
    primary: {
      title: "Dossiers conformes",
      good: conformePct >= 60,
      big: fmtPct(conformePct),
      sub: `Montant vérifié ${fmtM(montant)} GNF`,
      progress: conformePct,
      leftLabel: "Conformes",
      leftValue: conformes.length,
      rightLabel: "À vérifier",
      rightValue: aVerifier.length,
    },
    gauge: {
      title: "File de contrôle",
      value: pct(aVerifier.length, paiements.length),
      leftLabel: "À vérifier",
      leftValue: aVerifier.length,
      rightLabel: "En retard",
      rightValue: enRetard.length,
    },
    trend: {
      title: "Anomalies détectées",
      good: anomaliePct <= 25,
      big: big(anomaliePct),
      sideLabel: "Écarts",
      sideValue: `${ecarts.length} dossier${ecarts.length > 1 ? "s" : ""}`,
      values: ecartMois.values,
      labels: ecartMois.labels,
      formatValue: (v) => `${v} anomalie${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Écarts", value: ecarts.length },
        { label: "Retards", value: enRetard.length },
        { label: "À vérifier", value: aVerifier.length },
      ],
    },
    bars: {
      title: "Montant vérifié",
      good: conformePct >= 60,
      big: big(conformePct),
      sideLabel: "Vérifié",
      sideValue: `${fmtM(montant)} GNF`,
      values: montantMois.values,
      labels: montantMois.labels,
      formatValue: (v) => `${fmtM(v)} GNF`,
      minis: [
        { label: "Conformes", value: conformes.length },
        { label: "À vérifier", value: aVerifier.length },
        { label: "Écarts", value: ecarts.length },
      ],
    },
    volumes: {
      title: "Contrôles transmis",
      good: enRetard.length === 0,
      big: big(pct(conformes.length, conformes.length + aVerifier.length)),
      sideLabel: "Transmis",
      sideValue: `${conformes.length} dossier${conformes.length > 1 ? "s" : ""}`,
      values: volumeMois.values,
      labels: volumeMois.labels,
      formatValue: (v) => `${v} dossier${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Transmis", value: conformes.length },
        { label: "En file", value: aVerifier.length },
        { label: "Retards", value: enRetard.length },
      ],
    },
    rows: [
      { label: "À vérifier", value: n(aVerifier.length) },
      { label: "Conformes", value: n(conformes.length) },
      { label: "Montant vérifié", value: `${fmtM(montant)} GNF` },
      { label: "Écarts", value: n(ecarts.length), warn: ecarts.length > 0 },
    ],
    suggestions: [
      { q: "Dossiers à vérifier ?", a: `${aVerifier.length} autorisation(s) attendent le contrôle interne.` },
      { q: "Écarts de montant ?", a: ecarts.length ? `${ecarts.length} écart(s) facture / bon de commande.` : "Aucun écart actif." },
      { q: "Dossiers en retard ?", a: enRetard.length ? `${enRetard.length} dossier(s) attendent depuis plus de 2 jours.` : "Aucun dossier au-delà du délai." },
    ],
    chips: names(aVerifier, (p) => p.fournisseur, () => go("attente")),
    quick: [
      { label: "À vérifier", value: pad(aVerifier.length), onClick: () => go("attente") },
      { label: "Écarts", value: pad(ecarts.length), onClick: () => go("anomalies") },
      { label: "Vérifié", value: fmtM(montant), onClick: () => go("ap_view") },
    ],
  };
  return <RoleOverview model={model} />;
}

export function ViewCommercialBoard() {
  const data = useDonneesAu();
  const opportunites = scoped(data.opportunites || []);
  const actives = opportunites.filter((o: any) => o.etape !== "gagne" && o.etape !== "perdu");
  const gagnees = opportunites.filter((o: any) => o.etape === "gagne");
  const perdues = opportunites.filter((o: any) => o.etape === "perdu");
  const aRelancer = opportunites.filter((o: any) => o.etape === "devis_envoye" && (o.sansReponse || 0) >= 5);
  const caRealise = gagnees.reduce((s: number, o: any) => s + (o.montant || 0), 0);
  const portefeuille = actives.reduce((s: number, o: any) => s + (o.montant || 0), 0);
  const objectif = data.stats?.caObjectif || 0;
  const objectifPct = pct(caRealise, objectif || caRealise);
  const conversion = pct(gagnees.length, gagnees.length + perdues.length);
  const caMois = seriesByMonth(gagnees, dateOf, (o) => o.montant || 0);
  const relanceMois = seriesByMonth(aRelancer, dateOf);
  const volumeMois = seriesByMonth(opportunites, dateOf);
  const model: RoleOverviewModel = {
    kicker: "Direction commerciale",
    attention: aRelancer.length
      ? `${aRelancer.length} devis sans réponse depuis plus de 5 jours.`
      : `${actives.length} opportunité${actives.length > 1 ? "s" : ""} active${actives.length > 1 ? "s" : ""} dans le pipeline.`,
    today: data.today,
    filterLabel: "Pipeline commercial",
    bar: pct(aRelancer.length, opportunites.length),
    primary: {
      title: "CA réalisé",
      good: objectifPct >= 60,
      big: fmtPct(objectifPct),
      sub: `Objectif ${objectif ? fmtM(objectif) : "—"} · réalisé ${fmtM(caRealise)} GNF`,
      progress: objectifPct,
      leftLabel: "Gagnées",
      leftValue: gagnees.length,
      rightLabel: "Actives",
      rightValue: actives.length,
    },
    gauge: {
      title: "Taux de conversion",
      value: conversion,
      leftLabel: "Gagnées",
      leftValue: gagnees.length,
      rightLabel: "Perdues",
      rightValue: perdues.length,
    },
    trend: {
      title: "Devis à relancer",
      good: aRelancer.length === 0,
      big: big(pct(aRelancer.length, opportunites.length)),
      sideLabel: "Sans réponse",
      sideValue: `${aRelancer.length} devis`,
      values: relanceMois.values,
      labels: relanceMois.labels,
      formatValue: (v) => `${v} devis`,
      minis: [
        { label: "À relancer", value: aRelancer.length },
        { label: "Actives", value: actives.length },
        { label: "Perdues", value: perdues.length },
      ],
    },
    bars: {
      title: "CA gagné",
      good: objectifPct >= 60,
      big: big(objectifPct),
      sideLabel: "Portefeuille",
      sideValue: `${fmtM(portefeuille)} GNF`,
      values: caMois.values,
      labels: caMois.labels,
      formatValue: (v) => `${fmtM(v)} GNF`,
      minis: [
        { label: "En cours", value: actives.length },
        { label: "Gagnées", value: gagnees.length },
        { label: "CA", value: fmtM(caRealise) },
      ],
    },
    volumes: {
      title: "Opportunités",
      good: conversion >= 60,
      big: big(conversion),
      sideLabel: "Pipeline",
      sideValue: `${actives.length} dossier${actives.length > 1 ? "s" : ""}`,
      values: volumeMois.values,
      labels: volumeMois.labels,
      formatValue: (v) => `${v} opportunité${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Actives", value: actives.length },
        { label: "Gagnées", value: gagnees.length },
        { label: "Perdues", value: perdues.length },
      ],
    },
    rows: [
      { label: "CA réalisé", value: `${fmtM(caRealise)} GNF` },
      { label: "Portefeuille", value: `${fmtM(portefeuille)} GNF` },
      { label: "Opportunités actives", value: n(actives.length) },
      { label: "Devis à relancer", value: n(aRelancer.length), warn: aRelancer.length > 0 },
    ],
    suggestions: [
      { q: "Devis à relancer ?", a: aRelancer.length ? `${aRelancer.length} devis sans réponse depuis plus de 5 jours.` : "Aucun devis en souffrance." },
      { q: "Où en est le pipeline ?", a: `${actives.length} opportunité(s) active(s), ${fmtM(portefeuille)} GNF.` },
      { q: "Taux de conversion ?", a: `${fmtPct(conversion, 0)} sur les dossiers clos.` },
    ],
    chips: names(actives, (o) => o.client, () => go("attente")),
    quick: [
      { label: "Pipeline", value: pad(actives.length), onClick: () => go("attente") },
      { label: "À relancer", value: pad(aRelancer.length), onClick: () => go("devis") },
      { label: "CA", value: fmtM(caRealise), onClick: () => go("contrats") },
    ],
  };
  return <RoleOverview model={model} />;
}

export function ViewOperationsBoard() {
  const data = useDonneesAu();
  const commandes = scoped(data.commandesClients || []);
  const aTraiter = commandes.filter((c: any) => c.statut === "attente_operations");
  const enCours = commandes.filter((c: any) => c.statut === "en_cours");
  const livrees = commandes.filter((c: any) => c.statut === "livree");
  const attenteControle = commandes.filter((c: any) => c.statut === "attente_controle_interne_vente");
  const attenteDg = commandes.filter((c: any) => c.statut === "attente_dg_final");
  const aChargerTransit: any[] = [];
  for (const c of commandes) {
    if (!["en_cours", "attente_operations"].includes(c.statut)) continue;
    for (const ct of c.citernes || []) {
      if (ct?.quantite && ct.statut !== "chargee" && ct.statut !== "en_livraison" && ct.statut !== "livree") aChargerTransit.push(ct);
    }
  }
  const livraisonPct = pct(livrees.length, commandes.length);
  const charge = pct(aTraiter.length + enCours.length, commandes.length);
  const litres = livrees.reduce((s: number, c: any) => s + parseLitres(c.quantite), 0);
  const montant = livrees.reduce((s: number, c: any) => s + (c.montant || 0), 0);
  const litresMois = seriesByMonth(livrees, dateOf, (c) => parseLitres(c.quantite));
  const attenteMois = seriesByMonth(aTraiter, dateOf);
  const montantMois = seriesByMonth(livrees, dateOf, (c) => c.montant || 0);
  const model: RoleOverviewModel = {
    kicker: "Direction des opérations",
    attention: aTraiter.length
      ? `${aTraiter.length} commande${aTraiter.length > 1 ? "s" : ""} attend${aTraiter.length > 1 ? "ent" : ""} une prise en charge.`
      : `${enCours.length} commande${enCours.length > 1 ? "s" : ""} en cours de traitement.`,
    today: data.today,
    filterLabel: "Commandes et livraisons",
    bar: charge,
    primary: {
      title: "Commandes livrées",
      good: livraisonPct >= 60,
      big: fmtPct(livraisonPct),
      sub: `Montant livré ${fmtM(montant)} GNF`,
      progress: livraisonPct,
      leftLabel: "Livrées",
      leftValue: livrees.length,
      rightLabel: "À prendre",
      rightValue: aTraiter.length,
    },
    gauge: {
      title: "Charge en cours",
      value: charge,
      leftLabel: "En cours",
      leftValue: enCours.length,
      rightLabel: "Contrôle",
      rightValue: attenteControle.length,
    },
    trend: {
      title: "Prises en charge",
      good: aTraiter.length === 0,
      big: big(pct(aTraiter.length, commandes.length)),
      sideLabel: "En attente",
      sideValue: `${aTraiter.length} commande${aTraiter.length > 1 ? "s" : ""}`,
      values: attenteMois.values,
      labels: attenteMois.labels,
      formatValue: (v) => `${v} commande${v > 1 ? "s" : ""}`,
      minis: [
        { label: "À prendre", value: aTraiter.length },
        { label: "Contrôle", value: attenteControle.length },
        { label: "DG/DGA", value: attenteDg.length },
      ],
    },
    bars: {
      title: "Montant livré",
      good: livraisonPct >= 60,
      big: big(livraisonPct),
      sideLabel: "Livré",
      sideValue: `${fmtM(montant)} GNF`,
      values: montantMois.values,
      labels: montantMois.labels,
      formatValue: (v) => `${fmtM(v)} GNF`,
      minis: [
        { label: "Livrées", value: livrees.length },
        { label: "En cours", value: enCours.length },
        { label: "À prendre", value: aTraiter.length },
      ],
    },
    volumes: {
      title: "Volumes livrés",
      good: livraisonPct >= 60,
      big: big(livraisonPct),
      sideLabel: "Volume",
      sideValue: fmtLitres(litres),
      values: litresMois.values,
      labels: litresMois.labels,
      formatValue: (v) => fmtLitres(v),
      minis: [
        { label: "Livrées", value: livrees.length },
        { label: "En cours", value: enCours.length },
        { label: "Litres", value: fmtLitres(litres) },
      ],
    },
    rows: [
      { label: "À prendre en charge", value: n(aTraiter.length) },
      { label: "En cours", value: n(enCours.length) },
      { label: "Livrées", value: n(livrees.length) },
      { label: "Chez le contrôle", value: n(attenteControle.length), warn: attenteControle.length > 0 },
    ],
    suggestions: [
      { q: "Commandes à prendre ?", a: `${aTraiter.length} commande(s) confirmée(s) attendent les opérations.` },
      { q: "Livraisons en cours ?", a: `${enCours.length} commande(s) sont en traitement.` },
      { q: "Volume livré ?", a: `${fmtLitres(litres)} livrés, ${fmtM(montant)} GNF.` },
    ],
    chips: names(commandes, (c) => c.client, () => go("attente")),
    quick: [
      { label: "À prendre", value: pad(aTraiter.length), onClick: () => go("attente") },
      { label: "En cours", value: pad(enCours.length), onClick: () => go("encours") },
      { label: "Transit", value: pad(aChargerTransit.length), onClick: () => go("transit_dashboard") },
      { label: "Livrées", value: pad(livrees.length), onClick: () => go("bl") },
    ],
  };
  return <RoleOverview model={model} />;
}

export function ViewProjetsBoard() {
  const data = useDonneesAu();
  const marches = avantPeriode(marchesPourActivite(FILIALE));
  const projets = (data.projetsExtension || []).filter((p: any) => !p.filiale || p.filiale === FILIALE);
  const enCours = projets.filter((p: any) => p.statut === "en_cours");
  const montant = marches.reduce((s, m) => s + (m.montantHT || 0), 0);
  const marge = marches.reduce((s, m) => s + ((m.montantHT || 0) - (m.depensesTotales || 0)), 0);
  const budget = projets.reduce((s: number, p: any) => s + (p.budgetPrevisionnel || 0), 0);
  const margePct = pct(marge, montant);
  const avancement = enCours.length ? Math.round(enCours.reduce((s: number, p: any) => s + avancementProjet(p), 0) / enCours.length) : 0;
  const inter = marches.filter((m) => m.financePar && m.financePar !== m.attributaire);
  const montantMois = seriesByMonth(marches, (m) => m.dateCreation || m.annee, (m) => m.montantHT || 0);
  const margeMois = seriesByMonth(marches, (m) => m.dateCreation || m.annee, (m) => (m.montantHT || 0) - (m.depensesTotales || 0));
  const projetsMois = seriesByMonth(projets, dateOf);
  const model: RoleOverviewModel = {
    kicker: "Projets et marchés",
    attention: enCours.length
      ? `${enCours.length} projet${enCours.length > 1 ? "s" : ""} d'extension en cours, avancement moyen ${avancement}%.`
      : `${marches.length} marché${marches.length > 1 ? "s" : ""} au registre.`,
    today: data.today,
    filterLabel: "Marchés DC Energy",
    bar: pct(inter.length, marches.length),
    primary: {
      title: "Marge des marchés",
      good: margePct >= 15,
      big: fmtPct(margePct),
      sub: `Montant HT ${fmtGNF(montant)}`,
      progress: Math.max(0, margePct),
      leftLabel: "Marchés",
      leftValue: marches.length,
      rightLabel: "En cours",
      rightValue: enCours.length,
    },
    gauge: {
      title: "Avancement des projets",
      value: avancement,
      leftLabel: "Projets",
      leftValue: enCours.length,
      rightLabel: "Budget",
      rightValue: fmtM(budget),
    },
    trend: {
      title: "Financements croisés",
      good: true,
      big: big(pct(inter.length, marches.length)),
      sideLabel: "Inter-filiales",
      sideValue: `${inter.length} marché${inter.length > 1 ? "s" : ""}`,
      values: projetsMois.values,
      labels: projetsMois.labels,
      formatValue: (v) => `${v} projet${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Croisés", value: inter.length },
        { label: "Projets", value: enCours.length },
        { label: "Marchés", value: marches.length },
      ],
    },
    bars: {
      title: "Montant des marchés",
      good: montant > 0,
      big: big(margePct),
      sideLabel: "HT cumulé",
      sideValue: fmtM(montant),
      values: montantMois.values,
      labels: montantMois.labels,
      formatValue: (v) => `${fmtM(v)} GNF`,
      minis: [
        { label: "Marchés", value: marches.length },
        { label: "Marge", value: fmtM(marge) },
        { label: "Budget", value: fmtM(budget) },
      ],
    },
    volumes: {
      title: "Marge nette",
      good: marge >= 0,
      big: big(Math.max(0, margePct)),
      sideLabel: "Marge",
      sideValue: fmtGNF(marge),
      values: margeMois.values,
      labels: margeMois.labels,
      formatValue: (v) => `${fmtM(v)} GNF`,
      minis: [
        { label: "Marge", value: fmtM(marge) },
        { label: "Projets", value: enCours.length },
        { label: "Marchés", value: marches.length },
      ],
    },
    rows: [
      { label: "Marchés HT", value: fmtGNF(montant) },
      { label: "Marge nette", value: fmtGNF(marge) },
      { label: "Projets en cours", value: n(enCours.length) },
      { label: "Budget projets", value: fmtGNF(budget) },
    ],
    suggestions: [
      { q: "Projets en cours ?", a: enCours.length ? `${enCours.length} projet(s), avancement moyen ${avancement}%.` : "Aucun projet d'extension en cours." },
      { q: "Marge des marchés ?", a: `${fmtGNF(marge)} de marge sur ${fmtGNF(montant)} HT.` },
      { q: "Financements croisés ?", a: `${inter.length} marché(s) financé(s) par une autre filiale.` },
    ],
    chips: names(enCours.length ? enCours : marches, (row) => row.nom || row.intitule, () => go("pm_projets")),
    quick: [
      { label: "Marchés", value: pad(marches.length), onClick: () => go("pm_marches") },
      { label: "Projets", value: pad(enCours.length), onClick: () => go("pm_projets") },
      { label: "Marge", value: fmtM(marge), onClick: () => go("pm_rentabilite") },
    ],
  };
  return <RoleOverview model={model} />;
}

export function ViewSGBoard() {
  const data = useDonneesAu();
  const archives = scoped(data.archives || []);
  const courrier = scoped(data.courrier || []);
  const pv = scoped(data.procesVerbaux || []);
  const impressions = scoped(data.demandesImpression || []);
  const notes = scoped(data.notesService || []);
  const enAttente = impressions.filter((d: any) => d.statut === "en_attente");
  const traitees = impressions.filter((d: any) => d.statut && d.statut !== "en_attente");
  const traitePct = pct(traitees.length, impressions.length);
  const courrierMois = seriesByMonth(courrier, dateOf);
  const attenteMois = seriesByMonth(enAttente, dateOf);
  const archiveMois = seriesByMonth(archives, dateOf);
  const model: RoleOverviewModel = {
    kicker: "Secrétariat général",
    attention: enAttente.length
      ? `${enAttente.length} impression${enAttente.length > 1 ? "s" : ""} en attente de traitement.`
      : `${courrier.length} courrier${courrier.length > 1 ? "s" : ""} et ${archives.length} archive${archives.length > 1 ? "s" : ""}.`,
    today: data.today,
    filterLabel: "Courrier, archives, impressions",
    bar: pct(enAttente.length, impressions.length),
    primary: {
      title: "Impressions traitées",
      good: enAttente.length === 0,
      big: fmtPct(traitePct),
      sub: `${impressions.length} demande${impressions.length > 1 ? "s" : ""} au total`,
      progress: traitePct,
      leftLabel: "Traitées",
      leftValue: traitees.length,
      rightLabel: "En attente",
      rightValue: enAttente.length,
    },
    gauge: {
      title: "Courrier enregistré",
      value: pct(courrier.length, courrier.length + archives.length),
      leftLabel: "Courriers",
      leftValue: courrier.length,
      rightLabel: "Archives",
      rightValue: archives.length,
    },
    trend: {
      title: "Impressions en attente",
      good: enAttente.length === 0,
      big: big(pct(enAttente.length, impressions.length)),
      sideLabel: "En file",
      sideValue: `${enAttente.length} demande${enAttente.length > 1 ? "s" : ""}`,
      values: attenteMois.values,
      labels: attenteMois.labels,
      formatValue: (v) => `${v} demande${v > 1 ? "s" : ""}`,
      minis: [
        { label: "En attente", value: enAttente.length },
        { label: "PV", value: pv.length },
        { label: "Notes", value: notes.length },
      ],
    },
    bars: {
      title: "Courrier",
      good: true,
      big: big(pct(courrier.length, Math.max(1, courrier.length + enAttente.length))),
      sideLabel: "Enregistrés",
      sideValue: `${courrier.length} courrier${courrier.length > 1 ? "s" : ""}`,
      values: courrierMois.values,
      labels: courrierMois.labels,
      formatValue: (v) => `${v} courrier${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Courriers", value: courrier.length },
        { label: "PV", value: pv.length },
        { label: "Notes", value: notes.length },
      ],
    },
    volumes: {
      title: "Archives",
      good: true,
      big: big(pct(archives.length, archives.length + courrier.length)),
      sideLabel: "Classées",
      sideValue: `${archives.length} document${archives.length > 1 ? "s" : ""}`,
      values: archiveMois.values,
      labels: archiveMois.labels,
      formatValue: (v) => `${v} archive${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Archives", value: archives.length },
        { label: "Courriers", value: courrier.length },
        { label: "Impressions", value: impressions.length },
      ],
    },
    rows: [
      { label: "Archives", value: n(archives.length) },
      { label: "Courriers", value: n(courrier.length) },
      { label: "Procès-verbaux", value: n(pv.length) },
      { label: "Impressions en attente", value: n(enAttente.length), warn: enAttente.length > 0 },
    ],
    suggestions: [
      { q: "Impressions en attente ?", a: enAttente.length ? `${enAttente.length} demande(s) à traiter.` : "Aucune impression en attente." },
      { q: "Courrier récent ?", a: `${courrier.length} courrier(s) enregistré(s).` },
      { q: "Archives ?", a: `${archives.length} document(s) classé(s).` },
    ],
    chips: names(courrier, (c) => c.objet, () => go("sg_courrier")),
    quick: [
      { label: "Impressions", value: pad(enAttente.length), onClick: () => go("sg_impressions") },
      { label: "Courrier", value: pad(courrier.length), onClick: () => go("sg_courrier") },
      { label: "Archives", value: pad(archives.length), onClick: () => go("sg_archives") },
    ],
  };
  return <RoleOverview model={model} />;
}

export function ViewRHBoard() {
  const data = useDonneesAu();
  const employes = data.employes || [];
  const conges = data.conges || [];
  const pointages = data.pointages || [];
  const contrats = data.contratsTravail || [];
  const valides = employes.filter((e: any) => e.statutValidationDG === "valide");
  const aValider = employes.filter((e: any) => e.statutValidationDG === "attente_controle_interne" || e.statutValidationDG === "attente_dg");
  const congesAttente = conges.filter((c: any) => c.statut === "attente_dg" || c.statut === "attente_controle_interne");
  const retards = pointages.filter((p: any) => p.type === "retard");
  const absences = pointages.filter((p: any) => p.type === "absence");
  const minutes = retards.reduce((s: number, p: any) => s + (Number(p.minutesRetard) || 0), 0);
  const contratsProches = contrats.filter((c: any) => {
    if (!c.dateFin) return false;
    const jours = (new Date(c.dateFin).getTime() - Date.now()) / 86400000;
    return jours >= 0 && jours <= 30;
  });
  const soldeBas = employes.filter((e: any) => Number(e.soldeConges) <= 5);
  const presence = pct(pointages.length - retards.length - absences.length, pointages.length);
  const validePct = pct(valides.length, employes.length);
  const retardMois = seriesByMonth(retards, dateOf);
  const congeMois = seriesByMonth(conges, dateOf, (c) => Number(c.jours) || 1);
  const absenceMois = seriesByMonth(absences, dateOf);
  const model: RoleOverviewModel = {
    kicker: "Ressources humaines",
    attention: congesAttente.length
      ? `${congesAttente.length} demande${congesAttente.length > 1 ? "s" : ""} de congé en attente.`
      : retards.length
        ? `${retards.length} retard${retards.length > 1 ? "s" : ""}, ${minutes} minutes au total.`
        : `${employes.length} employé${employes.length > 1 ? "s" : ""} au registre.`,
    today: data.today,
    filterLabel: "Effectifs, congés, pointage",
    bar: pct(retards.length + absences.length, pointages.length),
    primary: {
      title: "Employés validés",
      good: aValider.length === 0,
      big: fmtPct(validePct),
      sub: `${employes.length} dossier${employes.length > 1 ? "s" : ""} employé${employes.length > 1 ? "s" : ""}`,
      progress: validePct,
      leftLabel: "Validés",
      leftValue: valides.length,
      rightLabel: "À valider",
      rightValue: aValider.length,
    },
    gauge: {
      title: "Assiduité",
      value: presence,
      leftLabel: "Retards",
      leftValue: retards.length,
      rightLabel: "Absences",
      rightValue: absences.length,
    },
    trend: {
      title: "Retards",
      good: retards.length === 0,
      big: big(pct(retards.length, pointages.length)),
      sideLabel: "Minutes",
      sideValue: `${minutes} min`,
      values: retardMois.values,
      labels: retardMois.labels,
      formatValue: (v) => `${v} retard${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Retards", value: retards.length },
        { label: "Absences", value: absences.length },
        { label: "Minutes", value: minutes },
      ],
    },
    bars: {
      title: "Congés demandés",
      good: congesAttente.length === 0,
      big: big(pct(conges.length - congesAttente.length, conges.length)),
      sideLabel: "En attente",
      sideValue: `${congesAttente.length} demande${congesAttente.length > 1 ? "s" : ""}`,
      values: congeMois.values,
      labels: congeMois.labels,
      formatValue: (v) => `${v} jour${v > 1 ? "s" : ""}`,
      minis: [
        { label: "En attente", value: congesAttente.length },
        { label: "Soldes bas", value: soldeBas.length },
        { label: "Demandes", value: conges.length },
      ],
    },
    volumes: {
      title: "Absences",
      good: absences.length === 0,
      big: big(pct(absences.length, pointages.length)),
      sideLabel: "Enregistrées",
      sideValue: `${absences.length} absence${absences.length > 1 ? "s" : ""}`,
      values: absenceMois.values,
      labels: absenceMois.labels,
      formatValue: (v) => `${v} absence${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Absences", value: absences.length },
        { label: "Contrats < 30 j", value: contratsProches.length },
        { label: "Performances", value: (data.performances || []).length },
      ],
    },
    rows: [
      { label: "Employés", value: n(employes.length) },
      { label: "Congés en attente", value: n(congesAttente.length) },
      { label: "Retards", value: `${retards.length} · ${minutes} min` },
      { label: "Contrats < 30 jours", value: n(contratsProches.length), warn: contratsProches.length > 0 },
    ],
    suggestions: [
      { q: "Congés en attente ?", a: congesAttente.length ? `${congesAttente.length} demande(s) à traiter.` : "Aucune demande de congé en attente." },
      { q: "Retards ?", a: retards.length ? `${retards.length} retard(s), ${minutes} minutes.` : "Aucun retard enregistré." },
      { q: "Contrats qui expirent ?", a: contratsProches.length ? `${contratsProches.length} contrat(s) se terminent sous 30 jours.` : "Aucun contrat n'expire sous 30 jours." },
    ],
    chips: names(employes, (e) => e.nom || e.prenom, () => go("rh_effectifs")),
    quick: [
      { label: "Congés", value: pad(congesAttente.length), onClick: () => go("rh_conges") },
      { label: "Retards", value: pad(retards.length), onClick: () => go("rh_pointage") },
      { label: "Dossiers", value: pad(aValider.length), onClick: () => go("rh_dossiers") },
    ],
  };
  return <RoleOverview model={model} />;
}

export function ViewTransitaireBoard() {
  const data = useDonneesAu();
  const rows: { c: any; ct: any }[] = [];
  scoped<any>(data.commandesClients || []).forEach((c) => {
    (c.citernes || []).forEach((ct: any) => { if (ct.quantite) rows.push({ c, ct }); });
  });
  const aCharger = rows.filter((r) => r.ct.statut !== "chargee" && r.ct.statut !== "en_livraison" && r.ct.statut !== "livree" && (r.c.statut === "en_cours" || r.c.statut === "attente_operations"));
  const charges = rows.filter((r) => r.ct.statut === "chargee" || r.ct.statut === "en_livraison" || r.ct.statut === "livree");
  const litresCharges = charges.reduce((s, r) => s + parseLitres(r.ct.quantite), 0);
  const litresAttente = aCharger.reduce((s, r) => s + parseLitres(r.ct.quantite), 0);
  const chargePct = pct(charges.length, rows.length);
  const litresMois = seriesByMonth(charges, (r) => dateOf(r.c) || dateOf(r.ct), (r) => parseLitres(r.ct.quantite));
  const attenteMois = seriesByMonth(aCharger, (r) => dateOf(r.c));
  const volumeMois = seriesByMonth(charges, (r) => dateOf(r.c));
  const model: RoleOverviewModel = {
    kicker: "Transit et chargement",
    attention: aCharger.length
      ? `${aCharger.length} bon${aCharger.length > 1 ? "s" : ""} à charger, ${fmtLitres(litresAttente)}.`
      : `${charges.length} bon${charges.length > 1 ? "s" : ""} déjà chargé${charges.length > 1 ? "s" : ""}.`,
    today: data.today,
    filterLabel: "Bons de chargement",
    bar: pct(aCharger.length, rows.length),
    primary: {
      title: "Bons chargés",
      good: aCharger.length === 0,
      big: fmtPct(chargePct),
      sub: "Aucun montant n'est affiché sur cet écran",
      progress: chargePct,
      leftLabel: "Chargés",
      leftValue: charges.length,
      rightLabel: "À charger",
      rightValue: aCharger.length,
    },
    gauge: {
      title: "Citernes suivies",
      value: chargePct,
      leftLabel: "Chargées",
      leftValue: charges.length,
      rightLabel: "À charger",
      rightValue: aCharger.length,
    },
    trend: {
      title: "Bons encore à charger",
      good: aCharger.length === 0,
      big: big(pct(aCharger.length, rows.length)),
      sideLabel: "En attente",
      sideValue: `${aCharger.length} bon${aCharger.length > 1 ? "s" : ""}`,
      values: attenteMois.values,
      labels: attenteMois.labels,
      formatValue: (v) => `${v} bon${v > 1 ? "s" : ""}`,
      minis: [
        { label: "À charger", value: aCharger.length },
        { label: "Chargés", value: charges.length },
        { label: "Citernes", value: rows.length },
      ],
    },
    bars: {
      title: "Litres chargés",
      good: chargePct >= 60,
      big: big(chargePct),
      sideLabel: "Chargés",
      sideValue: fmtLitres(litresCharges),
      values: litresMois.values,
      labels: litresMois.labels,
      formatValue: (v) => fmtLitres(v),
      minis: [
        { label: "Chargés", value: fmtLitres(litresCharges) },
        { label: "À charger", value: fmtLitres(litresAttente) },
        { label: "Bons", value: charges.length },
      ],
    },
    volumes: {
      title: "Chargements",
      good: chargePct >= 60,
      big: big(chargePct),
      sideLabel: "Déjà chargés",
      sideValue: `${charges.length} bon${charges.length > 1 ? "s" : ""}`,
      values: volumeMois.values,
      labels: volumeMois.labels,
      formatValue: (v) => `${v} chargement${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Chargés", value: charges.length },
        { label: "À charger", value: aCharger.length },
        { label: "Citernes", value: rows.length },
      ],
    },
    rows: [
      { label: "À charger", value: n(aCharger.length) },
      { label: "Déjà chargés", value: n(charges.length) },
      { label: "Litres chargés", value: fmtLitres(litresCharges) },
      { label: "Litres en attente", value: fmtLitres(litresAttente), warn: aCharger.length > 0 },
    ],
    suggestions: [
      { q: "Bons à charger ?", a: aCharger.length ? `${aCharger.length} bon(s), ${fmtLitres(litresAttente)}.` : "Aucun bon en attente de chargement." },
      { q: "Déjà chargés ?", a: `${charges.length} bon(s), ${fmtLitres(litresCharges)}.` },
      { q: "Citernes suivies ?", a: `${rows.length} citerne(s) rattachée(s) à une commande.` },
    ],
    chips: names(aCharger.length ? aCharger : charges, (r) => r.c.client, () => go("bons_a_charger")),
    quick: [
      { label: "À charger", value: pad(aCharger.length), onClick: () => go("bons_a_charger") },
      { label: "Chargés", value: pad(charges.length), onClick: () => go("bons_charges") },
      { label: "Litres", value: fmtLitres(litresCharges), onClick: () => go("bons_charges") },
    ],
  };
  return <RoleOverview model={model} />;
}

export function ViewAdminBoard() {
  const data = useDonneesAu();
  const comptes: any[] = data.profilesComptes || [];
  const actifs = comptes.filter((c) => c.actif !== false);
  const inactifs = comptes.filter((c) => c.actif === false);
  const linked = new Set(comptes.map((c) => c.employee_id).filter(Boolean));
  const employes = (data.employes || []).filter((e: any) => e.statutValidationDG === "valide");
  const sansCompte = employes.filter((e: any) => !linked.has(e.id));
  const parRole = comptes.reduce((acc: Record<string, number>, c) => {
    const key = DIRECTION_LABELS[c.role] || c.role || "Autre";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const labels = Object.keys(parRole);
  const values = labels.map((label) => parRole[label]);
  const couvert = pct(actifs.length, comptes.length);
  const avecCompte = pct(employes.length - sansCompte.length, employes.length);
  const creations = seriesByMonth(comptes, (c) => c.created_at || c.dateCreation);
  const model: RoleOverviewModel = {
    kicker: "Administration du système",
    attention: sansCompte.length
      ? `${sansCompte.length} employé${sansCompte.length > 1 ? "s" : ""} validé${sansCompte.length > 1 ? "s" : ""} sans compte de connexion.`
      : inactifs.length
        ? `${inactifs.length} compte${inactifs.length > 1 ? "s" : ""} désactivé${inactifs.length > 1 ? "s" : ""}.`
        : `${actifs.length} compte${actifs.length > 1 ? "s" : ""} actif${actifs.length > 1 ? "s" : ""}.`,
    today: data.today,
    filterLabel: "Comptes et accès",
    bar: pct(inactifs.length + sansCompte.length, comptes.length + employes.length),
    primary: {
      title: "Comptes actifs",
      good: inactifs.length === 0,
      big: fmtPct(couvert),
      sub: `${comptes.length} compte${comptes.length > 1 ? "s" : ""} au total`,
      progress: couvert,
      leftLabel: "Actifs",
      leftValue: actifs.length,
      rightLabel: "Désactivés",
      rightValue: inactifs.length,
    },
    gauge: {
      title: "Employés avec un compte",
      value: avecCompte,
      leftLabel: "Avec compte",
      leftValue: employes.length - sansCompte.length,
      rightLabel: "Sans compte",
      rightValue: sansCompte.length,
    },
    trend: {
      title: "Comptes à régulariser",
      good: sansCompte.length === 0 && inactifs.length === 0,
      big: big(pct(sansCompte.length, employes.length)),
      sideLabel: "Sans connexion",
      sideValue: `${sansCompte.length} employé${sansCompte.length > 1 ? "s" : ""}`,
      values: creations.values,
      labels: creations.labels,
      formatValue: (v) => `${v} compte${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Sans compte", value: sansCompte.length },
        { label: "Désactivés", value: inactifs.length },
        { label: "Actifs", value: actifs.length },
      ],
    },
    bars: {
      title: "Comptes par direction",
      good: labels.length > 1,
      big: big(couvert),
      sideLabel: "Directions",
      sideValue: `${labels.length} direction${labels.length > 1 ? "s" : ""}`,
      values,
      labels,
      formatValue: (v) => `${v} compte${v > 1 ? "s" : ""}`,
      minis: labels.slice(0, 3).map((label) => ({ label, value: parRole[label] })),
    },
    volumes: {
      title: "Ouvertures de comptes",
      good: sansCompte.length === 0,
      big: big(avecCompte),
      sideLabel: "Actifs",
      sideValue: `${actifs.length} compte${actifs.length > 1 ? "s" : ""}`,
      values: creations.values,
      labels: creations.labels,
      formatValue: (v) => `${v} ouverture${v > 1 ? "s" : ""}`,
      minis: [
        { label: "Actifs", value: actifs.length },
        { label: "Désactivés", value: inactifs.length },
        { label: "Sans compte", value: sansCompte.length },
      ],
    },
    rows: [
      { label: "Comptes actifs", value: n(actifs.length) },
      { label: "Comptes désactivés", value: n(inactifs.length) },
      { label: "Employés validés", value: n(employes.length) },
      { label: "Sans compte", value: n(sansCompte.length), warn: sansCompte.length > 0 },
    ],
    suggestions: [
      { q: "Comptes désactivés ?", a: inactifs.length ? `${inactifs.length} compte(s) désactivé(s).` : "Tous les comptes sont actifs." },
      { q: "Employés sans connexion ?", a: sansCompte.length ? `${sansCompte.length} employé(s) validé(s) n'ont pas de compte.` : "Chaque employé validé a un compte." },
      { q: "Directions couvertes ?", a: `${labels.length} direction(s) ont au moins un compte.` },
    ],
    chips: labels.slice(0, 6).map((label) => ({ key: label, label, onClick: () => go("administration") })),
    quick: [
      { label: "Actifs", value: pad(actifs.length), onClick: () => go("administration") },
      { label: "Désactivés", value: pad(inactifs.length), onClick: () => go("administration") },
      { label: "Sans compte", value: pad(sansCompte.length), onClick: () => go("administration") },
    ],
  };
  return <RoleOverview model={model} />;
}
