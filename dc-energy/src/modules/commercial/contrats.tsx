import { useState, type ReactNode } from "react";
import { Paperclip, Plus, X } from "lucide-react";
import { DATA, commit, render, useData, scoped, currentFiliale } from "@/store/data";
import { currentPerson } from "@/store/session";
import { dbInsert, dbUpdate, dbDelete } from "@/lib/db";
import { toast, openModal, closeModal, Modal, confirmerSuppression } from "@/lib/ui";
import { uploadAttachment, PJ, pjLabelHtml, printHtml, ACCEPT_DOCUMENTS } from "@/lib/documents";
import { uid, todayISOGuinee, escapeHtml, parseJsonArray } from "@/lib/format";
import { Panel, EmptyRow, Field, TableWrap } from "@/components/kit";
import { DelaiCI, logValidation, controleNePeutPasDecider } from "@/modules/manuel/manuelViews";

/* ---------------------------------------------------------------------- */
/* Référentiels                                                             */
/* ---------------------------------------------------------------------- */
// Toutes les options doivent rester disponibles : l'utilisateur choisit celles applicables au dossier.
export const MODES_REGLEMENT = ["Chèque", "Virement", "Espèces"];
export const MODALITES_PAIEMENT = [
  { label: "Comptant", jours: 0 },
  { label: "30 jours net", jours: 30 },
  { label: "60 jours net", jours: 60 },
  { label: "90 jours net", jours: 90 },
];
// Listes officielles d'activités par filiale (statuts). Le référentiel d'origine n'en définit aucune
// pour DC Energy : le sélecteur d'activité ne s'affiche donc pas et activiteConcernee reste null.
export const ACTIVITES_FILIALE: Record<string, string[]> = {};
export const PIECES_TYPES = ["Passeport", "RCCM", "NIF", "Autre document"];

function piecesOf(c: any): any[] {
  return Array.isArray(c?.pieces) ? c.pieces : parseJsonArray(c?.pieces);
}
function typeLabel(c: any) {
  return (c.type || "client") === "fournisseur" ? "Fournisseur" : "Client";
}
function plural(n: number, s = "s") {
  return n > 1 ? s : "";
}

/* ---------------------------------------------------------------------- */
/* Mode de règlement (cases à cocher) & activité (liste figée)              */
/* ---------------------------------------------------------------------- */
const modeReglementSelection: Record<string, string[]> = {};
const activiteSelection: Record<string, string> = {};
const draftHooks: Record<string, { mode?: (modes: string[]) => void; activite?: (v: string) => void }> = {};

/** Lets another module (e.g. marchés, dossiers AO) receive changes for its own prefix. */
export function registerDraftPrefix(prefix: string, hooks: { mode?: (modes: string[]) => void; activite?: (v: string) => void }) {
  draftHooks[prefix] = hooks;
}

function ModeReglementCheckboxes({ prefix, selected, onChange }: { prefix: string; selected?: string[]; onChange?: (modes: string[]) => void }) {
  const [sel, setSel] = useState<string[]>(() => {
    const init = [...(selected || [])];
    modeReglementSelection[prefix] = init;
    return init;
  });
  const toggle = (m: string, checked: boolean) => {
    const next = MODES_REGLEMENT.filter((x) => (x === m ? checked : sel.includes(x)));
    setSel(next);
    modeReglementSelection[prefix] = next;
    onModeReglementChange(prefix);
    onChange?.(next);
  };
  return (
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
      {MODES_REGLEMENT.map((m) => (
        <label key={m} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, cursor: "pointer" }}>
          <input type="checkbox" id={`${prefix}-mode-${m}`} checked={sel.includes(m)} onChange={(e) => toggle(m, e.target.checked)} style={{ width: 15, height: 15 }} />
          {m}
        </label>
      ))}
    </div>
  );
}

export function modeReglementCheckboxesHtml(prefix: string, selected?: string[], onChange?: (modes: string[]) => void): ReactNode {
  return <ModeReglementCheckboxes prefix={prefix} selected={selected} onChange={onChange} />;
}
export function captureModeReglement(prefix: string): string[] {
  return MODES_REGLEMENT.filter((m) => (modeReglementSelection[prefix] || []).includes(m));
}
export function onModeReglementChange(prefix: string) {
  const modes = captureModeReglement(prefix);
  if (prefix === "ct") ctDraft.modeReglement = modes;
  else draftHooks[prefix]?.mode?.(modes);
}

