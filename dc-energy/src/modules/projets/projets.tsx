/* Projets d'extension — gestion par phases / étapes cochables + droits directeur vs employé. */
import { useState } from "react";
import { DATA, commit, useData } from "@/store/data";
import {
  departmentMemberIds, isDomainDirector, isExecutiveConsult,
  profileNamesById, requireDomainDirector,
} from "@/store/positionAccess";
import { currentPerson, currentProfile, go } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais } from "@/lib/db";
import { closeModal, confirmerSuppression, Modal, openErrorBanner, toast } from "@/lib/ui";
import { fmtGNF, uid } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { EmptyRow, Field, MoneyInput, Panel, TableWrap } from "@/components/kit";
import {
  PHASE_STATUT_LABELS, PROJET_STATUT_LABELS, avancementPhase, avancementProjet, buildPhasesFromTemplate,
  coutsEngagesProjet, findProjetExtension, projetEnRetard, projetStatutBadge, syncPhaseFromEtapes,
} from "./helpers";
import { CoutsEngagesBox, ModalLabel, ProgressBar, notifyDraft, showModal, supprimerDeCollection, useDraft } from "./internal";

const Star = ({ on }: { on: any }) => (on ? <span style={{ color: "var(--red)" }}> *</span> : null);

function peutEditerStructureProjet(): boolean {
  return isDomainDirector("projets_marches");
}

function projetVisiblePourMoi(p: any): boolean {
  if (isExecutiveConsult() || isDomainDirector("projets_marches")) return true;
  const me = currentPerson().trim().toLowerCase();
  const myId = currentProfile()?.id || "";
  if (myId && p.assigneAId === myId) return true;
  if (me && String(p.assigneA || "").trim().toLowerCase() === me) return true;
  if (me && String(p.creePar || "").trim().toLowerCase() === me) return true;
  // Employé : projets non assignés aussi (file commune)
  if (!p.assigneA && !p.assigneAId) return true;
  return false;
}

