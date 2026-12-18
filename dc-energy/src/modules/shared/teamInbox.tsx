/**
 * Files d'équipe Achats / Commercial / Ops / Compta / Transit / RH / PM / SG.
 */
import { useMemo } from "react";
import { getAppConfig } from "@/store/appConfig";
import { DATA, scoped, useData } from "@/store/data";
import { go, useSession } from "@/store/session";
import { fmtGNF } from "@/lib/format";
import { dossierEnRetard } from "@/store/appConfig";
import { Panel, TableWrap, EmptyRow, Kpi, KpiGrid } from "@/components/kit";
import { comptableActionBtn } from "@/modules/comptable/paiements";
import {
  currentIsDirector, departmentMemberIds, directReportIds, isDomainDirector, profileNamesById, scopeByPosition,
} from "@/store/positionAccess";

function ageJours(v: any): number {
  if (typeof v === "number") return Math.max(0, v);
  const t = Date.parse(String(v || ""));
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}

export function ViewAchats_equipe() {
  const data = useData();
  const { role } = useSession();
  const director = currentIsDirector();
  const cfg = getAppConfig();
  const inactiveJ = Math.max(1, Number(cfg.achatsDaInactiveJours) || 5);
  const consultJ = Math.max(1, Number(cfg.achatsConsultationJours) || 7);
  const all = scoped<any>(data.demandes || []);
  const mine = useMemo(() => scopeByPosition(all), [data, role?.positionLevel]);
  const ouvertes = mine.filter((d) => !["cloturee", "rejetee", "supprimee"].includes(d.statut));
  const inactives = ouvertes.filter((d) => ageJours(d.dateCreation || d.jours) >= inactiveJ || dossierEnRetard(d.jours || ageJours(d.dateCreation)));
  const consultationsLentes = ouvertes.filter((d) =>
    d.statut === "consultation_fournisseurs" && (Number(d.jours) || ageJours(d.dateCreation)) >= consultJ);
  const reports = directReportIds();
  const names = profileNamesById();

  return (
    <>
      <Panel
        title={director ? "Pilotage équipe Achats" : "Mes dossiers Achats"}
        sub={director
          ? "Périmètre département : DA ouvertes, inactives, collaborateurs rattachés."
          : "Vos demandes et dossiers non assignés transmis pour traitement."}
      >
        <KpiGrid cols={4}>
          <Kpi label="DA dans mon périmètre" value={ouvertes.length} />
          <Kpi label={`Inactives (≥ ${inactiveJ} j)`} value={inactives.length} tone={inactives.length ? "danger" : undefined} />
          <Kpi label={`Consultation ≥ ${consultJ} j`} value={consultationsLentes.length} tone={consultationsLentes.length ? "danger" : undefined} />
          <Kpi label={director ? "Collaborateurs rattachés" : "Mode"} value={director ? reports.length : "Employé"} />
        </KpiGrid>
      </Panel>
      <Panel title="Demandes d'achat — file" count={ouvertes.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Objet</th><th>Créé par</th><th>Statut</th><th>Montant</th><th>Âge</th><th></th></tr></thead>
            <tbody>
              {ouvertes.length === 0 ? <EmptyRow cols={7}>Aucune DA dans votre périmètre.</EmptyRow> : null}
              {ouvertes.slice(0, 80).map((d: any) => (
                <tr key={d.id} style={inactives.includes(d) || consultationsLentes.includes(d) ? { background: "var(--red-bg)" } : undefined}>
                  <td className="ref">{d.ref}</td>
                  <td className="rowtitle">{d.titre || d.objet || "—"}</td>
                  <td className="rowsub">{d.creePar || d.demandeur || "—"}</td>
                  <td className="rowsub">{d.statut}</td>
                  <td className="amount">{d.montant != null ? fmtGNF(d.montant) : "—"}</td>
                  <td className="rowsub">{d.jours != null ? `${d.jours} j` : `${ageJours(d.dateCreation)} j`}</td>
                  <td><button type="button" className="btn gold sm" onClick={() => go("attente")}>Ouvrir</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      {director && reports.length > 0 ? (
        <Panel title="Équipe rattachée" count={reports.length}>
          <div className="rowsub">{reports.map((id) => names[id] || id).join(" · ")}</div>
          <div className="rowsub" style={{ marginTop: 6 }}>Membres département : {departmentMemberIds().length}</div>
        </Panel>
      ) : null}
    </>
  );
}

export function ViewCommercial_equipe() {
  const data = useData();
  const { role } = useSession();
  const director = currentIsDirector();
  const plafond = Number(getAppConfig().commercialPlafondCommande) || 0;
  const commandes = useMemo(() => scopeByPosition(scoped<any>(data.commandesClients || [])), [data, role?.positionLevel]);
  const opportunités = useMemo(() => scopeByPosition(scoped<any>(data.opportunites || [])), [data, role?.positionLevel]);
  const actives = opportunités.filter((o: any) => o.etape !== "gagne" && o.etape !== "perdu");
  const auDessusPlafond = commandes.filter((c: any) => Number(c.montant) > plafond && !["livree", "rejetee_client", "refusee_seuil", "refusee_bc", "refusee_dg"].includes(c.statut));

  return (
    <>
      <Panel
        title={director ? "Pilotage équipe Commercial" : "Mon portefeuille"}
        sub={director ? "Opportunités et commandes du département." : "Vos opportunités / commandes et dossiers non assignés."}
      >
        <KpiGrid cols={3}>
          <Kpi label="Opportunités actives" value={actives.length} />
          <Kpi label="Commandes (périmètre)" value={commandes.length} />
          <Kpi label={`Au-dessus plafond (${fmtGNF(plafond)})`} value={auDessusPlafond.length} tone={auDessusPlafond.length ? "danger" : undefined} />
        </KpiGrid>
      </Panel>
      <Panel title="Commandes — file" count={commandes.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Client</th><th>Statut</th><th>Montant</th><th>Créé / commercial</th><th></th></tr></thead>
            <tbody>
              {commandes.length === 0 ? <EmptyRow cols={6}>Aucune commande dans votre périmètre.</EmptyRow> : null}
              {commandes.slice(0, 80).map((c: any) => (
                <tr key={c.id} style={Number(c.montant) > plafond ? { background: "var(--gold-light)" } : undefined}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowtitle">{c.client}</td>
                  <td className="rowsub">{c.statut}</td>
                  <td className="amount">{fmtGNF(c.montant || 0)}</td>
                  <td className="rowsub">{c.creePar || c.commercial || "—"}</td>
                  <td><button type="button" className="btn gold sm" onClick={() => go("commandes_clients")}>Ouvrir</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function ViewOperations_equipe() {
  const data = useData();
  const { role } = useSession();
  const director = currentIsDirector();
  const slaH = Math.max(1, Number(getAppConfig().opsPriseEnChargeHeures) || 24);
  const aPrendre = scoped<any>(data.commandesClients || []).filter((c) => c.statut === "attente_operations");
  const encours = useMemo(
    () => scopeByPosition(scoped<any>(data.commandesClients || []).filter((c) => ["en_cours", "attente_operations"].includes(c.statut) || c.statut === "livraison")),
    [data, role?.positionLevel],
  );
  const retards = aPrendre.filter((c) => ageJours(c.dateCreation) * 24 >= slaH || dossierEnRetard(c.jours || ageJours(c.dateCreation)));

  return (
    <>
      <Panel
        title={director ? "Pilotage équipe Opérations" : "Mes prises en charge"}
        sub={director ? `SLA prise en charge : ${slaH} h. Vue département + retards.` : "Commandes à traiter dans votre périmètre."}
      >
        <KpiGrid cols={3}>
          <Kpi label="À prendre en charge" value={aPrendre.length} tone={aPrendre.length ? "danger" : undefined} />
          <Kpi label="En cours (périmètre)" value={encours.length} />
          <Kpi label="Retard SLA" value={retards.length} tone={retards.length ? "danger" : undefined} />
        </KpiGrid>
      </Panel>
      <Panel title="File opérations" count={aPrendre.length + encours.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Client</th><th>Statut</th><th>Âge</th><th></th></tr></thead>
            <tbody>
              {[...aPrendre, ...encours.filter((c) => c.statut !== "attente_operations")].slice(0, 80).map((c: any) => (
                <tr key={c.id} style={retards.includes(c) ? { background: "var(--red-bg)" } : undefined}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowtitle">{c.client}</td>
                  <td className="rowsub">{c.statut}</td>
                  <td className="rowsub">{ageJours(c.dateCreation)} j</td>
                  <td>
                    <button type="button" className="btn gold sm" onClick={() => go(c.statut === "attente_operations" ? "attente" : "encours")}>
                      Ouvrir
                    </button>
                  </td>
                </tr>
              ))}
              {aPrendre.length + encours.length === 0 ? <EmptyRow cols={5}>Aucune commande.</EmptyRow> : null}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function ViewComptable_equipe() {
  const data = useData();
  const { role } = useSession();
  const director = currentIsDirector();
  const cfg = getAppConfig();
  const apRetardJ = Math.max(1, Number(cfg.comptaApRetardJours) || 3);
  const factureJ = Math.max(1, Number(cfg.comptaFactureRetardJours) || 5);
  const rappJ = Math.max(1, Number(cfg.comptaRapprochementJours) || 7);
  const plafond = Number(cfg.comptaPlafondPaiementEmploye) || 0;
  const rappelEch = Math.max(1, Number(cfg.rappelEcheanceJours) || 7);

  const aps = useMemo(() => scopeByPosition(scoped<any>(data.paiements || [])), [data, role?.positionLevel]);
  const attenteCompta = aps.filter((p) => p.statut === "attente_comptable");
  const apRetard = attenteCompta.filter((p) => (Number(p.jours) || ageJours(p.dateCreation || p.dateEmission)) >= apRetardJ);
  const seuils = scoped<any>(data.commandesClients || []).filter((c) => c.statut === "attente_comptable_seuil");
  const chargesNonFacturees = scoped<any>(data.commandesClients || []).filter((c) => {
    const charged = (c.citernes || []).some((ct: any) => ct.statut === "chargee" || ct.statut === "en_livraison" || ct.statut === "livree" || ct.dateChargement);
    if (!charged || c.factureClientRef) return false;
    const dates = (c.citernes || []).map((ct: any) => ct.dateChargement).filter(Boolean);
    const oldest = dates.length ? Math.min(...dates.map((d: string) => Date.parse(String(d).slice(0, 10)) || Date.now())) : Date.now();
    return Math.floor((Date.now() - oldest) / 86400000) >= factureJ;
  });
  const creances = scoped<any>(data.creances || []).filter((f) => (Number(f.montant) || 0) > (Number(f.montantEncaisse) || 0));
  const echeancesProches = creances.filter((f) => {
    if (!f.echeance) return false;
    const left = Math.floor((Date.parse(f.echeance) - Date.now()) / 86400000);
    return left >= 0 && left <= rappelEch;
  });
  const lastRapp = (data.rapprochementsBancaires || [])
    .map((r: any) => Date.parse(String(r.date || r.dateCreation || "").slice(0, 10)))
    .filter((t: number) => !Number.isNaN(t))
    .sort((a: number, b: number) => b - a)[0];
  const joursSansRapp = lastRapp ? Math.floor((Date.now() - lastRapp) / 86400000) : 999;
  const rappEnRetard = joursSansRapp >= rappJ;
  const reports = directReportIds();
  const names = profileNamesById();

  return (
    <>
      <Panel
        title={director ? "Pilotage équipe Comptabilité" : "Ma file Comptabilité"}
        sub={director
          ? "Chef Comptable — AP, seuils, facturation, rapprochement et équipe."
          : "Vos autorisations et files opérationnelles."}
      >
        <KpiGrid cols={4}>
          <Kpi label="AP à traiter" value={attenteCompta.length} tone={attenteCompta.length ? "danger" : undefined} />
          <Kpi label={`AP retard (≥ ${apRetardJ} j)`} value={apRetard.length} tone={apRetard.length ? "danger" : undefined} />
          <Kpi label="Seuils créance" value={seuils.length} />
          <Kpi label={`Plafond employé`} value={fmtGNF(plafond)} />
        </KpiGrid>
        <div style={{ marginTop: 10 }}>
          <KpiGrid cols={3}>
            <Kpi label={`Non facturées (≥ ${factureJ} j)`} value={chargesNonFacturees.length} tone={chargesNonFacturees.length ? "danger" : undefined} />
            <Kpi label={`Échéances ≤ ${rappelEch} j`} value={echeancesProches.length} />
            <Kpi label="Rapprochement" value={rappEnRetard ? `${joursSansRapp} j` : "À jour"} tone={rappEnRetard ? "danger" : undefined} />
          </KpiGrid>
        </div>
        <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
          <button type="button" className="btn gold sm" onClick={() => go("attente")}>Traiter les AP</button>
          <button type="button" className="btn ghost sm" onClick={() => go("commandes_clients_seuil")}>Seuils ({seuils.length})</button>
          <button type="button" className="btn ghost sm" onClick={() => go("factures_clients")}>Facturer</button>
          <button type="button" className="btn ghost sm" onClick={() => go("rapprochement_bancaire")}>Import Excel</button>
          <button type="button" className="btn ghost sm" onClick={() => go("caisse_journal")}>Caisse</button>
        </div>
      </Panel>
      {director ? (
        <Panel title="Paiements au-dessus du plafond employé" count={aps.filter((p) => p.statut === "autorisee" && plafond > 0 && Number(p.montantAutorise || p.montant) > plafond).length}>
          <TableWrap>
            <table>
              <thead><tr><th>Réf.</th><th>Fournisseur</th><th>Montant</th><th></th></tr></thead>
              <tbody>
                {aps.filter((p) => p.statut === "autorisee" && plafond > 0 && Number(p.montantAutorise || p.montant) > plafond).slice(0, 40).map((p: any) => (
                  <tr key={p.id}>
                    <td className="ref">{p.ref}</td>
                    <td className="rowtitle">{p.fournisseur || "—"}</td>
                    <td className="amount">{fmtGNF(p.montantAutorise || p.montant || 0)}</td>
                    <td>{comptableActionBtn(p)}</td>
                  </tr>
                ))}
                {aps.filter((p) => p.statut === "autorisee" && plafond > 0 && Number(p.montantAutorise || p.montant) > plafond).length === 0
                  ? <EmptyRow cols={4}>Aucun paiement au-dessus du plafond.</EmptyRow> : null}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      ) : null}
      <Panel title="Autorisations de paiement — file" count={attenteCompta.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Fournisseur</th><th>Montant</th><th>Âge</th><th>Créé / émis</th><th></th></tr></thead>
            <tbody>
              {attenteCompta.length === 0 ? <EmptyRow cols={6}>Aucune AP en attente comptable.</EmptyRow> : null}
              {attenteCompta.slice(0, 80).map((p: any) => (
                <tr key={p.id} style={apRetard.includes(p) || (plafond > 0 && Number(p.montant) > plafond) ? { background: "var(--red-bg)" } : undefined}>
                  <td className="ref">{p.ref}</td>
                  <td className="rowtitle">{p.fournisseur || p.beneficiaire || "—"}</td>
                  <td className="amount">{fmtGNF(p.montant || 0)}</td>
                  <td className="rowsub">{p.jours != null ? `${p.jours} j` : `${ageJours(p.dateCreation)} j`}</td>
                  <td className="rowsub">{p.creePar || p.emisPar || "—"}</td>
                  <td>{comptableActionBtn(p)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      {director && reports.length > 0 ? (
        <Panel title="Équipe comptable" count={reports.length}>
          <div className="rowsub">{reports.map((id) => names[id] || id).join(" · ")}</div>
          <div className="rowsub" style={{ marginTop: 6 }}>Membres département : {departmentMemberIds().length}</div>
        </Panel>
      ) : null}
      {chargesNonFacturees.length > 0 ? (
        <Panel title="Chargées non facturées" count={chargesNonFacturees.length}>
          <TableWrap>
            <table>
              <thead><tr><th>Réf.</th><th>Client</th><th>Montant</th><th></th></tr></thead>
              <tbody>
                {chargesNonFacturees.slice(0, 40).map((c: any) => (
                  <tr key={c.id}>
                    <td className="ref">{c.ref}</td>
                    <td className="rowtitle">{c.client}</td>
                    <td className="amount">{fmtGNF(c.montant || 0)}</td>
                    <td><button type="button" className="btn ghost sm" onClick={() => go("factures_clients")}>Facturer</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      ) : null}
    </>
  );
}

export function ViewTransitaire_file() {
  const data = useData();
  const cfg = getAppConfig();
  const slaH = Math.max(1, Number(cfg.transitChargementSlaHeures) || 12);
  const alerteJ = Math.max(1, Number(cfg.transitAlerteAttenteJours) || 2);
  const doublon = Number(cfg.transitBlDoublonBloque) === 1;

  const rows: { c: any; ct: any; idx: number }[] = [];
  for (const c of scoped<any>(data.commandesClients || [])) {
    if (!["en_cours", "attente_operations"].includes(c.statut)) continue;
    (c.citernes || []).forEach((ct: any, idx: number) => {
      if (ct.statut === "chargee" || ct.statut === "en_livraison" || ct.statut === "livree") return;
      rows.push({ c, ct, idx });
    });
  }
  const retardsSla = rows.filter(({ c, ct }) => {
    const base = ct.dateCreation || c.dateCreation || c.dateOperations;
    const heures = ageJours(base) * 24;
    return heures >= slaH || (Number(c.jours) || 0) * 24 >= slaH;
  });
  const alertesFortes = rows.filter(({ c }) => (Number(c.jours) || ageJours(c.dateCreation)) >= alerteJ);
  const chargesAuj = (() => {
    const today = data.today;
    let n = 0;
    for (const c of scoped<any>(data.commandesClients || [])) {
      for (const ct of c.citernes || []) {
        if (String(ct.dateChargement || "").startsWith(String(today))) n += 1;
      }
    }
    return n;
  })();

  return (
    <>
      <Panel
        title="File Transitaire — chargements"
        sub={`SLA ${slaH} h · alerte ${alerteJ} j · BL doublon ${doublon ? "bloqué" : "autorisé"} · délai douane réf. ${cfg.delaiDouaneJours} j`}
      >
        <KpiGrid cols={4}>
          <Kpi label="À charger" value={rows.length} tone={rows.length ? "danger" : undefined} />
          <Kpi label="Retard SLA" value={retardsSla.length} tone={retardsSla.length ? "danger" : undefined} />
          <Kpi label={`Alerte ≥ ${alerteJ} j`} value={alertesFortes.length} tone={alertesFortes.length ? "danger" : undefined} />
          <Kpi label="Chargés aujourd'hui" value={chargesAuj} />
        </KpiGrid>
      </Panel>
      <Panel title="Bons en attente de chargement" count={rows.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Client</th><th>Produit / qty</th><th>Destination</th><th>Âge</th><th></th></tr></thead>
            <tbody>
              {rows.length === 0 ? <EmptyRow cols={6}>Aucun bon à charger.</EmptyRow> : null}
              {rows.slice(0, 80).map(({ c, ct, idx }) => (
                <tr key={`${c.id}-${idx}`} style={retardsSla.some((r) => r.c === c && r.idx === idx) || alertesFortes.some((r) => r.c === c) ? { background: "var(--red-bg)" } : undefined}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowtitle">{c.client}</td>
                  <td className="rowsub">{c.produitCarburant || c.objet} · {ct.quantite || "—"} L</td>
                  <td className="rowsub">{c.destination || c.lieuLivraison || "—"}</td>
                  <td className="rowsub">{c.jours != null ? `${c.jours} j` : `${ageJours(c.dateCreation)} j`}</td>
                  <td><button type="button" className="btn gold sm" onClick={() => go("bons_a_charger")}>Charger</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function ViewRH_equipe() {
  const data = useData();
  const director = currentIsDirector();
  const cfg = getAppConfig();
  const congeJ = Math.max(1, Number(cfg.rhCongeRetardJours) || 3);
  const contratJ = Math.max(1, Number(cfg.rhContratAlerteJours) || 30);
  const conges = (data.conges || []).filter((c: any) => c.statut === "attente_dg" || c.statut === "attente_controle_interne");
  const congesRetard = conges.filter((c: any) => ageJours(c.dateCreation) >= congeJ);
  const dossiersAttente = (data.employes || []).filter((e: any) =>
    e.statutValidationDG === "attente_dg" || e.statutValidationDG === "attente_controle_interne");
  const today = Date.now();
  const contratsAlert = (data.employes || []).filter((e: any) => {
    const fin = e.finContrat || e.finEssai || e.dateFinContrat;
    if (!fin) return false;
    const t = Date.parse(String(fin).slice(0, 10));
    if (Number.isNaN(t)) return false;
    const left = Math.floor((t - today) / 86400000);
    return left >= 0 && left <= contratJ;
  });
  const reports = directReportIds();
  const names = profileNamesById();

  return (
    <>
      <Panel
        title={director ? "Pilotage équipe RH" : "Ma file RH"}
        sub={`Congés retard ≥ ${congeJ} j · alerte contrats ${contratJ} j · solde annuel défaut ${cfg.congesAnnuelsJours} j`}
      >
        <KpiGrid cols={4}>
          <Kpi label="Congés en attente" value={conges.length} tone={conges.length ? "danger" : undefined} />
          <Kpi label="Congés en retard" value={congesRetard.length} tone={congesRetard.length ? "danger" : undefined} />
          <Kpi label="Dossiers à valider" value={dossiersAttente.length} />
          <Kpi label={`Contrats ≤ ${contratJ} j`} value={contratsAlert.length} tone={contratsAlert.length ? "danger" : undefined} />
        </KpiGrid>
        <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
          <button type="button" className="btn gold sm" onClick={() => go("rh_conges")}>Congés</button>
          <button type="button" className="btn ghost sm" onClick={() => go("rh_alertes")}>Alertes contrats</button>
          <button type="button" className="btn ghost sm" onClick={() => go("rh_dossiers")}>Dossiers</button>
          <button type="button" className="btn ghost sm" onClick={() => go("rh_pointage")}>Pointage</button>
          {director ? <button type="button" className="btn ghost sm" onClick={() => go("rh_paie")}>Paie</button> : null}
        </div>
      </Panel>
      <Panel title="Congés — file" count={conges.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Employé</th><th>Type</th><th>Période</th><th>Statut</th><th>Âge</th><th></th></tr></thead>
            <tbody>
              {conges.length === 0 ? <EmptyRow cols={7}>Aucun congé en attente.</EmptyRow> : null}
              {conges.slice(0, 60).map((c: any) => (
                <tr key={c.id} style={congesRetard.includes(c) ? { background: "var(--red-bg)" } : undefined}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowtitle">{c.employeNom}</td>
                  <td className="rowsub">{c.type}</td>
                  <td className="rowsub">{c.dateDebut} → {c.dateFin}</td>
                  <td className="rowsub">{c.statut}</td>
                  <td className="rowsub">{ageJours(c.dateCreation)} j</td>
                  <td><button type="button" className="btn gold sm" onClick={() => go("rh_conges")}>Ouvrir</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      {director && reports.length > 0 ? (
        <Panel title="Équipe RH" count={reports.length}>
          <div className="rowsub">{reports.map((id) => names[id] || id).join(" · ")}</div>
        </Panel>
      ) : null}
    </>
  );
}

export function ViewProjets_equipe() {
  const data = useData();
  const director = currentIsDirector();
  const pmDirector = isDomainDirector("projets_marches");
  const cfg = getAppConfig();
  const rappelJ = Math.max(1, Number(cfg.rappelSoumissionJours) || 7);
  const inactiveJ = Math.max(1, Number(cfg.pmAoInactiveJours) || 10);
  const docJ = Math.max(1, Number(cfg.pmDocExpireAlerteJours) || 30);
  const projets = (data.projetsExtension || []).filter((p: any) => p.statut !== "termine");
  const projetsRetard = projets.filter((p: any) => {
    if (!p.dateFinPrevue) return false;
    const t = Date.parse(String(p.dateFinPrevue).slice(0, 10));
    return !Number.isNaN(t) && t < Date.now();
  });
  const etapesOuvertes = projets.reduce((s: number, p: any) =>
    s + (p.phases || []).reduce((sp: number, ph: any) =>
      sp + (ph.etapes || []).filter((e: any) => !e.fait).length, 0), 0);
  const aos = data.proceduresAO || [];
  const aoLimite = aos.filter((p: any) => {
    if (!p.dateLimiteSoumission || p.perdue) return false;
    const left = Math.floor((Date.parse(String(p.dateLimiteSoumission).slice(0, 10)) - Date.now()) / 86400000);
    return !Number.isNaN(left) && left >= 0 && left <= rappelJ;
  });
  const aoInactives = aos.filter((p: any) => {
    const st = String(p.statutGlobal || "");
    if (/termin|perdu/i.test(st)) return false;
    return ageJours(p.dateModification || p.dateCreation) >= inactiveJ;
  });
  const docs = (data.documentsAdministratifs || []).filter((d: any) => {
    if (!d.dateExpiration) return false;
    const t = Date.parse(String(d.dateExpiration).slice(0, 10));
    if (Number.isNaN(t)) return false;
    const left = Math.floor((t - Date.now()) / 86400000);
    return left >= 0 && left <= docJ;
  });
  const contratsAttente = (data.contrats || []).filter((c: any) =>
    c.statut === "attente_controle" || c.statut === "attente_signature_dg");

  return (
    <>
      <Panel
        title={director ? "Pilotage Projets & Marchés" : "Ma file projets / AO"}
        sub={director
          ? `Structurer & assigner · rappel AO ${rappelJ} j · docs ${docJ} j`
          : `Cochez les étapes · AO ${rappelJ} j`}
      >
        <KpiGrid cols={4}>
          <Kpi label="Projets actifs" value={projets.length} />
          <Kpi label="Projets en retard" value={projetsRetard.length} tone={projetsRetard.length ? "danger" : undefined} />
          <Kpi label="Étapes restantes" value={etapesOuvertes} tone={etapesOuvertes ? "danger" : undefined} />
          <Kpi label="AO proches limite" value={aoLimite.length} tone={aoLimite.length ? "danger" : undefined} />
        </KpiGrid>
        <div style={{ marginTop: 10 }}>
          <KpiGrid cols={3}>
            <Kpi label="AO inactives" value={aoInactives.length} />
            <Kpi label="Docs bientôt expirés" value={docs.length} />
            <Kpi label="Contrats à viser" value={contratsAttente.length} />
          </KpiGrid>
        </div>
        <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
          <button type="button" className="btn gold sm" onClick={() => go("pm_projets")}>Suivi projets</button>
          <button type="button" className="btn ghost sm" onClick={() => go("pm_procedure_ao")}>Appels d'offre</button>
          <button type="button" className="btn ghost sm" onClick={() => go("pm_dossiers_ao")}>Dossiers AO</button>
          <button type="button" className="btn ghost sm" onClick={() => go("pm_documents_admin")}>Docs admin</button>
          {pmDirector ? <button type="button" className="btn ghost sm" onClick={() => go("pm_nouveau_projet")}>Nouveau projet</button> : null}
        </div>
      </Panel>
      <Panel title="Projets à faire avancer" count={projets.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Projet</th><th>Resp.</th><th>Étapes restantes</th><th></th></tr></thead>
            <tbody>
              {projets.length === 0 ? <EmptyRow cols={5}>Aucun projet actif.</EmptyRow> : null}
              {projets.slice(0, 40).map((p: any) => {
                const rest = (p.phases || []).reduce((s: number, ph: any) =>
                  s + (ph.etapes || []).filter((e: any) => !e.fait).length, 0);
                return (
                  <tr key={p.id || p.ref} style={projetsRetard.includes(p) ? { background: "var(--red-bg)" } : undefined}>
                    <td className="ref">{p.ref}</td>
                    <td className="rowtitle">{p.nom}</td>
                    <td className="rowsub">{p.assigneA || "—"}</td>
                    <td className="rowsub">{rest}</td>
                    <td><button type="button" className="btn gold sm" onClick={() => go("pm_projets")}>Suivre</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="AO — échéances proches" count={aoLimite.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Intitulé</th><th>Date limite</th><th></th></tr></thead>
            <tbody>
              {aoLimite.length === 0 ? <EmptyRow cols={4}>Aucune échéance dans la fenêtre.</EmptyRow> : null}
              {aoLimite.slice(0, 40).map((p: any) => (
                <tr key={p.id || p.ref} style={{ background: "var(--gold-light)" }}>
                  <td className="ref">{p.ref}</td>
                  <td className="rowtitle">{p.intitule}</td>
                  <td className="rowsub">{p.dateLimiteSoumission}</td>
                  <td><button type="button" className="btn gold sm" onClick={() => go("pm_procedure_ao")}>Ouvrir</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function ViewSG_equipe() {
  const data = useData();
  const director = currentIsDirector();
  const cfg = getAppConfig();
  const slaH = Math.max(1, Number(cfg.sgImpressionSlaHeures) || 24);
  const courrierJ = Math.max(1, Number(cfg.sgCourrierReponseJours) || 5);
  const imps = (data.demandesImpression || []).filter((i: any) => i.statut === "en_attente");
  const impsRetard = imps.filter((i: any) => ageJours(i.dateCreation) * 24 >= slaH);
  const courrierEntrant = (data.courrier || []).filter((c: any) =>
    (c.sens === "entrant" || c.type === "entrant") && !c.repondu && !c.traite);
  const courrierRetard = courrierEntrant.filter((c: any) => ageJours(c.dateCreation || c.date) >= courrierJ);

  return (
    <>
      <Panel
        title={director ? "Pilotage Secrétariat" : "Ma file SG"}
        sub={`SLA impression ${slaH} h · réponse courrier ${courrierJ} j · copies défaut ${cfg.copiesImpression}`}
      >
        <KpiGrid cols={4}>
          <Kpi label="Impressions en attente" value={imps.length} tone={imps.length ? "danger" : undefined} />
          <Kpi label="Impressions retard" value={impsRetard.length} tone={impsRetard.length ? "danger" : undefined} />
          <Kpi label="Courrier entrant" value={courrierEntrant.length} />
          <Kpi label="Courrier en retard" value={courrierRetard.length} tone={courrierRetard.length ? "danger" : undefined} />
        </KpiGrid>
        <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
          <button type="button" className="btn gold sm" onClick={() => go("sg_impressions")}>Impressions</button>
          <button type="button" className="btn ghost sm" onClick={() => go("sg_courrier")}>Courrier</button>
          <button type="button" className="btn ghost sm" onClick={() => go("sg_archives")}>Archives</button>
          <button type="button" className="btn ghost sm" onClick={() => go("sg_pv")}>PV</button>
        </div>
      </Panel>
      <Panel title="Impressions — file" count={imps.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Document</th><th>Demandeur</th><th>Qté</th><th>Âge</th><th></th></tr></thead>
            <tbody>
              {imps.length === 0 ? <EmptyRow cols={6}>Aucune impression en attente.</EmptyRow> : null}
              {imps.slice(0, 60).map((i: any) => (
                <tr key={i.id} style={impsRetard.includes(i) ? { background: "var(--red-bg)" } : undefined}>
                  <td className="ref">{i.ref}</td>
                  <td className="rowtitle">{i.document || i.typeDocument}</td>
                  <td className="rowsub">{i.demandeur}</td>
                  <td className="rowsub">{i.quantite}</td>
                  <td className="rowsub">{ageJours(i.dateCreation)} j</td>
                  <td><button type="button" className="btn gold sm" onClick={() => go("sg_impressions")}>Traiter</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}
