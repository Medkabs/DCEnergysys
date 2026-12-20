/* Registre des marchés (DC Energy) + vues marchés de la Direction des Projets & Marchés. */
import { useState } from "react";
import { Plus } from "lucide-react";
import { DATA, commit, useData } from "@/store/data";
import { isDomainDirector, requireDomainDirector } from "@/store/positionAccess";
import { canPerformAs, currentPerson, currentRole, go } from "@/store/session";
import { dbInsert, dbUpdate } from "@/lib/db";
import { closeModal, confirmerSuppression, Modal, openErrorBanner, toast } from "@/lib/ui";
import { fmtGNF, uid } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { EmptyRow, Field, FileDrop, Kpi, KpiGrid, MoneyInput, Panel, TableWrap } from "@/components/kit";
import {
  MARCHE_STATUT_LABELS, MARCHE_TYPE_LABELS, avancementProjet, findMarche, marcheStatutBadge, marcheTypeTag, marchesPourActivite,
} from "./helpers";
import { CoutsEngagesBox, ModalLabel, ProgressBar, notifyDraft, showModal, supprimerDeCollection, useDraft } from "./internal";

export { switchView } from "@/store/session";

const pl = (n: number, s = "s") => (n > 1 ? s : "");
const errStyle = (on: any) => (on ? { borderColor: "var(--red)" } : undefined);
const Star = ({ on }: { on: any }) => (on ? <span style={{ color: "var(--red)" }}> *</span> : null);

function aContrat(m: any) {
  return (DATA.contrats || []).some((c: any) => c.marcheRef === m.ref);
}

/* ---------------------------------------------------------------------- */
/* Registre des marchés                                                     */
/* ---------------------------------------------------------------------- */
let marchesFilterType = "";
let marchesFilterAnnee = "";