export function activiteSelectHtml(prefix: string, filiale: string | null, selected?: string | null, onChange?: (v: string) => void): ReactNode {
  const options = filiale ? ACTIVITES_FILIALE[filiale] : null;
  if (!options) return null;
  return (
    <div style={{ marginBottom: 12 }}>
      <div className="field-label">Activité concernée (liste officielle — statuts de {filiale})</div>
      <select
        className="field-input" id={`${prefix}-activite`} value={selected || ""}
        onChange={(e) => { onActiviteChange(prefix, e.target.value); onChange?.(e.target.value); }}
      >
        <option value="" disabled>Sélectionner une activité...</option>
        {options.map((a) => <option key={a} value={a}>{a}</option>)}
      </select>
    </div>
  );
}
export function onActiviteChange(prefix: string, val?: string) {
  if (val === undefined) val = activiteSelection[prefix] || "";
  activiteSelection[prefix] = val;
  if (prefix === "ct") { ctDraft.activiteConcernee = val; commit(); }
  else draftHooks[prefix]?.activite?.(val);
}

/* ---------------------------------------------------------------------- */
/* Badges & helpers                                                         */
/* ---------------------------------------------------------------------- */
export function contratStatutBadge(statut: string): ReactNode {
  const m: Record<string, { l: string; bg: string; c: string }> = {
    attente_controle: { l: "En attente Contrôle Interne", bg: "var(--gold2-bg)", c: "var(--gold2-dark)" },
    attente_signature_dg: { l: "En attente signature DG", bg: "var(--blue-bg)", c: "var(--blue-dark)" },
    rejete: { l: "Rejeté — à corriger", bg: "var(--red-bg)", c: "var(--red-dark)" },
    signe: { l: "Signé & archivé", bg: "var(--green-bg)", c: "var(--green-dark)" },
  };
  const x = m[statut] || { l: statut, bg: "var(--gray-100)", c: "var(--text-2)" };
  return <span className="tag" style={{ background: x.bg, color: x.c }}>{x.l}</span>;
}

export function contratActifPour(clientName: string): any {
  return (DATA.contrats || []).find((c: any) => c.client === clientName && c.statut === "signe" && (c.type || "client") === "client") || null;
}

export function contratJoursAvantEcheance(c: any): number | null {
  if (!c.dateExpiration) return null;
  return Math.round((new Date(c.dateExpiration).getTime() - new Date(todayISOGuinee()).getTime()) / 86400000);
}
export function contratEcheanceTag(c: any): ReactNode {
  if (!c.dateExpiration) return <span className="rowsub">—</span>;
  const j = contratJoursAvantEcheance(c) as number;
  if (j < 0) return <span className="tag" style={{ background: "var(--red-bg)", color: "var(--red-dark)" }}>⚠ Expiré le {c.dateExpiration}</span>;
  if (j <= 30) return <span className="tag" style={{ background: "var(--red-bg)", color: "var(--red-dark)" }}>⚠ Expire dans {j} j ({c.dateExpiration})</span>;
  return <span className="rowsub">{c.dateExpiration}</span>;
}
export function fournisseursDocsExpirantBientot(): any[] {
  return scoped(DATA.fournisseurs || []).filter((f: any) => {
    if (f.categorie === "divers" || !f.pieces || f.pieces.length === 0 || !f.dateExpirationDocs) return false;
    const j = Math.round((new Date(f.dateExpirationDocs).getTime() - new Date(todayISOGuinee()).getTime()) / 86400000);
    return j <= 30;
  });
}
export function contratsFournisseursExpirantBientot(): any[] {
  return scoped(DATA.contrats || []).filter((c: any) => (c.type || "client") === "fournisseur" && c.statut === "signe" && c.dateExpiration && (contratJoursAvantEcheance(c) as number) <= 30);
}

async function supprimerDeCollection(collection: string, id: any, opts: { label?: string; dbTable?: string; dbRefField?: string; dbRefCol?: string } = {}) {
  const arr = DATA[collection];
  if (!Array.isArray(arr)) return;
  const idx = arr.findIndex((x: any) => x.id === id || x.ref === id);
  if (idx === -1) return;
  const item = arr[idx];
  arr.splice(idx, 1);
  render();
  if (opts.dbTable) {
    const ok = await dbDelete(opts.dbTable, item[opts.dbRefField || "ref"], opts.dbRefCol || "ref");
    if (!ok) {
      arr.splice(idx, 0, item);
      render();
      return;
    }
  }
  toast(`${opts.label || item.ref || item.nom || "Élément"} supprimé.`);
}

export function supprimerContrat(id: string) {
  const c = (DATA.contrats || []).find((x: any) => x.id === id);
  if (!c) return;
  confirmerSuppression(`Supprimer le contrat « ${c.ref} — ${c.client} » ?`, "", () => {
    supprimerDeCollection("contrats", id, { label: `Contrat ${c.ref}`, dbTable: "contrats", dbRefField: "ref", dbRefCol: "ref" });
  });
}

