import { DATA, useData, scoped, currentFiliale } from "@/store/data";
import { fmtGNF } from "@/lib/format";
import { Panel } from "@/components/kit";

export function computeSIG() {
  const paiements = scoped(DATA.paiements);
  const creances = scoped(DATA.creances);
  const ft = DATA.facturesTransport || [];
  const gapdList = DATA.gapd || [];

  const CA = creances.reduce((s: number, c: any) => s + c.montant, 0);
  const achatsConsommes = paiements.filter((p: any) => p.categorie === "marchandises" || p.categorie === "consommations").reduce((s: number, p: any) => s + p.montant, 0);
  const margeCommerciale = CA - achatsConsommes;
  const chargesExternes = paiements.filter((p: any) => p.categorie === "fournitures").reduce((s: number, p: any) => s + p.montant, 0) + ft.reduce((s: number, f: any) => s + f.montant, 0);
  const valeurAjoutee = margeCommerciale - chargesExternes;
  const ebe = valeurAjoutee;
  const chargesFinancieresGapd = gapdList.reduce((s: number, g: any) => s + Math.round(g.montant * (g.tauxPct || 0) / 100), 0);
  const autresChargesFin = (DATA.chargesFinancieres || []).reduce((s: number, c: any) => s + (Number(c.montant) || 0), 0);
  const resultatFinancier = -(chargesFinancieresGapd + autresChargesFin);
  const resultatCourant = ebe + resultatFinancier;
  const resultatNet = resultatCourant;

  return { CA, achatsConsommes, margeCommerciale, chargesExternes, valeurAjoutee, ebe, chargesFinancieresGapd, autresChargesFin, resultatFinancier, resultatCourant, resultatNet };
}

export function sigRow(label: string, value: number, opts?: { bold?: boolean }) {
  const o = opts || {};
  return (
    <div className="stat-row" style={o.bold ? { fontWeight: 700, borderTop: "1.5px solid var(--gray-200)", paddingTop: 10, marginTop: 2 } : undefined}>
      <span>{label}</span>
      <span className={`v ${value < 0 ? "neg" : "pos"}`}>{fmtGNF(value)}</span>
    </div>
  );
}

