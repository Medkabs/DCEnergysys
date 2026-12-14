import { useState } from "react";
import { dossierEnRetard, getAppConfig } from "@/store/appConfig";
import { DATA, commit, useData, scoped, currentFiliale } from "@/store/data";
import { currentPerson, go, switchView } from "@/store/session";
import { dbInsert, dbUpdate, dbDelete, nextRefFrais } from "@/lib/db";
import { toast, openModal, closeModal, Modal, openErrorBanner } from "@/lib/ui";
import { exportToExcel, PJ } from "@/lib/documents";
import { fmtGNF, uid } from "@/lib/format";
import { CatTag, Late, demandeStatutDetaille, demandeStatutDetailleClass } from "@/lib/statuts";
import { Kpi, KpiGrid, TableWrap, EmptyRow, Distrib } from "@/components/kit";
import { simpleTablePanel } from "@/modules/shared";
import { archiverSuppression } from "@/modules/manuel/manuelViews";
import { openControleModal } from "@/modules/comptable";
import { lierAnomalieAuRisque } from "@/modules/controle/ciHub";
import { getCiControl, verrouillerConformite } from "@/modules/controle/ciControl";
import { supprimerSG } from "@/modules/sgrh";
import { FileText, Flag, Search } from "lucide-react";
import {
  AlertItem, repartitionCategorie, ANOMALIE_TYPES, anomalieStatutBadge, anomalieEnRetard, RISQUE_TYPES, risqueCriticite,
  risqueNiveauBadge, getSeuilIncidentsAlerte, transporteurIncidents, transporteurDepasseSeuil,
} from "./helpers";

const CI_TYPES = [
  { key: "ap", label: "Autorisations de paiement", ok: ["Conforme — transmis au DG"], ko: ["Non conforme"] },
  { key: "dc", label: "Décaissements", ok: ["Décaissement conforme — transmis au DG"], ko: ["Décaissement non conforme"] },
  { key: "cc", label: "Commandes clients", ok: ["Dépassement de seuil validé", "Bon de commande visé"], ko: ["Dépassement de seuil refusé", "Bon de commande refusé"] },
  { key: "ct", label: "Contrats", ok: ["Contrat conforme — transmis au DG"], ko: ["Contrat non conforme"] },
] as const;