/* ---------------------------------------------------------------------- */
/* Paramétrage d'un contrat (Commercial / Achats)                           */
/* ---------------------------------------------------------------------- */
function emptyCtDraft(type = "client"): any {
  return {
    type, clientMode: type === "fournisseur" ? "new" : "existing", clientSelected: "", clientNew: "", filiale: currentFiliale() || "",
    objet: "", modalitesPaiement: "30 jours net", activiteConcernee: "", modeReglement: [], volumeMensuelEngage: "", dateExpiration: "",
    pieces: {}, errors: {}, uploading: null,
  };
}
let ctFormOpen = false;
let ctDraft: any = emptyCtDraft();

export function ctToggleForm(type?: string) {
  type = type || "client";
  ctFormOpen = !ctFormOpen;
  if (ctFormOpen) {
    ctDraft = emptyCtDraft(type);
    modeReglementSelection.ct = [];
  }
  render();
}
/** Inputs are controlled: the draft is always up to date (original read the DOM here). */
export function ctCapture() {}
export function ctSetField(key: string, val: any) {
  ctCapture();
  ctDraft[key] = val;
  if (ctDraft.errors[key]) delete ctDraft.errors[key];
  render();
}
export async function ctFileChange(pieceName: string, input: HTMLInputElement) {
  ctCapture();
  const file = input.files && input.files[0];
  if (!file) return;
  ctDraft.uploading = pieceName;
  render();
  ctDraft.pieces[pieceName] = await uploadAttachment(file, "contrats");
  ctDraft.uploading = null;
  input.value = "";
  render();
}
export function ctFilialeCourante(): string | null {
  return currentFiliale() || (ctDraft.clientMode === "existing" && DATA.clients[ctDraft.clientSelected] ? DATA.clients[ctDraft.clientSelected].filiale : null);
}

export function ctSubmit() {
  ctCapture();
  const errors: Record<string, boolean> = {};
  const clientName = ctDraft.clientMode === "new" ? ctDraft.clientNew.trim() : ctDraft.clientSelected;
  if (!clientName) errors.client = true;
  const filiale = ctDraft.clientMode === "existing" && DATA.clients[clientName] ? DATA.clients[clientName].filiale : currentFiliale() || ctDraft.filiale;
  if (!filiale) errors.filiale = true;
  if (!ctDraft.objet.trim()) errors.objet = true;
  const piecesRenseignees = Object.values(ctDraft.pieces).filter(Boolean);
  if (piecesRenseignees.length === 0) errors.pieces = true;
  if (Object.keys(errors).length) { ctDraft.errors = errors; render(); return; }

  const modalite = MODALITES_PAIEMENT.find((m) => m.label === ctDraft.modalitesPaiement) || MODALITES_PAIEMENT[1];
  const numCtExistants = (DATA.contrats || []).map((c: any) => { const m = (c.ref || "").match(/^CT-2026-(\d+)$/); return m ? parseInt(m[1], 10) : 0; });
  const ref = `CT-2026-${String((numCtExistants.length ? Math.max(...numCtExistants) : 0) + 1).padStart(4, "0")}`;
  const pieces = Object.entries(ctDraft.pieces).filter(([, f]) => f).map(([nom, fichier]) => ({ nom, fichier }));
  const newCT: any = {
    id: uid("ct"), ref, type: ctDraft.type || "client", client: clientName, filiale, objet: ctDraft.objet.trim(),
    modalitesPaiement: modalite.label, delaiPaiementJours: modalite.jours,
    volumeMensuelEngage: parseInt((ctDraft.volumeMensuelEngage || "").replace(/\D/g, ""), 10) || 0, pieces,
    activiteConcernee: ACTIVITES_FILIALE[filiale] ? ctDraft.activiteConcernee || null : null,
    modeReglement: captureModeReglement("ct"), dateExpiration: ctDraft.dateExpiration || null,
    statut: "attente_controle", creePar: currentPerson(), dateCreation: DATA.today,
    controleValidePar: null, controleValideLe: null, controleMotif: null,
    dgSignePar: null, dgSigneLe: null, dgCode: null, cachets: [],
  };
  DATA.contrats = DATA.contrats || [];
  DATA.contrats.push(newCT);
  ctFormOpen = false;
  toast(`${ref} enregistré — transmis au Contrôle Interne pour validation.`);
  render();
  dbInsert("contrats", {
    ref, type: newCT.type, client: clientName, filiale, objet: newCT.objet, modalites_paiement: newCT.modalitesPaiement, delai_paiement_jours: newCT.delaiPaiementJours,
    volume_mensuel_engage: newCT.volumeMensuelEngage, pieces, activite_concernee: newCT.activiteConcernee, mode_reglement: newCT.modeReglement,
    date_expiration: newCT.dateExpiration, statut: "attente_controle", cree_par: newCT.creePar, date_creation: newCT.dateCreation,
  }).then((inserted) => {
    if (inserted) { newCT.id = inserted.id; render(); }
    else {
      DATA.contrats = (DATA.contrats || []).filter((x: any) => x !== newCT);
      toast(`Échec de l'enregistrement de ${ref} — réessaie de soumettre le contrat.`);
      render();
    }
  });
}