export function ViewComptable_reportingFinancier() {
  const data = useData();
  const sig = computeSIG();
  const scopeLabel = currentFiliale();

  const demandes = scoped(data.demandes);
  const paiements = scoped(data.paiements);
  const commandesClients = scoped(data.commandesClients);
  const opportunites = scoped(data.opportunites);
  const contrats = scoped(data.contrats || []);
  const creances = scoped(data.creances);

  const delaiMoyenAchats = demandes.length ? Math.round(demandes.reduce((s: number, d: any) => s + (d.jours || 0), 0) / demandes.length) : 0;
  const montantEngageAchats = demandes.reduce((s: number, d: any) => s + (d.montant || 0), 0);
  const montantPayeCompta = paiements.filter((p: any) => p.statut === "payee").reduce((s: number, p: any) => s + p.montant, 0);
  const creancesRetard = creances.filter((c: any) => c.retard > 0);
  const dossiersVerifiesCI = paiements.filter((p: any) => ["attente_dg", "autorisee", "payee"].includes(p.statut)).length;
  const anomaliesCI = paiements.filter((p: any) => p.ecart).length;
  const caRealiseCommercial = commandesClients.filter((c: any) => c.statut === "livree").reduce((s: number, c: any) => s + (c.montant || 0), 0);
  const contratsSignes = contrats.filter((c: any) => c.statut === "signe").length;
  const commandesEnCoursOps = commandesClients.filter((c: any) => c.statut === "en_cours").length;
  const blLivresOps = commandesClients.reduce((s: number, c: any) => s + (c.citernes || []).filter((ct: any) => ct.livre).length, 0);

  return (
    <>
      <Panel title="Solde intermédiaire de gestion (SIG)" count={`${scopeLabel} — période en cours`}>
        <div className="rowsub" style={{ marginBottom: 14 }}>Calculé à partir des données réellement enregistrées dans l'outil (ventes facturées, achats, transport, frais financiers GAPD). Les charges de personnel, amortissements, éléments exceptionnels et impôts ne sont pas encore suivis dans l'application — les lignes EBE et Résultat net ci-dessous sont donc des approximations à affiner ensemble.</div>
        {sigRow("Chiffre d'affaires (factures clients)", sig.CA)}
        {sigRow("− Achats consommés (marchandises & consommations)", -sig.achatsConsommes)}
        {sigRow("= Marge commerciale", sig.margeCommerciale, { bold: true })}
        {sigRow("− Charges externes (fournitures & transport)", -sig.chargesExternes)}
        {sigRow("= Valeur ajoutée", sig.valeurAjoutee, { bold: true })}
        <div className="rowsub" style={{ margin: "4px 0 4px 12px" }}>− Charges de personnel : <i>non suivies dans l'outil</i></div>
        {sigRow("= EBE (hors charges de personnel)", sig.ebe, { bold: true })}
        {sigRow("− Charges financières (GAPD)", -sig.chargesFinancieresGapd)}
        {sig.autresChargesFin > 0 ? sigRow("− Autres charges financières", -sig.autresChargesFin) : null}
        {sigRow("= Résultat courant avant impôt", sig.resultatCourant, { bold: true })}
        <div className="rowsub" style={{ margin: "4px 0 4px 12px" }}>± Résultat exceptionnel · − Impôt sur les bénéfices : <i>non suivis dans l'outil</i></div>
        {sigRow("≈ Résultat net (approximatif)", sig.resultatNet, { bold: true })}
      </Panel>

      <Panel title="Rapports de toutes les directions" count="Indicateurs choisis pour le moment — à ajuster ensemble">
        <div className="report-grid">
          <div className="report-card">
            <div className="report-card-title">Direction des Achats</div>
            <div className="stat-row"><span>Demandes actives</span><span className="v">{demandes.length}</span></div>
            <div className="stat-row"><span>Montant engagé</span><span className="v">{fmtGNF(montantEngageAchats)}</span></div>
            <div className="stat-row"><span>Délai moyen de traitement</span><span className="v">{delaiMoyenAchats} jour{delaiMoyenAchats > 1 ? "s" : ""}</span></div>
          </div>
          <div className="report-card">
            <div className="report-card-title">Comptabilité</div>
            <div className="stat-row"><span>Montant payé</span><span className="v">{fmtGNF(montantPayeCompta)}</span></div>
            <div className="stat-row"><span>Créances en retard</span><span className="v">{creancesRetard.length} ({fmtGNF(creancesRetard.reduce((s: number, c: any) => s + c.montant, 0))})</span></div>
            <div className="stat-row"><span>Dossiers GAPD actifs</span><span className="v">{(data.gapd || []).length}</span></div>
          </div>
          <div className="report-card">
            <div className="report-card-title">Contrôle Interne</div>
            <div className="stat-row"><span>Dossiers vérifiés conformes</span><span className="v">{dossiersVerifiesCI}</span></div>
            <div className="stat-row"><span>Anomalies détectées</span><span className={`v ${anomaliesCI > 0 ? "neg" : ""}`}>{anomaliesCI}</span></div>
          </div>
          <div className="report-card">
            <div className="report-card-title">Commercial</div>
            <div className="stat-row"><span>CA réalisé (commandes livrées)</span><span className="v pos">{fmtGNF(caRealiseCommercial)}</span></div>
            <div className="stat-row"><span>Pipeline actif</span><span className="v">{opportunites.filter((o: any) => o.etape !== "gagne" && o.etape !== "perdu").length}</span></div>
            <div className="stat-row"><span>Contrats signés</span><span className="v">{contratsSignes}</span></div>
          </div>
          <div className="report-card">
            <div className="report-card-title">Opérations</div>
            <div className="stat-row"><span>Commandes en cours</span><span className="v">{commandesEnCoursOps}</span></div>
            <div className="stat-row"><span>BL livrés</span><span className="v">{blLivresOps}</span></div>
          </div>
        </div>
      </Panel>
    </>
  );
}
