import { useState, type ReactNode } from "react";
import { Paperclip } from "lucide-react";
import { getAppConfig } from "@/store/appConfig";
import { DATA, commit, useData, scoped, currentFiliale } from "@/store/data";
import { currentPerson, currentDirection, go } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais } from "@/lib/db";
import { toast, openModal, closeModal, Modal, confirmerSuppression } from "@/lib/ui";
import { uploadAttachment, PJ, ACCEPT_DOCUMENTS } from "@/lib/documents";
import { uid, todayISOGuinee } from "@/lib/format";
import { FILIALE, TYPES_DOCUMENT_IMPRESSION } from "@/lib/config";
import { DIRECTION_LABELS } from "@/store/roles";
import { Panel, KpiGrid, Kpi, EmptyRow, Empty, Field, TableWrap, AsyncButton } from "@/components/kit";
import { createStore, supprimerDeCollectionSGRH } from "./store";

export { fromDbArchive, fromDbCourrier, fromDbPV, fromDbDemandeImpression, fromDbNoteService } from "@/store/mappers";

const plural = (n: number, s = "s") => (n > 1 ? s : "");

/** File input rendered like the original `label.file-drop` with its upload status text. */
function DraftFileDrop({ uploading, fichier, placeholder, onFile }: { uploading: any; fichier: any; placeholder: ReactNode; onFile: (f: File | undefined) => void }) {
  return (
    <label className="file-drop">
      <Paperclip size={16} />
      <span>{uploading ? "Téléversement en cours..." : fichier ? <PJ value={fichier} /> : placeholder}</span>
      <input type="file" accept={ACCEPT_DOCUMENTS} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; onFile(f); }} />
    </label>
  );
}