function ContratForm({ type }: { type: string }) {
  useData();
  const err = ctDraft.errors || {};
  const tiersLabel = type === "fournisseur" ? "Fournisseur" : "Client";
  const showTiersDropdown = type === "client";
  const clientsScoped = Object.entries(DATA.clients as Record<string, any>).filter(([, c]) => !currentFiliale() || c.filiale === currentFiliale());
  const redBorder = (k: string) => (err[k] ? { borderColor: "var(--red)" } : undefined);
  const star = (k: string) => (err[k] ? <span style={{ color: "var(--red)" }}>*</span> : null);
  const clientNewInput = (placeholder: string) => (
    <input type="text" id="ct-clientNew" className="field-input" style={redBorder("client")} placeholder={placeholder}
      value={ctDraft.clientNew || ""} onChange={(e) => ctSetField("clientNew", e.target.value)} />
  );
  return (
    <div style={{ marginTop: 14, padding: 16, border: "1.5px solid var(--gray-200)", borderRadius: 10, background: "var(--gray-50)" }}>
      <div style={{ marginBottom: 12 }}>
        <div className="field-label">{tiersLabel} {star("client")}</div>
        {showTiersDropdown ? (
          <>
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <button type="button" className={`btn ${ctDraft.clientMode === "existing" ? "gold" : "ghost"} sm`} onClick={() => ctSetField("clientMode", "existing")}>Client existant</button>
              <button type="button" className={`btn ${ctDraft.clientMode === "new" ? "gold" : "ghost"} sm`} onClick={() => ctSetField("clientMode", "new")}>Nouveau client</button>
            </div>
            {ctDraft.clientMode === "existing" ? (
              <select className="field-input" style={redBorder("client")} value={ctDraft.clientSelected || ""} onChange={(e) => ctSetField("clientSelected", e.target.value)}>
                <option value="" disabled>Sélectionner un client...</option>
                {clientsScoped.map(([name, c]) => <option key={name} value={name}>{name} — {c.filiale}</option>)}
              </select>
            ) : clientNewInput("Nom du nouveau client")}
          </>
        ) : clientNewInput("Nom du fournisseur")}
      </div>
      <div style={{ marginBottom: 12 }}>
        <div className="field-label">Objet du contrat {star("objet")}</div>
        <input type="text" id="ct-objet" className="field-input" style={redBorder("objet")}
          placeholder={type === "fournisseur" ? "Ex : Contrat cadre approvisionnement" : "Ex : Contrat cadre de fourniture de carburant"}
          value={ctDraft.objet || ""} onChange={(e) => ctSetField("objet", e.target.value)} />
      </div>
      <div style={{ marginBottom: 12 }}>
        <div className="field-label">Modalités de paiement</div>
        <select className="field-input" value={ctDraft.modalitesPaiement} onChange={(e) => ctSetField("modalitesPaiement", e.target.value)}>
          {MODALITES_PAIEMENT.map((m) => <option key={m.label} value={m.label}>{m.label}</option>)}
        </select>
      </div>
      <div style={{ marginBottom: 12 }}>
        <div className="field-label">Mode de règlement</div>
        {modeReglementCheckboxesHtml("ct", ctDraft.modeReglement)}
      </div>
      {activiteSelectHtml("ct", ctFilialeCourante(), ctDraft.activiteConcernee)}
      {type === "client" ? (
        <div style={{ marginBottom: 12 }}>
          <div className="field-label">Engagement contractuel — volume mensuel (litres, si carburant)</div>
          <input type="text" id="ct-volumeMensuelEngage" className="field-input" placeholder="Ex : 250000"
            value={ctDraft.volumeMensuelEngage || ""} onChange={(e) => ctSetField("volumeMensuelEngage", e.target.value)} />
        </div>
      ) : null}
      <div style={{ marginBottom: 12 }}>
        <div className="field-label">Date d'échéance / renouvellement (optionnelle)</div>
        <input type="date" id="ct-dateExpiration" className="field-input" value={ctDraft.dateExpiration || ""} onChange={(e) => ctSetField("dateExpiration", e.target.value)} />
        <div className="rowsub" style={{ marginTop: 4 }}>Une alerte apparaîtra dans le tableau de bord Achats 30 jours avant cette date.</div>
      </div>
      <div style={{ marginBottom: 6 }}>
        <div className="field-label">Pièces à joindre {err.pieces ? <><span style={{ color: "var(--red)" }}>*</span> (au moins une pièce)</> : null}</div>
        {PIECES_TYPES.map((p) => (
          <div key={p} style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 8 }}>
            <label className="file-drop" style={{ flex: 1, display: "flex", alignItems: "center", gap: 9, border: "1.5px dashed var(--gray-200)", borderRadius: 8, padding: "9px 12px", fontSize: 12.5, color: "var(--text-2)", cursor: "pointer", background: "#fff" }}>
              <Paperclip size={14} />
              <span>
                {ctDraft.uploading === p ? "Téléversement en cours..." : <>{p} — {ctDraft.pieces[p] ? <PJ value={ctDraft.pieces[p]} /> : "cliquer pour joindre"}</>}
              </span>
              <input type="file" accept={ACCEPT_DOCUMENTS} style={{ display: "none" }} onChange={(e) => ctFileChange(p, e.target)} />
            </label>
          </div>
        ))}
      </div>
      <button className="btn gold" style={{ marginTop: 6 }} onClick={ctSubmit} disabled={!!ctDraft.uploading}>Soumettre pour validation Contrôle Interne</button>
    </div>
  );
}