/** A file refused then corrected and revalidated counts once, as conforming. */
function histMoisKey(h: any): string {
  const raw = String(h.iso || h.quand || "");
  const iso = Date.parse(raw);
  if (!Number.isNaN(iso)) {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }
  const m = raw.match(/(\d{4})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}`;
  const fr = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (fr) return `${fr[3]}-${fr[2]}`;
  return "";
}

export function statsConformite(moisFiltre?: string) {
  const data: any = DATA;
  const seen = new Set<string>();
  const rows = CI_TYPES.map((t) => ({ ...t, conformes: 0, nonConformes: 0, montant: 0, attente: 0 }));
  for (const h of data.historiqueValidations || []) {
    if (moisFiltre && histMoisKey(h) !== moisFiltre) continue;
    const row = rows.find((r) => (r.ok as readonly string[]).includes(h.action) || (r.ko as readonly string[]).includes(h.action));
    if (!row) continue;
    const id = `${row.key}:${h.dossier}`;
    if (seen.has(id)) continue;
    seen.add(id);
    if ((row.ok as readonly string[]).includes(h.action)) row.conformes += 1;
    else row.nonConformes += 1;
    row.montant += Number(h.montant) || 0;
  }
  const cc = scoped<any>(data.commandesClients || []);
  rows[0].attente = scoped<any>(data.paiements || []).filter((p) => p.statut === "attente_controle_interne").length;
  rows[1].attente = scoped<any>(data.decaissements || []).filter((d) => d.statut === "attente_controle").length;
  rows[2].attente = cc.filter((c) => c.statut === "attente_controle_seuil" || c.statut === "attente_controle_bc").length;
  rows[3].attente = scoped<any>(data.contrats || []).filter((c) => c.statut === "attente_controle").length;
  const total = rows.reduce((s, r) => ({
    conformes: s.conformes + r.conformes, nonConformes: s.nonConformes + r.nonConformes,
    montant: s.montant + r.montant, attente: s.attente + r.attente,
  }), { conformes: 0, nonConformes: 0, montant: 0, attente: 0 });
  return { rows, total };
}

/* ---------------------------------------------------------------------- */
/* Dossiers à vérifier (file Contrôle Interne)                              */
/* ---------------------------------------------------------------------- */
export function ViewControle_dashboard() {
  const data = useData();
  const paiementsScoped = scoped(data.paiements);
  const aVerifier = paiementsScoped.filter((p: any) => p.statut === "attente_controle_interne");
  const anomalies = paiementsScoped.filter((p: any) => p.ecart);
  const enRetard = aVerifier.filter((p: any) => dossierEnRetard(p.jours)).length;
  const rep = repartitionCategorie(paiementsScoped.filter((p: any) => p.statut !== "attente_controle_interne"));

  return (
    <>
      <KpiGrid>
        <Kpi label="Dossiers à vérifier" value={String(aVerifier.length).padStart(2, "0")} tone={aVerifier.length > 0 ? "danger" : undefined} />
        <Kpi label="Écarts détectés" value={anomalies.length} tone={anomalies.length > 0 ? "gold" : undefined} />
        <Kpi label="Retards (> 48h)" value={enRetard} tone={enRetard > 0 ? "danger" : undefined} />
      </KpiGrid>
      <div className="layout2">
        <div className="panel">
          <div className="panel-head"><h3>Dossiers à vérifier</h3><span className="count">{aVerifier.length} dossiers — validés par le Comptable, en attente de contrôle</span></div>
          <TableWrap>
            <table>
              <thead><tr><th>Référence</th><th>Dossier</th><th>Catégorie</th><th>Montant</th><th></th></tr></thead>
              <tbody>
                {aVerifier.length === 0 ? <EmptyRow cols={5}>Aucun dossier en attente de vérification.</EmptyRow> : null}
                {aVerifier.map((p: any) => (
                  <tr key={p.id}>
                    <td className="ref">{p.ref}</td>
                    <td>
                      <div className="rowtitle">{p.fournisseur}</div>
                      <div className="rowsub">{p.dossierRef} — {p.filiale}</div>
                      {p.ecart ? <div className="lateflag">Écart montant détecté</div> : <Late jours={p.jours} seuil={Math.max(1, Number(getAppConfig().alerteDossierJours) || 2)} />}
                    </td>
                    <td><CatTag cat={p.categorie} /></td>
                    <td className="amount">{fmtGNF(p.montant)}</td>
                    <td>
                      <button className="btn gold" onClick={() => openControleModal(p.id)}>Vérifier</button>{" "}
                      <button className="btn danger sm" onClick={() => supprimerDossierControle(p.id, p.ref, p.dossierRef)}>Supprimer</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </div>
        <div>
          <div className="panel">
            <div className="panel-head"><h3>Dossiers vérifiés par catégorie</h3></div>
            <Distrib items={rep} />
          </div>
          <div className="panel">
            <div className="panel-head"><h3>Anomalies détectées</h3></div>
            {anomalies.map((p: any) => (
              <AlertItem key={p.id} ic="warn" tt="Écart montant facture / bon de commande" ds={`${p.ref} — facture ${fmtGNF(p.montant)} vs BC ${fmtGNF(p.montantBC)}`} />
            ))}
            {enRetard > 0 ? <AlertItem ic="info" tt={`${enRetard} dossier${enRetard > 1 ? "s" : ""} en attente depuis plus de 48h`} ds="Seuil de délai dépassé" /> : null}
            {anomalies.length === 0 && enRetard === 0 ? <AlertItem ic="ok" tt="Aucune anomalie active" /> : null}
          </div>
          <div className="panel">
            <div className="panel-head"><h3>Actions rapides</h3></div>
            <div className="quicklink" onClick={() => go("ap_view")}><Search size={14} /> Lancer un contrôle ponctuel — autorisations de paiement</div>
            <div className="quicklink" onClick={() => go("conformite")}><FileText size={14} /> Générer le rapport de conformité mensuel</div>
            <div className="quicklink" onClick={() => go("nouvelle_anomalie")}><Flag size={14} /> Signaler une anomalie</div>
          </div>
        </div>
      </div>
    </>
  );
}

export function ViewControle_apView() {
  const data = useData();
  const list = scoped(data.paiements).filter((p: any) => p.statut === "attente_controle_interne");
  return simpleTablePanel("Autorisations de paiement — en contrôle", list.map((p: any) => ({
    ref: p.ref, titre: p.fournisseur, sub: `${p.dossierRef} — ${p.filiale}`, montant: p.montant, jours: p.jours, cat: p.categorie,
    action: (
      <>
        <button className="btn gold" onClick={() => openControleModal(p.id)}>Vérifier</button>{" "}
        <button className="btn danger sm" onClick={() => supprimerDossierControle(p.id, p.ref, p.dossierRef)}>Supprimer</button>
      </>
    ),
  })));
}

let daViewFiltre = "";
export function ViewControle_daView() {
  const data = useData();
  const [filtreStatut, setFiltre] = useState(daViewFiltre);
  const all = scoped(data.demandes).slice().sort((a: any, b: any) => (b.dateCreation || "").localeCompare(a.dateCreation || ""));
  const verifiees = all.filter((d: any) => d.controleValideFournisseurPar || d.motifSelection);
  const modifiees = all.filter((d: any) => d.modifieApresCoupPar);
  const list = filtreStatut === "verifiees" ? verifiees : filtreStatut === "modifiees" ? modifiees : all;
  return (
    <div className="panel">
      <div className="panel-head"><h3>Demandes d'achat — historique</h3><span className="count">{list.length} dossier{list.length > 1 ? "s" : ""}</span></div>
      {modifiees.length ? (
        <div className="rowsub" style={{ marginBottom: 10, color: "var(--gold2-dark)" }}>
          ⚠ {modifiees.length} dossier{modifiees.length > 1 ? "s" : ""} modifié{modifiees.length > 1 ? "s" : ""} par les Achats après coup — pour information, voir la colonne "Modifié après coup".
        </div>
      ) : null}
      <div className="toolbar-row">
        <select className="field-input" style={{ maxWidth: 300 }} value={filtreStatut} onChange={(e) => { daViewFiltre = e.target.value; setFiltre(e.target.value); }}>
          <option value="">Tous les dossiers ({all.length})</option>
          <option value="verifiees">Dossiers avec fournisseur vérifié/validé ({verifiees.length})</option>
          <option value="modifiees">Dossiers modifiés après coup ({modifiees.length})</option>
        </select>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Dossier</th><th>Catégorie</th><th>Fournisseur retenu</th><th>Montant</th><th>Bon / facture joint</th><th>Visé par le Contrôle</th><th>Statut</th><th>Modifié après coup</th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={9}>Aucun dossier pour ce filtre.</EmptyRow> : null}
            {list.map((d: any) => {
              const o = d.offreRetenue;
              const piece = (o && o.factureFichier) || d.bcFichier || null;
              const visa = d.controleValideFournisseurPar ? `${d.controleValideFournisseurPar}${d.controleValideFournisseurLe ? ` — ${d.controleValideFournisseurLe}` : ""}` : "—";
              return (
                <tr key={d.id}>
                  <td className="ref">{d.ref}</td>
                  <td><div className="rowtitle">{d.titre}</div><div className="rowsub">{d.dateCreation || ""} — {d.demandeur || d.service || ""}</div></td>
                  <td><CatTag cat={d.categorie} /></td>
                  <td className="rowsub">{o && o.fournisseur ? o.fournisseur : "—"}</td>
                  <td className="amount">{fmtGNF(o ? o.montant : d.montant)}</td>
                  <td className="rowsub">{piece ? <PJ value={piece} /> : <span style={{ color: "var(--red-dark)" }}>⚠ Aucune pièce</span>}</td>
                  <td className="rowsub">{visa}</td>
                  <td><span className={`tag ${demandeStatutDetailleClass(d)}`}>{demandeStatutDetaille(d)}</span></td>
                  <td className="rowsub">
                    {d.modifieApresCoupPar ? (
                      <span className="tag" style={{ color: "var(--gold2-dark)" }} title={d.modifieApresCoupDetail || ""}>
                        ✎ {d.modifieApresCoupPar}{d.modifieApresCoupLe ? ` — ${d.modifieApresCoupLe}` : ""}
                      </span>
                    ) : "—"}
                    {d.modifieApresCoupDetail ? <div className="rowsub" style={{ marginTop: 2 }}>{d.modifieApresCoupDetail}</div> : null}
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

/* ---------------------------------------------------------------------- */
/* Anomalies — plan d'action (qui, quoi, échéance)                          */
/* ---------------------------------------------------------------------- */
let anomFiltreFiliale = "";
let anomFiltreType = "";
export function ViewControle_anomalies() {
  const data = useData();
  const [filtreFiliale, setFiltreFiliale] = useState(anomFiltreFiliale);
  const [filtreType, setFiltreType] = useState(anomFiltreType);
  const all = scoped(data.anomalies || []);
  const filiales = [...new Set((data.anomalies || []).map((a: any) => a.filiale))] as string[];
  const list = all.filter((a: any) => (!filtreFiliale || a.filiale === filtreFiliale) && (!filtreType || a.type === filtreType));
  const enRetard = list.filter(anomalieEnRetard).length;
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Anomalies détectées</h3>
        <span className="count">{list.length} dossier{list.length > 1 ? "s" : ""}{enRetard > 0 ? ` — ${enRetard} en retard` : ""}</span>
      </div>
      <div className="toolbar-row">
        <select className="field-input" style={{ maxWidth: 220 }} value={filtreFiliale} onChange={(e) => { anomFiltreFiliale = e.target.value; setFiltreFiliale(e.target.value); }}>
          <option value="">Toutes les filiales</option>
          {filiales.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <select className="field-input" style={{ maxWidth: 220 }} value={filtreType} onChange={(e) => { anomFiltreType = e.target.value; setFiltreType(e.target.value); }}>
          <option value="">Tous les types</option>
          {ANOMALIE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Filiale</th><th>Type</th><th>Description</th><th>Plan d'action</th><th>Échéance</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={8}>Aucune anomalie pour ce filtre.</EmptyRow> : null}
            {list.map((a: any) => {
              const retard = anomalieEnRetard(a);
              return (
                <tr key={a.id} style={retard ? { background: "var(--red-bg)" } : undefined}>
                  <td className="ref">{a.ref}</td>
                  <td>{a.filiale}</td>
                  <td><span className="tag tag-neutral">{a.type}</span></td>
                  <td className="rowtitle">{a.description}{a.source ? <div className="rowsub">Dossier : {a.source}</div> : null}</td>
                  <td className="rowsub">{a.responsable ? `${a.responsable} — ${a.action || "—"}` : "Non défini"}</td>
                  <td className="rowsub" style={retard ? { color: "var(--red-dark)", fontWeight: 600 } : undefined}>{a.echeance || "—"}</td>
                  <td>{anomalieStatutBadge(a)}</td>
                  <td><button className="btn ghost sm" onClick={() => openAnomalieActionModal(a.id)}>Plan d'action</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

function AnomalieActionModal({ id }: { id: string }) {
  useData();
  const a = (DATA.anomalies || []).find((x: any) => x.id === id);
  const [responsable, setResponsable] = useState(a?.responsable || "");
  const [action, setAction] = useState(a?.action || "");
  const [echeance, setEcheance] = useState(a?.echeance || "");
  const [statut, setStatut] = useState(a?.statut || "ouverte");
  if (!a) return null;

  const submit = () => {
    const prev = { responsable: a.responsable, action: a.action, echeance: a.echeance, statut: a.statut, dateCloture: a.dateCloture };
    a.responsable = responsable.trim() || null;
    a.action = action.trim() || null;
    a.echeance = echeance || null;
    a.dateCloture = statut === "cloturee" && a.statut !== "cloturee" ? DATA.today : a.dateCloture;
    a.statut = statut;
    toast(`${a.ref} mis à jour.`);
    closeModal();
    commit();
    dbUpdate("anomalies", a.ref, { responsable: a.responsable, action: a.action, echeance: a.echeance, statut: a.statut, date_cloture: a.dateCloture }).then((ok) => {
      if (!ok) { Object.assign(a, prev); toast(`Échec — la mise à jour de ${a.ref} n'a pas été enregistrée, réessaie.`); commit(); }
    });
  };

  return (
    <Modal
      title={`Plan d'action — ${a.ref}`}
      sub={a.description}
      width={520}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={submit}>Enregistrer</button></>}
    >
      <label className="field-label">Responsable (qui)</label>
      <input type="text" className="field-input" value={responsable} onChange={(e) => setResponsable(e.target.value)} />
      <label className="field-label">Action à mener (quoi)</label>
      <textarea className="field-input" rows={3} value={action} onChange={(e) => setAction(e.target.value)} />
      <label className="field-label">Échéance</label>
      <input type="date" className="field-input" value={echeance} onChange={(e) => setEcheance(e.target.value)} />
      <label className="field-label">Statut</label>
      <select className="field-input" value={statut} onChange={(e) => setStatut(e.target.value)}>
        <option value="ouverte">Ouverte</option>
        <option value="en_cours">En cours</option>
        <option value="cloturee">Clôturée</option>
      </select>
    </Modal>
  );
}
export function openAnomalieActionModal(id: string) {
  openModal(<AnomalieActionModal id={id} />);
}

