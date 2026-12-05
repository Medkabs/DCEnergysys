import { useState } from "react";
import { DATA, commit, useData, scoped, currentFiliale, saveSetting } from "@/store/data";
import { toast } from "@/lib/ui";
import { fmtGNF, fmtM, parseFrenchDateSort } from "@/lib/format";
import { CatTag } from "@/lib/statuts";
import { EmptyRow, TableWrap } from "@/components/kit";
import { supprimerAutorisationPaiement } from "./paiements";

export function buildTresorerieLedger() {
  const decaissements = scoped(DATA.paiements).filter((p: any) => p.statut === "payee").map((p: any) => ({
    id: p.id, date: p.datePaiement || DATA.today, sortKey: parseFrenchDateSort(p.datePaiement || DATA.today),
    type: "decaissement", tiers: p.fournisseur, ref: p.ref, categorie: p.categorie, montant: p.montant,
  }));
  // Each (partial) collection is its own movement at its own date.
  const encaissements: any[] = [];
  scoped(DATA.creances).forEach((c: any) => {
    (c.historiqueEncaissements || []).forEach((h: any) => {
      encaissements.push({ date: h.date || DATA.today, sortKey: parseFrenchDateSort(h.date || DATA.today), type: "encaissement", tiers: c.client, ref: c.ref, categorie: null, montant: h.montant });
    });
    if ((!c.historiqueEncaissements || c.historiqueEncaissements.length === 0) && c.statut === "encaissee") {
      encaissements.push({ date: c.dateEncaissement || DATA.today, sortKey: parseFrenchDateSort(c.dateEncaissement || DATA.today), type: "encaissement", tiers: c.client, ref: c.ref, categorie: null, montant: c.montant });
    }
  });
  const mouvements = [...decaissements, ...encaissements].sort((a, b) => a.sortKey - b.sortKey);
  const soldeOuverture = DATA.stats.tresorerieBase;
  let solde = soldeOuverture;
  const withRunning = mouvements.map((m) => {
    solde += m.type === "encaissement" ? m.montant : -m.montant;
    return { ...m, soldeApres: solde };
  });
  return {
    soldeOuverture, mouvements: withRunning,
    totalEncaissements: encaissements.reduce((s, m) => s + m.montant, 0),
    totalDecaissements: decaissements.reduce((s: number, m: any) => s + m.montant, 0),
    soldeCourant: solde,
  };
}