export function ViewContratsListPanel({ type }: { type: string }) {
  const data = useData();
  const tiersLabel = type === "fournisseur" ? "Fournisseur" : "Client";
  const list = scoped(data.contrats || []).filter((c: any) => (c.type || "client") === type);
  const formOpenHere = ctFormOpen && (ctDraft.type || "client") === type;
  return (
    <Panel
      title={`Gestion des contrats ${type === "fournisseur" ? "fournisseurs" : "clients"}`}
      count={`${list.length} contrat${plural(list.length)}`}
    >
      <div className="rowsub" style={{ marginBottom: 12 }}>
        {type === "fournisseur"
          ? "Le contrat fournisseur suit exactement la même procédure de validation que les contrats clients : paramétrage, vérification Contrôle Interne, signature électronique DG."
          : "Le contrat paramétré ici (client, objet, modalités de paiement, pièces) est la référence utilisée pour calculer les échéances de facturation du client, une fois signé."}
      </div>
      <button
        className={`btn ${formOpenHere ? "ghost" : "gold"} sm`}
        onClick={() => { if (ctFormOpen && !formOpenHere) ctFormOpen = false; ctToggleForm(type); }}
      >
        {formOpenHere ? <><X size={14} /> Annuler</> : <><Plus size={14} /> Nouveau contrat {type === "fournisseur" ? "fournisseur" : ""}</>}
      </button>

      {formOpenHere ? <ContratForm type={type} /> : null}

      <div style={{ marginTop: 16 }}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>{tiersLabel}</th><th>Objet</th><th>Activité</th><th>Modalités</th><th>Mode de règlement</th><th>Échéance</th><th>Statut</th><th></th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={11}>Aucun contrat enregistré.</EmptyRow> : null}
              {list.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowsub">{c.dateCreation || "—"}</td>
                  <td className="rowtitle">{c.client}</td>
                  <td className="rowsub">{c.objet}</td>
                  <td className="rowsub">{c.activiteConcernee || "—"}</td>
                  <td>{c.modalitesPaiement}</td>
                  <td className="rowsub">{c.modeReglement && c.modeReglement.length ? c.modeReglement.join(", ") : "—"}</td>
                  <td>{contratEcheanceTag(c)}</td>
                  <td>{contratStatutBadge(c.statut)}</td>
                  <td>{c.statut === "signe" ? <button className="btn ghost sm" onClick={() => openContratDocument(c.id)}>Voir le contrat signé</button> : null}</td>
                  <td><button className="btn danger sm" onClick={() => supprimerContrat(c.id)}>Supprimer</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </div>
    </Panel>
  );
}
export function viewContratsListPanel(type: string): ReactNode {
  return <ViewContratsListPanel type={type} />;
}

export function ViewCommercial_contrats() {
  return <ViewContratsListPanel type="client" />;
}
export function ViewAchats_contratsFournisseurs() {
  return <ViewContratsListPanel type="fournisseur" />;
}