let anomDraft: any = { filiale: "", type: "Autre", description: "", source: "", errors: {} };
export function ViewControle_nouvelleAnomalie() {
  useData();
  const [, setTick] = useState(0);
  const d = anomDraft, err = d.errors || {};
  const upd = (patch: any) => { Object.assign(anomDraft, patch); setTick((t) => t + 1); };
  return (
    <div className="panel">
      <div className="panel-head"><h3>Signaler une anomalie</h3></div>
      <div className="r-grid" style={{ gap: 12, marginBottom: 12 }}>
        <div>
          <div className="field-label">Filiale {err.filiale ? <span style={{ color: "var(--red)" }}>*</span> : null}</div>
          <select className="field-input" style={err.filiale ? { borderColor: "var(--red)" } : undefined} value={d.filiale} onChange={(e) => upd({ filiale: e.target.value })}>
            <option value="">{currentFiliale()}</option>
          </select>
        </div>
        <div>
          <div className="field-label">Type</div>
          <select className="field-input" value={d.type} onChange={(e) => upd({ type: e.target.value })}>
            {ANOMALIE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </div>
      <div style={{ marginBottom: 12 }}>
        <div className="field-label">Description {err.description ? <span style={{ color: "var(--red)" }}>*</span> : null}</div>
        <textarea className="field-input" rows={3} style={err.description ? { borderColor: "var(--red)" } : undefined} value={d.description || ""} onChange={(e) => upd({ description: e.target.value })} />
      </div>
      <div style={{ marginBottom: 14 }}>
        <div className="field-label">Dossier / référence liée (optionnel)</div>
        <input type="text" className="field-input" placeholder="Ex : AP-2026-0143" value={d.source || ""} onChange={(e) => upd({ source: e.target.value })} />
      </div>
      <button className="btn gold" onClick={() => { anomalieSubmit(); setTick((t) => t + 1); }}>Enregistrer l'anomalie</button>
    </div>
  );
}

export async function anomalieSubmit() {
  const filiale = currentFiliale() || anomDraft.filiale;
  const type = anomDraft.type;
  const description = (anomDraft.description || "").trim();
  const source = (anomDraft.source || "").trim();
  const errors: any = {};
  if (!filiale) errors.filiale = true;
  if (!description) errors.description = true;
  if (Object.keys(errors).length) { anomDraft.errors = errors; commit(); return; }
  const ref = await nextRefFrais("anomalies", "ANOM-2026-", DATA.anomalies);
  const newA: any = {
    id: uid("anom"), ref, filiale, type, description, source: source || null, dateDetection: DATA.today,
    responsable: null, action: null, echeance: null, statut: "ouverte", dateCloture: null, creePar: currentPerson(),
  };
  DATA.anomalies = DATA.anomalies || [];
  DATA.anomalies.push(newA);
  anomDraft = { filiale: "", type: "Autre", description: "", source: "", errors: {} };
  toast(`${ref} enregistrée.`);
  switchView("anomalies");
  commit();
  dbInsert("anomalies", {
    ref, filiale: newA.filiale, type: newA.type, description: newA.description, source: newA.source,
    date_detection: newA.dateDetection, statut: "ouverte", cree_par: newA.creePar,
  }).then((inserted) => {
    if (inserted) { newA.id = inserted.id; commit(); }
    else {
      DATA.anomalies = (DATA.anomalies || []).filter((x: any) => x !== newA);
      toast(`Échec de l'enregistrement de ${ref} — réessaie de soumettre l'anomalie.`);
      commit();
    }
  });
}

/* ---------------------------------------------------------------------- */
/* Cartographie des risques                                                 */
/* ---------------------------------------------------------------------- */
const RQ_VIDE = { processus: "", type: RISQUE_TYPES[0], probabilite: "", impact: "", description: "" };
let rqDraft: any = { ...RQ_VIDE };
export function ViewControle_cartographieRisques() {
  const data = useData();
  const [, setTick] = useState(0);
  const upd = (patch: any) => { Object.assign(rqDraft, patch); setTick((t) => t + 1); };
  const list = scoped(data.risques || []).slice().sort((a: any, b: any) => risqueCriticite(b) - risqueCriticite(a));
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Cartographie des risques</h3>
        <span className="count">{list.length} risque{list.length > 1 ? "s" : ""} identifié{list.length > 1 ? "s" : ""}</span>
      </div>
      <div className="rowsub" style={{ marginBottom: 12 }}>Niveau de criticité = Probabilité × Impact (échelle 1 à 5 chacun).</div>
      <div style={{ marginBottom: 16, padding: 14, border: "1px solid var(--gray-100)", borderRadius: 8 }}>
        <div className="r-grid" style={{ gap: 10 }}>
          <input type="text" className="field-input" placeholder="Processus concerné (ex : Trésorerie)" value={rqDraft.processus} onChange={(e) => upd({ processus: e.target.value })} />
          <select className="field-input" value={rqDraft.type} onChange={(e) => upd({ type: e.target.value })}>
            {RISQUE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select className="field-input" value={rqDraft.probabilite} onChange={(e) => upd({ probabilite: e.target.value })}>
            <option value="">Probabilité</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <select className="field-input" value={rqDraft.impact} onChange={(e) => upd({ impact: e.target.value })}>
            <option value="">Impact</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        <textarea className="field-input" rows={2} placeholder="Description du risque" style={{ marginTop: 8, width: "100%" }} value={rqDraft.description} onChange={(e) => upd({ description: e.target.value })} />
        <button className="btn gold sm" style={{ marginTop: 8 }} onClick={() => { risqueSubmit(); setTick((t) => t + 1); }}>Ajouter le risque</button>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Filiale</th><th>Processus</th><th>Type</th><th>Criticité</th><th>Description</th><th>Anomalies liées</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={8}>Aucun risque identifié pour le moment.</EmptyRow> : null}
            {list.map((r: any) => (
              <tr key={r.id}>
                <td className="ref">{r.ref}</td>
                <td>{r.filiale}</td>
                <td className="rowtitle">{r.processus}</td>
                <td><span className="tag tag-neutral">{r.type}</span></td>
                <td>{risqueNiveauBadge(r)}</td>
                <td className="rowsub">{r.description}</td>
                <td className="rowsub">{(r.anomaliesLiees || []).length ? (r.anomaliesLiees as string[]).join(", ") : "—"}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="btn ghost sm" onClick={() => {
                    const refA = prompt("Référence d'anomalie à lier (ex : ANOM-2026-0001)");
                    if (refA?.trim()) void lierAnomalieAuRisque(r.id, refA.trim());
                  }}>Lier anomalie</button>{" "}
                  <button className="btn danger sm" onClick={() => supprimerSG("risques", r.id, r.ref)}>Supprimer</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

export async function risqueSubmit() {
  const processus = (rqDraft.processus || "").trim();
  const type = rqDraft.type;
  const probabilite = parseInt(rqDraft.probabilite, 10);
  const impact = parseInt(rqDraft.impact, 10);
  const description = (rqDraft.description || "").trim();
  if (!processus || !probabilite || !impact || !description) { toast("Renseigne le processus, la probabilité, l'impact et la description."); return; }
  const filiale = currentFiliale();
  rqDraft = { ...RQ_VIDE };
  const ref = await nextRefFrais("risques", "RISQ-2026-", DATA.risques);
  const newR: any = { id: uid("risq"), ref, filiale, processus, type, probabilite, impact, description, anomaliesLiees: [], creePar: currentPerson(), dateCreation: DATA.today };
  DATA.risques = DATA.risques || [];
  DATA.risques.push(newR);
  toast(`${ref} ajouté à la cartographie.`);
  commit();
  dbInsert("risques", { ref, filiale, processus, type, probabilite, impact, description, cree_par: newR.creePar, date_creation: newR.dateCreation })
    .then((inserted) => {
      if (inserted) { newR.id = inserted.id; commit(); }
      else {
        DATA.risques = (DATA.risques || []).filter((x: any) => x !== newR);
        toast(`Échec de l'enregistrement de ${ref} — réessaie d'ajouter le risque.`);
        commit();
      }
    });
}

/* ---------------------------------------------------------------------- */
/* Évaluation périodique des fournisseurs / transporteurs                   */
/* ---------------------------------------------------------------------- */
export function ViewControle_evaluationFournisseurs() {
  const data = useData();
  const list = scoped(data.fournisseursTransport || []);
  return (
    <div className="panel">
      <div className="panel-head"><h3>Évaluation fournisseurs/transporteurs</h3><span className="count">{list.length} fournisseur{list.length > 1 ? "s" : ""}</span></div>
      <div className="rowsub" style={{ marginBottom: 12 }}>
        Seuil d'alerte : {getSeuilIncidentsAlerte()} incidents. Un fournisseur au-delà apparaît en rouge ici et avec une alerte visible avant sélection sur une commande.
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Nom</th><th>Incidents</th><th>Dernier incident</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={4}>Aucun fournisseur/transporteur enregistré.</EmptyRow> : null}
            {list.map((t: any) => {
              const nomComplet = `${t.nom}${t.prenom ? " " + t.prenom : ""}`;
              const incidents = transporteurIncidents(t);
              const dernier = incidents.length ? incidents[incidents.length - 1] : null;
              const depasse = transporteurDepasseSeuil(t);
              return (
                <tr key={t.id || nomComplet} style={depasse ? { background: "var(--red-bg)" } : undefined}>
                  <td className="rowtitle">{nomComplet}</td>
                  <td style={depasse ? { color: "var(--red-dark)", fontWeight: 700 } : undefined}>{incidents.length}{depasse ? " ⚠" : ""}</td>
                  <td className="rowsub">{dernier ? `${dernier.date} — ${dernier.type}` : "—"}</td>
                  <td><button className="btn ghost sm" onClick={() => openTransporteurIncidentsModal(t.id || nomComplet)}>Voir / signaler un incident</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

const INCIDENT_TYPES = ["Retard de livraison", "Marchandise endommagée", "Document manquant", "Comportement", "Autre"];
function findTransporteur(idOrRef: string) {
  return (DATA.fournisseursTransport || []).find((x: any) => (x.id && x.id === idOrRef) || `${x.nom}${x.prenom ? " " + x.prenom : ""}` === idOrRef);
}
function TransporteurIncidentsModal({ idOrRef }: { idOrRef: string }) {
  useData();
  const [type, setType] = useState(INCIDENT_TYPES[0]);
  const [gravite, setGravite] = useState("");
  const [description, setDescription] = useState("");
  const t = findTransporteur(idOrRef);
  if (!t) return null;
  t.incidents = t.incidents || [];
  const nomComplet = `${t.nom}${t.prenom ? " " + t.prenom : ""}`;
  const n = t.incidents.length;

  const ajouter = () => {
    const desc = description.trim();
    if (!gravite || !desc) { toast("Renseigne la gravité et la description."); return; }
    t.incidents.push({ date: DATA.today, type, gravite: parseInt(gravite, 10), description: desc });
    dbUpdate("fournisseurs_transport", t.id, { incidents: t.incidents }, "id").then((ok) => {
      if (!ok) { t.incidents.pop(); toast(`Échec — l'incident n'a pas pu être ajouté pour ${t.nom}, réessaie.`); commit(); }
    });
    setType(INCIDENT_TYPES[0]); setGravite(""); setDescription("");
    commit();
  };

  return (
    <Modal
      title={nomComplet}
      sub={<>{n} incident{n > 1 ? "s" : ""} enregistré{n > 1 ? "s" : ""}{transporteurDepasseSeuil(t) ? <> — <span style={{ color: "var(--red-dark)", fontWeight: 700 }}>seuil d'alerte dépassé</span></> : null}</>}
      width={560}
      footer={<button className="btn ghost" onClick={closeModal}>Fermer</button>}
    >
      <TableWrap>
        <table style={{ marginTop: 10 }}>
          <thead><tr><th>Date</th><th>Type</th><th>Gravité</th><th>Description</th></tr></thead>
          <tbody>
            {n === 0 ? <EmptyRow cols={4}>Aucun incident.</EmptyRow> : null}
            {t.incidents.map((i: any, k: number) => (
              <tr key={k}><td className="rowsub">{i.date}</td><td>{i.type}</td><td>{i.gravite}/5</td><td className="rowsub">{i.description}</td></tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <div style={{ borderTop: "1px solid var(--gray-100)", marginTop: 12, paddingTop: 12 }}>
        <div className="r-grid" style={{ gap: 8, marginBottom: 8 }}>
          <select className="field-input" value={type} onChange={(e) => setType(e.target.value)}>
            {INCIDENT_TYPES.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <select className="field-input" value={gravite} onChange={(e) => setGravite(e.target.value)}>
            <option value="">Gravité</option>
            {[1, 2, 3, 4, 5].map((g) => <option key={g} value={g}>{g}/5</option>)}
          </select>
        </div>
        <input type="text" className="field-input" placeholder="Description de l'incident" style={{ width: "100%", marginBottom: 8 }} value={description} onChange={(e) => setDescription(e.target.value)} />
        <button className="btn ghost sm" onClick={ajouter}>➕ Ajouter l'incident</button>
      </div>
    </Modal>
  );
}
export function openTransporteurIncidentsModal(idOrRef: string) {
  if (!findTransporteur(idOrRef)) return;
  openModal(<TransporteurIncidentsModal idOrRef={idOrRef} />);
}

/* ---------------------------------------------------------------------- */
/* Rapport de conformité mensuel                                            */
/* ---------------------------------------------------------------------- */
export function renderConformitePanel(moisFiltre?: string) {
  const { rows, total } = statsConformite(moisFiltre || undefined);
  const taux = (ok: number, ko: number) => (ok + ko > 0 ? `${Math.round((ok / (ok + ko)) * 100)}%` : "—");
  const paiementsValides = scoped<any>(DATA.paiements || [])
    .filter((p) => ["attente_dg", "autorisee", "payee"].includes(p.statut))
    .reduce((s, p) => s + (Number(p.montant) || 0), 0);
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Rapport de conformité</h3>
        <span className="count">{moisFiltre ? `Période ${moisFiltre}` : "Depuis le premier dossier"} · DC Energy</span>
      </div>
      <div className="stat-row"><span>Dossiers conformes transmis</span><span className="v pos">{total.conformes}</span></div>
      <div className="stat-row"><span>Dossiers non conformes retournés</span><span className="v neg">{total.nonConformes}</span></div>
      <div className="stat-row"><span>En attente du Contrôle Interne</span><span className="v">{total.attente}</span></div>
      <div className="stat-row"><span>Montant total examiné (dépenses, ventes, contrats)</span><span className="v">{fmtGNF(total.montant)}</span></div>
      <div className="stat-row"><span>Total des paiements jugés conformes</span><span className="v">{fmtGNF(paiementsValides)}</span></div>
      <div className="stat-row"><span>Taux de conformité</span><span className="v pos">{taux(total.conformes, total.nonConformes)}</span></div>
      <TableWrap>
        <table>
          <thead><tr><th>Type</th><th>Conformes</th><th>Non conformes</th><th>En attente</th><th>Montant examiné</th><th>Taux</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="rowtitle">{r.label}</td><td>{r.conformes}</td><td>{r.nonConformes}</td><td>{r.attente}</td>
                <td className="amount">{fmtGNF(r.montant)}</td><td>{taux(r.conformes, r.nonConformes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}
export function ViewConformite() {
  useData();
  const moisDispo = Array.from(new Set((DATA.historiqueValidations || []).map(histMoisKey).filter(Boolean))) as string[];
  moisDispo.sort().reverse();
  const snapshots = getCiControl().conformiteSnapshots || [];
  const [mois, setMois] = useState("");
  const snap = mois ? snapshots.find((s) => s.mois === mois) : null;
  const live = statsConformite(mois || undefined);
  const rows = snap ? snap.rows : live.rows;
  const total = snap ? snap.total : live.total;
  const taux = (ok: number, ko: number) => (ok + ko > 0 ? `${Math.round((ok / (ok + ko)) * 100)}%` : "—");
  const exporter = () => {
    exportToExcel(
      `conformite_ci_${mois || "cumul"}${snap ? "_verrouille" : ""}`,
      ["Type", "Conformes", "Non conformes", "En attente", "Montant examiné", "Taux"],
      [
        ...rows.map((r: any) => [r.label, r.conformes, r.nonConformes, r.attente, r.montant, taux(r.conformes, r.nonConformes)]),
        ["TOTAL", total.conformes, total.nonConformes, total.attente, total.montant, taux(total.conformes, total.nonConformes)],
      ],
    );
    toast("Rapport de conformité exporté.");
  };
  return (
    <>
      <div className="panel" style={{ marginBottom: 12 }}>
        <div className="panel-head"><h3>Période, verrouillage et export</h3></div>
        <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
          <select className="field-input" style={{ maxWidth: 200 }} value={mois} onChange={(e) => setMois(e.target.value)}>
            <option value="">Toutes les périodes (live)</option>
            {moisDispo.map((m) => <option key={m} value={m}>{m}{snapshots.some((s) => s.mois === m) ? " · verrouillé" : ""}</option>)}
          </select>
          <button type="button" className="btn gold" onClick={exporter}>Export Excel</button>
          {mois && !snap ? (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                const { rows: r, total: t } = statsConformite(mois);
                void verrouillerConformite({ mois, rows: r, total: t, commentaire: `Snapshot ${mois}` });
              }}
            >
              Verrouiller le mois
            </button>
          ) : null}
          {snap ? <span className="rowsub">Verrouillé par {snap.creePar} le {snap.creeLe}</span> : null}
        </div>
      </div>
      <div className="panel">
        <div className="panel-head">
          <h3>Rapport de conformité</h3>
          <span className="count">{snap ? `Snapshot ${mois}` : mois ? `Période ${mois} (live)` : "Cumul live"} · DC Energy</span>
        </div>
        <div className="stat-row"><span>Dossiers conformes transmis</span><span className="v pos">{total.conformes}</span></div>
        <div className="stat-row"><span>Dossiers non conformes retournés</span><span className="v neg">{total.nonConformes}</span></div>
        <div className="stat-row"><span>En attente du Contrôle Interne</span><span className="v">{total.attente}</span></div>
        <div className="stat-row"><span>Montant total examiné</span><span className="v">{fmtGNF(total.montant)}</span></div>
        <div className="stat-row"><span>Taux de conformité</span><span className="v pos">{taux(total.conformes, total.nonConformes)}</span></div>
        <TableWrap>
          <table>
            <thead><tr><th>Type</th><th>Conformes</th><th>Non conformes</th><th>En attente</th><th>Montant examiné</th><th>Taux</th></tr></thead>
            <tbody>
              {rows.map((r: any) => (
                <tr key={r.key}>
                  <td className="rowtitle">{r.label}</td><td>{r.conformes}</td><td>{r.nonConformes}</td><td>{r.attente}</td>
                  <td className="amount">{fmtGNF(r.montant)}</td><td>{taux(r.conformes, r.nonConformes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------------- */
/* Suppression d'un dossier (nettoyage manuel — Contrôle Interne)          */
/* ---------------------------------------------------------------------- */
function SupprimerDossierControleModal({ apRef: ref, dossierRef }: { apRef: string; dossierRef: string }) {
  const [busy, setBusy] = useState(false);
  const confirmer = async () => {
    setBusy(true);
    const ok = await dbDelete("autorisations_paiement", ref, "ref");
    if (ok && dossierRef) await dbDelete("demandes_achat", dossierRef, "ref");
    if (!ok) {
      setBusy(false);
      openErrorBanner(`Échec de la suppression de ${ref} — ouvrez la console (F12) pour le message exact, ou vérifiez qu'une policy RLS "delete" existe sur "autorisations_paiement".`);
      return;
    }
    const ap = DATA.paiements.find((p: any) => p.ref === ref);
    const da = DATA.demandes.find((d: any) => d.ref === dossierRef);
    archiverSuppression({
      ref: dossierRef || ref, titre: da?.titre || ap?.fournisseur, motif: "Dossier de test retiré par le Contrôle Interne",
      ap: [ref], fournisseur: ap?.fournisseur, montant: ap?.montant, etape: ap?.statut,
    });
    DATA.paiements = DATA.paiements.filter((p: any) => p.ref !== ref);
    DATA.demandes = DATA.demandes.filter((d: any) => d.ref !== dossierRef);
    closeModal();
    toast(`${ref} supprimé.`);
    commit();
  };
  return (
    <Modal
      title={<span style={{ color: "var(--red-dark)" }}>⚠ Supprimer définitivement</span>}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn danger" disabled={busy} onClick={confirmer}>{busy ? "Suppression..." : "Oui, supprimer"}</button>
        </>
      }
    >
      <div className="sub" style={{ lineHeight: 1.5 }}>
        Tu es sur le point de supprimer <b>{ref}</b> (et la demande d'achat liée <b>{dossierRef}</b>). Cette action est irréversible — à utiliser uniquement pour retirer un dossier de test, jamais un dossier réel.
      </div>
    </Modal>
  );
}
export function supprimerDossierControle(paiementId: string, ref: string, dossierRef: string) {
  void paiementId;
  openModal(<SupprimerDossierControleModal apRef={ref} dossierRef={dossierRef} />);
}