export function ViewCommercial_marches() {
  useData();
  useDraft();
  const scopeAll: any[] = DATA.marches || [];
  const annees = [...new Set(scopeAll.map((m) => m.annee).filter(Boolean))].sort((a: any, b: any) => b - a);
  let list = marchesFilterType ? scopeAll.filter((m) => m.type === marchesFilterType) : scopeAll;
  if (marchesFilterAnnee) list = list.filter((m) => String(m.annee) === String(marchesFilterAnnee));

  const totalAO = scopeAll.filter((m) => m.type === "appel_offre").reduce((s, m) => s + m.montantHT, 0);
  const totalCotation = scopeAll.filter((m) => m.type === "cotation").reduce((s, m) => s + m.montantHT, 0);
  const totalExceptionnel = scopeAll.filter((m) => m.type === "exceptionnel").reduce((s, m) => s + m.montantHT, 0);
  const margeTotale = scopeAll.reduce((s, m) => s + (m.montantHT - m.depensesTotales), 0);
  const resteAPayerTotal = scopeAll.reduce((s, m) => s + Math.max(0, m.montantHT - m.montantPaye), 0);
  const financesParDCE = scopeAll.filter((m) => m.financePar === FILIALE && m.attributaire !== FILIALE);
  const n = financesParDCE.length;

  const setType = (t: string) => { marchesFilterType = t; notifyDraft(); };
  const setAnnee = (a: string) => { marchesFilterAnnee = a; notifyDraft(); };

  return (
    <>
      <Panel title={`Registre des marchés — ${FILIALE}`} count={`${scopeAll.length} marché${pl(scopeAll.length)}`}>
        <KpiGrid>
          <Kpi label="Appels d'offre" value={fmtGNF(totalAO)} />
          <Kpi label="Cotations" value={fmtGNF(totalCotation)} />
          <Kpi label="Activités exceptionnelles" value={fmtGNF(totalExceptionnel)} />
          <Kpi label="Marge nette cumulée" value={fmtGNF(margeTotale)} tone="success" />
          <Kpi label="Reste à payer (créances)" value={fmtGNF(resteAPayerTotal)} tone="danger" />
        </KpiGrid>
        {n > 0 ? (
          <div className="rowsub" style={{ marginTop: 12 }}>
            ⚠ {n} marché{pl(n)} financé{pl(n)} par {FILIALE} mais exécuté{pl(n)} par une autre filiale du groupe ({[...new Set(financesParDCE.map((m) => m.attributaire))].join(", ")}) — voir « Financements inter-filiales » ci-dessous.
          </div>
        ) : null}
      </Panel>

      <Panel title="Tous les marchés" actions={isDomainDirector("projets_marches") ? (
        <button className="btn gold sm" onClick={() => go("pm_nouveau_marche")}><Plus size={14} /> Nouveau marché</button>
      ) : null}>
        <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
          <button className={`btn ${!marchesFilterType ? "gold" : "ghost"} sm`} onClick={() => setType("")}>Tous types</button>
          <button className={`btn ${marchesFilterType === "appel_offre" ? "gold" : "ghost"} sm`} onClick={() => setType("appel_offre")}>Appels d'offre</button>
          <button className={`btn ${marchesFilterType === "cotation" ? "gold" : "ghost"} sm`} onClick={() => setType("cotation")}>Cotations</button>
          <button className={`btn ${marchesFilterType === "exceptionnel" ? "gold" : "ghost"} sm`} onClick={() => setType("exceptionnel")}>Exceptionnels</button>
          <span style={{ width: 1, background: "var(--gray-200)", margin: "0 4px" }} />
          <button className={`btn ${!marchesFilterAnnee ? "gold" : "ghost"} sm`} onClick={() => setAnnee("")}>Toutes années</button>
          {annees.map((a: any) => (
            <button key={a} className={`btn ${String(marchesFilterAnnee) === String(a) ? "gold" : "ghost"} sm`} onClick={() => setAnnee(String(a))}>{a}</button>
          ))}
        </div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Type</th><th>Intitulé</th><th>Autorité contractante</th><th>Attributaire</th><th>Montant HT</th><th>Marge nette</th><th>Reste à payer</th><th>Statut</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={11}>Aucun marché enregistré.</EmptyRow> : null}
              {list.map((m) => {
                const marge = m.montantHT - m.depensesTotales;
                const reste = Math.max(0, m.montantHT - m.montantPaye);
                return (
                  <tr key={m.id || m.ref}>
                    <td className="ref">{m.ref}</td>
                    <td className="rowsub">{m.dateCreation || m.annee || "—"}</td>
                    <td>{marcheTypeTag(m.type)}</td>
                    <td><div className="rowtitle">{m.intitule}</div>{m.observation ? <div className="rowsub" style={{ color: "var(--gold2-dark)" }}>{m.observation}</div> : null}</td>
                    <td className="rowsub">{m.autoriteContractante}</td>
                    <td>{m.attributaire}{m.attributaire !== FILIALE ? <span className="tag tag-neutral" style={{ marginLeft: 4 }}>Financé {FILIALE}</span> : null}</td>
                    <td className="amount">{fmtGNF(m.montantHT)}</td>
                    <td className="amount" style={{ color: "var(--green-dark)" }}>{fmtGNF(marge)}</td>
                    <td className="amount" style={{ color: reste > 0 ? "var(--red-dark)" : "var(--text-2)" }}>{reste > 0 ? fmtGNF(reste) : "Soldé"}</td>
                    <td>{marcheStatutBadge(m)}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button className="btn ghost sm" onClick={() => openMarcheDetailModal(m.id)}>Détail</button>{" "}
                      <button className="btn ghost sm" onClick={() => openMarcheEditModal(m.id)}>Modifier</button>{" "}
                      {!aContrat(m) ? <><button className="btn gold sm" onClick={() => recreerContratDepuisMarche(m.id)}>Recréer le contrat</button>{" "}</> : null}
                      <button className="btn danger sm" onClick={() => supprimerMarche(m.id)}>Supprimer</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      {n > 0 ? (
        <Panel title="Financements inter-filiales" count={`${n} marché${pl(n)}`}>
          <div className="rowsub" style={{ marginBottom: 10 }}>Marchés financés par {FILIALE} mais exécutés par une autre filiale du groupe — la marge/le remboursement reste dû à {FILIALE}.</div>
          <TableWrap>
            <table>
              <thead><tr><th>Référence</th><th>Intitulé</th><th>Exécuté par</th><th>Montant HT</th><th>Marge due à {FILIALE}</th><th>Statut</th></tr></thead>
              <tbody>
                {financesParDCE.map((m) => (
                  <tr key={m.id || m.ref}>
                    <td className="ref">{m.ref}</td><td className="rowtitle">{m.intitule}</td><td>{m.attributaire}</td>
                    <td className="amount">{fmtGNF(m.montantHT)}</td>
                    <td className="amount" style={{ color: "var(--green-dark)" }}>{fmtGNF(m.montantHT - m.depensesTotales)}</td>
                    <td>{marcheStatutBadge(m)}</td>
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

/* ---------------------------------------------------------------------- */
/* Nouveau marché                                                           */
/* ---------------------------------------------------------------------- */
export let marcheDraft: any = null;
export function resetMarcheDraft() {
  marcheDraft = {
    type: "appel_offre", annee: "2026", intitule: "", autoriteContractante: "", attributaire: FILIALE, montantHT: "", depensesTotales: "",
    statut: "negociation", dateAttribution: "", observation: "", numeroContrat: "", preuveDocument: "", modeReglement: [], activiteConcernee: "",
    uploading: null, errors: {},
  };
}
/** Inputs are controlled, so the draft is always current. */
export function marcheCapture() {
  if (!marcheDraft) resetMarcheDraft();
  return marcheDraft;
}
export function marcheSetField(key: string, val: any) {
  marcheCapture();
  marcheDraft[key] = val;
  notifyDraft();
}
export function marcheFileChange(stored: string) {
  marcheCapture();
  marcheDraft.preuveDocument = stored;
  marcheDraft.uploading = null;
  notifyDraft();
}

export function ViewCommercial_nouveauMarche() {
  useData();
  useDraft();
  if (!marcheDraft) resetMarcheDraft();
  const d = marcheDraft, err = d.errors || {};
  const input = (key: string, placeholder: string) => ["montantHT", "depensesTotales"].includes(key) ? (
    <MoneyInput className="field-input" style={errStyle(err[key])} placeholder={placeholder} value={d[key] || ""} onValueChange={(value) => marcheSetField(key, value)} />
  ) : (
    <input type="text" className="field-input" style={errStyle(err[key])} placeholder={placeholder} value={d[key] || ""} onChange={(e) => marcheSetField(key, e.target.value)} />
  );
  return (
    <Panel title="Nouveau marché">
      <div className="r-grid" style={{ gap: 12, marginBottom: 12 }}>
        <Field label="Type">
          <select className="field-input" value={d.type} onChange={(e) => marcheSetField("type", e.target.value)}>
            <option value="appel_offre">Appel d'offre</option>
            <option value="cotation">Cotation</option>
            <option value="exceptionnel">Activité exceptionnelle</option>
          </select>
        </Field>
        <Field label="Année">
          <select className="field-input" value={d.annee} onChange={(e) => marcheSetField("annee", e.target.value)}>
            <option value="2025">2025</option>
            <option value="2026">2026</option>
            <option value="2027">2027</option>
          </select>
        </Field>
        <Field label="Statut">
          <select className="field-input" value={d.statut} onChange={(e) => marcheSetField("statut", e.target.value)}>
            {Object.entries(MARCHE_STATUT_LABELS).map(([k, v]) => <option key={k} value={k}>{v.l}</option>)}
          </select>
        </Field>
      </div>
      <Field label={<>Intitulé du marché <Star on={err.intitule} /></>} error={!!err.intitule} style={{ marginBottom: 12 }}>
        {input("intitule", "Ex : Fourniture de matériel informatique")}
      </Field>
      <div className="r-grid" style={{ gap: 12, marginBottom: 12 }}>
        <Field label={<>Autorité contractante <Star on={err.autoriteContractante} /></>} error={!!err.autoriteContractante}>
          {input("autoriteContractante", "Ex : Ministère de la Santé")}
        </Field>
        <Field label="Attributaire (qui exécute)" hint={`Si différent de "${FILIALE}", le marché apparaîtra dans les financements inter-filiales.`}>
          {input("attributaire", `Ex : ${FILIALE}`)}
        </Field>
      </div>
      <div className="r-grid" style={{ gap: 12, marginBottom: 12 }}>
        <Field label={<>Montant HT (GNF) <Star on={err.montantHT} /></>} error={!!err.montantHT}>
          {input("montantHT", "Ex : 2815380000")}
        </Field>
        <Field label="Dépenses totales estimées (GNF)">{input("depensesTotales", "Ex : 1035606887")}</Field>
      </div>
      <div className="r-grid" style={{ gap: 12, marginBottom: 12 }}>
        <Field label="Date d'attribution (optionnel)">{input("dateAttribution", "Ex : 12 février 2026")}</Field>
        <Field label="N° de référence du contrat">{input("numeroContrat", "Ex : CTR-2026-014")}</Field>
      </div>
      <Field
        label={<>Preuve du document contractuel <Star on={err.preuveDocument} /></>}
        error={!!err.preuveDocument}
        hint="Contrat signé, bon de commande, ou notification d'attribution du marché."
        style={{ marginBottom: 12 }}
      >
        <FileDrop folder="marches" value={d.preuveDocument} onChange={(stored) => marcheFileChange(stored)} label="Cliquer pour joindre le document" />
      </Field>
      <Field label="Observation (optionnel)" style={{ marginBottom: 14 }}>
        <textarea className="field-input" rows={2} placeholder="Ex : Livraison bloquée par..." value={d.observation || ""} onChange={(e) => marcheSetField("observation", e.target.value)} />
      </Field>
      <button className="btn gold" onClick={marcheSubmit}>Enregistrer le marché</button>
    </Panel>
  );
}

function nextRefContrat2026(): string {
  const nums = (DATA.contrats || []).map((c: any) => { const m = (c.ref || "").match(/^CT-2026-(\d+)$/); return m ? parseInt(m[1], 10) : 0; });
  return `CT-2026-${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(4, "0")}`;
}

export function marcheSubmit() {
  if (!requireDomainDirector("projets_marches", "créer un marché")) return;
  marcheCapture();
  const d = marcheDraft;
  const errors: any = {};
  if (!d.intitule || !d.intitule.trim()) errors.intitule = true;
  if (!d.autoriteContractante || !d.autoriteContractante.trim()) errors.autoriteContractante = true;
  const montantHT = parseInt(String(d.montantHT || "").replace(/\D/g, ""), 10) || 0;
  if (!montantHT) errors.montantHT = true;
  if (!d.preuveDocument) errors.preuveDocument = true;
  if (Object.keys(errors).length) { d.errors = errors; notifyDraft(); return; }

  const depensesTotales = parseInt(String(d.depensesTotales || "").replace(/\D/g, ""), 10) || 0;
  const annee = d.annee || "2026";
  // Sequential numbering from the highest existing number for the year — never a collision.
  const numExistants = (DATA.marches || []).filter((m: any) => (m.ref || "").startsWith(`MAR-${annee}-`)).map((m: any) => {
    const mm = (m.ref || "").match(/^MAR-\d+-(\d+)$/); return mm ? parseInt(mm[1], 10) : 0;
  });
  const ref = `MAR-${annee}-${String((numExistants.length ? Math.max(...numExistants) : 0) + 1).padStart(4, "0")}`;
  const financePar = FILIALE;
  const attributaire = (d.attributaire || financePar).trim() || financePar;
  const newM: any = {
    id: uid("mar"), ref, type: d.type, annee: parseInt(d.annee, 10) || 2026, intitule: d.intitule.trim(), autoriteContractante: d.autoriteContractante.trim(),
    attributaire, financePar, montantHT, depensesTotales, montantPaye: 0,
    statut: d.statut, dateAttribution: d.dateAttribution ? d.dateAttribution.trim() : null, observation: d.observation ? d.observation.trim() : null,
    numeroContrat: d.numeroContrat ? d.numeroContrat.trim() : null, preuveDocument: d.preuveDocument,
    creePar: currentPerson(), dateCreation: DATA.today, paiements: [],
  };
  DATA.marches = DATA.marches || [];
  DATA.marches.push(newM);

  // Every new marché automatically creates a contract, sent to Contrôle Interne for validation.
  const refContrat = nextRefContrat2026();
  const newContrat: any = {
    id: uid("ct"), ref: refContrat, type: "marche", client: attributaire, filiale: financePar, objet: newM.intitule,
    numeroReferenceContrat: newM.numeroContrat, marcheRef: ref, montant: montantHT,
    pieces: [{ nom: "Document contractuel", fichier: newM.preuveDocument }],
    activiteConcernee: null,
    modeReglement: d.modeReglement || [],
    statut: "attente_controle", creePar: newM.creePar, dateCreation: newM.dateCreation,
  };
  DATA.contrats = DATA.contrats || [];
  DATA.contrats.push(newContrat);

  resetMarcheDraft();
  notifyDraft();
  toast(`${ref} enregistré — contrat ${refContrat} créé et transmis au Contrôle Interne pour validation.`);
  commit();
  go("pm_marches");
  dbInsert("marches", {
    ref, type: newM.type, annee: newM.annee, intitule: newM.intitule, autorite_contractante: newM.autoriteContractante, attributaire, finance_par: financePar,
    montant_ht: montantHT, depenses_totales: depensesTotales, montant_paye: 0, statut: newM.statut, date_attribution: newM.dateAttribution,
    observation: newM.observation, numero_contrat: newM.numeroContrat, preuve_document: newM.preuveDocument, cree_par: newM.creePar, date_creation: newM.dateCreation, paiements: [],
  }).then((inserted) => {
    if (inserted) { newM.id = inserted.id; commit(); }
    else {
      DATA.marches = (DATA.marches || []).filter((x: any) => x !== newM);
      toast(`Échec de l'enregistrement du marché ${ref} — réessaie de le soumettre.`);
      commit();
    }
  });
  dbInsert("contrats", {
    ref: refContrat, type: "marche", client: attributaire, filiale: financePar, objet: newContrat.objet,
    numero_reference_contrat: newContrat.numeroReferenceContrat, marche_ref: ref, montant: montantHT,
    pieces: newContrat.pieces, activite_concernee: newContrat.activiteConcernee, mode_reglement: newContrat.modeReglement, statut: "attente_controle", cree_par: newContrat.creePar, date_creation: newContrat.dateCreation,
  }).then((inserted) => {
    if (inserted) { newContrat.id = inserted.id; commit(); }
    else {
      DATA.contrats = (DATA.contrats || []).filter((x: any) => x !== newContrat);
      toast(`Échec de l'enregistrement du contrat ${refContrat} — réessaie de soumettre le marché ${ref}.`);
      commit();
    }
  });
}

export function recreerContratDepuisMarche(marcheId: any) {
  const m = findMarche(marcheId);
  if (!m) return;
  if (aContrat(m)) { toast("Un contrat existe déjà pour ce marché."); return; }
  const refContrat = nextRefContrat2026();
  const newContrat: any = {
    id: uid("ct"), ref: refContrat, type: "marche", client: m.attributaire, filiale: m.financePar || FILIALE, objet: m.intitule,
    numeroReferenceContrat: m.numeroContrat, marcheRef: m.ref, montant: m.montantHT,
    pieces: [{ nom: "Document contractuel", fichier: m.preuveDocument }],
    activiteConcernee: null, modeReglement: [],
    statut: "attente_controle", creePar: currentPerson(), dateCreation: DATA.today,
  };
  DATA.contrats = DATA.contrats || [];
  DATA.contrats.push(newContrat);
  toast(`Contrat ${refContrat} recréé pour le marché ${m.ref}.`);
  commit();
  dbInsert("contrats", {
    ref: refContrat, type: "marche", client: newContrat.client, filiale: newContrat.filiale, objet: newContrat.objet,
    numero_reference_contrat: newContrat.numeroReferenceContrat, marche_ref: newContrat.marcheRef, montant: newContrat.montant,
    pieces: newContrat.pieces, activite_concernee: newContrat.activiteConcernee, mode_reglement: newContrat.modeReglement, statut: "attente_controle", cree_par: newContrat.creePar, date_creation: newContrat.dateCreation,
  }).then((inserted) => {
    if (inserted) { newContrat.id = inserted.id; commit(); }
    else {
      DATA.contrats = (DATA.contrats || []).filter((x: any) => x !== newContrat);
      toast(`Échec de l'enregistrement du contrat ${refContrat} — réessaie de le recréer.`);
      commit();
    }
  });
}

export function supprimerMarche(id: any) {
  const m = findMarche(id);
  if (!m) return;
  confirmerSuppression(`Supprimer le marché « ${m.ref} — ${m.intitule} » ?`, "", () => {
    closeModal();
    supprimerDeCollection("marches", id, { label: `Marché ${m.ref}`, dbTable: "marches", dbRefField: "ref", dbRefCol: "ref" });
  });
}

/* ---------------------------------------------------------------------- */
/* Détail / modification / encaissement                                     */
/* ---------------------------------------------------------------------- */
function MarcheDetailModal({ idOrRef }: { idOrRef: any }) {
  useData();
  const [montant, setMontant] = useState("");
  const [reference, setReference] = useState("");
  const m = findMarche(idOrRef);
  if (!m) return <Modal title="Marché introuvable" />;
  const marge = m.montantHT - m.depensesTotales;
  const reste = Math.max(0, m.montantHT - m.montantPaye);
  const role = currentRole();
  const peutGerer = canPerformAs("projets_marches") || role?.direction === "dg" || role?.key === "administrateur";
  return (
    <Modal
      title={`${m.ref} — ${m.intitule}`}
      sub={`${MARCHE_TYPE_LABELS[m.type]} · ${m.autoriteContractante}`}
      width={600}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Fermer</button>
          {peutGerer ? (
            <>
              <button className="btn ghost" onClick={() => openMarcheEditModal(m.id)}>Modifier</button>
              <button className="btn danger" onClick={() => supprimerMarche(m.id)}>Supprimer ce marché</button>
              {reste > 0 ? <button className="btn gold" onClick={() => marcheEncaisserSubmit(idOrRef, montant, reference)}>Enregistrer l'encaissement</button> : null}
            </>
          ) : null}
        </>
      }
    >
      <div style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 12, background: "var(--gray-50)" }}>
        <div className="stat-row"><span>Attributaire</span><span className="v">{m.attributaire}</span></div>
        <div className="stat-row"><span>Montant HT</span><span className="v">{fmtGNF(m.montantHT)}</span></div>
        <div className="stat-row"><span>Dépenses totales</span><span className="v">{fmtGNF(m.depensesTotales)}</span></div>
        <div className="stat-row"><span>Marge nette</span><span className="v" style={{ color: "var(--green-dark)" }}>{fmtGNF(marge)}</span></div>
        <div className="stat-row"><span>Montant payé</span><span className="v">{fmtGNF(m.montantPaye)}</span></div>
        <div className="stat-row"><span>Reste à payer</span><span className="v" style={{ color: reste > 0 ? "var(--red-dark)" : "var(--text-2)" }}>{reste > 0 ? fmtGNF(reste) : "Soldé"}</span></div>
        <div className="stat-row"><span>Statut</span><span className="v">{marcheStatutBadge(m)}</span></div>
        {m.dateAttribution ? <div className="stat-row"><span>Date d'attribution</span><span className="v">{m.dateAttribution}</span></div> : null}
      </div>
      {m.observation ? <div className="rowsub" style={{ marginBottom: 12 }}>📝 {m.observation}</div> : null}
      <CoutsEngagesBox
        refProjet={m.ref}
        plafond={m.montantHT}
        titre="Coûts engagés sur ce marché (expressions de besoin + décaissements liés)"
        depasseLabel="dépasse le montant HT du marché"
        aucunLabel="Aucune expression de besoin ni décaissement lié à ce marché pour l'instant."
      />
      {m.paiements && m.paiements.length > 0 ? (
        <>
          <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>Historique des paiements</div>
          <div style={{ maxHeight: 140, overflowY: "auto", border: "1px solid var(--gray-100)", borderRadius: 8, padding: "8px 10px", marginBottom: 12 }}>
            {m.paiements.map((p: any, i: number) => (
              <div key={i} className="stat-row"><span>{p.date} — {p.reference}</span><span className="v">{fmtGNF(p.montant)}</span></div>
            ))}
          </div>
        </>
      ) : null}
      {reste > 0 && peutGerer ? (
        <>
          <ModalLabel>Enregistrer un encaissement</ModalLabel>
          <MoneyInput className="field-input" placeholder="Ex : 1000000000" value={montant} onValueChange={setMontant} style={{ marginBottom: 8 }} />
          <input type="text" className="field-input" placeholder="Référence (ex : Virement Trésor Public)" value={reference} onChange={(e) => setReference(e.target.value)} />
        </>
      ) : null}
    </Modal>
  );
}
export function openMarcheDetailModal(idOrRef: any) {
  if (!findMarche(idOrRef)) return;
  showModal(<MarcheDetailModal idOrRef={idOrRef} />);
}

function MarcheEditModal({ idOrRef }: { idOrRef: any }) {
  const m = findMarche(idOrRef);
  const [v, setV] = useState<any>(() => ({
    intitule: m.intitule || "", type: m.type, autoriteContractante: m.autoriteContractante || "", financePar: m.financePar || "",
    attributaire: m.attributaire || "", montantHT: String(m.montantHT || 0), depensesTotales: String(m.depensesTotales || 0),
    montantPaye: String(m.montantPaye || 0), dateAttribution: m.dateAttribution || "", statut: m.statut, observation: m.observation || "",
  }));
  const set = (k: string) => (e: any) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal
      title={`Modifier — ${m.ref}`}
      width={560}
      footer={
        <>
          <button className="btn ghost" onClick={() => openMarcheDetailModal(m.id)}>Annuler</button>
          <button className="btn gold" onClick={() => marcheEditSubmit(idOrRef, v)}>Enregistrer</button>
        </>
      }
    >
      <ModalLabel>Intitulé</ModalLabel>
      <input type="text" className="field-input" value={v.intitule} onChange={set("intitule")} />
      <ModalLabel>Type</ModalLabel>
      <select className="field-input" value={v.type} onChange={set("type")}>
        {Object.entries(MARCHE_TYPE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <ModalLabel>Autorité contractante</ModalLabel>
      <input type="text" className="field-input" value={v.autoriteContractante} onChange={set("autoriteContractante")} />
      <div className="r-grid" style={{ gap: 10 }}>
        <div><ModalLabel>Financé par</ModalLabel><input type="text" className="field-input" value={v.financePar} onChange={set("financePar")} /></div>
        <div><ModalLabel>Attributaire / exécutant</ModalLabel><input type="text" className="field-input" value={v.attributaire} onChange={set("attributaire")} /></div>
      </div>
      <ModalLabel>Montant HT (GNF)</ModalLabel>
      <MoneyInput className="field-input" value={v.montantHT} onValueChange={(montantHT) => setV({ ...v, montantHT })} />
      <div className="r-grid" style={{ gap: 10 }}>
        <div><ModalLabel>Dépenses totales (GNF)</ModalLabel><MoneyInput className="field-input" value={v.depensesTotales} onValueChange={(depensesTotales) => setV({ ...v, depensesTotales })} /></div>
        <div><ModalLabel>Montant payé (GNF)</ModalLabel><MoneyInput className="field-input" value={v.montantPaye} onValueChange={(montantPaye) => setV({ ...v, montantPaye })} /></div>
      </div>
      <ModalLabel>Date d'attribution</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : 12 septembre 2026" value={v.dateAttribution} onChange={set("dateAttribution")} />
      <ModalLabel>Statut</ModalLabel>
      <select className="field-input" value={v.statut} onChange={set("statut")}>
        {Object.entries(MARCHE_STATUT_LABELS).map(([k, x]) => <option key={k} value={k}>{x.l}</option>)}
      </select>
      <ModalLabel>Observation</ModalLabel>
      <textarea className="field-input" rows={2} value={v.observation} onChange={set("observation")} />
    </Modal>
  );
}
export function openMarcheEditModal(idOrRef: any) {
  if (!findMarche(idOrRef)) return;
  showModal(<MarcheEditModal idOrRef={idOrRef} />);
}

export function marcheEditSubmit(idOrRef: any, v: any) {
  const m = findMarche(idOrRef);
  if (!m) return;
  const prev = {
    intitule: m.intitule, type: m.type, autoriteContractante: m.autoriteContractante, financePar: m.financePar,
    attributaire: m.attributaire, montantHT: m.montantHT, depensesTotales: m.depensesTotales, montantPaye: m.montantPaye,
    dateAttribution: m.dateAttribution, statut: m.statut, observation: m.observation,
  };
  const num = (s: any) => parseInt(String(s || "").replace(/\D/g, ""), 10) || 0;
  m.intitule = String(v.intitule || "").trim();
  m.type = v.type;
  m.autoriteContractante = String(v.autoriteContractante || "").trim();
  m.financePar = String(v.financePar || "").trim();
  m.attributaire = String(v.attributaire || "").trim();
  m.montantHT = num(v.montantHT);
  m.depensesTotales = num(v.depensesTotales);
  m.montantPaye = num(v.montantPaye);
  m.dateAttribution = String(v.dateAttribution || "").trim() || null;
  m.statut = v.statut;
  m.observation = String(v.observation || "").trim() || null;
  toast(`${m.ref} — enregistrement en cours...`);
  dbUpdate("marches", m.ref, {
    intitule: m.intitule, type: m.type, autorite_contractante: m.autoriteContractante, finance_par: m.financePar,
    attributaire: m.attributaire, montant_ht: m.montantHT, depenses_totales: m.depensesTotales, montant_paye: m.montantPaye,
    date_attribution: m.dateAttribution, statut: m.statut, observation: m.observation,
  }).then((success) => {
    if (!success) { Object.assign(m, prev); openErrorBanner(`Échec de l'enregistrement de ${m.ref} — rien n'a été transmis à la base.`); commit(); return; }
    toast(`${m.ref} mis à jour et confirmé en base.`);
    commit();
    openMarcheDetailModal(idOrRef);
  });
}

export function marcheEncaisserSubmit(idOrRef: any, montantSaisi: string, referenceSaisie: string) {
  const m = findMarche(idOrRef);
  if (!m) return;
  const montant = parseInt(String(montantSaisi || "").replace(/\D/g, ""), 10) || 0;
  const reference = String(referenceSaisie || "").trim() || "Encaissement";
  if (!montant) { toast("Merci de saisir un montant."); return; }
  const prev = { montantPaye: m.montantPaye, paiements: m.paiements, statut: m.statut };
  m.montantPaye = (m.montantPaye || 0) + montant;
  m.paiements = [...(m.paiements || []), { montant, date: DATA.today, reference }];
  if (m.montantPaye >= m.montantHT) m.statut = "paye_integralement";
  closeModal();
  toast(`Encaissement de ${fmtGNF(montant)} enregistré sur ${m.ref}.`);
  commit();
  dbUpdate("marches", m.ref, { montant_paye: m.montantPaye, statut: m.statut, paiements: m.paiements }).then((ok) => {
    if (!ok) { Object.assign(m, prev); toast(`Échec — l'encaissement sur ${m.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

/* ---------------------------------------------------------------------- */
/* Direction des Projets & Marchés — tableau de bord, registre, financements */
/* ---------------------------------------------------------------------- */
export function ViewProjetsMarches_dashboard() {
  useData();
  const marches = marchesPourActivite(FILIALE);
  const projets = (DATA.projetsExtension || []).filter((p: any) => p.filiale === FILIALE);
  const montantTotalMarches = marches.reduce((s, m) => s + m.montantHT, 0);
  const margeTotale = marches.reduce((s, m) => s + (m.montantHT - m.depensesTotales), 0);
  const enCours = projets.filter((p: any) => p.statut === "en_cours");
  const budgetProjets = projets.reduce((s: number, p: any) => s + p.budgetPrevisionnel, 0);
  const financements = marches.filter((m) => m.financePar !== m.attributaire);
  const n = financements.length;
  return (
    <>
      <Panel title="Direction des Projets & Marchés">
        <KpiGrid>
          <Kpi label="Marchés (montant HT cumulé)" value={fmtGNF(montantTotalMarches)} />
          <Kpi label="Marge nette cumulée" value={fmtGNF(margeTotale)} tone="success" />
          <Kpi label="Projets d'extension en cours" value={enCours.length} />
          <Kpi label="Budget projets d'extension" value={fmtGNF(budgetProjets)} />
        </KpiGrid>
        {n > 0 ? <div className="rowsub" style={{ marginTop: 12 }}>{n} marché{pl(n)} avec financement inter-filiales actif{pl(n)}.</div> : null}
      </Panel>
      <Panel title="Projets d'extension en cours">
        {enCours.length === 0 ? <div className="empty">Aucun projet en cours.</div> : null}
        {enCours.map((p: any) => {
          const avg = avancementProjet(p);
          return (
            <div key={p.id || p.ref} className="stat-row" style={{ alignItems: "center" }}>
              <span><b>{p.nom}</b> <span className="rowsub">— {p.filiale}</span></span>
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <ProgressBar pct={avg} style={{ width: 120 }} />
                <span className="v">{avg}%</span>
              </span>
            </div>
          );
        })}
      </Panel>
    </>
  );
}

export function ViewProjetsMarches_marches() {
  useData();
  const list = marchesPourActivite(FILIALE);
  const role = currentRole();
  const peutGerer = canPerformAs("projets_marches") || role?.direction === "dg" || role?.key === "administrateur";
  return (
    <Panel title="Registre des marchés" count={`${list.length} marché${pl(list.length)}`}>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Date</th><th>Type</th><th>Intitulé</th><th>Financé par</th><th>Attributaire</th><th>Montant HT</th><th>Marge nette</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={10}>Aucun marché pour ce périmètre.</EmptyRow> : null}
            {list.map((m) => (
              <tr key={m.id || m.ref}>
                <td className="ref">{m.ref}</td>
                <td className="rowsub">{m.dateCreation || m.annee || "—"}</td>
                <td>{marcheTypeTag(m.type)}</td>
                <td className="rowtitle">{m.intitule}</td>
                <td className="rowsub">{m.financePar}{m.financePar !== m.attributaire ? <> <span className="tag tag-neutral">Inter-filiale</span></> : null}</td>
                <td className="rowsub">{m.attributaire}</td>
                <td className="amount">{fmtGNF(m.montantHT)}</td>
                <td className="amount" style={{ color: "var(--green-dark)" }}>{fmtGNF(m.montantHT - m.depensesTotales)}</td>
                <td>{marcheStatutBadge(m)}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="btn ghost sm" onClick={() => openMarcheDetailModal(m.id)}>Détail</button>
                  {peutGerer ? (
                    <>
                      {" "}<button className="btn ghost sm" onClick={() => openMarcheEditModal(m.id)}>Modifier</button>
                      {!aContrat(m) ? <>{" "}<button className="btn gold sm" onClick={() => recreerContratDepuisMarche(m.id)}>Recréer le contrat</button></> : null}
                      {" "}<button className="btn danger sm" onClick={() => supprimerMarche(m.id)}>Supprimer</button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function ViewProjetsMarches_nouveauMarche() {
  if (!isDomainDirector("projets_marches")) {
    return (
      <Panel title="Nouveau marché">
        <div className="alert-box danger">Réservé au Directeur Projets & Marchés — les collaborateurs suivent les marchés existants et les projets (étapes).</div>
      </Panel>
    );
  }
  return <ViewCommercial_nouveauMarche />;
}

export function ViewProjetsMarches_financements() {
  useData();
  const list: any[] = (DATA.marches || []).filter((m: any) => m.financePar !== m.attributaire);
  const parFiliale: Record<string, { montant: number; marge: number; n: number }> = {};
  list.forEach((m) => {
    parFiliale[m.financePar] = parFiliale[m.financePar] || { montant: 0, marge: 0, n: 0 };
    parFiliale[m.financePar].montant += m.montantHT;
    parFiliale[m.financePar].marge += m.montantHT - m.depensesTotales;
    parFiliale[m.financePar].n += 1;
  });
  return (
    <Panel title="Financements inter-filiales" count={`${list.length} marché${pl(list.length)}`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Marchés où l'activité qui finance diffère de l'activité qui exécute — la marge/le remboursement reste dû au financeur.</div>
      {Object.keys(parFiliale).length ? (
        <div style={{ marginBottom: 16 }}>
          <KpiGrid>
            {Object.entries(parFiliale).map(([f, v]) => <Kpi key={f} label={`Dû à ${f}`} value={fmtGNF(v.marge)} tone="success" />)}
          </KpiGrid>
        </div>
      ) : null}
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Intitulé</th><th>Financé par</th><th>Exécuté par</th><th>Montant HT</th><th>Marge due au financeur</th><th>Statut</th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucun financement inter-filiales actif.</EmptyRow> : null}
            {list.map((m) => (
              <tr key={m.id || m.ref}>
                <td className="ref">{m.ref}</td><td className="rowtitle">{m.intitule}</td><td>{m.financePar}</td><td>{m.attributaire}</td>
                <td className="amount">{fmtGNF(m.montantHT)}</td>
                <td className="amount" style={{ color: "var(--green-dark)" }}>{fmtGNF(m.montantHT - m.depensesTotales)}</td>
                <td>{marcheStatutBadge(m)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}
