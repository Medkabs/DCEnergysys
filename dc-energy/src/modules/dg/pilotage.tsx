import { useMemo } from "react";
import { fmtPct, pct } from "@/components/crmCharts";
import { RoleOverview, seriesByMonth } from "@/components/roleOverview";
import { fmtGNF, fmtLitres, fmtM, parseLitres } from "@/lib/format";
import { dossierEnRetard } from "@/store/appConfig";
import { scoped } from "@/store/data";
import { useDonneesAu } from "@/store/periode";
import { go, useSession } from "@/store/session";
import { computeSIG } from "@/modules/finance";

function canGo(menu: any[] | undefined, id: string) {
  return !!menu?.some((g) => g.items.some((it: any) => it.id === id));
}

export function ViewPilotage() {
  const data = useDonneesAu();
  const { role } = useSession();
  const menu = role?.menu;
  const jump = (id: string) => { if (canGo(menu, id)) go(id); };

  const commandes = scoped(data.commandesClients);
  const demandes = scoped(data.demandes);
  const paiements = scoped(data.paiements);
  const creances = scoped(data.creances);
  const opportunites = scoped(data.opportunites);
  const stock = data.stockCarburant || { Gasoil: 0, Essence: 0 };
  const sig = computeSIG();

  const livrees = commandes.filter((c: any) => c.statut === "livree");
  const encours = commandes.filter((c: any) => !["livree", "rejetee_client", "refusee_seuil", "refusee_bc", "refusee_dg"].includes(c.statut));
  const caLivre = livrees.reduce((s: number, c: any) => s + (c.montant || 0), 0);
  const litresLivres = livrees.reduce((s: number, c: any) => s + parseLitres(c.quantite), 0);
  const caObjectif = data.stats?.caObjectif || 0;
  const objectifPct = pct(caLivre, caObjectif || caLivre || 1);

  const stockTotal = (stock.Gasoil || 0) + (stock.Essence || 0);
  const stockCap = Math.max(stockTotal, 800000);
  const stockPct = pct(stockTotal, stockCap);

  const creancesOuvertes = creances.filter((c: any) => c.statut !== "encaissee");
  const creancesRetard = creancesOuvertes.filter((c: any) => (c.retard || 0) > 0);
  const anomaliePct = pct(creancesRetard.length + demandes.filter((d: any) => dossierEnRetard(d.jours)).length, Math.max(1, creancesOuvertes.length + demandes.length));

  const attente = demandes.filter((d: any) => d.statut === "attente_dg" || d.statut === "attente_validation_dg_fournisseur").length
    + paiements.filter((p: any) => p.statut === "attente_dg").length
    + commandes.filter((c: any) => c.statut === "attente_dg_final").length;

  const caParMois = seriesByMonth(livrees, (c) => c.dateCreation, (c) => c.montant || 0);
  const litresParMois = seriesByMonth(livrees, (c) => c.dateCreation, (c) => parseLitres(c.quantite));
  const refus = commandes.filter((c: any) => ["refusee_seuil", "refusee_bc", "rejetee_client", "refusee_dg"].includes(c.statut));
  const anomalieBars = seriesByMonth(
    [...refus, ...creancesRetard],
    (row) => row.dateCreation || row.dateFacturation || row.echeance,
  );

  const pipeline = opportunites.filter((o: any) => o.etape !== "gagne" && o.etape !== "perdu");
  const gagnees = opportunites.filter((o: any) => o.etape === "gagne").length;
  const convertPct = pct(gagnees, Math.max(1, gagnees + opportunites.filter((o: any) => o.etape === "perdu").length));
  const livraisonPct = pct(livrees.length, Math.max(1, commandes.length));

  const attention = attente > 0
    ? `${attente} dossier${attente > 1 ? "s" : ""} attend${attente > 1 ? "ent" : ""} une décision de la Direction.`
    : creancesRetard.length
      ? `${creancesRetard.length} créance${creancesRetard.length > 1 ? "s" : ""} en retard, pour ${fmtM(creancesRetard.reduce((s: number, c: any) => s + c.montant, 0))} GNF.`
      : `Stock ${fmtLitres(stockTotal)} · CA livré ${fmtM(caLivre)} GNF · ${commandes.length} commande${commandes.length > 1 ? "s" : ""}.`;

  const insights = [
    { q: "Où en est le stock ?", a: `Gasoil ${fmtLitres(stock.Gasoil || 0)} · Essence ${fmtLitres(stock.Essence || 0)} · total ${fmtLitres(stockTotal)}.` },
    { q: "Créances en retard ?", a: creancesRetard.length ? `${creancesRetard.length} facture(s) en retard pour ${fmtM(creancesRetard.reduce((s: number, c: any) => s + c.montant, 0))} GNF.` : "Aucune créance en retard." },
    { q: "Décisions en attente ?", a: `${attente} dossier(s) attendent une validation (achats, paiements, commandes).` },
  ];

  const clients = useMemo(() => {
    const names = Array.from(new Set(commandes.map((c: any) => c.client).filter(Boolean))) as string[];
    return names.slice(0, 6);
  }, [commandes]);
  const creancesMontant = creancesOuvertes.reduce((s: number, c: any) => s + c.montant, 0);
  const n = (v: number) => String(v);

  return (
    <RoleOverview model={{
      kicker: "Données de tous les clients",
      attention,
      today: data.today,
      filterLabel: "Tous les partenaires",
      bar: anomaliePct,
      primary: {
        title: "Commandes livrées",
        good: objectifPct >= 60,
        big: fmtPct(objectifPct),
        sub: `Objectif CA ${caObjectif ? fmtM(caObjectif) : "—"} · réalisé ${fmtM(caLivre)} GNF`,
        progress: objectifPct,
        leftLabel: "Livrées",
        leftValue: livrees.length,
        rightLabel: "En cours",
        rightValue: encours.length,
      },
      gauge: {
        title: "Stock carburant",
        value: stockPct,
        leftLabel: "Gasoil",
        leftValue: fmtLitres(stock.Gasoil || 0).replace(" L", ""),
        rightLabel: "Essence",
        rightValue: fmtLitres(stock.Essence || 0).replace(" L", ""),
      },
      trend: {
        title: "Anomalies & retards",
        good: anomaliePct <= 25,
        big: fmtPct(anomaliePct, 1).replace("%", ""),
        sideLabel: "Créances retard",
        sideValue: `${creancesRetard.length} dossier${creancesRetard.length > 1 ? "s" : ""}`,
        values: anomalieBars.values,
        labels: anomalieBars.labels,
        formatValue: (v) => `${v} dossier${v > 1 ? "s" : ""}`,
        minis: [
          { label: "Retards", value: creancesRetard.length },
          { label: "Attentes", value: attente },
          { label: "Refus", value: refus.length },
        ],
      },
      bars: {
        title: "Utilisation commerciale",
        good: convertPct >= 60,
        big: fmtPct(convertPct, 1).replace("%", ""),
        sideLabel: "Portefeuille",
        sideValue: `${fmtM(pipeline.reduce((s: number, o: any) => s + o.montant, 0))} · Devis / négo`,
        values: caParMois.values,
        labels: caParMois.labels,
        formatValue: (v) => `${fmtM(v)} GNF`,
        minis: [
          { label: "En cours", value: pipeline.length },
          { label: "Gagnées", value: gagnees },
          { label: "Marge", value: fmtM(sig.margeCommerciale) },
        ],
      },
      volumes: {
        title: "Volumes & livraisons",
        good: livraisonPct >= 60,
        big: fmtPct(livraisonPct, 1).replace("%", ""),
        sideLabel: "Volume livré",
        sideValue: fmtLitres(litresLivres),
        values: litresParMois.values,
        labels: litresParMois.labels,
        formatValue: (v) => fmtLitres(v),
        minis: [
          { label: "Livrées", value: livrees.length },
          { label: "En cours", value: encours.length },
          { label: "Marge", value: fmtM(sig.margeCommerciale) },
        ],
      },
      rows: [
        { label: "CA livré", value: `${fmtM(caLivre)} GNF` },
        { label: "Créances ouvertes", value: `${fmtM(creancesMontant)} GNF` },
        { label: "Stock total", value: fmtLitres(stockTotal) },
        { label: "En retard", value: `${creancesRetard.length} facture${creancesRetard.length > 1 ? "s" : ""}`, warn: creancesRetard.length > 0 },
      ],
      suggestions: insights,
      chips: clients.map((name) => ({
        key: name,
        label: name,
        onClick: () => jump(canGo(menu, "clients") ? "clients" : canGo(menu, "commandes_clients") ? "commandes_clients" : "dashboard"),
      })),
      quick: [
        { label: "Décisions", value: n(attente).padStart(2, "0"), onClick: () => jump(canGo(menu, "attente") ? "attente" : "dashboard") },
        { label: "Créances", value: fmtM(creancesMontant), onClick: () => jump(canGo(menu, "recouvrement") ? "recouvrement" : "dashboard") },
        { label: "Résultat", value: fmtGNF(sig.resultatCourant), onClick: () => jump(canGo(menu, "reporting_financier") ? "reporting_financier" : "dashboard") },
      ],
    }} />
  );
}
