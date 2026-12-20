/* Procédure d'appel d'offre — de l'achat du DAO au paiement de la facture. */
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { getAppConfig } from "@/store/appConfig";
import { DATA, commit, useData } from "@/store/data";
import { currentPerson, go } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais } from "@/lib/db";
import { closeModal, confirmerSuppression, Modal, openErrorBanner, toast } from "@/lib/ui";
import { parseMontant, uid } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { AsyncButton, EmptyRow, Field, FileDrop, MoneyInput, Panel, TableWrap } from "@/components/kit";
import {
  AO_ETAPES_STANDARD, findProcedureAO, procedureAOAvancement, procedureAOStatutGlobal,
} from "./helpers";
import { ModalLabel, ProgressBar, StatutTag, notifyDraft, showModal, supprimerDeCollection, useDraft } from "./internal";

const Star = ({ on }: { on: any }) => (on ? <span style={{ color: "var(--red)" }}> *</span> : null);
const errStyle = (on: any) => (on ? { borderColor: "var(--red)" } : undefined);

/* ---------------------------------------------------------------------- */
/* Liste                                                                    */
/* ---------------------------------------------------------------------- */
export function ViewProjetsMarches_procedureAO() {
  useData();
  const [onlyLimite, setOnlyLimite] = useState(false);
  const rappelJ = Math.max(1, Number(getAppConfig().rappelSoumissionJours) || 7);
  const joursAvantLimite = (p: any) => {
    if (!p.dateLimiteSoumission) return null;
    const left = Math.floor((Date.parse(String(p.dateLimiteSoumission).slice(0, 10)) - Date.now()) / 86400000);
    return Number.isNaN(left) ? null : left;
  };
  let list = (DATA.proceduresAO || []).slice().reverse();
  if (onlyLimite) {
    list = list.filter((p: any) => {
      const left = joursAvantLimite(p);
      return left != null && left >= 0 && left <= rappelJ;
    });
  } else {
    list = list.slice().sort((a: any, b: any) => {
      const la = joursAvantLimite(a), lb = joursAvantLimite(b);
      const ua = la != null && la >= 0 && la <= rappelJ ? 0 : 1;
      const ub = lb != null && lb >= 0 && lb <= rappelJ ? 0 : 1;
      return ua - ub || (la ?? 999) - (lb ?? 999);
    });
  }
  return (
    <Panel
      title="Gestion des appels d'offre — procédure complète"
      actions={<button className="btn gold sm" onClick={() => go("pm_nouvelle_procedure_ao")}><Plus size={14} /> Nouvelle procédure d'AO</button>}
    >
      <div className="rowsub" style={{ marginBottom: 10 }}>
        Suivi de bout en bout, de l'achat du dossier d'appel d'offre (DAO) jusqu'au paiement de la facture. Une fois le marché attribué, il peut être basculé automatiquement dans le Registre des marchés.
      </div>
      <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
        <button type="button" className={`btn sm ${onlyLimite ? "gold" : "ghost"}`} onClick={() => setOnlyLimite((v) => !v)}>
          Échéance ≤ {rappelJ} j
        </button>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Date</th><th>Intitulé</th><th>Autorité contractante</th><th>Limite</th><th>Avancement</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={8}>Aucune procédure d'appel d'offre en cours.</EmptyRow> : null}
            {list.map((p: any) => {
              const avg = procedureAOAvancement(p);
              const st = procedureAOStatutGlobal(p);
              const left = joursAvantLimite(p);
              const urgent = left != null && left >= 0 && left <= rappelJ;
              return (
                <tr key={p.id || p.ref} style={urgent ? { background: "var(--gold-light)" } : undefined}>
                  <td className="ref">{p.ref}</td>
                  <td className="rowsub">{p.dateCreation || "—"}</td>
                  <td className="rowtitle">{p.intitule}</td>
                  <td className="rowsub">{p.autoriteContractante}</td>
                  <td className="rowsub">{p.dateLimiteSoumission ? `${p.dateLimiteSoumission}${left != null ? ` (${left} j)` : ""}` : "—"}</td>
                  <td><ProgressBar pct={avg} /><div className="rowsub">{avg}%</div></td>
                  <td><StatutTag x={st} /></td>
                  <td><button className="btn ghost sm" onClick={() => openProcedureAOModal(p.id)}>Détail</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------------------------------------------------------------------- */
/* Nouvelle procédure                                                       */
/* ---------------------------------------------------------------------- */
export let procAODraft: any = null;
export function resetProcAODraft() {
  procAODraft = {
    intitule: "", autoriteContractante: "", annee: "2026", refAO: "", dateLimiteSoumission: "",
    preuveAchatDAO: "", uploading: null, errors: {},
  };
}
function procAOCapture() {
  if (!procAODraft) resetProcAODraft();
  return procAODraft;
}
function procAOSetField(key: string, val: any) {
  procAOCapture();
  procAODraft[key] = val;
  notifyDraft();
}

export function ViewProjetsMarches_nouvelleProcedureAO() {
  useData();
  useDraft();
  if (!procAODraft) resetProcAODraft();
  const d = procAODraft, err = d.errors || {};
  return (
    <Panel title="Nouvelle procédure d'appel d'offre">
      <Field label={<>Intitulé de l'appel d'offre <Star on={err.intitule} /></>} error={!!err.intitule} style={{ marginBottom: 12 }}>
        <input type="text" className="field-input" style={errStyle(err.intitule)} placeholder="Ex : Fourniture de mobilier de bureau" value={d.intitule || ""} onChange={(e) => procAOSetField("intitule", e.target.value)} />
      </Field>
      <div className="r-grid" style={{ gap: 12, marginBottom: 14 }}>
        <Field label={<>Autorité contractante <Star on={err.autoriteContractante} /></>} error={!!err.autoriteContractante}>
          <input type="text" className="field-input" style={errStyle(err.autoriteContractante)} placeholder="Ex : Ministère de la Santé" value={d.autoriteContractante || ""} onChange={(e) => procAOSetField("autoriteContractante", e.target.value)} />
        </Field>
        <Field label="Année">
          <select className="field-input" value={d.annee} onChange={(e) => procAOSetField("annee", e.target.value)}>
            <option value="2025">2025</option>
            <option value="2026">2026</option>
            <option value="2027">2027</option>
          </select>
        </Field>
      </div>
      <div className="r-grid" style={{ gap: 12, marginBottom: 14 }}>
        <Field label="Référence de l'appel d'offre">
          <input type="text" className="field-input" placeholder="Ex : AO-2026-014" value={d.refAO || ""} onChange={(e) => procAOSetField("refAO", e.target.value)} />
        </Field>
        <Field label="Date limite de soumission">
          <input type="date" className="field-input" value={d.dateLimiteSoumission || ""} onChange={(e) => procAOSetField("dateLimiteSoumission", e.target.value)} />
        </Field>
      </div>
      <Field label="Preuve d'achat du DAO" style={{ marginBottom: 14 }}>
        <FileDrop folder="procedures-ao" value={d.preuveAchatDAO} onChange={(stored) => procAOSetField("preuveAchatDAO", stored)} label="Cliquer pour joindre la preuve d'achat" />
      </Field>
      <AsyncButton onClick={procAOSubmit}>Créer la procédure</AsyncButton>
    </Panel>
  );
}

export async function procAOSubmit() {
  procAOCapture();
  const d = procAODraft;
  const errors: any = {};
  if (!String(d.intitule || "").trim()) errors.intitule = true;
  if (!String(d.autoriteContractante || "").trim()) errors.autoriteContractante = true;
  if (Object.keys(errors).length) { d.errors = errors; notifyDraft(); return; }

  const annee = d.annee || "2026";
  const ref = await nextRefFrais("procedures_ao", `PROC-AO-${annee}-`, (DATA.proceduresAO || []).filter((x: any) => (x.ref || "").startsWith(`PROC-AO-${annee}-`)));
  const newP: any = {
    id: uid("procao"), ref, intitule: d.intitule.trim(), autoriteContractante: d.autoriteContractante.trim(), annee: parseInt(annee, 10) || 2026,
    refAO: d.refAO ? String(d.refAO).trim() : null, dateLimiteSoumission: d.dateLimiteSoumission || null, preuveAchatDAO: d.preuveAchatDAO || null,
    etapes: AO_ETAPES_STANDARD.map((nom) => ({ nom, statut: "a_faire", date: null, montant: null, reference: null, resultat: null })),
    marcheRef: null, creePar: currentPerson(), dateCreation: DATA.today,
  };
  DATA.proceduresAO = DATA.proceduresAO || [];
  DATA.proceduresAO.push(newP);
  resetProcAODraft();
  notifyDraft();
  toast(`${ref} créée — ${newP.intitule}.`);
  commit();
  go("pm_procedure_ao");
  dbInsert("procedures_ao", {
    ref, intitule: newP.intitule, autorite_contractante: newP.autoriteContractante, annee: newP.annee,
    ref_ao: newP.refAO, date_limite_soumission: newP.dateLimiteSoumission, preuve_achat_dao: newP.preuveAchatDAO,
    etapes: newP.etapes, marche_ref: null, cree_par: newP.creePar, date_creation: newP.dateCreation,
  }).then((inserted) => {
    if (inserted) { newP.id = inserted.id; commit(); }
    else {
      DATA.proceduresAO = (DATA.proceduresAO || []).filter((x: any) => x !== newP);
      toast(`Échec de l'enregistrement de ${ref} — réessaie de créer la procédure.`);
      commit();
    }
  });
}

export function supprimerProcedureAO(id: any) {
  const p = findProcedureAO(id);
  if (!p) return;
  confirmerSuppression(`Supprimer la procédure « ${p.ref} — ${p.intitule} » ?`, "", () => {
    closeModal();
    supprimerDeCollection("proceduresAO", id, { label: `Procédure ${p.ref}`, dbTable: "procedures_ao", dbRefField: "ref", dbRefCol: "ref" });
  });
}

/* ---------------------------------------------------------------------- */
/* Détail — stepper des 7 étapes                                            */
/* ---------------------------------------------------------------------- */
function EtapeTextInput({ value, placeholder, onCommit }: { value: any; placeholder: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(String(value || ""));
  useEffect(() => { setV(String(value || "")); }, [value]);
  return (
    <input
      type="text"
      placeholder={placeholder}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => { if (v !== String(value || "")) onCommit(v); }}
      style={{ border: "1px solid var(--gray-200)", borderRadius: 6, padding: "5px 8px", fontSize: 12 }}
    />
  );
}

function EtapeMoneyInput({ value, placeholder, onCommit }: { value: any; placeholder: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(String(value || ""));
  useEffect(() => { setV(String(value || "")); }, [value]);
  return (
    <MoneyInput
      value={v}
      placeholder={placeholder}
      onValueChange={setV}
      onBlur={() => { if (v !== String(value || "")) onCommit(v); }}
      style={{ border: "1px solid var(--gray-200)", borderRadius: 6, padding: "5px 8px", fontSize: 12 }}
    />
  );
}

function ProcedureAOModal({ idOrRef }: { idOrRef: any }) {
  useData();
  const p = findProcedureAO(idOrRef);
  if (!p) return <Modal title="Procédure introuvable" />;
  const etapes: any[] = p.etapes || [];
  const avg = procedureAOAvancement(p);
  const gagneSansMarche = etapes[2]?.resultat === "gagne" && !p.marcheRef;
  const nextIdx = etapes.findIndex((e) => e.statut === "a_faire" || e.statut === "en_cours");
  const avancerEtape = () => {
    if (nextIdx < 0) { toast("Toutes les étapes sont terminées."); return; }
    const cur = etapes[nextIdx];
    if (cur.statut === "a_faire") procAOEtapeStatut(p.id, nextIdx, "en_cours");
    else procAOEtapeStatut(p.id, nextIdx, "termine");
  };
  return (
    <Modal
      title={`${p.ref} — ${p.intitule}`}
      sub={`${p.autoriteContractante} · ${p.annee}${p.marcheRef ? ` · Rattaché au marché ${p.marcheRef}` : ""}${p.dateLimiteSoumission ? ` · Limite ${p.dateLimiteSoumission}` : ""}`}
      width={660}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Fermer</button>
          {nextIdx >= 0 ? <button className="btn gold" onClick={avancerEtape}>Avancer l'étape {nextIdx + 1}</button> : null}
          <button className="btn ghost" onClick={() => openProcedureAOEditModal(p.id)}>Modifier</button>
          <button className="btn danger" onClick={() => supprimerProcedureAO(p.id)}>Supprimer cette procédure</button>
        </>
      }
    >
      <div className="stat-row"><span>Avancement</span><span className="v">{avg}%</span></div>
      {p.dateLimiteSoumission ? <div className="rowsub" style={{ marginTop: 4 }}>Date limite de soumission : {p.dateLimiteSoumission}</div> : null}
      <div className="rowsub" style={{ fontWeight: 700, margin: "14px 0 8px" }}>Étapes de la procédure</div>
      {etapes.length === 0 ? <div className="empty">Aucune étape définie.</div> : null}
      {etapes.map((e, i) => (
        <div
          key={i}
          style={{
            border: `1px solid ${e.statut === "termine" ? "var(--green)" : "var(--gray-100)"}`,
            borderRadius: 8, padding: "10px 12px", marginBottom: 8,
            background: e.statut === "termine" ? "var(--green-bg)" : undefined,
          }}
        >
          <div className="stat-row" style={{ marginBottom: e.statut !== "a_faire" ? 6 : 0 }}>
            <span><b>{i + 1}. {e.nom}</b></span>
            <select
              value={e.statut}
              onChange={(ev) => procAOEtapeStatut(p.id, i, ev.target.value)}
              style={{ border: "1px solid var(--gray-200)", borderRadius: 6, padding: "4px 8px", fontSize: 12 }}
            >
              <option value="a_faire">À faire</option>
              <option value="en_cours">En cours</option>
              <option value="termine">Terminée</option>
            </select>
          </div>
          {e.statut !== "a_faire" ? (
            <>
              <div className="r-grid" style={{ gap: 8, marginTop: 6 }}>
                <EtapeTextInput value={e.date || ""} placeholder="Date" onCommit={(v) => procAOEtapeChamp(p.id, i, "date", v)} />
                {i === 0 || i === 5 || i === 6 ? (
                  <EtapeMoneyInput value={e.montant || ""} placeholder="Montant (GNF)" onCommit={(v) => procAOEtapeChamp(p.id, i, "montant", v)} />
                ) : (
                  <EtapeTextInput value={e.reference || ""} placeholder="Référence / observation" onCommit={(v) => procAOEtapeChamp(p.id, i, "reference", v)} />
                )}
              </div>
              {i === 2 ? (
                <select
                  value={e.resultat || ""}
                  onChange={(ev) => procAOEtapeChamp(p.id, i, "resultat", ev.target.value)}
                  style={{ marginTop: 6, width: "100%", border: "1px solid var(--gray-200)", borderRadius: 6, padding: "5px 8px", fontSize: 12 }}
                >
                  <option value="" disabled>Résultat de l'attribution...</option>
                  <option value="gagne">Gagné — marché attribué</option>
                  <option value="perdu">Perdu</option>
                  <option value="attente">En attente de résultat</option>
                </select>
              ) : null}
            </>
          ) : null}
        </div>
      ))}
      {gagneSansMarche ? (
        <AsyncButton className="btn gold sm" onClick={() => procAOCreerMarche(p.id)}>Créer le marché correspondant dans le Registre</AsyncButton>
      ) : null}
    </Modal>
  );
}
export function openProcedureAOModal(idOrRef: any) {
  if (!findProcedureAO(idOrRef)) return;
  showModal(<ProcedureAOModal idOrRef={idOrRef} />);
}

function ProcedureAOEditModal({ idOrRef }: { idOrRef: any }) {
  const p = findProcedureAO(idOrRef);
  const [v, setV] = useState<any>(() => ({
    intitule: p.intitule || "", autoriteContractante: p.autoriteContractante || "", annee: String(p.annee || ""),
  }));
  const set = (k: string) => (e: any) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal
      title={`Modifier — ${p.ref}`}
      footer={
        <>
          <button className="btn ghost" onClick={() => openProcedureAOModal(p.id)}>Annuler</button>
          <button className="btn gold" onClick={() => procedureAOEditSubmit(idOrRef, v)}>Enregistrer</button>
        </>
      }
    >
      <ModalLabel>Intitulé</ModalLabel>
      <input type="text" className="field-input" value={v.intitule} onChange={set("intitule")} />
      <ModalLabel>Autorité contractante</ModalLabel>
      <input type="text" className="field-input" value={v.autoriteContractante} onChange={set("autoriteContractante")} />
      <ModalLabel>Année</ModalLabel>
      <input type="text" className="field-input" value={v.annee} onChange={set("annee")} />
    </Modal>
  );
}
export function openProcedureAOEditModal(idOrRef: any) {
  if (!findProcedureAO(idOrRef)) return;
  showModal(<ProcedureAOEditModal idOrRef={idOrRef} />);
}

export function procedureAOEditSubmit(idOrRef: any, v: any) {
  const p = findProcedureAO(idOrRef);
  if (!p) return;
  const prev = { intitule: p.intitule, autoriteContractante: p.autoriteContractante, annee: p.annee };
  p.intitule = String(v.intitule || "").trim();
  p.autoriteContractante = String(v.autoriteContractante || "").trim();
  const anneeNum = parseInt(String(v.annee || "").trim(), 10);
  p.annee = anneeNum || v.annee;
  toast(`${p.ref} — enregistrement en cours...`);
  dbUpdate("procedures_ao", p.ref, { intitule: p.intitule, autorite_contractante: p.autoriteContractante, annee: p.annee }).then((success) => {
    if (!success) { Object.assign(p, prev); openErrorBanner(`Échec de l'enregistrement de ${p.ref} — rien n'a été transmis à la base.`); commit(); return; }
    toast(`${p.ref} mis à jour et confirmé en base.`);
    commit();
    openProcedureAOModal(idOrRef);
  });
}

export function procAOEtapeStatut(procId: any, idx: number, statut: string) {
  const p = findProcedureAO(procId);
  if (!p?.etapes?.[idx]) return;
  const prevEtape = { ...p.etapes[idx] };
  p.etapes[idx].statut = statut;
  if (statut !== "a_faire" && !p.etapes[idx].date) p.etapes[idx].date = DATA.today;
  commit();
  dbUpdate("procedures_ao", p.ref, { etapes: p.etapes }).then((ok) => {
    if (!ok) { p.etapes[idx] = prevEtape; toast(`Échec — l'étape de ${p.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export function procAOEtapeChamp(procId: any, idx: number, champ: string, val: any) {
  const p = findProcedureAO(procId);
  if (!p?.etapes?.[idx]) return;
  const prevVal = p.etapes[idx][champ];
  p.etapes[idx][champ] = val;
  commit();
  dbUpdate("procedures_ao", p.ref, { etapes: p.etapes }).then((ok) => {
    if (!ok) { p.etapes[idx][champ] = prevVal; toast(`Échec — la modification de l'étape de ${p.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export async function procAOCreerMarche(procId: any) {
  const p = findProcedureAO(procId);
  if (!p) return;
  const annee = p.annee || 2026;
  const ref = await nextRefFrais("marches", `MAR-${annee}-`, (DATA.marches || []).filter((x: any) => (x.ref || "").startsWith(`MAR-${annee}-`)));
  const etapeFacturation = (p.etapes || [])[5] || {};
  const etapePaiement = (p.etapes || [])[6] || {};
  const montantHT = parseMontant(etapeFacturation.montant);
  const montantPaye = parseMontant(etapePaiement.montant);
  const newM: any = {
    id: uid("mar"), ref, type: "appel_offre", annee, intitule: p.intitule, autoriteContractante: p.autoriteContractante,
    attributaire: FILIALE, financePar: FILIALE, montantHT, depensesTotales: 0, montantPaye,
    statut: montantPaye >= montantHT && montantHT > 0 ? "paye_integralement" : "en_cours",
    dateAttribution: (p.etapes || [])[2]?.date || null, observation: `Issu de la procédure ${p.ref}`,
    creePar: currentPerson(), dateCreation: DATA.today, paiements: [],
  };
  DATA.marches = DATA.marches || [];
  DATA.marches.push(newM);
  p.marcheRef = ref;
  toast(`${ref} créé dans le Registre des marchés à partir de ${p.ref}.`);
  commit();
  dbInsert("marches", {
    ref, type: "appel_offre", annee, intitule: newM.intitule, autorite_contractante: newM.autoriteContractante,
    attributaire: FILIALE, finance_par: FILIALE, montant_ht: montantHT, depenses_totales: 0, montant_paye: montantPaye,
    statut: newM.statut, date_attribution: newM.dateAttribution, observation: newM.observation,
    cree_par: newM.creePar, date_creation: newM.dateCreation, paiements: [],
  }).then((inserted) => {
    if (inserted) { newM.id = inserted.id; commit(); }
    else {
      DATA.marches = (DATA.marches || []).filter((x: any) => x !== newM);
      p.marcheRef = null;
      toast(`Échec de l'enregistrement du marché ${ref} — réessaie de le créer depuis ${p.ref}.`);
      commit();
    }
  });
  dbUpdate("procedures_ao", p.ref, { marche_ref: ref }).then((ok) => {
    if (!ok) { p.marcheRef = null; toast(`Échec — la référence du marché n'a pas été enregistrée sur ${p.ref}, réessaie.`); commit(); }
  });
}