/* ======================================================================== */
/* Tableau de bord                                                           */
/* ======================================================================== */
export function ViewSG_dashboard() {
  const data = useData();
  const fil = currentFiliale();
  const archives = scoped(data.archives || []);
  const courrier = scoped(data.courrier || []);
  const pv = scoped(data.procesVerbaux || []);
  const impressions = scoped(data.demandesImpression || []);
  const notes = scoped(data.notesService || []);
  const impressionsEnAttente = impressions.filter((d: any) => d.statut === "en_attente");
  return (
    <>
      <Panel title={`Tableau de bord — Secrétariat Général — ${fil}`} sub="Archives, courrier, réunions, impressions et notes. Pas de données carburant.">
        <KpiGrid cols={5}>
          <Kpi label="Archives" value={archives.length} />
          <Kpi label="Courriers" value={courrier.length} />
          <Kpi label="Procès-verbaux" value={pv.length} />
          <Kpi label="Impressions en attente" value={impressionsEnAttente.length} tone={impressionsEnAttente.length > 0 ? "danger" : undefined} />
          <Kpi label="Notes de service" value={notes.length} />
        </KpiGrid>
        <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
          <button type="button" className="btn gold sm" onClick={() => go("sg_impressions")}>Traiter impressions</button>
          {impressionsEnAttente[0] ? (
            <button type="button" className="btn ghost sm" onClick={() => sgImpressionTraiter(impressionsEnAttente[0].id)}>
              Traiter la 1ere ({impressionsEnAttente[0].ref})
            </button>
          ) : null}
          <button type="button" className="btn ghost sm" onClick={() => { sgCourrierSetSens("entrant"); go("sg_nouveau_courrier"); }}>Courrier entrant</button>
          <button type="button" className="btn ghost sm" onClick={() => go("sg_nouvelle_archive")}>Nouvelle archive</button>
          <button type="button" className="btn ghost sm" onClick={() => go("pilotage_equipe")}>Ma file</button>
        </div>
      </Panel>
      <div className="layout2">
        <Panel title="Impressions à traiter" count={`${impressionsEnAttente.length}`}>
          <TableWrap>
            <table>
              <thead><tr><th>Référence</th><th>Demandeur</th><th>Document</th><th></th></tr></thead>
              <tbody>
                {impressionsEnAttente.length === 0 ? <EmptyRow cols={4}>Aucune impression en attente.</EmptyRow> : null}
                {impressionsEnAttente.slice(0, 6).map((d: any) => (
                  <tr key={d.id || d.ref}>
                    <td className="ref">{d.ref}</td>
                    <td>{d.demandeur}</td>
                    <td className="rowtitle">{d.document}</td>
                    <td><button type="button" className="btn gold sm" onClick={() => sgImpressionTraiter(d.id)}>Traitée</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <button type="button" className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => go("sg_impressions")}>Ouvrir les impressions</button>
        </Panel>
        <Panel title="Derniers courriers" count={`${courrier.length}`}>
          <TableWrap>
            <table>
              <thead><tr><th>Référence</th><th>Sens</th><th>Objet</th></tr></thead>
              <tbody>
                {courrier.length === 0 ? <EmptyRow cols={3}>Aucun courrier.</EmptyRow> : null}
                {[...courrier].slice(-6).reverse().map((c: any) => (
                  <tr key={c.id || c.ref}><td className="ref">{c.ref}</td><td>{c.sens}</td><td className="rowtitle">{c.objet}</td></tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <button type="button" className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => go("sg_courrier")}>Ouvrir le courrier</button>
        </Panel>
      </div>
    </>
  );
}

/* ======================================================================== */
/* Archives                                                                  */
/* ======================================================================== */
export function ViewSG_archives() {
  const data = useData();
  const fil = currentFiliale();
  const [q, setQ] = useState("");
  let list = (data.archives || []).filter((a: any) => a.filiale === fil).slice().reverse();
  if (q.trim()) {
    const needle = q.trim().toLowerCase();
    list = list.filter((a: any) => `${a.ref} ${a.type} ${a.description}`.toLowerCase().includes(needle));
  }
  return (
    <Panel
      title={`Archives — ${fil}`}
      count={`${list.length} document${plural(list.length)}`}
      actions={<button type="button" className="btn gold sm" onClick={() => go("sg_nouvelle_archive")}>Nouvelle archive</button>}
    >
      <div className="rowsub" style={{ marginBottom: 12 }}>Dossiers archivés pour {fil} uniquement. Classeur intelligent pour filtres avancés.</div>
      <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
        <input className="field-input" style={{ flex: 1, minWidth: 180 }} placeholder="Chercher référence, type, description…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn ghost sm" onClick={() => go("sg_classeur")}>Classeur</button>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Type</th><th>Description</th><th>Pièce</th><th>Date</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>Aucune archive enregistrée pour {fil}.</EmptyRow> : null}
            {list.map((a: any) => (
              <tr key={a.id}>
                <td className="ref">{a.ref}</td>
                <td>{a.type}</td>
                <td className="rowtitle">{a.description}</td>
                <td><PJ value={a.fichier} /></td>
                <td className="rowsub">{a.dateCreation}</td>
                <td>
                  <button type="button" className="btn ghost sm" onClick={() => void diDemanderImpression(a.id)}>Imprimer</button>{" "}
                  <button className="btn danger sm" onClick={() => supprimerSG("archives", a.id, a.ref)}>Supprimer</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------- Classeur intelligent : tous les documents chargés dans l'outil ---------- */
export const classeurFiltres = createStore(() => ({ annee: "", filiale: "", direction: "", type: "", q: "" }));
export function classeurSetFiltre(key: string, val: string) {
  classeurFiltres.set({ [key]: val } as any);
}

export function ViewSG_classeurIntelligent() {
  const data = useData();
  const f = classeurFiltres.use();
  const filActive = currentFiliale();
  const all = scoped(data.archives || []);
  const annees = [...new Set(all.map((a: any) => a.annee).filter(Boolean))].sort((a: any, b: any) => b - a);
  const directions = [...new Set(all.map((a: any) => a.direction).filter(Boolean))] as string[];
  const types = ([...new Set(all.map((a: any) => a.type).filter(Boolean))] as string[]).sort();
  const list = all.filter((a: any) =>
    (!f.annee || String(a.annee) === String(f.annee)) &&
    a.filiale === filActive &&
    (!f.direction || a.direction === f.direction) &&
    (!f.type || a.type === f.type) &&
    (!f.q || `${a.ref} ${a.description} ${a.type}`.toLowerCase().includes(f.q.toLowerCase())),
  ).slice().reverse();
  return (
    <Panel title={`Classeur intelligent — ${filActive}`} count={`${list.length} / ${all.length} document${plural(all.length)}`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Tous les documents chargés dans l'outil pour {filActive}, quel que soit le module — classés automatiquement par année, direction et type de document.</div>
      <div className="r-grid" style={{ gap: 10, marginBottom: 14 }}>
        <select className="field-input" value={f.annee} onChange={(e) => classeurSetFiltre("annee", e.target.value)}>
          <option value="">Toutes les années</option>
          {annees.map((a: any) => <option key={a} value={String(a)}>{a}</option>)}
        </select>
        <select className="field-input" value={f.direction} onChange={(e) => classeurSetFiltre("direction", e.target.value)}>
          <option value="">Toutes les directions</option>
          {directions.map((d) => <option key={d} value={d}>{DIRECTION_LABELS[d] || d}</option>)}
        </select>
        <select className="field-input" value={f.type} onChange={(e) => classeurSetFiltre("type", e.target.value)}>
          <option value="">Tous les types</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <input type="text" className="field-input" placeholder="Rechercher (référence, nom...)" value={f.q || ""} onChange={(e) => classeurSetFiltre("q", e.target.value)} />
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Année</th><th>Filiale</th><th>Direction</th><th>Type</th><th>Description</th><th>Pièce</th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucun document ne correspond à ces filtres.</EmptyRow> : null}
            {list.map((a: any) => (
              <tr key={a.id}>
                <td className="ref">{a.ref}</td>
                <td className="rowsub">{a.annee || "—"}</td>
                <td className="rowsub">{a.filiale || "—"}</td>
                <td className="rowsub">{a.direction ? (DIRECTION_LABELS[a.direction] || a.direction) : "—"}</td>
                <td><span className="tag tag-neutral">{a.type}</span></td>
                <td className="rowtitle">{a.description}</td>
                <td><PJ value={a.fichier} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------- Nouvelle archive ---------- */
const emptyArchiveDraft = () => ({ type: "", description: "", filiale: FILIALE, fichier: "", uploading: null as any, errors: {} as Record<string, boolean> });
export const sgArchiveDraft = createStore(emptyArchiveDraft);

export function ViewSG_nouvelleArchive() {
  useData();
  const d = sgArchiveDraft.use();
  const err = d.errors || {};
  return (
    <Panel title="Nouvelle archive">
      <Field label="Filiale" required={!!err.filiale} error={!!err.filiale} style={{ marginBottom: 12 }}>
        <select className="field-input" value={d.filiale} onChange={(e) => sgArchiveCapture({ filiale: e.target.value })}>
          <option value={FILIALE}>{FILIALE}</option>
        </select>
      </Field>
      <Field label="Type de document" required={!!err.type} error={!!err.type} style={{ marginBottom: 12 }}>
        <div className="rowsub" style={{ marginBottom: 4 }}>Saisie libre — il peut y avoir de nombreux types de documents différents à archiver.</div>
        <input type="text" className="field-input" placeholder="Ex : Attestation, Bilan, Statuts, PV de réunion..." value={d.type} onChange={(e) => sgArchiveCapture({ type: e.target.value })} />
      </Field>
      <Field label="Description" required={!!err.description} error={!!err.description} style={{ marginBottom: 12 }}>
        <textarea className="field-input" rows={2} value={d.description} onChange={(e) => sgArchiveCapture({ description: e.target.value })} />
      </Field>
      <Field label="Pièce jointe" style={{ marginBottom: 14 }}>
        <DraftFileDrop uploading={d.uploading} fichier={d.fichier} placeholder="Cliquer pour joindre le document" onFile={sgArchiveFileChange} />
      </Field>
      <AsyncButton className="btn gold" onClick={sgArchiveSubmit}>Enregistrer l'archive</AsyncButton>
    </Panel>
  );
}
export function sgArchiveCapture(patch: Partial<ReturnType<typeof emptyArchiveDraft>>) {
  sgArchiveDraft.set(patch);
}
export async function sgArchiveFileChange(file: File | undefined) {
  if (!file) return;
  sgArchiveDraft.set({ uploading: true });
  const fichier = await uploadAttachment(file, "archives");
  sgArchiveDraft.set({ fichier, uploading: null });
}
export async function sgArchiveSubmit() {
  const d = sgArchiveDraft.get();
  const errors: Record<string, boolean> = {};
  if (!d.filiale) errors.filiale = true;
  if (!d.type.trim()) errors.type = true;
  if (!d.description.trim()) errors.description = true;
  if (Object.keys(errors).length) { sgArchiveDraft.set({ errors }); return; }
  const ref = await nextRefFrais("archives", "ARC-2026-", DATA.archives);
  const conservation = Math.max(1, Number(getAppConfig().conservationArchivesAnnees) || 10);
  const newA: any = {
    id: uid("arc"), ref, filiale: FILIALE, type: d.type.trim(), description: d.description.trim(), fichier: d.fichier || null,
    direction: currentDirection(), annee: new Date(DATA.today.length === 10 ? DATA.today : Date.now()).getFullYear() || 2026,
    creePar: currentPerson(), dateCreation: DATA.today,
    conservationAnnees: conservation,
  };
  DATA.archives = DATA.archives || [];
  DATA.archives.push(newA);
  sgArchiveDraft.reset();
  toast(`${ref} enregistrée.`);
  commit();
  go("sg_archives");
  dbInsert("archives", { ref, filiale: newA.filiale, type: newA.type, description: newA.description, fichier: newA.fichier, direction: newA.direction, annee: newA.annee, cree_par: newA.creePar, date_creation: newA.dateCreation })
    .then((inserted) => {
      if (inserted) { newA.id = inserted.id; commit(); }
      else {
        DATA.archives = (DATA.archives || []).filter((x: any) => x !== newA);
        toast(`Échec de l'enregistrement de ${ref} — réessaie d'enregistrer l'archive.`);
        commit();
      }
    });
}

/* ======================================================================== */
/* Courrier                                                                  */
/* ======================================================================== */
export function sgCourrierMarquerTraite(id: string) {
  const c = (DATA.courrier || []).find((x: any) => x.id === id);
  if (!c) return;
  const prev = { traite: c.traite, repondu: c.repondu, traitePar: c.traitePar, traiteLe: c.traiteLe };
  c.traite = true;
  c.repondu = true;
  c.traitePar = currentPerson();
  c.traiteLe = DATA.today;
  toast(`${c.ref} marqué traité / répondu.`);
  commit();
  dbUpdate("courrier", c.ref, { traite: true, repondu: true, traite_par: c.traitePar, traite_le: c.traiteLe }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — le statut de ${c.ref} n'a pas été enregistré.`); commit(); }
  });
}

export function ViewSG_courrier() {
  const data = useData();
  const [q, setQ] = useState("");
  const [filtre, setFiltre] = useState<"tous" | "entrant" | "a_traiter">("a_traiter");
  const courrierJ = Math.max(1, Number(getAppConfig().sgCourrierReponseJours) || 5);
  const ageJ = (v: any) => {
    const t = Date.parse(String(v || "").slice(0, 10));
    if (Number.isNaN(t)) return 0;
    return Math.max(0, Math.floor((Date.now() - t) / 86400000));
  };
  let list = scoped(data.courrier || []).slice().reverse();
  if (filtre === "entrant") list = list.filter((c: any) => c.sens === "entrant");
  if (filtre === "a_traiter") list = list.filter((c: any) => c.sens === "entrant" && !c.traite && !c.repondu);
  if (q.trim()) {
    const needle = q.trim().toLowerCase();
    list = list.filter((c: any) => `${c.ref} ${c.objet} ${c.expediteur} ${c.destinataire}`.toLowerCase().includes(needle));
  }
  return (
    <Panel
      title="Courrier"
      count={`${list.length}`}
      actions={
        <div className="row wrap" style={{ gap: 6 }}>
          <button type="button" className="btn gold sm" onClick={() => { sgCourrierSetSens("entrant"); go("sg_nouveau_courrier"); }}>Entrant</button>
          <button type="button" className="btn ghost sm" onClick={() => { sgCourrierSetSens("sortant"); go("sg_nouveau_courrier"); }}>Sortant</button>
        </div>
      }
    >
      <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
        <input className="field-input" style={{ flex: 1, minWidth: 160 }} placeholder="Chercher objet, parties…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className={`btn sm ${filtre === "a_traiter" ? "gold" : "ghost"}`} onClick={() => setFiltre("a_traiter")}>À traiter</button>
        <button type="button" className={`btn sm ${filtre === "entrant" ? "gold" : "ghost"}`} onClick={() => setFiltre("entrant")}>Entrants</button>
        <button type="button" className={`btn sm ${filtre === "tous" ? "gold" : "ghost"}`} onClick={() => setFiltre("tous")}>Tous</button>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Sens</th><th>Expéditeur</th><th>Destinataire</th><th>Objet</th><th>Date</th><th>Pièce</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={8}>Aucun courrier.</EmptyRow> : null}
            {list.map((c: any) => {
              const late = c.sens === "entrant" && !c.traite && !c.repondu && ageJ(c.dateCreation) >= courrierJ;
              return (
                <tr key={c.id} style={late ? { background: "var(--red-bg)" } : undefined}>
                  <td className="ref">{c.ref}{late ? <div className="lateflag">Sans suite {ageJ(c.dateCreation)} j</div> : null}</td>
                  <td><span className="tag tag-neutral">{c.sens === "entrant" ? "Entrant" : "Sortant"}</span></td>
                  <td>{c.expediteur}</td>
                  <td>{c.destinataire}</td>
                  <td className="rowtitle">{c.objet}</td>
                  <td className="rowsub">{c.dateCreation}</td>
                  <td>{c.fichier ? <PJ value={c.fichier} /> : <span className="rowsub">—</span>}</td>
                  <td>
                    {c.sens === "entrant" && !c.traite && !c.repondu ? (
                      <button type="button" className="btn gold sm" onClick={() => sgCourrierMarquerTraite(c.id)}>Traité</button>
                    ) : null}{" "}
                    <button className="btn danger sm" onClick={() => supprimerSG("courrier", c.id, c.ref)}>Supprimer</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

const emptyCourrierDraft = () => ({ sens: "entrant", expediteur: "", destinataire: "", objet: "", fichier: "", uploading: null as any, errors: {} as Record<string, boolean> });
export const sgCourrierDraft = createStore(emptyCourrierDraft);

export function ViewSG_nouveauCourrier() {
  useData();
  const d = sgCourrierDraft.use();
  const err = d.errors || {};
  return (
    <Panel title="Nouveau courrier">
      <Field label="Sens" style={{ marginBottom: 12 }}>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className={`btn ${d.sens === "entrant" ? "gold" : "ghost"} sm`} onClick={() => sgCourrierSetSens("entrant")}>Entrant</button>
          <button type="button" className={`btn ${d.sens === "sortant" ? "gold" : "ghost"} sm`} onClick={() => sgCourrierSetSens("sortant")}>Sortant</button>
        </div>
      </Field>
      <div className="r-grid" style={{ gap: 12, marginBottom: 12 }}>
        <Field label="Expéditeur" required={!!err.expediteur} error={!!err.expediteur}>
          <input type="text" className="field-input" value={d.expediteur} onChange={(e) => sgCourrierCapture({ expediteur: e.target.value })} />
        </Field>
        <Field label="Destinataire" required={!!err.destinataire} error={!!err.destinataire}>
          <input type="text" className="field-input" value={d.destinataire} onChange={(e) => sgCourrierCapture({ destinataire: e.target.value })} />
        </Field>
      </div>
      <Field label="Objet" required={!!err.objet} error={!!err.objet} style={{ marginBottom: 12 }}>
        <input type="text" className="field-input" value={d.objet} onChange={(e) => sgCourrierCapture({ objet: e.target.value })} />
      </Field>
      <Field label="Pièce jointe (scan du courrier)" style={{ marginBottom: 14 }}>
        <DraftFileDrop uploading={d.uploading} fichier={d.fichier} placeholder="Cliquer pour joindre" onFile={sgCourrierFileChange} />
      </Field>
      <button className="btn gold" onClick={sgCourrierSubmit}>Enregistrer le courrier</button>
    </Panel>
  );
}
export function sgCourrierSetSens(sens: string) { sgCourrierDraft.set({ sens }); }
export function sgCourrierCapture(patch: Partial<ReturnType<typeof emptyCourrierDraft>>) { sgCourrierDraft.set(patch); }
export async function sgCourrierFileChange(file: File | undefined) {
  if (!file) return;
  sgCourrierDraft.set({ uploading: true });
  const fichier = await uploadAttachment(file, "courrier");
  sgCourrierDraft.set({ fichier, uploading: null });
}
export function sgCourrierSubmit() {
  const d = sgCourrierDraft.get();
  const errors: Record<string, boolean> = {};
  if (!d.expediteur.trim()) errors.expediteur = true;
  if (!d.destinataire.trim()) errors.destinataire = true;
  if (!d.objet.trim()) errors.objet = true;
  if (Object.keys(errors).length) { sgCourrierDraft.set({ errors }); return; }
  const numExistants = (DATA.courrier || []).map((x: any) => { const m = (x.ref || "").match(/^COUR-2026-(\d+)$/); return m ? parseInt(m[1], 10) : 0; });
  const ref = `COUR-2026-${String((numExistants.length ? Math.max(...numExistants) : 0) + 1).padStart(4, "0")}`;
  const newC: any = { id: uid("cour"), ref, filiale: FILIALE, sens: d.sens, expediteur: d.expediteur.trim(), destinataire: d.destinataire.trim(), objet: d.objet.trim(), fichier: d.fichier || null, creePar: currentPerson(), dateCreation: DATA.today };
  DATA.courrier = DATA.courrier || [];
  DATA.courrier.push(newC);
  sgCourrierDraft.reset();
  toast(`${ref} enregistré.`);
  commit();
  go("sg_courrier");
  dbInsert("courrier", { ref, filiale: newC.filiale, sens: newC.sens, expediteur: newC.expediteur, destinataire: newC.destinataire, objet: newC.objet, fichier: newC.fichier, cree_par: newC.creePar, date_creation: newC.dateCreation })
    .then((inserted) => {
      if (inserted) { newC.id = inserted.id; commit(); }
      else {
        DATA.courrier = (DATA.courrier || []).filter((x: any) => x !== newC);
        toast(`Échec de l'enregistrement de ${ref} — réessaie d'enregistrer le courrier.`);
        commit();
      }
    });
}

/* ======================================================================== */
/* Procès-verbaux                                                            */
/* ======================================================================== */
export function ViewSG_pv() {
  const data = useData();
  const list = scoped(data.procesVerbaux || []).slice().reverse();
  return (
    <Panel title="Procès-verbaux & comptes rendus" count={`${list.length} document${plural(list.length)}`}>
      <div className="rowsub" style={{ marginBottom: 10 }}>Pas seulement pour les réunions : décisions, notes internes, comptes rendus... tout document de ce type peut être enregistré ici, et modifié à tout moment.</div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Titre</th><th>Date</th><th>Participants / Concernés</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={5}>Aucun procès-verbal enregistré.</EmptyRow> : null}
            {list.map((p: any) => (
              <tr key={p.id}>
                <td className="ref">{p.ref}</td>
                <td className="rowtitle">{p.titre}</td>
                <td className="rowsub">{p.dateReunion}</td>
                <td className="rowsub">{p.participants}</td>
                <td>
                  <button className="btn ghost sm" onClick={() => openSGPVDetail(p.id)}>Voir</button>{" "}
                  <button className="btn ghost sm" onClick={() => openSGPVEdit(p.id)}>Modifier</button>{" "}
                  <button className="btn danger sm" onClick={() => supprimerSG("procesVerbaux", p.id, p.ref)}>Supprimer</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function SGPVDetailModal({ idOrRef }: { idOrRef: string }) {
  const data = useData();
  const p = (data.procesVerbaux || []).find((x: any) => (x.id && x.id === idOrRef) || x.ref === idOrRef);
  if (!p) return <Modal title="Procès-verbal introuvable" footer={<button className="btn ghost" onClick={closeModal}>Fermer</button>} />;
  return (
    <Modal
      title={p.titre}
      sub={`${p.ref} — ${p.dateReunion}`}
      width={600}
      footer={<><button className="btn ghost" onClick={closeModal}>Fermer</button><button className="btn gold" onClick={() => { closeModal(); openSGPVEdit(p.id); }}>Modifier</button></>}
    >
      <div style={{ margin: "10px 0" }}><b>Participants / Concernés :</b> {p.participants}</div>
      <div style={{ whiteSpace: "pre-wrap", border: "1px solid var(--gray-100)", borderRadius: 8, padding: 12, background: "var(--gray-50)", maxHeight: 300, overflowY: "auto" }}>{p.contenu}</div>
      {p.fichier ? <div style={{ marginTop: 10 }}><PJ value={p.fichier} /></div> : null}
    </Modal>
  );
}
export function openSGPVDetail(idOrRef: string) {
  openModal(<SGPVDetailModal idOrRef={idOrRef} />);
}

const emptyPVDraft = () => ({ editingId: null as any, titre: "", dateReunion: "", participants: "", contenu: "", fichier: "", uploading: null as any, errors: {} as Record<string, boolean> });
export const sgPVDraft = createStore(emptyPVDraft);

export function openSGPVEdit(id: string) {
  const p = (DATA.procesVerbaux || []).find((x: any) => x.id === id);
  if (!p) return;
  sgPVDraft.replace({ editingId: p.id, titre: p.titre, dateReunion: p.dateReunion || "", participants: p.participants === "—" ? "" : p.participants, contenu: p.contenu, fichier: p.fichier || "", uploading: null, errors: {} });
  go("sg_nouveau_pv");
}

export function ViewSG_nouveauPV() {
  useData();
  const d = sgPVDraft.use();
  const err = d.errors || {};
  const enEdition = !!d.editingId;
  return (
    <Panel title={enEdition ? "Modifier le procès-verbal" : "Nouveau procès-verbal"}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Peut servir à toute décision, note ou compte rendu du Secrétariat Général — pas uniquement pour une réunion. La date et les participants sont facultatifs.</div>
      <Field label="Titre" required={!!err.titre} error={!!err.titre} style={{ marginBottom: 12 }}>
        <input type="text" className="field-input" value={d.titre} onChange={(e) => sgPVCapture({ titre: e.target.value })} />
      </Field>
      <div className="r-grid" style={{ gap: 12, marginBottom: 12 }}>
        <Field label="Date (optionnel)">
          <input type="date" className="field-input" value={d.dateReunion || ""} onChange={(e) => sgPVCapture({ dateReunion: e.target.value })} />
        </Field>
        <Field label="Participants / Concernés (optionnel)">
          <input type="text" className="field-input" placeholder="Ex : DG, DAF, Contrôle Interne" value={d.participants} onChange={(e) => sgPVCapture({ participants: e.target.value })} />
        </Field>
      </div>
      <Field label="Contenu" required={!!err.contenu} error={!!err.contenu} style={{ marginBottom: 12 }}>
        <textarea className="field-input" rows={6} value={d.contenu} onChange={(e) => sgPVCapture({ contenu: e.target.value })} />
      </Field>
      <Field label="Pièce jointe (optionnel)" style={{ marginBottom: 14 }}>
        <DraftFileDrop uploading={d.uploading} fichier={d.fichier} placeholder="Cliquer pour joindre" onFile={sgPVFileChange} />
      </Field>
      <div style={{ display: "flex", gap: 8 }}>
        <AsyncButton className="btn gold" onClick={sgPVSubmit}>{enEdition ? "Enregistrer les modifications" : "Enregistrer le PV"}</AsyncButton>
        {enEdition ? <button className="btn ghost" onClick={() => { sgPVDraft.reset(); go("sg_pv"); }}>Annuler</button> : null}
      </div>
    </Panel>
  );
}
export function sgPVCapture(patch: Partial<ReturnType<typeof emptyPVDraft>>) { sgPVDraft.set(patch); }
export async function sgPVFileChange(file: File | undefined) {
  if (!file) return;
  sgPVDraft.set({ uploading: true });
  const fichier = await uploadAttachment(file, "proces-verbaux");
  sgPVDraft.set({ fichier, uploading: null });
}
export async function sgPVSubmit() {
  const d = sgPVDraft.get();
  const errors: Record<string, boolean> = {};
  if (!d.titre.trim()) errors.titre = true;
  if (!d.contenu.trim()) errors.contenu = true;
  if (Object.keys(errors).length) { sgPVDraft.set({ errors }); return; }

  if (d.editingId) {
    const p = (DATA.procesVerbaux || []).find((x: any) => x.id === d.editingId);
    if (!p) { toast("Ce procès-verbal n'existe plus."); go("sg_pv"); return; }
    const prev = { titre: p.titre, dateReunion: p.dateReunion, participants: p.participants, contenu: p.contenu, fichier: p.fichier };
    p.titre = d.titre.trim();
    p.dateReunion = d.dateReunion || p.dateReunion;
    p.participants = d.participants.trim() || "—";
    p.contenu = d.contenu.trim();
    p.fichier = d.fichier || p.fichier || null;
    sgPVDraft.reset();
    toast(`${p.ref} modifié.`);
    commit();
    go("sg_pv");
    dbUpdate("proces_verbaux", p.ref, { titre: p.titre, date_reunion: p.dateReunion, participants: p.participants, contenu: p.contenu, fichier: p.fichier }).then((ok) => {
      if (!ok) { Object.assign(p, prev); toast(`Échec — les modifications de ${p.ref} n'ont pas été enregistrées, réessaie.`); commit(); }
    });
    return;
  }

  const ref = await nextRefFrais("proces_verbaux", "PV-2026-", DATA.procesVerbaux);
  const newP: any = { id: uid("pv"), ref, filiale: FILIALE, titre: d.titre.trim(), dateReunion: d.dateReunion || todayISOGuinee(), participants: d.participants.trim() || "—", contenu: d.contenu.trim(), fichier: d.fichier || null, creePar: currentPerson(), dateCreation: DATA.today };
  DATA.procesVerbaux = DATA.procesVerbaux || [];
  DATA.procesVerbaux.push(newP);
  sgPVDraft.reset();
  toast(`${ref} enregistré.`);
  commit();
  go("sg_pv");
  dbInsert("proces_verbaux", { ref, filiale: newP.filiale, titre: newP.titre, date_reunion: newP.dateReunion, participants: newP.participants, contenu: newP.contenu, fichier: newP.fichier, cree_par: newP.creePar, date_creation: newP.dateCreation })
    .then((inserted) => {
      if (inserted) { newP.id = inserted.id; commit(); }
      else {
        DATA.procesVerbaux = (DATA.procesVerbaux || []).filter((x: any) => x !== newP);
        toast(`Échec de l'enregistrement de ${ref} — réessaie d'enregistrer le procès-verbal.`);
        commit();
      }
    });
}

/* ======================================================================== */
/* Demande d'impression — accessible depuis toutes les directions            */
/*   Recherche dans les archives (classeur intelligent) par référence/nom ;   */
/*   si le document n'existe pas encore, il est chargé ici (et archivé        */
/*   automatiquement). La demande part au Secrétariat Général.                */
/* ======================================================================== */
export const diState = createStore(() => ({
  q: "",
  quantite: String(Math.max(1, Number(getAppConfig().copiesImpression) || 2)),
  uploading: false,
}));
export function diSetQ(val: string) { diState.set({ q: val }); }
export function diSetQuantite(val: string) { diState.set({ quantite: val }); }

export async function creerDemandeImpression(filiale: string | null, typeDocument: string, documentLabel: string, quantite: string) {
  const ref = await nextRefFrais("demandes_impression", "IMP-2026-", DATA.demandesImpression);
  const qteDefaut = String(Math.max(1, Number(getAppConfig().copiesImpression) || 2));
  const newI: any = { id: uid("imp"), ref, filiale: filiale || FILIALE, typeDocument: typeDocument || "Autre", demandeur: currentPerson(), document: documentLabel, quantite: quantite || qteDefaut, statut: "en_attente", creePar: currentPerson(), dateCreation: DATA.today, traitePar: null, dateTraitement: null };
  DATA.demandesImpression = DATA.demandesImpression || [];
  DATA.demandesImpression.push(newI);
  toast(`${ref} envoyée au Secrétariat Général pour impression.`);
  commit();
  dbInsert("demandes_impression", { ref, filiale: newI.filiale, type_document: newI.typeDocument, demandeur: newI.demandeur, document: newI.document, quantite: newI.quantite, statut: "en_attente", cree_par: newI.creePar, date_creation: newI.dateCreation })
    .then((inserted) => {
      if (inserted) { newI.id = inserted.id; commit(); }
      else {
        DATA.demandesImpression = (DATA.demandesImpression || []).filter((x: any) => x !== newI);
        toast(`Échec de l'enregistrement de ${ref} — réessaie de soumettre la demande d'impression.`);
        commit();
      }
    });
}
export function diDemanderImpression(archiveId: string) {
  const a = (DATA.archives || []).find((x: any) => x.id === archiveId);
  if (!a) return;
  return creerDemandeImpression(a.filiale || currentFiliale(), a.type, `${a.ref} — ${a.description}`, diState.get().quantite);
}
export async function diUploadEtDemander(file: File | undefined) {
  if (!file) return;
  diState.set({ uploading: true });
  await uploadAttachment(file, `impression-${currentDirection() || "direction"}`);
  diState.set({ uploading: false });
  const arr = DATA.archives || [];
  const a = arr[arr.length - 1];
  return creerDemandeImpression(a ? a.filiale : currentFiliale(), a ? a.type : "Autre", `${file.name} (nouvellement chargé)`, diState.get().quantite);
}

export function ViewDirection_demandeImpression() {
  const data = useData();
  const f = diState.use();
  const all = scoped(data.archives || []);
  const results = f.q ? all.filter((a: any) => `${a.ref} ${a.description} ${a.type}`.toLowerCase().includes(f.q.toLowerCase())) : [];
  const me = currentPerson();
  const mine = scoped(data.demandesImpression || []).filter((i: any) => i.creePar === me).slice().reverse();
  return (
    <>
      <Panel title="Demande d'impression">
        <div className="rowsub" style={{ marginBottom: 12 }}>Recherchez un document déjà archivé (référence ou nom), ou chargez-le s'il n'existe pas encore — la demande est envoyée au Secrétariat Général pour impression.</div>
        <div className="toolbar-row">
          <input type="text" className="field-input" placeholder="Rechercher une référence ou un nom de document..." value={f.q} onChange={(e) => diSetQ(e.target.value)} />
          <input type="text" className="field-input" style={{ maxWidth: 100 }} placeholder="Qté" value={f.quantite} onChange={(e) => diSetQuantite(e.target.value)} />
        </div>
        {f.q ? (
          <TableWrap>
            <table>
              <thead><tr><th>Référence</th><th>Type</th><th>Description</th><th>Pièce</th><th></th></tr></thead>
              <tbody>
                {results.length === 0 ? <EmptyRow cols={5}>Aucun document trouvé pour « {f.q} » dans les archives.</EmptyRow> : null}
                {results.map((a: any) => (
                  <tr key={a.id}>
                    <td className="ref">{a.ref}</td>
                    <td><span className="tag tag-neutral">{a.type}</span></td>
                    <td className="rowtitle">{a.description}</td>
                    <td><PJ value={a.fichier} /></td>
                    <td><AsyncButton className="btn gold sm" onClick={() => diDemanderImpression(a.id)}>Demander l'impression</AsyncButton></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <div className="rowsub" style={{ marginBottom: 10 }}>Tapez une référence ou un nom pour chercher dans les archives.</div>
        )}
        <div className="rowsub" style={{ fontWeight: 700, margin: "16px 0 6px" }}>Le document n'est pas dans les archives ?</div>
        <DraftFileDrop uploading={f.uploading} fichier={null} placeholder="Cliquer pour charger le document et créer la demande d'impression" onFile={diUploadEtDemander} />
      </Panel>
      <Panel title="Mes demandes d'impression" count={mine.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Document</th><th>Quantité</th><th>Statut</th></tr></thead>
            <tbody>
              {mine.length === 0 ? <EmptyRow cols={4}>Aucune demande envoyée.</EmptyRow> : null}
              {mine.map((i: any) => (
                <tr key={i.id}>
                  <td className="ref">{i.ref}</td>
                  <td className="rowtitle">{i.document}</td>
                  <td>{i.quantite}</td>
                  <td>
                    <span className="tag" style={i.statut === "traitee" ? { background: "var(--green-bg)", color: "var(--green-dark)" } : { background: "var(--gray-100)", color: "var(--text-2)" }}>
                      {i.statut === "traitee" ? "Traitée" : "En attente"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

/* ======================================================================== */
/* Demandes d'impression (Secrétariat Général)                               */
/* ======================================================================== */
const emptyImpressionForm = () => ({ typeDocument: "", demandeur: "", document: "", quantite: "" });

export function ViewSG_impressions() {
  const data = useData();
  const fil = currentFiliale();
  const slaH = Math.max(1, Number(getAppConfig().sgImpressionSlaHeures) || 24);
  const qteDefaut = String(Math.max(1, Number(getAppConfig().copiesImpression) || 2));
  const [form, setForm] = useState(() => ({ ...emptyImpressionForm(), quantite: qteDefaut }));
  const ageJ = (v: any) => {
    const t = Date.parse(String(v || "").slice(0, 10));
    if (Number.isNaN(t)) return 0;
    return Math.max(0, Math.floor((Date.now() - t) / 86400000));
  };
  const list = scoped((data.demandesImpression || []).filter((d: any) => d.statut !== "traitee"))
    .slice()
    .sort((a: any, b: any) => ageJ(b.dateCreation) - ageJ(a.dateCreation));
  const nbTraitees = scoped((data.demandesImpression || []).filter((d: any) => d.statut === "traitee")).length;
  const traiterToutes = () => {
    if (!list.length) { toast("Aucune demande en attente."); return; }
    list.forEach((i: any) => sgImpressionTraiter(i.id));
  };
  return (
    <Panel title={`Demandes d'impression — ${fil}`} count={`${list.length} en attente · SLA ${slaH} h`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Impression centralisée au Secrétariat Général pour tous les documents (contrats, GAPD, cautions...) — à l'exception des BL et des factures, qui restent gérés directement par leurs directions. Vue filtrée sur {fil}.</div>
      <div style={{ marginBottom: 14, padding: 14, border: "1px solid var(--gray-100)", borderRadius: 8 }}>
        <div className="r-grid" style={{ gap: 10 }}>
          <select className="field-input" value={form.typeDocument} onChange={(e) => setForm({ ...form, typeDocument: e.target.value })}>
            <option value="">Type de document...</option>
            {TYPES_DOCUMENT_IMPRESSION.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <input type="text" placeholder="Demandeur" className="field-input" value={form.demandeur} onChange={(e) => setForm({ ...form, demandeur: e.target.value })} />
          <input type="text" placeholder="Document à imprimer" className="field-input" value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} />
          <input type="text" placeholder="Quantité" className="field-input" value={form.quantite} onChange={(e) => setForm({ ...form, quantite: e.target.value })} />
        </div>
        <div className="row wrap" style={{ marginTop: 8, gap: 8 }}>
          <AsyncButton className="btn gold sm" onClick={async () => { if (await sgImpressionSubmit({ filiale: fil, ...form })) setForm({ ...emptyImpressionForm(), quantite: qteDefaut }); }}>Enregistrer la demande</AsyncButton>
          {list.length > 1 ? <button type="button" className="btn ghost sm" onClick={traiterToutes}>Marquer toutes traitées ({list.length})</button> : null}
        </div>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Filiale</th><th>Type</th><th>Demandeur</th><th>Document</th><th>Quantité</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={8}>Aucune demande d'impression en attente pour {fil}.</EmptyRow> : null}
            {list.map((i: any) => {
              const late = ageJ(i.dateCreation) * 24 >= slaH;
              return (
              <tr key={i.id} style={late ? { background: "var(--red-bg)" } : undefined}>
                <td className="ref">{i.ref}</td>
                <td><span className="tag tag-neutral">{i.filiale || "—"}</span></td>
                <td><span className="tag tag-neutral">{i.typeDocument || "—"}</span></td>
                <td>{i.demandeur}</td>
                <td className="rowtitle">{i.document}</td>
                <td>{i.quantite}</td>
                <td><span className="tag tag-neutral">{late ? `Retard (${ageJ(i.dateCreation)} j)` : "En attente"}</span></td>
                <td>
                  <button className="btn gold sm" onClick={() => sgImpressionTraiter(i.id)}>Marquer traitée</button>{" "}
                  <button className="btn danger sm" onClick={() => supprimerSG("demandesImpression", i.id, i.ref)}>Supprimer</button>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      <div className="rowsub" style={{ marginTop: 14 }}>
        {nbTraitees} demande{plural(nbTraitees)} déjà traitée{plural(nbTraitees)} — voir l'<a href="#" onClick={(e) => { e.preventDefault(); go("sg_historique_impressions"); }}>historique des impressions</a>.
      </div>
    </Panel>
  );
}
export async function sgImpressionSubmit(input: { filiale: string; typeDocument: string; demandeur: string; document: string; quantite: string }): Promise<boolean> {
  const filiale = input.filiale;
  const typeDocument = input.typeDocument;
  const demandeur = (input.demandeur || "").trim();
  const doc = (input.document || "").trim();
  const quantite = (input.quantite || "").trim();
  if (!filiale || !typeDocument || !demandeur || !doc) { toast("Renseigne la filiale, le type de document, le demandeur et le document."); return false; }
  const ref = await nextRefFrais("demandes_impression", "IMP-2026-", DATA.demandesImpression);
  const newI: any = { id: uid("imp"), ref, filiale: FILIALE, typeDocument, demandeur, document: doc, quantite: quantite || "1", statut: "en_attente", creePar: currentPerson(), dateCreation: DATA.today, traitePar: null, dateTraitement: null };
  DATA.demandesImpression = DATA.demandesImpression || [];
  DATA.demandesImpression.push(newI);
  toast(`${ref} enregistrée.`);
  commit();
  dbInsert("demandes_impression", { ref, filiale: newI.filiale, type_document: newI.typeDocument, demandeur: newI.demandeur, document: newI.document, quantite: newI.quantite, statut: "en_attente", cree_par: newI.creePar, date_creation: newI.dateCreation })
    .then((inserted) => {
      if (inserted) { newI.id = inserted.id; commit(); }
      else {
        DATA.demandesImpression = (DATA.demandesImpression || []).filter((x: any) => x !== newI);
        toast(`Échec de l'enregistrement de ${ref} — réessaie de soumettre la demande d'impression.`);
        commit();
      }
    });
  return true;
}
export function sgImpressionTraiter(id: string) {
  const i = (DATA.demandesImpression || []).find((x: any) => x.id === id);
  if (!i) return;
  const prev = { statut: i.statut, traitePar: i.traitePar, dateTraitement: i.dateTraitement };
  i.statut = "traitee";
  i.traitePar = currentPerson();
  i.dateTraitement = DATA.today;
  toast(`${i.ref} marquée traitée et archivée dans l'historique.`);
  commit();
  dbUpdate("demandes_impression", i.ref, { statut: "traitee", traite_par: i.traitePar, date_traitement: i.dateTraitement }).then((ok) => {
    if (!ok) { Object.assign(i, prev); toast(`Échec — le traitement de ${i.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

/* ---------- Historique des impressions (traçabilité) ---------- */
export function ViewSG_historiqueImpressions() {
  const data = useData();
  const fil = currentFiliale();
  const list = scoped((data.demandesImpression || []).filter((d: any) => d.statut === "traitee")).slice().reverse();
  return (
    <Panel title={`Historique des impressions — ${fil}`} count={`${list.length} document${plural(list.length)} imprimé${plural(list.length)}`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Traçabilité de tous les documents imprimés au Secrétariat Général (contrats, GAPD, cautions...). Vue filtrée sur {fil}.</div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Filiale</th><th>Type</th><th>Demandeur</th><th>Document</th><th>Quantité</th><th>Demandé le</th><th>Imprimé le</th><th>Imprimé par</th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={9}>Aucun document imprimé pour le moment.</EmptyRow> : null}
            {list.map((i: any) => (
              <tr key={i.id}>
                <td className="ref">{i.ref}</td>
                <td><span className="tag tag-neutral">{i.filiale || "—"}</span></td>
                <td><span className="tag tag-neutral">{i.typeDocument || "—"}</span></td>
                <td>{i.demandeur}</td>
                <td className="rowtitle">{i.document}</td>
                <td>{i.quantite}</td>
                <td className="rowsub">{i.dateCreation || "—"}</td>
                <td className="rowsub">{i.dateTraitement || "—"}</td>
                <td className="rowsub">{i.traitePar || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ======================================================================== */
/* Notes de service                                                          */
/* ======================================================================== */
export function ViewSG_notes() {
  const data = useData();
  const list = scoped(data.notesService || []).slice().reverse();
  return (
    <Panel title="Notes de service" count={`${list.length} note${plural(list.length)}`}>
      {list.length === 0 ? <Empty>Aucune note de service publiée.</Empty> : null}
      {list.map((n: any) => (
        <div key={n.id} style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: 14, marginBottom: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <div className="rowtitle" style={{ fontSize: 14 }}>{n.titre}</div>
            <button className="btn danger sm" onClick={() => supprimerSG("notesService", n.id, n.ref)}>Supprimer</button>
          </div>
          <div className="rowsub" style={{ marginBottom: 6 }}>{n.ref} — {n.dateCreation} — Destinataires : {n.destinataires}</div>
          <div style={{ whiteSpace: "pre-wrap" }}>{n.contenu}</div>
        </div>
      ))}
    </Panel>
  );
}

const emptyNoteDraft = () => ({ titre: "", contenu: "", destinataires: "Tous les postes", errors: {} as Record<string, boolean> });
export const sgNoteDraft = createStore(emptyNoteDraft);

export function ViewSG_nouvelleNote() {
  useData();
  const d = sgNoteDraft.use();
  const err = d.errors || {};
  return (
    <Panel title="Nouvelle note de service">
      <Field label="Titre" required={!!err.titre} error={!!err.titre} style={{ marginBottom: 12 }}>
        <input type="text" className="field-input" value={d.titre} onChange={(e) => sgNoteCapture({ titre: e.target.value })} />
      </Field>
      <Field label="Destinataires" style={{ marginBottom: 12 }}>
        <input type="text" className="field-input" value={d.destinataires} onChange={(e) => sgNoteCapture({ destinataires: e.target.value })} />
      </Field>
      <Field label="Contenu" required={!!err.contenu} error={!!err.contenu} style={{ marginBottom: 14 }}>
        <textarea className="field-input" rows={6} value={d.contenu} onChange={(e) => sgNoteCapture({ contenu: e.target.value })} />
      </Field>
      <AsyncButton className="btn gold" onClick={sgNoteSubmit}>Publier la note</AsyncButton>
    </Panel>
  );
}
export function sgNoteCapture(patch: Partial<ReturnType<typeof emptyNoteDraft>>) { sgNoteDraft.set(patch); }
export async function sgNoteSubmit() {
  const d = sgNoteDraft.get();
  const errors: Record<string, boolean> = {};
  if (!d.titre.trim()) errors.titre = true;
  if (!d.contenu.trim()) errors.contenu = true;
  if (Object.keys(errors).length) { sgNoteDraft.set({ errors }); return; }
  const ref = await nextRefFrais("notes_service", "NS-2026-", DATA.notesService);
  const newN: any = { id: uid("ns"), ref, filiale: FILIALE, titre: d.titre.trim(), contenu: d.contenu.trim(), destinataires: d.destinataires.trim() || "Tous les postes", creePar: currentPerson(), dateCreation: DATA.today };
  DATA.notesService = DATA.notesService || [];
  DATA.notesService.push(newN);
  sgNoteDraft.reset();
  toast(`${ref} publiée.`);
  commit();
  go("sg_notes");
  dbInsert("notes_service", { ref, filiale: newN.filiale, titre: newN.titre, contenu: newN.contenu, destinataires: newN.destinataires, cree_par: newN.creePar, date_creation: newN.dateCreation })
    .then((inserted) => {
      if (inserted) { newN.id = inserted.id; commit(); }
      else {
        DATA.notesService = (DATA.notesService || []).filter((x: any) => x !== newN);
        toast(`Échec de l'enregistrement de ${ref} — réessaie de publier la note.`);
        commit();
      }
    });
}

/* ======================================================================== */
/* Suppression (SG + RH)                                                     */
/* ======================================================================== */
export function supprimerSG(collection: string, id: string, ref: string) {
  const tableMap: Record<string, string> = {
    archives: "archives", courrier: "courrier", procesVerbaux: "proces_verbaux", demandesImpression: "demandes_impression",
    notesService: "notes_service", risques: "risques", employes: "employes", contratsTravail: "contrats_travail",
  };
  confirmerSuppression(`Supprimer « ${ref} » ?`, "", () => {
    supprimerDeCollectionSGRH(collection, id, { label: ref, dbTable: tableMap[collection], dbRefField: "ref", dbRefCol: "ref" });
  });
}