export function renderTresoreriePanelInner() {
  const ledger = buildTresorerieLedger();
  const creancesRetard = scoped(DATA.creances).filter((c: any) => c.retard > 0).reduce((s: number, c: any) => s + c.montant, 0);
  const nEncaisse = ledger.mouvements.filter((m) => m.type === "encaissement").length;
  const nDecaisse = ledger.mouvements.filter((m) => m.type === "decaissement").length;
  return (
    <>
      <div className="panel">
        <div className="panel-head"><h3>Position de trésorerie</h3></div>
        <div className="rowsub" style={{ marginTop: -6, marginBottom: 8 }}>Solde d'ouverture non ventilé par activité — mouvements filtrés sur {currentFiliale()}.</div>
        <div className="kpi-grid">
          <div className="kpi"><div className="lbl">Solde d'ouverture</div><div className="val">{fmtM(ledger.soldeOuverture)}</div></div>
          <div className="kpi"><div className="lbl">Total encaissements</div><div className="val" style={{ color: "var(--green-dark)" }}>+ {fmtM(ledger.totalEncaissements)}</div><div className="sub">{nEncaisse} mouvement{nEncaisse > 1 ? "s" : ""}</div></div>
          <div className="kpi"><div className="lbl">Total décaissements</div><div className="val" style={{ color: "var(--red-dark)" }}>− {fmtM(ledger.totalDecaissements)}</div><div className="sub">{nDecaisse} mouvement{nDecaisse > 1 ? "s" : ""}</div></div>
          <div className="kpi"><div className="lbl">Solde courant</div><div className="val">{fmtM(ledger.soldeCourant)}</div></div>
        </div>
        <div className="stat-row" style={{ marginTop: 6 }}><span>Créances clients encore en retard (non encaissées)</span><span className="v neg">{fmtGNF(creancesRetard)}</span></div>
      </div>
      <div className="panel">
        <div className="panel-head"><h3>Tableau de flux de trésorerie</h3><span className="count">Tous les encaissements et décaissements, par ordre chronologique</span></div>
        <TableWrap>
          <table>
            <thead><tr><th>Date</th><th>Type</th><th>Tiers</th><th>Référence</th><th>Catégorie</th><th>Montant</th><th>Solde après mouvement</th><th></th></tr></thead>
            <tbody>
              <tr style={{ background: "var(--gray-50)" }}><td colSpan={6} className="rowtitle">Solde d'ouverture</td><td className="amount">{fmtGNF(ledger.soldeOuverture)}</td><td></td></tr>
              {ledger.mouvements.length === 0 ? <EmptyRow cols={8}>Aucun encaissement ni décaissement enregistré pour le moment.</EmptyRow> : null}
              {ledger.mouvements.map((m: any, i: number) => (
                <tr key={m.type + m.ref + i}>
                  <td className="rowsub">{m.date}</td>
                  <td>{m.type === "encaissement"
                    ? <span className="tag" style={{ color: "var(--green-dark)", background: "var(--green-bg)" }}>Encaissement</span>
                    : <span className="tag" style={{ color: "var(--red-dark)", background: "var(--red-bg)" }}>Décaissement</span>}</td>
                  <td className="rowtitle">{m.tiers}</td>
                  <td className="ref">{m.ref}</td>
                  <td>{m.categorie ? <CatTag cat={m.categorie} /> : <span className="tag tag-neutral">Vente</span>}</td>
                  <td className="amount" style={{ color: m.type === "encaissement" ? "var(--green-dark)" : "var(--red-dark)" }}>{m.type === "encaissement" ? "+ " : "− "}{fmtGNF(m.montant)}</td>
                  <td className="amount">{fmtGNF(m.soldeApres)}</td>
                  <td>{m.type === "decaissement" && m.id ? <button className="btn danger sm" onClick={() => supprimerAutorisationPaiement(m.id)}>Supprimer</button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </div>
    </>
  );
}

/** Reference values (opening cash balance, monthly revenue target) used by the dashboards. */
export function renderParametresGroupePanel() {
  return <ParametresPanel />;
}

function ParametresPanel() {
  useData();
  const [tresorerie, setTresorerie] = useState(String(DATA.stats.tresorerieBase || 0));
  const [caObjectif, setCaObjectif] = useState(String(DATA.stats.caObjectif || 0));
  return (
    <div className="panel">
      <div className="panel-head"><h3>Paramètres DC Energy</h3><span className="count">Valeurs de référence utilisées pour que les chiffres du tableau de bord reflètent la réalité</span></div>
      <div style={{ display: "flex", gap: 24, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ maxWidth: 320, flex: "1 1 220px", minWidth: "min(220px, 100%)" }}>
          <div className="field-label">Solde de trésorerie réel actuel (GNF)</div>
          <input type="text" className="field-input" value={tresorerie} onChange={(e) => setTresorerie(e.target.value)} placeholder="Ex : 250000000" />
          <div className="rowsub" style={{ marginTop: 4 }}>Solde constaté sur les comptes de DC Energy à ce jour — sert de point de départ au calcul de la trésorerie.</div>
        </div>
        <div style={{ maxWidth: 320, flex: "1 1 220px", minWidth: "min(220px, 100%)" }}>
          <div className="field-label">Objectif de chiffre d'affaires mensuel (GNF)</div>
          <input type="text" className="field-input" value={caObjectif} onChange={(e) => setCaObjectif(e.target.value)} placeholder="Ex : 500000000" />
          <div className="rowsub" style={{ marginTop: 4 }}>Sert au calcul du "% de l'objectif" affiché sur le CA.</div>
        </div>
      </div>
      <button className="btn gold" onClick={() => parametresGroupeSubmit(tresorerie, caObjectif)}>Enregistrer</button>
    </div>
  );
}

export function parametresGroupeSubmit(tresorerieTxt: string, caObjectifTxt: string) {
  const parseMontant = (v: any) => parseFloat(String(v).replace(/[^\d,.\-]/g, "").replace(",", ".")) || 0;
  const tresorerieBase = parseMontant(tresorerieTxt);
  const caObjectif = parseMontant(caObjectifTxt);
  DATA.stats.tresorerieBase = tresorerieBase;
  DATA.stats.caObjectif = caObjectif;
  toast("Paramètres mis à jour.");
  commit();
  dbUpsertParametresGroupe(tresorerieBase, caObjectif);
}

export async function dbUpsertParametresGroupe(tresorerieBase: number, caObjectif: number) {
  const [ok1, ok2] = await Promise.all([saveSetting("tresorerie_base", tresorerieBase), saveSetting("ca_objectif_mensuel", caObjectif)]);
  if (!ok1 || !ok2) toast("⚠ Échec de l'enregistrement des paramètres en base — réessaie.");
}

/** The DG parameters panel lives on its own page (ViewDG_parametres); the treasury view shows the ledger only. */
export function renderTresoreriePanel() {
  return renderTresoreriePanelInner();
}

export function ViewComptable_tresorerie() {
  useData();
  return renderTresoreriePanel();
}

export function ViewDG_parametres() {
  useData();
  return (
    <>
      {renderParametresGroupePanel()}
      {renderTresoreriePanelInner()}
    </>
  );
}