/* ---------------------------------------------------------------------- */
/* Contrôle Interne — validation de la liasse                               */
/* ---------------------------------------------------------------------- */
export function ViewControle_contratsAValider() {
  const data = useData();
  const list = scoped(data.contrats || []).filter((c: any) => c.statut === "attente_controle");
  const traites = scoped(data.contrats || []).filter((c: any) => c.statut !== "attente_controle");
  return (
    <>
      <Panel title="Contrats à valider" count={`${list.length} contrat${plural(list.length)} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>
          Contrats clients (Commercial) et contrats fournisseurs (Achats) suivent la même procédure. Vérifiez l'ensemble de la liasse — tiers, objet, modalités de paiement — ainsi que chaque pièce jointe avant transmission au Directeur Général pour signature.
        </div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Type</th><th>Tiers</th><th>Objet</th><th>Pièces</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={7}>Aucun contrat en attente de validation.</EmptyRow> : null}
              {list.map((c: any) => {
                const n = piecesOf(c).length;
                return (
                  <tr key={c.id}>
                    <td className="ref">{c.ref}</td>
                    <td className="rowsub">{c.dateCreation || "—"}<DelaiCI depuis={c.dateCreation} delai="5j" /></td>
                    <td><span className="tag tag-neutral">{typeLabel(c)}</span></td>
                    <td className="rowtitle">{c.client}</td>
                    <td className="rowsub">{c.objet}</td>
                    <td>{n} pièce{plural(n)}</td>
                    <td><button className="btn gold sm" onClick={() => openContratVerifModal(c.id)}>Vérifier la liasse</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique" count={`${traites.length} contrat${plural(traites.length)} traité${plural(traites.length)}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Type</th><th>Tiers</th><th>Statut</th></tr></thead>
            <tbody>
              {traites.length === 0 ? <EmptyRow cols={5}>Aucun historique.</EmptyRow> : null}
              {traites.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowsub">{c.dateCreation || "—"}</td>
                  <td><span className="tag tag-neutral">{typeLabel(c)}</span></td>
                  <td className="rowtitle">{c.client}</td>
                  <td>{contratStatutBadge(c.statut)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

function ContratVerifModal({ contratId }: { contratId: string }) {
  useData();
  const c = (DATA.contrats || []).find((x: any) => x.id === contratId);
  const pieces = piecesOf(c);
  const [verif, setVerif] = useState<Record<string, boolean>>(() => Object.fromEntries(pieces.map((p: any) => [p.nom, false])));
  const [rejectMode, setRejectMode] = useState(false);
  const [motif, setMotif] = useState("");
  if (!c) return null;
  const toutesVerifiees = pieces.every((p: any) => verif[p.nom]);
  const rejeter = () => {
    const m = motif.trim();
    if (!m) { toast("Merci d'indiquer un motif."); return; }
    contratRejeterControle(contratId, m);
  };
  return (
    <Modal
      title={`Liasse du contrat — ${c.ref}`}
      sub={`${c.client} · ${c.objet}`}
      width={560}
      footer={!rejectMode ? (
        <>
          <button className="btn danger" onClick={() => setRejectMode(true)}>Rejeter</button>
          <button className="btn gold" disabled={!toutesVerifiees} onClick={() => contratValiderControle(contratId)}>Transmettre au DG pour signature</button>
        </>
      ) : (
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn danger" onClick={rejeter}>Confirmer le rejet</button>
        </>
      )}
    >
      <div style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 12, background: "var(--gray-50)" }}>
        <div className="stat-row"><span>Client</span><span className="v">{c.client}</span></div>
        <div className="stat-row"><span>Filiale</span><span className="v">{c.filiale}</span></div>
        <div className="stat-row"><span>Activité concernée</span><span className="v">{c.activiteConcernee || "—"}</span></div>
        <div className="stat-row"><span>Objet</span><span className="v">{c.objet}</span></div>
        <div className="stat-row"><span>Modalités de paiement</span><span className="v">{c.modalitesPaiement}</span></div>
        <div className="stat-row"><span>Mode de règlement</span><span className="v">{c.modeReglement && c.modeReglement.length ? c.modeReglement.join(", ") : "—"}</span></div>
        <div className="stat-row"><span>Créé par</span><span className="v">{c.creePar} — {c.dateCreation}</span></div>
      </div>
      <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>Pièces jointes — à vérifier une par une</div>
      {pieces.map((p: any) => {
        const ok = !!verif[p.nom];
        return (
          <label key={p.nom} style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", border: `1px solid ${ok ? "var(--green)" : "var(--gray-200)"}`, borderRadius: 8, marginBottom: 6, cursor: "pointer", background: ok ? "var(--green-bg)" : "#fff" }}>
            <input type="checkbox" checked={ok} onChange={(e) => setVerif({ ...verif, [p.nom]: e.target.checked })} style={{ width: 16, height: 16 }} />
            <span style={{ flex: 1, fontSize: 12.5 }}><Paperclip size={12} /> {p.nom} — <span className="rowsub"><PJ value={p.fichier} /></span></span>
          </label>
        );
      })}
      {!rejectMode ? (
        !toutesVerifiees ? <div className="rowsub" style={{ marginTop: 6 }}>Cochez toutes les pièces avant de transmettre.</div> : null
      ) : (
        <Field label="Motif du rejet (retour au Commercial)">
          <textarea className="field-input" rows={3} placeholder="Précisez le motif..." value={motif} onChange={(e) => setMotif(e.target.value)} />
        </Field>
      )}
    </Modal>
  );
}
export function openContratVerifModal(contratId: string) {
  openModal(<ContratVerifModal contratId={contratId} />);
}

export function contratValiderControle(contratId: string) {
  const c = (DATA.contrats || []).find((x: any) => x.id === contratId);
  if (!c) return;
  if (controleNePeutPasDecider(c.ref, c.creePar)) return;
  const prev = { statut: c.statut, controleValidePar: c.controleValidePar, controleValideLe: c.controleValideLe };
  c.statut = "attente_signature_dg";
  c.controleValidePar = currentPerson();
  c.controleValideLe = DATA.today;
  logValidation({ dossier: c.ref, action: "Contrat conforme — transmis au DG", montant: Number(c.montant) || 0 });
  closeModal();
  toast(`${c.ref} validé — transmis au Directeur Général pour signature.`);
  render();
  dbUpdate("contrats", c.ref, { statut: c.statut, controle_valide_par: c.controleValidePar, controle_valide_le: c.controleValideLe }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — la validation de ${c.ref} n'a pas été enregistrée, réessaie.`); render(); }
  });
}
export function contratRejeterControle(contratId: string, motif: string) {
  const c = (DATA.contrats || []).find((x: any) => x.id === contratId);
  if (!c) return;
  if (!String(motif || "").trim()) { toast("Le rejet exige un motif."); return; }
  if (controleNePeutPasDecider(c.ref, c.creePar)) return;
  const prev = { statut: c.statut, controleMotif: c.controleMotif };
  c.statut = "rejete";
  c.controleMotif = motif;
  logValidation({ dossier: c.ref, action: "Contrat non conforme", montant: Number(c.montant) || 0, motif });
  closeModal();
  toast(`${c.ref} rejeté — retour à la Direction Commerciale.`);
  render();
  dbUpdate("contrats", c.ref, { statut: c.statut, controle_motif: motif }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — le rejet de ${c.ref} n'a pas été enregistré, réessaie.`); render(); }
  });
}

/* ---------------------------------------------------------------------- */
/* DG — signature des contrats (code de confirmation + cachets)            */
/* ---------------------------------------------------------------------- */
export function ViewDG_contratsSignature() {
  const data = useData();
  const list = scoped(data.contrats || []).filter((c: any) => c.statut === "attente_signature_dg");
  const signes = scoped(data.contrats || []).filter((c: any) => c.statut === "signe");
  return (
    <>
      <Panel title="Contrats à signer" count={`${list.length} contrat${plural(list.length)} validé${plural(list.length)} par le Contrôle Interne`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Type</th><th>Tiers</th><th>Objet</th><th>Validé par</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={6}>Aucun contrat en attente de signature.</EmptyRow> : null}
              {list.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td><span className="tag tag-neutral">{typeLabel(c)}</span></td>
                  <td className="rowtitle">{c.client}</td>
                  <td className="rowsub">{c.objet}</td>
                  <td className="rowsub">{c.controleValidePar} — {c.controleValideLe}</td>
                  <td><button className="btn gold sm" onClick={() => openContratSignatureModal(c.id)}>Examiner &amp; signer</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Contrats signés & archivés" count={`${signes.length} contrat${plural(signes.length)}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Type</th><th>Tiers</th><th>Signé le</th><th></th></tr></thead>
            <tbody>
              {signes.length === 0 ? <EmptyRow cols={5}>Aucun contrat archivé.</EmptyRow> : null}
              {signes.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td><span className="tag tag-neutral">{typeLabel(c)}</span></td>
                  <td className="rowtitle">{c.client}</td>
                  <td className="rowsub">{c.dgSigneLe}</td>
                  <td><button className="btn ghost sm" onClick={() => openContratDocument(c.id)}>Voir / imprimer</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

function ContratSignatureModal({ contratId }: { contratId: string }) {
  useData();
  const c = (DATA.contrats || []).find((x: any) => x.id === contratId);
  if (!c) return null;
  const pieces = piecesOf(c);
  return (
    <Modal
      title={`Signature du contrat — ${c.ref}`}
      sub={`${c.client} · ${c.objet}`}
      width={520}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={() => contratSigner(contratId, currentPerson())}>Signer le contrat</button></>}
    >
      <div style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 12, background: "var(--gray-50)" }}>
        <div className="stat-row"><span>Modalités de paiement</span><span className="v">{c.modalitesPaiement}</span></div>
        <div className="stat-row"><span>Pièces vérifiées</span><span className="v">{pieces.length} pièce{plural(pieces.length)} — Contrôle Interne : {c.controleValidePar}</span></div>
      </div>
      <div className="rowsub" style={{ marginBottom: 10 }}>
        {pieces.map((p: any, i: number) => (
          <span key={p.nom + i}>{i > 0 ? " · " : ""}<Paperclip size={12} /> {p.nom} (<PJ value={p.fichier} />)</span>
        ))}
      </div>
    </Modal>
  );
}
export function openContratSignatureModal(contratId: string) {
  openModal(<ContratSignatureModal contratId={contratId} />);
}

export function contratSigner(contratId: string, code: string) {
  const c = (DATA.contrats || []).find((x: any) => x.id === contratId);
  if (!c) return;
  const prev = { statut: c.statut, dgSignePar: c.dgSignePar, dgSigneLe: c.dgSigneLe, dgCode: c.dgCode, cachets: c.cachets };
  c.statut = "signe";
  c.dgSignePar = currentPerson();
  c.dgSigneLe = DATA.today;
  c.dgCode = code;
  c.cachets = [
    { role: "Direction Commerciale", person: c.creePar },
    { role: "Contrôle Interne", person: c.controleValidePar },
    { role: "Directeur Général", person: c.dgSignePar },
  ];
  closeModal();
  toast(`${c.ref} signé électroniquement et archivé.`);
  render();
  dbUpdate("contrats", c.ref, { statut: c.statut, dg_signe_par: c.dgSignePar, dg_signe_le: c.dgSigneLe, dg_code: c.dgCode, cachets: c.cachets }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — la signature de ${c.ref} n'a pas été enregistrée, réessaie.`); render(); }
  });
}

export function openContratDocument(contratId: string) {
  const c = (DATA.contrats || []).find((x: any) => x.id === contratId);
  if (!c) return;
  const e = escapeHtml;
  const pieces = piecesOf(c);
  const cachets: any[] = Array.isArray(c.cachets) ? c.cachets : parseJsonArray(c.cachets);
  printHtml(`
    <html><head><meta charset="utf-8"><title>${e(c.ref)}</title><style>
      body{font-family:-apple-system,Arial,sans-serif;padding:36px;color:#1a2133;}
      .head{display:flex;justify-content:space-between;border-bottom:3px solid #0b1730;padding-bottom:14px;margin-bottom:18px;}
      .brand{font-weight:700;font-size:17px;} .sub{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#8a92a3;}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding-bottom:16px;border-bottom:1px solid #eceef2;margin-bottom:18px;}
      .lbl{font-size:10px;text-transform:uppercase;color:#8a92a3;margin-bottom:2px;} .val{font-size:13px;font-weight:600;}
      .pieces{font-size:12px;color:#5c6577;margin-bottom:20px;}
      .cachets{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:20px;}
      .cachet{border:2px solid #c9973f;border-radius:50%;width:120px;height:120px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;margin:0 auto 8px;padding:8px;transform:rotate(-6deg);}
      .cachet b{font-size:10px;text-transform:uppercase;letter-spacing:.03em;color:#8a6520;}
      .cachet span{font-size:11px;font-weight:700;color:#0b1730;margin-top:4px;}
      .sigblock{text-align:center;font-size:11px;color:#5c6577;}
      .code{margin-top:24px;padding:10px;background:#f6f7f9;border-radius:8px;font-size:11px;color:#5c6577;text-align:center;}
    </style></head><body onload="window.print()">
      <div class="head"><div><div class="brand">Kourako Group — DC Energy</div><div class="sub">Contrat commercial</div></div>
      <div style="text-align:right"><div class="lbl">Référence</div><div class="val">${e(c.ref)}</div></div></div>
      <div class="grid">
        <div><div class="lbl">Client</div><div class="val">${e(c.client)}</div></div>
        <div><div class="lbl">Activité</div><div class="val">${e(c.filiale)}</div></div>
        <div style="grid-column:1/3;"><div class="lbl">Objet du contrat</div><div class="val">${e(c.objet)}</div></div>
        <div><div class="lbl">Modalités de paiement</div><div class="val">${e(c.modalitesPaiement)}</div></div>
        <div><div class="lbl">Date de signature</div><div class="val">${e(c.dgSigneLe)}</div></div>
      </div>
      <div class="pieces"><b>Pièces jointes au dossier :</b> ${pieces.map((p: any) => `${e(p.nom)} (${pjLabelHtml(p.fichier)})`).join(" · ")}</div>
      <div class="cachets">
        ${cachets.map((cac: any) => `
          <div class="sigblock">
            <div class="cachet"><b>${e(cac.role)}</b><span>${e(cac.person)}</span></div>
            Signé électroniquement
          </div>`).join("")}
      </div>
      <div class="code">Signature électronique confirmée par code — Réf. vérification : ${e(c.dgCode)} — Document archivé le ${e(c.dgSigneLe)}</div>
    </body></html>`, c.ref);
}