export function ViewProjetsMarches_projets() {
  useData();
  const pmDirector = peutEditerStructureProjet();
  const consultAll = pmDirector || isExecutiveConsult();
  const [filtre, setFiltre] = useState<"actifs" | "retard" | "termines" | "tous">("actifs");
  const [q, setQ] = useState("");
  const [mine, setMine] = useState(!consultAll);

  let list: any[] = (DATA.projetsExtension || []).filter((p: any) => p.filiale === FILIALE);
  if (!consultAll || mine) list = list.filter(projetVisiblePourMoi);
  if (filtre === "actifs") list = list.filter((p) => p.statut !== "termine");
  if (filtre === "termines") list = list.filter((p) => p.statut === "termine");
  if (filtre === "retard") list = list.filter((p) => projetEnRetard(p));
  if (q.trim()) {
    const needle = q.trim().toLowerCase();
    list = list.filter((p) => `${p.ref} ${p.nom} ${p.assigneA || ""} ${p.creePar || ""}`.toLowerCase().includes(needle));
  }
  list = list.slice().sort((a, b) => Number(projetEnRetard(b)) - Number(projetEnRetard(a)) || avancementProjet(a) - avancementProjet(b));

  return (
    <Panel
      title="Projets d'extension — suivi"
      count={`${list.length}`}
      sub={isExecutiveConsult() && !pmDirector
        ? "Consultation Direction Générale — avancement, responsables et étapes."
        : pmDirector
          ? "Directeur : créer, structurer, assigner. Collaborateurs : cocher les étapes et mettre à jour l'avancement."
          : "Vos projets assignés / non assignés — cochez les étapes terminées."}
      actions={pmDirector ? (
        <button type="button" className="btn gold sm" onClick={() => go("pm_nouveau_projet")}>Nouveau projet</button>
      ) : null}
    >
      <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
        <input className="field-input" style={{ flex: 1, minWidth: 160 }} placeholder="Chercher projet, responsable…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className={`btn sm ${filtre === "actifs" ? "gold" : "ghost"}`} onClick={() => setFiltre("actifs")}>Actifs</button>
        <button type="button" className={`btn sm ${filtre === "retard" ? "gold" : "ghost"}`} onClick={() => setFiltre("retard")}>En retard</button>
        <button type="button" className={`btn sm ${filtre === "termines" ? "gold" : "ghost"}`} onClick={() => setFiltre("termines")}>Terminés</button>
        <button type="button" className={`btn sm ${filtre === "tous" ? "gold" : "ghost"}`} onClick={() => setFiltre("tous")}>Tous</button>
        {consultAll ? (
          <button type="button" className={`btn sm ${mine ? "gold" : "ghost"}`} onClick={() => setMine((v) => !v)}>
            {mine ? "Mes / assignés" : "Tout le département"}
          </button>
        ) : null}
      </div>
      <TableWrap>
        <table>
          <thead>
            <tr>
              <th>Référence</th><th>Projet</th><th>Responsable</th><th>Budget</th><th>Coûts</th>
              <th>Période</th><th>Avancement</th><th>Statut</th><th></th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={9}>Aucun projet dans ce filtre.</EmptyRow> : null}
            {list.map((p) => {
              const avg = avancementProjet(p);
              const couts = coutsEngagesProjet(p.ref);
              const depasse = p.budgetPrevisionnel > 0 && couts.total > p.budgetPrevisionnel;
              const late = projetEnRetard(p);
              const etapesRestantes = (p.phases || []).reduce((s: number, ph: any) =>
                s + (ph.etapes || []).filter((e: any) => !e.fait).length, 0);
              return (
                <tr key={p.id || p.ref} style={late ? { background: "var(--red-bg)" } : avg < 100 && avg > 0 ? { background: "var(--gold-light)" } : undefined}>
                  <td className="ref">{p.ref}{late ? <div className="lateflag">Échéance dépassée</div> : null}</td>
                  <td>
                    <div className="rowtitle">{p.nom}</div>
                    {etapesRestantes > 0 ? <div className="rowsub">{etapesRestantes} étape{etapesRestantes > 1 ? "s" : ""} restante{etapesRestantes > 1 ? "s" : ""}</div> : null}
                  </td>
                  <td className="rowsub">{p.assigneA || "—"}</td>
                  <td className="amount">{fmtGNF(p.budgetPrevisionnel)}</td>
                  <td className="amount" style={depasse ? { color: "var(--red-dark)" } : undefined}>{fmtGNF(couts.total)}{depasse ? " ⚠" : ""}</td>
                  <td className="rowsub">{p.dateDebut || "—"} → {p.dateFinPrevue || "—"}</td>
                  <td><ProgressBar pct={avg} /><div className="rowsub">{avg}%</div></td>
                  <td>{projetStatutBadge(p)}</td>
                  <td><button className="btn gold sm" onClick={() => openProjetExtensionModal(p.id)}>Suivre</button></td>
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
  projetDraft = { nom: "", filiale: "", description: "", budgetPrevisionnel: "", dateDebut: "", dateFinPrevue: "", assigneA: "", statut: "planification", avecModele: true, errors: {} };
}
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
  if (!peutEditerStructureProjet()) {
    return (
      <Panel title="Nouveau projet">
        <div className="alert-box danger">Réservé au Directeur Projets & Marchés — un employé suit les projets existants et coche les étapes.</div>
      </Panel>
    );
  }
  if (!projetDraft) resetProjetDraft();
  const d = projetDraft, err = d.errors || {};
  const names = profileNamesById();
  const members = departmentMemberIds(true);
  const input = (key: string, placeholder: string) => key === "budgetPrevisionnel" ? (
    <MoneyInput className="field-input" style={err[key] ? { borderColor: "var(--red)" } : undefined} placeholder={placeholder} value={d[key] || ""} onValueChange={(value) => projetSetField(key, value)} />
  ) : (
    <input type="text" className="field-input" style={err[key] ? { borderColor: "var(--red)" } : undefined} placeholder={placeholder} value={d[key] || ""} onChange={(e) => projetSetField(key, e.target.value)} />
  );
  return (
    <Panel title="Nouveau projet d'extension" count={FILIALE} sub="Le modèle standard crée 4 phases avec étapes cochables.">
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
        <Field label="Date de début">{input("dateDebut", "Ex : 01/09/2026 ou 2026-09-01")}</Field>
        <Field label="Date de fin prévue">{input("dateFinPrevue", "Ex : 31/12/2026")}</Field>
      </div>
      <div className="r-grid" style={{ gap: 12, marginBottom: 14 }}>
        <Field label="Statut initial">
          <select className="field-input" value={d.statut || "planification"} onChange={(e) => projetSetField("statut", e.target.value)}>
            <option value="prospect">Prospect</option>
            <option value="planification">Prospect / planification</option>
            <option value="en_cours">En cours</option>
          </select>
        </Field>
        <Field label="Responsable (collaborateur)">
          <select className="field-input" value={d.assigneA || ""} onChange={(e) => projetSetField("assigneA", e.target.value)}>
            <option value="">— Non assigné —</option>
            {members.map((id) => <option key={id} value={names[id] || id}>{names[id] || id}</option>)}
          </select>
        </Field>
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14, fontSize: 13 }}>
        <input type="checkbox" checked={!!d.avecModele} onChange={(e) => projetSetField("avecModele", e.target.checked)} />
        Appliquer le modèle standard (études → marchés → travaux → réception)
      </label>
      <button className="btn gold" onClick={projetSubmit}>Créer le projet</button>
    </Panel>
  );
}

export async function projetSubmit() {
  if (!requireDomainDirector("projets_marches", "créer un projet d'extension")) return;
  projetCapture();
  const d = projetDraft;
  const errors: any = {};
  if (!String(d.nom || "").trim()) errors.nom = true;
  const budget = parseInt(String(d.budgetPrevisionnel || "").replace(/\D/g, ""), 10) || 0;
  if (!budget) errors.budgetPrevisionnel = true;
  if (Object.keys(errors).length) { d.errors = errors; notifyDraft(); return; }

  const names = profileNamesById();
  const members = departmentMemberIds(true);
  const assigneName = String(d.assigneA || "").trim() || null;
  const assigneId = assigneName
    ? (members.find((id) => (names[id] || "") === assigneName) || null)
    : null;

  const phases = d.avecModele !== false ? buildPhasesFromTemplate() : [];
  const ref = await nextRefFrais("projets_extension", "PRJ-2026-", DATA.projetsExtension);
  const newP: any = {
    id: uid("proj"), ref, nom: d.nom.trim(), filiale: FILIALE, description: String(d.description || "").trim() || null,
    budgetPrevisionnel: budget, dateDebut: String(d.dateDebut || "").trim() || null, dateFinPrevue: String(d.dateFinPrevue || "").trim() || null,
    statut: ["prospect", "planification", "en_cours"].includes(String(d.statut)) ? d.statut : "planification",
    phases, assigneA: assigneName, assigneAId: assigneId,
    creePar: currentPerson(), dateCreation: DATA.today,
  };
  DATA.projetsExtension = DATA.projetsExtension || [];
  DATA.projetsExtension.push(newP);
  resetProjetDraft();
  notifyDraft();
  toast(`${ref} créé — ${newP.nom}${phases.length ? ` · ${phases.length} phases / étapes` : ""}.`);
  commit();
  go("pm_projets");
  dbInsert("projets_extension", {
    ref, nom: newP.nom, filiale: newP.filiale, description: newP.description, budget_previsionnel: budget,
    date_debut: newP.dateDebut, date_fin_prevue: newP.dateFinPrevue, statut: newP.statut, phases,
    assigne_a: assigneName, assigne_a_id: assigneId,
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
  if (!requireDomainDirector("projets_marches", "supprimer un projet")) return;
  const p = findProjetExtension(id);
  if (!p) return;
  confirmerSuppression(`Supprimer le projet « ${p.ref} — ${p.nom} » ?`, "", () => {
    closeModal();
    supprimerDeCollection("projetsExtension", id, { label: `Projet ${p.ref}`, dbTable: "projets_extension", dbRefField: "ref", dbRefCol: "ref" });
  });
}

/* ---- Détail / suivi ---- */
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
  const director = peutEditerStructureProjet();
  const lectureSeule = isExecutiveConsult() && !director;
  const late = projetEnRetard(p);
  const names = profileNamesById();
  const members = departmentMemberIds(true);

  return (
    <Modal
      title={`${p.ref} — ${p.nom}`}
      sub={`${p.filiale} · ${fmtGNF(p.budgetPrevisionnel)}${p.assigneA ? ` · Resp. ${p.assigneA}` : ""}${late ? " · EN RETARD" : ""}${lectureSeule ? " · Consultation DG" : ""}`}
      width={680}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Fermer</button>
          {director ? (
            <>
              <button className="btn ghost" onClick={() => appliquerModelePhases(p.id)}>Appliquer modèle</button>
              <button className="btn ghost" onClick={() => openProjetEditModal(p.id)}>Modifier</button>
              <button className="btn danger" onClick={() => supprimerProjetExtension(p.id)}>Supprimer</button>
            </>
          ) : null}
        </>
      }
    >
      {p.description ? <div className="rowsub" style={{ marginBottom: 10 }}>{p.description}</div> : null}
      <div className="stat-row"><span>Période</span><span className="v">{p.dateDebut || "—"} → {p.dateFinPrevue || "—"}</span></div>
      <div className="stat-row"><span>Statut</span><span className="v">{projetStatutBadge(p)}</span></div>
      <div className="stat-row"><span>Avancement global</span><span className="v">{avg}%</span></div>
      {late ? <div className="lateflag" style={{ marginTop: 6 }}>Date de fin prévue dépassée — prioriser les étapes restantes.</div> : null}

      {director ? (
        <div style={{ margin: "12px 0" }}>
          <ModalLabel>Responsable</ModalLabel>
          <select
            className="field-input"
            value={p.assigneA || ""}
            onChange={(e) => projetAssigner(p.id, e.target.value)}
          >
            <option value="">— Non assigné —</option>
            {members.map((id) => <option key={id} value={names[id] || id}>{names[id] || id}</option>)}
          </select>
        </div>
      ) : (
        <div className="stat-row"><span>Responsable</span><span className="v">{p.assigneA || "—"}</span></div>
      )}

      <CoutsEngagesBox
        refProjet={p.ref}
        plafond={p.budgetPrevisionnel}
        titre="Coûts engagés sur ce projet"
        depasseLabel="dépasse le budget prévisionnel"
        aucunLabel="Aucune expression de besoin ni décaissement lié à ce projet pour l'instant."
      />

      <div className="rowsub" style={{ fontWeight: 700, margin: "14px 0 8px" }}>
        {lectureSeule ? "Phases & étapes (consultation)" : "Phases & étapes — cochez ce qui est terminé"}
      </div>
      {(p.phases || []).length === 0 ? (
        <div className="empty">
          Aucune phase. {director ? "Appliquez le modèle ou ajoutez une phase." : "Demandez au directeur de structurer le projet."}
        </div>
      ) : null}
      {(p.phases || []).map((ph: any, i: number) => {
        const pct = avancementPhase(ph);
        const etapes: any[] = ph.etapes || [];
        return (
          <div
            key={ph.id || i}
            style={{
              border: `1px solid ${pct === 100 ? "var(--green)" : "var(--gray-100)"}`,
              borderRadius: 8, padding: "10px 12px", marginBottom: 10,
              background: pct === 100 ? "var(--green-bg)" : undefined,
            }}
          >
            <div className="stat-row" style={{ marginBottom: 6 }}>
              <span><b>{i + 1}. {ph.nom}</b></span>
              <span className="v">{PHASE_STATUT_LABELS[ph.statut] || ph.statut} · {pct}%</span>
            </div>
            <div className="rowsub" style={{ marginBottom: 8 }}>{ph.dateDebut || "—"} → {ph.dateFin || "—"}</div>
            <ProgressBar pct={pct} style={{ marginBottom: 8 }} />

            {etapes.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {etapes.map((et: any, ei: number) => (
                  <label
                    key={et.id || ei}
                    style={{
                      display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13,
                      textDecoration: et.fait ? "line-through" : undefined,
                      color: et.fait ? "var(--text-2)" : undefined,
                      cursor: lectureSeule ? "default" : "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={!!et.fait}
                      disabled={lectureSeule}
                      onChange={() => { if (!lectureSeule) projetToggleEtape(p.id, i, ei); }}
                      style={{ marginTop: 2 }}
                    />
                    <span>
                      {et.nom}
                      {et.fait && et.faitPar ? (
                        <span className="rowsub" style={{ display: "block" }}>par {et.faitPar}{et.faitLe ? ` · ${et.faitLe}` : ""}</span>
                      ) : null}
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                {!lectureSeule ? (
                  <button type="button" className="btn gold sm" onClick={() => projetMajAvancement(p.id, i, pct === 100 ? 0 : 100)}>
                    {pct === 100 ? "Rouvrir la phase" : "Marquer phase terminée"}
                  </button>
                ) : null}
                {director ? (
                  <>
                    <span className="rowsub">ou %</span>
                    <PhaseAvancementInput key={ph.avancementPct} projetId={p.id} idx={i} pct={ph.avancementPct || 0} />
                  </>
                ) : null}
              </div>
            )}

            {director ? (
              <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                <button type="button" className="btn ghost sm" onClick={() => openAjouterEtapeModal(p.id, i)}>+ Étape</button>
                <button type="button" className="btn danger sm" onClick={() => projetSupprimerPhase(p.id, i)}>Retirer phase</button>
              </div>
            ) : null}
          </div>
        );
      })}
      {director ? <button className="btn ghost sm" onClick={() => openAjouterPhaseModal(p.id)}>+ Ajouter une phase</button> : null}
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
      <MoneyInput className="field-input" value={v.budgetPrevisionnel} onValueChange={(budgetPrevisionnel) => setV({ ...v, budgetPrevisionnel })} />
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
  if (!peutEditerStructureProjet()) { requireDomainDirector("projets_marches", "modifier un projet"); return; }
  if (!findProjetExtension(idOrRef)) return;
  showModal(<ProjetEditModal idOrRef={idOrRef} />);
}

export function projetEditSubmit(idOrRef: any, v: any) {
  if (!requireDomainDirector("projets_marches", "modifier un projet")) return;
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

export function projetAssigner(projetId: any, assigneA: string) {
  if (!requireDomainDirector("projets_marches", "assigner un responsable")) return;
  const p = findProjetExtension(projetId);
  if (!p) return;
  const names = profileNamesById();
  const members = departmentMemberIds(true);
  const name = String(assigneA || "").trim() || null;
  const prev = { assigneA: p.assigneA, assigneAId: p.assigneAId };
  p.assigneA = name;
  p.assigneAId = name ? (members.find((id) => (names[id] || "") === name) || null) : null;
  commit();
  dbUpdate("projets_extension", p.ref, { assigne_a: p.assigneA, assigne_a_id: p.assigneAId }).then((ok) => {
    if (!ok) {
      Object.assign(p, prev);
      toast(`Échec — l'assignation de ${p.ref} n'a pas été enregistrée (appliquez la migration assigne_a si besoin).`);
      commit();
      return;
    }
    toast(name ? `${p.ref} assigné à ${name}.` : `${p.ref} — sans responsable.`);
  });
}

export function projetToggleEtape(projetId: any, phaseIdx: number, etapeIdx: number) {
  const p = findProjetExtension(projetId);
  if (!p?.phases?.[phaseIdx]?.etapes?.[etapeIdx]) return;
  const prevPhases = p.phases.map((ph: any) => ({ ...ph, etapes: (ph.etapes || []).map((e: any) => ({ ...e })) }));
  const prevStatut = p.statut;
  const et = p.phases[phaseIdx].etapes[etapeIdx];
  et.fait = !et.fait;
  et.faitPar = et.fait ? currentPerson() : null;
  et.faitLe = et.fait ? DATA.today : null;
  syncPhaseFromEtapes(p.phases[phaseIdx]);
  const avg = avancementProjet(p);
  if (avg === 100) p.statut = "termine";
  else if (avg > 0 && (p.statut === "planification" || p.statut === "termine")) p.statut = "en_cours";
  commit();
  dbUpdate("projets_extension", p.ref, { phases: p.phases, statut: p.statut }).then((ok) => {
    if (!ok) {
      p.phases = prevPhases;
      p.statut = prevStatut;
      toast(`Échec — l'étape n'a pas été enregistrée, réessaie.`);
      commit();
      return;
    }
    toast(et.fait ? `Étape cochée — ${p.nom} ${avg}%` : `Étape rouverte — ${p.nom} ${avg}%`);
  });
}

export function projetMajAvancement(projetId: any, phaseIdx: number, val: any) {
  const p = findProjetExtension(projetId);
  if (!p || !p.phases[phaseIdx]) return;
  // Si la phase a des étapes cochables, l'employé ne force pas le % manuellement
  if ((p.phases[phaseIdx].etapes || []).length && !peutEditerStructureProjet()) {
    toast("Cochez les étapes de cette phase — le % se calcule tout seul.");
    return;
  }
  const prev = { phases: p.phases.map((ph: any) => ({ ...ph })), statut: p.statut };
  const pct = Math.max(0, Math.min(100, parseInt(val, 10) || 0));
  p.phases[phaseIdx].avancementPct = pct;
  p.phases[phaseIdx].statut = pct === 0 ? "a_venir" : pct === 100 ? "termine" : "en_cours";
  const avg = avancementProjet(p);
  if (avg === 100) p.statut = "termine";
  else if (avg > 0 && p.statut === "planification") p.statut = "en_cours";
  toast(`Avancement mis à jour — ${p.nom} : ${avg}% global.`);
  commit();
  dbUpdate("projets_extension", p.ref, { phases: p.phases, statut: p.statut }).then((ok) => {
    if (!ok) { Object.assign(p, prev); toast(`Échec — l'avancement de ${p.nom} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

export function appliquerModelePhases(projetId: any) {
  if (!requireDomainDirector("projets_marches", "appliquer le modèle de phases")) return;
  const p = findProjetExtension(projetId);
  if (!p) return;
  const apply = () => {
    const prev = { phases: p.phases, statut: p.statut };
    p.phases = buildPhasesFromTemplate();
    p.statut = "planification";
    commit();
    openProjetExtensionModal(projetId);
    dbUpdate("projets_extension", p.ref, { phases: p.phases, statut: p.statut }).then((ok) => {
      if (!ok) { Object.assign(p, prev); toast("Échec — le modèle n'a pas été enregistré."); commit(); return; }
      toast(`Modèle appliqué sur ${p.ref} — 4 phases, étapes cochables.`);
    });
  };
  if ((p.phases || []).length) {
    confirmerSuppression("Remplacer les phases actuelles par le modèle standard ?", "Les étapes déjà cochées seront perdues.", apply);
  } else apply();
}

function AjouterPhaseModal({ projetId }: { projetId: any }) {
  const [nom, setNom] = useState("");
  const [dateDebut, setDateDebut] = useState("");
  const [dateFin, setDateFin] = useState("");
  const [etapesTxt, setEtapesTxt] = useState("");
  return (
    <Modal
      title="Ajouter une phase"
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn gold" onClick={() => ajouterPhaseSubmit(projetId, { nom, dateDebut, dateFin, etapesTxt })}>Ajouter</button>
        </>
      }
    >
      <ModalLabel>Nom de la phase</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : Terrassement" value={nom} onChange={(e) => setNom(e.target.value)} />
      <ModalLabel>Étapes cochables (une par ligne, optionnel)</ModalLabel>
      <textarea className="field-input" rows={3} placeholder={"Préparation\nExécution\nContrôle"} value={etapesTxt} onChange={(e) => setEtapesTxt(e.target.value)} />
      <ModalLabel>Date de début</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : 01 septembre 2026" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} />
      <ModalLabel>Date de fin</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : 30 septembre 2026" value={dateFin} onChange={(e) => setDateFin(e.target.value)} />
    </Modal>
  );
}
export function openAjouterPhaseModal(projetId: any) {
  if (!peutEditerStructureProjet()) { requireDomainDirector("projets_marches", "ajouter une phase"); return; }
  showModal(<AjouterPhaseModal projetId={projetId} />);
}

export function ajouterPhaseSubmit(projetId: any, v: { nom: string; dateDebut: string; dateFin: string; etapesTxt?: string }) {
  if (!requireDomainDirector("projets_marches", "ajouter une phase")) return;
  const p = findProjetExtension(projetId);
  if (!p) return;
  const nom = String(v.nom || "").trim();
  const dateDebut = String(v.dateDebut || "").trim();
  const dateFin = String(v.dateFin || "").trim();
  if (!nom) { toast("Merci de saisir un nom de phase."); return; }
  const etapes = String(v.etapesTxt || "").split("\n").map((s) => s.trim()).filter(Boolean)
    .map((n) => ({ id: uid("etp"), nom: n, fait: false, faitPar: null, faitLe: null }));
  const phase = { id: uid("phase"), nom, dateDebut: dateDebut || null, dateFin: dateFin || null, statut: "a_venir", avancementPct: 0, etapes };
  p.phases = p.phases || [];
  p.phases.push(phase);
  toast(`Phase « ${nom} » ajoutée à ${p.nom}.`);
  commit();
  openProjetExtensionModal(projetId);
  dbUpdate("projets_extension", p.ref, { phases: p.phases }).then((ok) => {
    if (!ok) { p.phases = p.phases.filter((x: any) => x !== phase); toast(`Échec — la phase « ${nom} » n'a pas pu être ajoutée, réessaie.`); commit(); }
  });
}

function AjouterEtapeModal({ projetId, phaseIdx }: { projetId: any; phaseIdx: number }) {
  const [nom, setNom] = useState("");
  return (
    <Modal
      title="Ajouter une étape"
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn gold" onClick={() => ajouterEtapeSubmit(projetId, phaseIdx, nom)}>Ajouter</button>
        </>
      }
    >
      <ModalLabel>Libellé de l'étape</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : Validation technique" value={nom} onChange={(e) => setNom(e.target.value)} />
    </Modal>
  );
}
export function openAjouterEtapeModal(projetId: any, phaseIdx: number) {
  if (!peutEditerStructureProjet()) { requireDomainDirector("projets_marches", "ajouter une étape"); return; }
  showModal(<AjouterEtapeModal projetId={projetId} phaseIdx={phaseIdx} />);
}

export function ajouterEtapeSubmit(projetId: any, phaseIdx: number, nomRaw: string) {
  if (!requireDomainDirector("projets_marches", "ajouter une étape")) return;
  const p = findProjetExtension(projetId);
  if (!p?.phases?.[phaseIdx]) return;
  const nom = String(nomRaw || "").trim();
  if (!nom) { toast("Libellé requis."); return; }
  const et = { id: uid("etp"), nom, fait: false, faitPar: null, faitLe: null };
  p.phases[phaseIdx].etapes = p.phases[phaseIdx].etapes || [];
  p.phases[phaseIdx].etapes.push(et);
  syncPhaseFromEtapes(p.phases[phaseIdx]);
  commit();
  openProjetExtensionModal(projetId);
  dbUpdate("projets_extension", p.ref, { phases: p.phases }).then((ok) => {
    if (!ok) {
      p.phases[phaseIdx].etapes = p.phases[phaseIdx].etapes.filter((x: any) => x !== et);
      toast("Échec — étape non enregistrée.");
      commit();
    }
  });
}

export function projetSupprimerPhase(projetId: any, phaseIdx: number) {
  if (!requireDomainDirector("projets_marches", "retirer une phase")) return;
  const p = findProjetExtension(projetId);
  if (!p?.phases?.[phaseIdx]) return;
  const nom = p.phases[phaseIdx].nom;
  confirmerSuppression(`Retirer la phase « ${nom} » ?`, "", () => {
    const prev = p.phases.slice();
    p.phases.splice(phaseIdx, 1);
    commit();
    openProjetExtensionModal(projetId);
    dbUpdate("projets_extension", p.ref, { phases: p.phases }).then((ok) => {
      if (!ok) { p.phases = prev; toast("Échec — phase non retirée."); commit(); }
    });
  });
}
