/* Projets d'extension — liste, création, phases et avancement. */
import { useState } from "react";
import { DATA, commit, useData } from "@/store/data";
import { currentDirection, currentPerson, go } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais } from "@/lib/db";
import { closeModal, confirmerSuppression, Modal, openErrorBanner, toast } from "@/lib/ui";
import { fmtGNF, uid } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { EmptyRow, Field, Panel, TableWrap } from "@/components/kit";
import {
  PHASE_STATUT_LABELS, PROJET_STATUT_LABELS, avancementProjet, coutsEngagesProjet, findProjetExtension, projetStatutBadge,
} from "./helpers";
import { CoutsEngagesBox, ModalLabel, ProgressBar, notifyDraft, showModal, supprimerDeCollection, useDraft } from "./internal";

const Star = ({ on }: { on: any }) => (on ? <span style={{ color: "var(--red)" }}> *</span> : null);

export function ViewProjetsMarches_projets() {
  useData();
  const list: any[] = (DATA.projetsExtension || []).filter((p: any) => p.filiale === FILIALE);
  return (
    <Panel title="Projets d'extension" count={`${list.length} projet${list.length > 1 ? "s" : ""}`}>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Projet</th><th>Activité</th><th>Budget prévisionnel</th><th>Coûts engagés</th><th>Période</th><th>Avancement</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={9}>Aucun projet d'extension pour ce périmètre.</EmptyRow> : null}
            {list.map((p) => {
              const avg = avancementProjet(p);
              const couts = coutsEngagesProjet(p.ref);
              const depasse = p.budgetPrevisionnel > 0 && couts.total > p.budgetPrevisionnel;
              return (
                <tr key={p.id || p.ref}>
                  <td className="ref">{p.ref}</td>
                  <td className="rowtitle">{p.nom}</td>
                  <td className="rowsub">{p.filiale}</td>
                  <td className="amount">{fmtGNF(p.budgetPrevisionnel)}</td>
                  <td className="amount" style={depasse ? { color: "var(--red-dark)" } : undefined}>{fmtGNF(couts.total)}{depasse ? " ⚠" : ""}</td>
                  <td className="rowsub">{p.dateDebut} → {p.dateFinPrevue}</td>
                  <td><ProgressBar pct={avg} /><div className="rowsub">{avg}%</div></td>
                  <td>{projetStatutBadge(p)}</td>
                  <td><button className="btn ghost sm" onClick={() => openProjetExtensionModal(p.id)}>Détail</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---- Nouveau projet ---- */
export let projetDraft: any = null;
export function resetProjetDraft() {
  projetDraft = { nom: "", filiale: "", description: "", budgetPrevisionnel: "", dateDebut: "", dateFinPrevue: "", errors: {} };
}
/** Inputs are controlled, so the draft is always current. */
export function projetCapture() {
  if (!projetDraft) resetProjetDraft();
  return projetDraft;
}
function projetSetField(key: string, val: any) {
  projetCapture();
  projetDraft[key] = val;
  notifyDraft();
}

export function ViewProjetsMarches_nouveauProjet() {
  useData();
  useDraft();
  if (!projetDraft) resetProjetDraft();
  const d = projetDraft, err = d.errors || {};
  const input = (key: string, placeholder: string) => (
    <input type="text" className="field-input" style={err[key] ? { borderColor: "var(--red)" } : undefined} placeholder={placeholder} value={d[key] || ""} onChange={(e) => projetSetField(key, e.target.value)} />
  );
  return (
    <Panel title="Nouveau projet d'extension" count={FILIALE}>
      <Field label={<>Nom du projet <Star on={err.nom} /></>} error={!!err.nom} style={{ marginBottom: 12 }}>
        {input("nom", "Ex : Extension du dépôt de Kindia")}
      </Field>
      <Field label="Description" style={{ marginBottom: 12 }}>
        <textarea className="field-input" rows={2} placeholder="Objet et périmètre du projet" value={d.description || ""} onChange={(e) => projetSetField("description", e.target.value)} />
      </Field>
      <div className="r-grid" style={{ gap: 12, marginBottom: 14 }}>
        <Field label={<>Budget prévisionnel (GNF) <Star on={err.budgetPrevisionnel} /></>} error={!!err.budgetPrevisionnel}>
          {input("budgetPrevisionnel", "Ex : 1800000000")}
        </Field>
        <Field label="Date de début">{input("dateDebut", "Ex : 01 septembre 2026")}</Field>
        <Field label="Date de fin prévue">{input("dateFinPrevue", "Ex : 31 décembre 2026")}</Field>
      </div>
      <button className="btn gold" onClick={projetSubmit}>Créer le projet</button>
    </Panel>
  );
}

export async function projetSubmit() {
  projetCapture();
  const d = projetDraft;
  const errors: any = {};
  if (!String(d.nom || "").trim()) errors.nom = true;
  const budget = parseInt(String(d.budgetPrevisionnel || "").replace(/\D/g, ""), 10) || 0;
  if (!budget) errors.budgetPrevisionnel = true;
  if (Object.keys(errors).length) { d.errors = errors; notifyDraft(); return; }

  const ref = await nextRefFrais("projets_extension", "PRJ-2026-", DATA.projetsExtension);
  const newP: any = {
    id: uid("proj"), ref, nom: d.nom.trim(), filiale: FILIALE, description: String(d.description || "").trim() || null,
    budgetPrevisionnel: budget, dateDebut: String(d.dateDebut || "").trim() || null, dateFinPrevue: String(d.dateFinPrevue || "").trim() || null, statut: "planification",
    phases: [], creePar: currentPerson(), dateCreation: DATA.today,
  };
  DATA.projetsExtension = DATA.projetsExtension || [];
  DATA.projetsExtension.push(newP);
  resetProjetDraft();
  notifyDraft();
  toast(`${ref} créé — ${newP.nom}.`);
  commit();
  go("pm_projets");
  dbInsert("projets_extension", {
    ref, nom: newP.nom, filiale: newP.filiale, description: newP.description, budget_previsionnel: budget,
    date_debut: newP.dateDebut, date_fin_prevue: newP.dateFinPrevue, statut: "planification", phases: [],
    cree_par: newP.creePar, date_creation: newP.dateCreation,
  }).then((inserted) => {
    if (inserted) { newP.id = inserted.id; commit(); }
    else {
      DATA.projetsExtension = (DATA.projetsExtension || []).filter((x: any) => x !== newP);
      toast(`Échec de l'enregistrement de ${ref} — réessaie de créer le projet.`);
      commit();
    }
  });
}

export function supprimerProjetExtension(id: any) {
  const p = findProjetExtension(id);
  if (!p) return;
  confirmerSuppression(`Supprimer le projet « ${p.ref} — ${p.nom} » ?`, "", () => {
    closeModal();
    supprimerDeCollection("projetsExtension", id, { label: `Projet ${p.ref}`, dbTable: "projets_extension", dbRefField: "ref", dbRefCol: "ref" });
  });
}

/* ---- Détail du projet ---- */
function PhaseAvancementInput({ projetId, idx, pct }: { projetId: any; idx: number; pct: number }) {
  const [v, setV] = useState(String(pct));
  const apply = () => { if (String(parseInt(v, 10) || 0) !== String(pct)) projetMajAvancement(projetId, idx, v); };
  return (
    <input
      type="number" min={0} max={100} value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={apply}
      onKeyDown={(e) => { if (e.key === "Enter") apply(); }}
      style={{ width: 60, border: "1px solid var(--gray-200)", borderRadius: 6, padding: "4px 6px", fontSize: 12 }}
    />
  );
}

function ProjetExtensionModal({ idOrRef }: { idOrRef: any }) {
  useData();
  const p = findProjetExtension(idOrRef);
  if (!p) return <Modal title="Projet introuvable" />;
  const avg = avancementProjet(p);
  const peutGerer = currentDirection() !== "ingenieur_projet";
  return (
    <Modal
      title={`${p.ref} — ${p.nom}`}
      sub={`${p.filiale} · ${fmtGNF(p.budgetPrevisionnel)}`}
      width={640}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Fermer</button>
          {peutGerer ? (
            <>
              <button className="btn ghost" onClick={() => openProjetEditModal(p.id)}>Modifier</button>
              <button className="btn danger" onClick={() => supprimerProjetExtension(p.id)}>Supprimer ce projet</button>
            </>
          ) : null}
        </>
      }
    >
      {p.description ? <div className="rowsub" style={{ marginBottom: 10 }}>{p.description}</div> : null}
      <div className="stat-row"><span>Période</span><span className="v">{p.dateDebut || "—"} → {p.dateFinPrevue || "—"}</span></div>
      <div className="stat-row"><span>Statut</span><span className="v">{projetStatutBadge(p)}</span></div>
      <div className="stat-row"><span>Avancement global</span><span className="v">{avg}%</span></div>

      <CoutsEngagesBox
        refProjet={p.ref}
        plafond={p.budgetPrevisionnel}
        titre="Coûts engagés sur ce projet"
        depasseLabel="dépasse le budget prévisionnel"
        aucunLabel="Aucune expression de besoin ni décaissement lié à ce projet pour l'instant."
      />

      <div className="rowsub" style={{ fontWeight: 700, margin: "14px 0 8px" }}>Phases du projet</div>
      {p.phases.length === 0 ? <div className="empty">Aucune phase définie.</div> : null}
      {p.phases.map((ph: any, i: number) => (
        <div key={ph.id || i} style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 8 }}>
          <div className="stat-row" style={{ marginBottom: 4 }}><span><b>{ph.nom}</b></span><span className="v">{PHASE_STATUT_LABELS[ph.statut]}</span></div>
          <div className="rowsub" style={{ marginBottom: 6 }}>{ph.dateDebut || "—"} → {ph.dateFin || "—"}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <ProgressBar pct={ph.avancementPct} style={{ flex: 1, width: "auto" }} />
            <span className="rowsub">{ph.avancementPct}%</span>
            <PhaseAvancementInput key={ph.avancementPct} projetId={p.id} idx={i} pct={ph.avancementPct} />
          </div>
        </div>
      ))}
      {peutGerer ? <button className="btn ghost sm" onClick={() => openAjouterPhaseModal(p.id)}>+ Ajouter une phase</button> : null}
    </Modal>
  );
}
export function openProjetExtensionModal(idOrRef: any) {
  if (!findProjetExtension(idOrRef)) return;
  showModal(<ProjetExtensionModal idOrRef={idOrRef} />);
}

function ProjetEditModal({ idOrRef }: { idOrRef: any }) {
  const p = findProjetExtension(idOrRef);
  const [v, setV] = useState<any>(() => ({
    nom: p.nom || "", description: p.description || "", budgetPrevisionnel: String(p.budgetPrevisionnel || 0),
    dateDebut: p.dateDebut || "", dateFinPrevue: p.dateFinPrevue || "", statut: p.statut,
  }));
  const set = (k: string) => (e: any) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal
      title={`Modifier — ${p.ref}`}
      width={560}
      footer={
        <>
          <button className="btn ghost" onClick={() => openProjetExtensionModal(p.id)}>Annuler</button>
          <button className="btn gold" onClick={() => projetEditSubmit(idOrRef, v)}>Enregistrer</button>
        </>
      }
    >
      <ModalLabel>Nom du projet</ModalLabel>
      <input type="text" className="field-input" value={v.nom} onChange={set("nom")} />
      <ModalLabel>Description</ModalLabel>
      <textarea className="field-input" rows={2} value={v.description} onChange={set("description")} />
      <ModalLabel>Budget prévisionnel (GNF)</ModalLabel>
      <input type="text" className="field-input" value={v.budgetPrevisionnel} onChange={set("budgetPrevisionnel")} />
      <div className="r-grid" style={{ gap: 10 }}>
        <div><ModalLabel>Date de début</ModalLabel><input type="text" className="field-input" value={v.dateDebut} onChange={set("dateDebut")} /></div>
        <div><ModalLabel>Date de fin prévue</ModalLabel><input type="text" className="field-input" value={v.dateFinPrevue} onChange={set("dateFinPrevue")} /></div>
      </div>
      <ModalLabel>Statut</ModalLabel>
      <select className="field-input" value={v.statut} onChange={set("statut")}>
        {Object.entries(PROJET_STATUT_LABELS).map(([k, x]) => <option key={k} value={k}>{x.l}</option>)}
      </select>
    </Modal>
  );
}
export function openProjetEditModal(idOrRef: any) {
  if (!findProjetExtension(idOrRef)) return;
  showModal(<ProjetEditModal idOrRef={idOrRef} />);
}

export function projetEditSubmit(idOrRef: any, v: any) {
  const p = findProjetExtension(idOrRef);
  if (!p) return;
  const prev = { nom: p.nom, filiale: p.filiale, description: p.description, budgetPrevisionnel: p.budgetPrevisionnel, dateDebut: p.dateDebut, dateFinPrevue: p.dateFinPrevue, statut: p.statut };
  p.nom = String(v.nom || "").trim();
  p.filiale = p.filiale || FILIALE;
  p.description = String(v.description || "").trim() || null;
  p.budgetPrevisionnel = parseInt(String(v.budgetPrevisionnel || "").replace(/\D/g, ""), 10) || 0;
  p.dateDebut = String(v.dateDebut || "").trim() || null;
  p.dateFinPrevue = String(v.dateFinPrevue || "").trim() || null;
  p.statut = v.statut;
  toast(`${p.ref} — enregistrement en cours...`);
  dbUpdate("projets_extension", p.ref, {
    nom: p.nom, filiale: p.filiale, description: p.description, budget_previsionnel: p.budgetPrevisionnel,
    date_debut: p.dateDebut, date_fin_prevue: p.dateFinPrevue, statut: p.statut,
  }).then((success) => {
    if (!success) { Object.assign(p, prev); openErrorBanner(`Échec de l'enregistrement de ${p.ref} — rien n'a été transmis à la base.`); commit(); return; }
    toast(`${p.ref} mis à jour et confirmé en base.`);
    commit();
    openProjetExtensionModal(idOrRef);
  });
}

export function projetMajAvancement(projetId: any, phaseIdx: number, val: any) {
  const p = findProjetExtension(projetId);
  if (!p || !p.phases[phaseIdx]) return;
  const prev = { phases: p.phases.map((ph: any) => ({ ...ph })), statut: p.statut };
  const pct = Math.max(0, Math.min(100, parseInt(val, 10) || 0));
  p.phases[phaseIdx].avancementPct = pct;
  p.phases[phaseIdx].statut = pct === 0 ? "a_venir" : pct === 100 ? "termine" : "en_cours";
  // The project's global status is derived from its phases' progress.
  const avg = avancementProjet(p);
  if (avg === 100) p.statut = "termine";
  else if (avg > 0 && p.statut === "planification") p.statut = "en_cours";
  toast(`Avancement mis à jour — ${p.nom} : ${avg}% global.`);
  commit();
  dbUpdate("projets_extension", p.ref, { phases: p.phases, statut: p.statut }).then((ok) => {
    if (!ok) { Object.assign(p, prev); toast(`Échec — l'avancement de ${p.nom} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

function AjouterPhaseModal({ projetId }: { projetId: any }) {
  const [nom, setNom] = useState("");
  const [dateDebut, setDateDebut] = useState("");
  const [dateFin, setDateFin] = useState("");
  return (
    <Modal
      title="Ajouter une phase"
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn gold" onClick={() => ajouterPhaseSubmit(projetId, { nom, dateDebut, dateFin })}>Ajouter</button>
        </>
      }
    >
      <ModalLabel>Nom de la phase</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : Terrassement" value={nom} onChange={(e) => setNom(e.target.value)} />
      <ModalLabel>Date de début</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : 01 septembre 2026" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} />
      <ModalLabel>Date de fin</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : 30 septembre 2026" value={dateFin} onChange={(e) => setDateFin(e.target.value)} />
    </Modal>
  );
}
export function openAjouterPhaseModal(projetId: any) {
  showModal(<AjouterPhaseModal projetId={projetId} />);
}

export function ajouterPhaseSubmit(projetId: any, v: { nom: string; dateDebut: string; dateFin: string }) {
  const p = findProjetExtension(projetId);
  if (!p) return;
  const nom = String(v.nom || "").trim();
  const dateDebut = String(v.dateDebut || "").trim();
  const dateFin = String(v.dateFin || "").trim();
  if (!nom) { toast("Merci de saisir un nom de phase."); return; }
  const phase = { id: uid("phase"), nom, dateDebut: dateDebut || null, dateFin: dateFin || null, statut: "a_venir", avancementPct: 0 };
  p.phases.push(phase);
  toast(`Phase « ${nom} » ajoutée à ${p.nom}.`);
  commit();
  openProjetExtensionModal(projetId);
  dbUpdate("projets_extension", p.ref, { phases: p.phases }).then((ok) => {
    if (!ok) { p.phases = p.phases.filter((x: any) => x !== phase); toast(`Échec — la phase « ${nom} » n'a pas pu être ajoutée à ${p.nom}, réessaie.`); commit(); }
  });
}
