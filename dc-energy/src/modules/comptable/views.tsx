import { useMemo, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { dossierEnRetard, getAppConfig } from "@/store/appConfig";
import { DATA, useData, scoped } from "@/store/data";
import { currentIsDirector } from "@/store/positionAccess";
import { currentPerson, go } from "@/store/session";
import { PJ } from "@/lib/documents";
import { fmtGNF, fmtM } from "@/lib/format";
import { CatTag, Late } from "@/lib/statuts";
import { EmptyRow, TableWrap } from "@/components/kit";
import { ouvrirNouvelleAPTransportManuelle } from "@/modules/finance";
import { rattraperFacturationLivraisons } from "@/modules/ventes";
import { contratActifPour } from "@/modules/commercial";
import { repartitionCategorie, SimpleTablePanel } from "./helpers";
import { comptableActionBtn, paiementStatutBadge, supprimerAutorisationPaiement } from "./paiements";
import {
  creanceRelancer,
  imprimerFactureClient,
  openConfirmerEncaissementModal,
  openSignalerPaiementModal,
} from "./creances";
import { renderTresoreriePanelInner } from "./tresorerie";

function AlertItem({ ic, icCls, tt, ds }: { ic: string; icCls: string; tt: string; ds: string }) {
  return <div className="alert-item"><span className={`ic ${icCls}`}>{ic}</span><div><div className="tt">{tt}</div><div className="ds">{ds}</div></div></div>;
}

type ApFiltre = "urgence" | "a_valider" | "a_payer" | "ecarts" | "plafond";

export function ViewComptable_dashboard() {
  useData();
  const [filtre, setFiltre] = useState<ApFiltre>("urgence");
  const [q, setQ] = useState("");
  const cfg = getAppConfig();
  const apRetardJ = Math.max(1, Number(cfg.comptaApRetardJours) || 3);
  const plafond = Number(cfg.comptaPlafondPaiementEmploye) || 0;
  const chef = currentIsDirector();
  const paiementsScoped = scoped(DATA.paiements);
  const aValider = paiementsScoped.filter((p: any) => p.statut === "attente_comptable");
  const pretAPayer = paiementsScoped.filter((p: any) => p.statut === "autorisee");
  const payees = paiementsScoped.filter((p: any) => p.statut === "payee");
  const montantPaye = payees.reduce((s: number, p: any) => s + p.montant, 0);
  const seuilsN = (DATA.commandesClients || []).filter((c: any) => c.statut === "attente_comptable_seuil").length;
  const baseRows = useMemo(() => {
    let rows = [...aValider, ...pretAPayer];
    if (filtre === "a_valider") rows = aValider;
    else if (filtre === "a_payer") rows = pretAPayer;
    else if (filtre === "ecarts") rows = rows.filter((p: any) => p.ecart);
    else if (filtre === "plafond") rows = rows.filter((p: any) => plafond > 0 && Number(p.montantAutorise || p.montant) > plafond);
    return rows.sort((a: any, b: any) => (Number(b.jours) || 0) - (Number(a.jours) || 0));
  }, [aValider, pretAPayer, filtre, plafond]);
  const rows = baseRows.filter((p: any) => {
    const needle = q.trim().toLowerCase();
    if (!needle) return true;
    return `${p.ref} ${p.fournisseur} ${p.dossierRef} ${p.categorie}`.toLowerCase().includes(needle);
  });
  const rep = repartitionCategorie(paiementsScoped);
  const ecarts = paiementsScoped.filter((p: any) => p.ecart);
  const creances = scoped(DATA.creances).filter((c: any) => c.produit !== "Transport" && (Number(c.montant) || 0) > (Number(c.montantEncaisse) || 0));
  const creancesUrgentes = creances.filter((c: any) => Number(c.retard) > 0).slice(0, 8);
  const enRetard = aValider.filter((r: any) => (Number(r.jours) || 0) >= apRetardJ || dossierEnRetard(r.jours)).length;
  const alerts = [
    ...ecarts.slice(0, 5).map((p: any) => <AlertItem key={"e" + p.id} ic="!" icCls="warn" tt="Écart montant facture / bon de commande" ds={`${p.ref} — facture ${fmtGNF(p.montant)} vs BC ${fmtGNF(p.montantBC)}`} />),
    ...(enRetard > 0 ? [<AlertItem key="retard" ic="i" icCls="info" tt={`${enRetard} AP en retard (≥ ${apRetardJ} j)`} ds="Filtre Urgence — traiter en priorité" />] : []),
    ...(seuilsN > 0 ? [<AlertItem key="seuil" ic="i" icCls="info" tt={`${seuilsN} commande${seuilsN > 1 ? "s" : ""} — seuil de créance`} ds="Raccourci ci-dessous" />] : []),
  ];
  const chip = (id: ApFiltre, label: string, n?: number) => (
    <button type="button" className={`btn sm ${filtre === id ? "gold" : "ghost"}`} onClick={() => setFiltre(id)}>
      {label}{n != null ? ` (${n})` : ""}
    </button>
  );

  return (
    <>
      <div className="greet"><div><h1>Bonjour, {currentPerson().split(" ")[0]}{chef ? " — Chef Comptable" : ""}</h1><p>{DATA.today}, {DATA.heure} — {aValider.length + pretAPayer.length} autorisation{(aValider.length + pretAPayer.length) > 1 ? "s" : ""} de paiement attendent votre action</p></div></div>
      <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
        <button type="button" className="btn ghost sm" onClick={() => go("commandes_clients_seuil")}>Seuils créance{seuilsN ? ` (${seuilsN})` : ""}</button>
        <button type="button" className="btn ghost sm" onClick={() => go("factures_clients")}>Factures clients</button>
        <button type="button" className="btn ghost sm" onClick={() => go("caisse_journal")}>Caisse</button>
        <button type="button" className="btn ghost sm" onClick={() => go("rapprochement_bancaire")}>Rapprochement</button>
        <button type="button" className="btn ghost sm" onClick={() => go("pilotage_equipe")}>{chef ? "Pilotage équipe" : "Ma file"}</button>
        <button type="button" className="btn ghost sm" onClick={() => go("bc_charges")}>BC chargés</button>
      </div>
      <div className="kpi-grid">
        <div className="kpi"><div className="lbl">À valider</div><div className={`val ${aValider.length > 0 ? "danger" : ""}`}>{String(aValider.length).padStart(2, "0")}</div></div>
        <div className="kpi"><div className="lbl">Prêtes à payer</div><div className="val">{String(pretAPayer.length).padStart(2, "0")}</div></div>
        <div className="kpi"><div className="lbl">En retard</div><div className={`val ${enRetard ? "danger" : ""}`}>{enRetard}</div></div>
        <div className="kpi"><div className="lbl">Payés (période)</div><div className="val">{fmtM(montantPaye)}</div><div className="sub">GNF · {payees.length} dossiers</div></div>
      </div>
      <div className="layout2">
        <div>
          <div className="panel">
            <div className="panel-head"><h3>Autorisations de paiement</h3><span className="count">{rows.length} dossiers</span></div>
            <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
              {chip("urgence", "Urgence")}
              {chip("a_valider", "À valider", aValider.length)}
              {chip("a_payer", "À payer", pretAPayer.length)}
              {chip("ecarts", "Écarts", ecarts.length)}
              {chef ? chip("plafond", `> plafond`, pretAPayer.filter((p: any) => Number(p.montantAutorise || p.montant) > plafond).length) : null}
            </div>
            <input className="field-input" style={{ marginBottom: 10 }} placeholder="Chercher réf., fournisseur, dossier…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn gold sm" style={{ marginBottom: 12 }} onClick={() => ouvrirNouvelleAPTransportManuelle()}><Plus size={14} /> Nouvelle AP — facture transporteur</button>
            <TableWrap>
              <table>
                <thead><tr><th>Référence</th><th>Dossier</th><th>Catégorie</th><th>Montant</th><th></th></tr></thead>
                <tbody>
                  {rows.length === 0 ? <EmptyRow cols={5}>Aucune autorisation pour ce filtre.</EmptyRow> : null}
                  {rows.map((p: any) => (
                    <tr key={p.id} style={(Number(p.jours) || 0) >= apRetardJ || (plafond > 0 && Number(p.montant) > plafond && p.statut === "autorisee") ? { background: "var(--red-bg)" } : undefined}>
                      <td className="ref">{p.ref}</td>
                      <td>
                        <div className="rowtitle">{p.fournisseur}</div><div className="rowsub">{p.dossierRef} — {p.filiale}</div>
                        {p.statut === "attente_comptable" ? <Late jours={p.jours} seuil={apRetardJ} /> : null}
                        {p.statut === "attente_comptable" && p.motif ? <div className="rowsub" style={{ marginTop: 4, color: "var(--red-dark)" }}>⚠ Rejeté par le Contrôle : {p.motif}</div> : null}
                      </td>
                      <td><CatTag cat={p.categorie} /></td>
                      <td className="amount">{fmtGNF(p.montant)}</td>
                      <td>{comptableActionBtn(p)}{" "}<button className="btn danger sm" onClick={() => supprimerAutorisationPaiement(p.id)}>Supprimer</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>
          <div className="panel">
            <div className="panel-head">
              <h3>Créances urgentes</h3>
              <span className="count">{creancesUrgentes.length} échues · <button type="button" className="btn ghost sm" onClick={() => go("recouvrement_consult")}>Tout voir</button></span>
            </div>
            <TableWrap>
              <table>
                <thead><tr><th>Référence</th><th>Client</th><th>Échéance</th><th>Solde</th><th></th></tr></thead>
                <tbody>
                  {creancesUrgentes.length === 0 ? <EmptyRow cols={5}>Aucune créance échue.</EmptyRow> : null}
                  {creancesUrgentes.map((c: any) => {
                    const solde = (Number(c.montant) || 0) - (Number(c.montantEncaisse) || 0);
                    return (
                      <tr key={c.id || c.ref}>
                        <td className="ref">{c.ref}</td>
                        <td><div className="rowtitle">{c.client}</div><div className="lateflag">Échue depuis {c.retard} jours</div></td>
                        <td>{c.echeance}</td>
                        <td className="amount">{fmtGNF(solde)}</td>
                        <td>
                          <button className="btn ghost sm" onClick={() => creanceRelancer(c.ref)}>Relancer</button>{" "}
                          {c.paiementSignaleAt
                            ? <button className="btn gold sm" onClick={() => openConfirmerEncaissementModal(c.ref)}>Encaisser</button>
                            : <span className="rowsub">Encaissement verrouillé — facture non déclarée payée par le Commercial</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          </div>
        </div>
        <div>
          <div className="panel"><div className="panel-head"><h3>Paiements par catégorie</h3></div>
            <div className="distrib">{rep.map((x) => <div key={x.label} style={{ width: `${x.pct}%`, background: x.color }} />)}</div>
            <div className="legend">{rep.map((x) => <span key={x.label} style={{ color: x.color }}>{x.label} — {x.pct}%</span>)}</div>
          </div>
          <div className="panel"><div className="panel-head"><h3>Alertes</h3></div>
            {alerts.length ? alerts : <AlertItem ic="✓" icCls="ok" tt="Aucune anomalie détectée" ds="Tous les dossiers sont cohérents" />}
          </div>
          {renderTresoreriePanelInner()}
        </div>
      </div>
    </>
  );
}

export function ViewComptable_facturesFournisseurs() {
  useData();
  const list = scoped(DATA.paiements);
  return (
    <div className="panel">
      <div className="panel-head"><h3>Factures fournisseurs</h3><span className="count">{list.length} facture{list.length > 1 ? "s" : ""} — toutes situations</span></div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Fournisseur</th><th>Dossier</th><th>Catégorie</th><th>Montant</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucune facture fournisseur.</EmptyRow> : null}
            {list.map((p: any) => (
              <tr key={p.id}>
                <td className="ref">{p.ref}</td>
                <td className="rowtitle">{p.fournisseur}{p.statut === "attente_comptable" && p.motif ? <div className="rowsub" style={{ marginTop: 2, color: "var(--red-dark)" }}>⚠ {p.motif}</div> : null}</td>
                <td className="rowsub">{p.dossierRef}</td>
                <td><CatTag cat={p.categorie} /></td>
                <td className="amount">{fmtGNF(p.montant)}</td>
                <td>{paiementStatutBadge(p)}</td>
                <td>{comptableActionBtn(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

export function ViewComptable_filtre({ statut }: { statut: string }) {
  useData();
  const list = scoped(DATA.paiements).filter((p: any) => p.statut === statut);
  return (
    <SimpleTablePanel
      title={statut === "attente_comptable" ? "Factures fournisseurs" : "Paiements exécutés"}
      rows={list.map((p: any) => ({
        key: p.id, ref: p.ref, titre: p.fournisseur,
        sub: `${p.dossierRef} — ${p.filiale}${p.statut === "attente_comptable" && p.motif ? ` — ⚠ ${p.motif}` : ""}`,
        montant: p.montant, jours: p.jours, cat: p.categorie,
        action: statut === "attente_comptable"
          ? comptableActionBtn(p)
          : <>
              <span className="tag tag-marchandises">Payé</span>{" "}
              {p.preuvePaiement ? <span className="tag tag-neutral"><PJ value={p.preuvePaiement} /></span> : <span className="tag" style={{ color: "var(--red-dark)" }}>⚠ Sans preuve</span>}{" "}
              <button className="btn danger sm" onClick={() => supprimerAutorisationPaiement(p.id)}>Supprimer</button>
            </>,
      }))}
    />
  );
}

function ModalitesContrat({ client }: { client: string }) {
  const contrat = contratActifPour(client);
  return contrat
    ? <span className="rowsub">{contrat.modalitesPaiement}</span>
    : <span className="rowsub" style={{ color: "var(--gold2-dark)" }}>⚠ Aucun contrat signé</span>;
}

/** Invoices requiring printing or confirmation of a payment reported by Commercial. */
export function ViewComptable_facturesClients() {
  useData();
  const creances = scoped(DATA.creances).filter((c: any) => c.produit !== "Transport" && (!c.factureImprimeeAt || c.paiementSignaleAt));
  return (
    <div className="panel">
      <div className="panel-head"><h3>Factures clients</h3><span className="count">{creances.length} facture{creances.length > 1 ? "s" : ""} à suivre</span></div>
      <div className="rowsub" style={{ marginBottom: 10 }}>La facture client attend le chèque signé chez le Commercial. L’encaissement reste verrouillé jusqu’à cette déclaration, puis se fait après rapprochement bancaire avec le reçu de la Banque. Le transport n’est pas facturé au client : la facture transport est une facture fournisseur, suivie dans les Achats et visible par le Comptable.</div>
      <button className="btn ghost sm" style={{ marginBottom: 12 }} onClick={() => rattraperFacturationLivraisons()}><RefreshCw size={14} /> Générer les factures manquantes (livraisons déjà effectuées)</button>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Client</th><th>Modalités (contrat)</th><th>Échéance</th><th>Montant</th><th>État / justificatif</th><th></th></tr></thead>
          <tbody>
            {creances.length === 0 ? <EmptyRow cols={7}>Aucune facture à imprimer ou aucun paiement à confirmer.</EmptyRow> : null}
            {creances.map((c: any) => (
              <tr key={c.id || c.ref}>
                <td className="ref">{c.ref}</td>
                <td>
                  <div className="rowtitle">{c.client}</div>
                  <div className="rowsub">Facture client</div>
                </td>
                <td><ModalitesContrat client={c.client} /></td>
                <td>{c.echeance}</td>
                <td className="amount">{fmtGNF(c.montant)}</td>
                <td>
                  {c.paiementSignaleAt ? (
                    <>
                      <span className="tag" style={{ color: "var(--gold2-dark)", background: "var(--gold2-bg)" }}>
                        Paiement signalé · {fmtGNF(c.montantPaiementSignale || 0)}
                      </span>
                      <div className="rowsub" style={{ marginTop: 4 }}>
                        <PJ value={c.preuvePaiementSignalee} label="Voir le chèque signé" />
                      </div>
                    </>
                  ) : c.statut === "a_facturer" ? (
                    <span className="tag tag-neutral">À imprimer</span>
                  ) : c.statut === "encaissee" ? (
                    <span className="tag" style={{ color: "var(--green-dark)", background: "var(--green-bg)" }}>Encaissée</span>
                  ) : (
                    <span className="tag tag-neutral">À payer</span>
                  )}
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {!c.factureImprimeeAt && (
                    <button className="btn ghost sm" onClick={() => imprimerFactureClient(c.ref)}>Imprimer</button>
                  )}{" "}
                  {c.paiementSignaleAt ? (
                    <button className="btn gold sm" onClick={() => openConfirmerEncaissementModal(c.ref)}>Encaisser</button>
                  ) : c.statut !== "encaissee" ? (
                    <span className="rowsub">Encaissement verrouillé — le Commercial n’a pas déclaré la facture payée</span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

/** Commercial reports payment and attaches the cheque or other proof for Accounting to confirm. */
export function ViewCommercial_facturesClients() {
  useData();
  const creances = scoped(DATA.creances).filter((c: any) => c.produit !== "Transport");
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Factures clients</h3>
        <span className="count">{creances.length} facture{creances.length > 1 ? "s" : ""}</span>
      </div>
      <div className="rowsub" style={{ marginBottom: 10 }}>
        Les factures attendent ici le paiement du client. Vous pouvez imprimer la facture client. Elles portent le produit livré. Le transport n’est pas facturé au client. Déclarez la facture payée et joignez le chèque signé. Le Comptable encaisse ensuite, après rapprochement bancaire, avec le reçu de la Banque.
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Client</th><th>Échéance</th><th>Montant facture</th><th>Reste à payer</th><th>État / preuve</th><th></th></tr></thead>
          <tbody>
            {creances.length === 0 ? <EmptyRow cols={7}>Aucune facture client.</EmptyRow> : null}
            {creances.map((c: any) => {
              const montant = Number(c.montant) || 0;
              const encaisse = Number(c.montantEncaisse) || 0;
              const reste = Math.max(0, montant - encaisse);
              const signale = Boolean(c.paiementSignaleAt);
              const encaissee = c.statut === "encaissee";
              return (
                <tr key={c.id || c.ref}>
                  <td className="ref">{c.ref}</td>
                  <td>
                    <div className="rowtitle">{c.client}</div>
                    <div className="rowsub">Facture client{c.blRef ? ` · ${c.blRef}` : ""}</div>
                  </td>
                  <td>{c.echeance || "—"}</td>
                  <td className="amount">{fmtGNF(montant)}</td>
                  <td className="amount">{fmtGNF(reste)}</td>
                  <td>
                    {encaissee ? (
                      <span className="tag" style={{ color: "var(--green-dark)", background: "var(--green-bg)" }}>
                        Encaissée {c.dateEncaissement || ""}
                      </span>
                    ) : signale ? (
                      <>
                        <span className="tag" style={{ color: "var(--gold2-dark)", background: "var(--gold2-bg)" }}>
                          Paiement signalé · {fmtGNF(c.montantPaiementSignale || 0)}
                        </span>
                        <div className="rowsub" style={{ marginTop: 4 }}>
                          En attente d’encaissement Comptable · <PJ value={c.preuvePaiementSignalee} label="Voir le chèque signé" />
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="tag tag-neutral">À payer</span>
                        {encaisse > 0 && <div className="rowsub" style={{ marginTop: 4 }}>Paiements confirmés : {fmtGNF(encaisse)}</div>}
                        {c.retard > 0 && <div className="rowsub" style={{ color: "var(--red)" }}>Échue {c.retard} j</div>}
                      </>
                    )}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="btn ghost sm" onClick={() => imprimerFactureClient(c.ref)}>Imprimer</button>
                    {!encaissee && !signale && reste > 0 ? (
                      <>
                        {" "}
                        <button className="btn gold sm" onClick={() => openSignalerPaiementModal(c.ref)}>Déclarer payée</button>
                      </>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

export function ViewComptable_recouvrement({ consultation = false }: { consultation?: boolean } = {}) {
  useData();
  const creances = scoped(DATA.creances).filter((c: any) => c.produit !== "Transport" && c.statut !== "a_facturer");
  return (
    <div className="panel">
      <div className="panel-head"><h3>{consultation ? "Encaissements & recouvrement — consultation" : "Recouvrement"}</h3><span className="count">{creances.length} facture{creances.length > 1 ? "s" : ""}</span></div>
      <div className="rowsub" style={{ marginBottom: 10 }}>
        {consultation
          ? "Historique en consultation. Le Comptable encaisse les factures déclarées payées par le Commercial, après rapprochement bancaire et reçu de la Banque."
          : "Le Commercial déclare la facture payée avec le chèque signé. La Comptabilité encaisse après rapprochement bancaire et joint le reçu de la Banque."}
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Client</th><th>Modalités (contrat)</th><th>Échéance</th><th>Montant</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {creances.length === 0 ? <EmptyRow cols={7}>Aucune facture en recouvrement.</EmptyRow> : null}
            {creances.map((c: any) => (
              <tr key={c.id || c.ref}>
                <td className="ref">{c.ref}</td>
                <td className="rowtitle">{c.client}</td>
                <td><ModalitesContrat client={c.client} /></td>
                <td>{c.echeance}</td>
                <td className="amount">{fmtGNF(c.montant)}</td>
                <td>
                  {c.statut === "encaissee" ? (
                    <>
                      <span className="tag" style={{ color: "var(--green-dark)", background: "var(--green-bg)" }}>Encaissée {c.dateEncaissement || ""}</span>
                      {c.pieceJointePaiement ? <div className="rowsub" style={{ marginTop: 4 }}>Chèque signé · <PJ value={c.pieceJointePaiement} /></div> : null}
                      {c.recuBanque ? <div className="rowsub" style={{ marginTop: 4 }}>Reçu de la Banque · <PJ value={c.recuBanque} /></div> : null}
                    </>
                  ) : c.retard > 0
                    ? <span className="tag" style={{ color: "var(--red)", background: "var(--red-bg)" }}>Échue {c.retard}j</span>
                    : <span className="tag tag-neutral">À échoir</span>}
                  {c.statut !== "encaissee" && c.montantEncaisse > 0 ? <div className="rowsub" style={{ marginTop: 4, color: "var(--green-dark)" }}>Déjà encaissé : {fmtGNF(c.montantEncaisse)} — reste {fmtGNF(c.montant - c.montantEncaisse)}</div> : null}
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="btn ghost sm" onClick={() => imprimerFactureClient(c.ref)}>Imprimer</button>
                  {c.historiqueEncaissements?.length ? <div className="rowsub" style={{ marginTop: 4 }}>Historique disponible</div> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}
