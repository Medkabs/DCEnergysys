import { useState } from "react";
import { AlertTriangle, Paperclip, Printer } from "lucide-react";
import { DATA, commit, currentFiliale, useData } from "@/store/data";
import { currentPerson, currentRole } from "@/store/session";
import { dbInsert, dbUpdate, insertAvecRefUnique } from "@/lib/db";
import { prevenirDG } from "@/lib/notifierDG";
import { canRequestDeletion, submitDeletionRequest } from "@/lib/deletionRequests";
import { Modal, closeModal, openModal, promptDialog, toast } from "@/lib/ui";
import { MoneyInput } from "@/components/kit";
import { PJ, parsePJ, pjLabelHtml, printHtml, uploadAttachment, ACCEPT_DOCUMENTS } from "@/lib/documents";
import { escapeHtml, fmtGNF, todayISOGuinee, uid } from "@/lib/format";
import { createDraftStore } from "./draftStore";
import { sortieCaisseDecaissement, logValidation, controleNePeutPasDecider } from "@/modules/manuel/manuelViews";

/* ---------------------------------------------------------------------- */
/* DÉCAISSEMENT — charges liées à l'État (Douane, Commissions, Impôts,     */
/* Transport pour dépôt de dossiers). Ne passe jamais par les Achats :     */
/* Comptabilité → Contrôle Interne → DG/DGA → Comptabilité (décaissement). */
/* ---------------------------------------------------------------------- */
export const CATEGORIES_DECAISSEMENT: Record<string, string> = { douane: "Douane", commissions: "Commissions", impots: "Impôts", transport: "Transport (dépôt de dossiers)" };

function freshDcDraft(): any {
  return { categorie: "douane", objet: "", demandeur: "", lignes: [{ designation: "", quantite: "" }], dateBesoin: "", montant: "", pieceJointe: "", pieceJointeNom: "", uploading: false, submitting: false, showAjoutCategorie: false, nouvelleCategorie: "", ajoutCategorieEnCours: false, projetRef: "", errors: {}, success: null };
}
export let dcDraft: any = freshDcDraft();
export const dcStore = createDraftStore();

export function resetDcDraft() { dcDraft = freshDcDraft(); dcStore.notify(); }

export async function dcFileChange(file: File | null | undefined) {
  if (!file) return;
  const draft = dcDraft;
  draft.uploading = true;
  dcStore.notify();
  draft.pieceJointe = await uploadAttachment(file, "decaissements");
  draft.pieceJointeNom = file.name;
  draft.uploading = false;
  dcStore.notify();
}
/** Removes a wrongly attached file — the justificatif is optional. */
export function dcRetirerFichier() {
  dcDraft.pieceJointe = "";
  dcDraft.pieceJointeNom = "";
  dcStore.notify();
}
/** Inputs are controlled and write straight into `dcDraft`; kept for parity with the original API. */
export function dcCaptureFields() { return dcDraft; }
export function dcInput(key: string, val: any) { dcDraft[key] = val; dcStore.notify(); }
export function dcSetField(key: string, val: any) { dcDraft[key] = val; if (dcDraft.errors[key]) delete dcDraft.errors[key]; dcStore.notify(); }
export function dcAjouterLigne() { dcDraft.lignes.push({ designation: "", quantite: "" }); if (dcDraft.errors.lignes) delete dcDraft.errors.lignes; dcStore.notify(); }
export function dcSupprimerLigne(i: number) { if (dcDraft.lignes.length > 1) dcDraft.lignes.splice(i, 1); dcStore.notify(); }

export async function dcAjouterCategorie() {
  const label = (dcDraft.nouvelleCategorie || "").trim();
  if (!label) { toast("Indique un nom de catégorie."); return; }
  const dejaExistante = Object.values(CATEGORIES_DECAISSEMENT).some((v) => v.toLowerCase() === label.toLowerCase())
    || (DATA.categoriesDecaissementPerso || []).some((c: any) => (c.label || "").toLowerCase() === label.toLowerCase());
  if (dejaExistante) { toast("Cette catégorie existe déjà."); return; }
  dcDraft.ajoutCategorieEnCours = true; dcStore.notify();
  // date_creation is a real "date" column: use the ISO date, not the French long date.
  const newCat: any = { id: uid("catdc"), cle: label, label, creePar: currentPerson(), dateCreation: todayISOGuinee() };
  DATA.categoriesDecaissementPerso = DATA.categoriesDecaissementPerso || [];
  DATA.categoriesDecaissementPerso.push(newCat);
  dcDraft.categorie = label;
  dcDraft.nouvelleCategorie = "";
  dcDraft.showAjoutCategorie = false;
  dcDraft.ajoutCategorieEnCours = false;
  if (dcDraft.errors.categorie) delete dcDraft.errors.categorie;
  dcStore.notify(); commit();
  const inserted = await dbInsert("categories_decaissement_personnalisees", { cle: newCat.cle, label: newCat.label, cree_par: newCat.creePar, date_creation: newCat.dateCreation });
  if (inserted) { newCat.id = inserted.id; commit(); }
  else {
    // The typed label stays applied to the current décaissement so the input isn't lost.
    DATA.categoriesDecaissementPerso = (DATA.categoriesDecaissementPerso || []).filter((x: any) => x !== newCat);
    toast(`La catégorie "${label}" n'a pas pu être enregistrée pour être réutilisée plus tard — elle reste appliquée à ce décaissement.`);
    commit();
  }
}

export async function dcSubmit() {
  const objet = dcDraft.objet.trim();
  const demandeur = dcDraft.demandeur.trim();
  const lignes = dcDraft.lignes.map((l: any) => ({ designation: (l.designation || "").trim(), quantite: (l.quantite || "").trim() })).filter((l: any) => l.designation || l.quantite);
  const montant = (dcDraft.montant || "").replace(/\D/g, "");
  const dateBesoin = dcDraft.dateBesoin;
  const filiale = currentFiliale();

  const errors: any = {};
  if (!objet) errors.objet = true;
  if (!demandeur) errors.demandeur = true;
  if (!lignes.length || lignes.some((l: any) => !l.designation || !l.quantite)) errors.lignes = true;
  if (!dateBesoin) errors.dateBesoin = true;

  if (Object.keys(errors).length) { dcDraft.errors = errors; dcStore.notify(); return; }

  dcDraft.submitting = true; dcStore.notify();
  const pieceJointe = dcDraft.pieceJointe || null;
  const service = currentRole().label;
  const creePar = currentPerson();
  const dateCreation = DATA.today;
  const montantVal = montant ? parseInt(montant, 10) : null;
  const categorie = dcDraft.categorie;

  // The ref is confirmed in the database (with automatic retry on collision) before showing success.
  const projetRef = dcDraft.projetRef || null;
  const { ref, data } = await insertAvecRefUnique("decaissements", "DC-2026-", DATA.decaissements, (ref) => ({
    ref, objet, demandeur, lignes, date_besoin: dateBesoin, filiale, service,
    categorie, montant: montantVal, statut: "attente_comptable", jours: 0, cree_par: creePar, date_creation: dateCreation,
    piece_jointe: pieceJointe, montant_renseigne_par: null, montant_renseigne_le: null, projet_ref: projetRef,
  }));
  dcDraft.submitting = false;
  if (!ref) { dcStore.notify(); return; }

  const newDc = {
    id: data ? data.id : uid("dc"), ref, objet, demandeur, lignes, dateBesoin, filiale, service,
    categorie, montant: montantVal, statut: "attente_comptable", jours: 0, motif: null,
    creePar, dateCreation,
    comptableConfirmePar: null, comptableConfirmeLe: null, controleVerifiePar: null, controleVerifieLe: null,
    montantRenseignePar: null, montantRenseigneLe: null,
    dgValidePar: null, dgValideLe: null, decaisseLe: null, decaissePar: null, pieceJointe, projetRef,
  };
  DATA.decaissements = DATA.decaissements || [];
  DATA.decaissements.push(newDc);

  resetDcDraft();
  dcDraft.success = ref;
  toast(`${ref} transmis à la Comptabilité pour confirmation.`);
  dcStore.notify();
  commit();
}

function findDc(id: string): any {
  return (DATA.decaissements || []).find((x: any) => x.id === id);
}

/* ---------------------------------------------------------------------- */
/* Montant à renseigner par la Comptabilité                                 */
/* ---------------------------------------------------------------------- */
function RenseignerMontantDecaissementModal({ id }: { id: string }) {
  const [montant, setMontant] = useState("");
  const d = findDc(id);
  if (!d) return null;
  return (
    <Modal title={`Renseigner le montant — ${d.ref}`} sub={`${d.objet} · ${d.demandeur}`} width={520}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" onClick={() => comptableRenseignerMontantDecaissement(id, montant)}>Enregistrer</button>
      </>}>
      <label className="field-label" style={{ marginTop: 10, display: "block" }}>Montant (GNF) <span style={{ color: "var(--red)" }}>*</span></label>
      <MoneyInput className="field-input" placeholder="0" style={{ marginBottom: 4 }} value={montant} onValueChange={setMontant} autoFocus />
      <div className="rowsub">Le demandeur n'a pas indiqué de montant — à compléter par la Comptabilité avant confirmation.</div>
    </Modal>
  );
}
export function openRenseignerMontantDecaissementModal(id: string) {
  if (!findDc(id)) return;
  openModal(<RenseignerMontantDecaissementModal id={id} />);
}
export function comptableRenseignerMontantDecaissement(id: string, montantSaisi: string) {
  const d = findDc(id);
  if (!d) return;
  const raw = (montantSaisi || "").replace(/\D/g, "");
  if (!raw) { toast("Indique un montant valide."); return; }
  const prev = { montant: d.montant, montantRenseignePar: d.montantRenseignePar, montantRenseigneLe: d.montantRenseigneLe };
  d.montant = parseInt(raw, 10);
  d.montantRenseignePar = currentPerson(); d.montantRenseigneLe = todayISOGuinee();
  closeModal();
  toast(`Montant de ${d.ref} enregistré : ${fmtGNF(d.montant)}.`);
  commit();
  dbUpdate("decaissements", d.ref, { montant: d.montant, montant_renseigne_par: d.montantRenseignePar, montant_renseigne_le: d.montantRenseigneLe }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — le montant de ${d.ref} n'a pas pu être enregistré, réessaie.`); commit(); }
  });
}

/* ---------------------------------------------------------------------- */
/* Transitions de statut                                                    */
/* ---------------------------------------------------------------------- */
export function comptableConfirmerDecaissement(id: string) {
  const d = findDc(id);
  if (!d) return;
  if (!d.montant) { toast("Renseigne d'abord le montant avant de confirmer."); return; }
  const prev = { statut: d.statut, jours: d.jours, motif: d.motif, comptableConfirmePar: d.comptableConfirmePar, comptableConfirmeLe: d.comptableConfirmeLe };
  d.statut = "attente_controle"; d.jours = 0; d.motif = null;
  d.comptableConfirmePar = currentPerson(); d.comptableConfirmeLe = todayISOGuinee();
  toast(`${d.ref} confirmé — transmis au Contrôle Interne pour vérification.`);
  commit();
  dbUpdate("decaissements", d.ref, { statut: d.statut, jours: d.jours, motif: null, comptable_confirme_par: d.comptableConfirmePar, comptable_confirme_le: d.comptableConfirmeLe }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — la confirmation de ${d.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export function controleVerifierDecaissement(id: string) {
  const d = findDc(id);
  if (!d) return;
  if (controleNePeutPasDecider(d.ref, d.demandeur, d.creePar)) return;
  if (!d.lignes || !d.lignes.length) { toast(`${d.ref} n'a aucune ligne détaillée. Refusez le dossier.`); return; }
  if (!d.pieceJointe) { toast(`${d.ref} n'a pas de justificatif. Refusez le dossier.`); return; }
  const prev = { statut: d.statut, jours: d.jours, controleVerifiePar: d.controleVerifiePar, controleVerifieLe: d.controleVerifieLe };
  d.statut = "attente_dg"; d.jours = 0;
  d.controleVerifiePar = currentPerson(); d.controleVerifieLe = todayISOGuinee();
  logValidation({ dossier: d.ref, action: "Décaissement conforme — transmis au DG", montant: d.montant || 0 });
  toast(`${d.ref} vérifié par le Contrôle Interne — transmis au DG/DGA pour validation.`);
  prevenirDG(`Décaissement ${d.ref} — ${d.objet || ""} (${d.montant || 0} GNF) attend votre validation.`);
  commit();
  dbUpdate("decaissements", d.ref, { statut: d.statut, jours: d.jours, controle_verifie_par: d.controleVerifiePar, controle_verifie_le: d.controleVerifieLe }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — la vérification de ${d.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export async function controleRejeterDecaissement(id: string) {
  const d = findDc(id);
  if (!d) return;
  const motif = await promptDialog({ title: `Refuser — ${d.ref}`, label: "Motif du refus (visible par la Comptabilité) :", multiline: true, confirmLabel: "Refuser", danger: true });
  if (motif === null) return;
  if (!String(motif).trim()) { toast("Le refus exige un motif visible par la Comptabilité."); return; }
  if (controleNePeutPasDecider(d.ref, d.demandeur, d.creePar)) return;
  const prev = { statut: d.statut, jours: d.jours, motif: d.motif };
  d.statut = "attente_comptable"; d.jours = 0; d.motif = String(motif).trim();
  logValidation({ dossier: d.ref, action: "Décaissement non conforme", montant: d.montant || 0, motif: d.motif });
  toast(`${d.ref} refusé par le Contrôle Interne — retour à la Comptabilité.`);
  commit();
  dbUpdate("decaissements", d.ref, { statut: d.statut, jours: d.jours, motif: d.motif }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — le refus de ${d.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

export function dgValiderDecaissement(id: string) {
  const d = findDc(id);
  if (!d) return;
  if (d.statut !== "attente_dg" || !d.controleVerifiePar) { toast(`${d.ref} : le décaissement doit d'abord être vérifié par le Contrôle interne.`); return; }
  const prev = { statut: d.statut, jours: d.jours, dgValidePar: d.dgValidePar, dgValideLe: d.dgValideLe };
  d.statut = "attente_decaissement"; d.jours = 0;
  d.dgValidePar = currentPerson(); d.dgValideLe = todayISOGuinee();
  toast(`${d.ref} validé par le DG/DGA — retour à la Comptabilité pour décaissement.`);
  commit();
  dbUpdate("decaissements", d.ref, { statut: d.statut, jours: d.jours, dg_valide_par: d.dgValidePar, dg_valide_le: d.dgValideLe }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — la validation de ${d.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export async function dgRejeterDecaissement(id: string) {
  const d = findDc(id);
  if (!d) return;
  const motif = await promptDialog({ title: `Refuser — ${d.ref}`, label: "Motif du refus (visible par la Comptabilité) :", multiline: true, confirmLabel: "Refuser", danger: true });
  if (motif === null) return;
  const prev = { statut: d.statut, jours: d.jours, motif: d.motif };
  d.statut = "attente_comptable"; d.jours = 0; d.motif = motif || "Refusé par le DG/DGA";
  toast(`${d.ref} refusé — retour à la Comptabilité.`);
  commit();
  dbUpdate("decaissements", d.ref, { statut: d.statut, jours: d.jours, motif: d.motif }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — le refus de ${d.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

/* ---------------------------------------------------------------------- */
/* Exécution du décaissement (preuve obligatoire)                           */
/* ---------------------------------------------------------------------- */
type MoyenPaiementDecaissement = "especes" | "cheque" | "virement";
const LIBELLES_MOYEN_PAIEMENT: Record<MoyenPaiementDecaissement, string> = {
  especes: "Espèces",
  cheque: "Chèque",
  virement: "Virement",
};
function libelleMoyenPaiementDecaissement(value: string | null | undefined, parBanque: boolean): string {
  if (value === "especes" || value === "cheque" || value === "virement") return LIBELLES_MOYEN_PAIEMENT[value];
  return parBanque ? "Paiement bancaire" : "Espèces";
}

function DecaisserModal({ id }: { id: string }) {
  const [moyenPaiement, setMoyenPaiement] = useState<MoyenPaiementDecaissement>("especes");
  const [referencePaiement, setReferencePaiement] = useState("");
  const [fichier, setFichier] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const d = findDc(id);
  if (!d) return null;
  return (
    <Modal title={`Exécuter le décaissement — ${d.ref}`} sub={`${d.objet} · ${fmtGNF(d.montant)}`} width={540}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={!fichier || (moyenPaiement !== "especes" && !referencePaiement.trim()) || uploading || submitting}
          onClick={() => {
            setSubmitting(true);
            void comptableDecaisser(id, fichier, moyenPaiement, moyenPaiement === "especes" ? null : referencePaiement.trim()).finally(() => setSubmitting(false));
          }}>
          {submitting ? "Enregistrement..." : "Confirmer le décaissement"}
        </button>
      </>}>
      <label className="field-label" style={{ marginTop: 10, display: "block" }}>Preuve du décaissement (reçu, virement, bordereau...) <span style={{ color: "var(--red)" }}>*</span></label>
      <label className="file-drop" style={{ marginBottom: 10 }}>
        <input type="file" accept={ACCEPT_DOCUMENTS} style={{ display: "none" }} disabled={uploading} onChange={async (e) => {
          const input = e.target;
          const f = input.files && input.files[0];
          if (!f) return;
          setUploading(true);
          try { setFichier(await decaisserFileChange(f)); }
          finally { setUploading(false); input.value = ""; }
        }} />
        <Paperclip size={16} />
        <span>{uploading ? "Téléversement en cours..." : (fichier ? parsePJ(fichier)?.name : "Cliquer pour joindre un justificatif")}</span>
      </label>
      <div className="field-label">Moyen de paiement</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <input type="radio" name={`moyen-paiement-${id}`} checked={moyenPaiement === "especes"} onChange={() => setMoyenPaiement("especes")} />
          Espèces — sortie de caisse
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <input type="radio" name={`moyen-paiement-${id}`} checked={moyenPaiement === "cheque"} onChange={() => setMoyenPaiement("cheque")} />
          Chèque — sortie des banques
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <input type="radio" name={`moyen-paiement-${id}`} checked={moyenPaiement === "virement"} onChange={() => setMoyenPaiement("virement")} />
          Virement — sortie des banques
        </label>
      </div>
      {moyenPaiement !== "especes" ? (
        <div style={{ marginTop: 14 }}>
          <label className="field-label" htmlFor={`reference-paiement-${id}`}>
            Référence du {moyenPaiement === "cheque" ? "chèque" : "virement"} fournie par la banque <span style={{ color: "var(--red)" }}>*</span>
          </label>
          <input
            id={`reference-paiement-${id}`}
            className="field-input"
            value={referencePaiement}
            onChange={(event) => setReferencePaiement(event.target.value)}
            placeholder={moyenPaiement === "cheque" ? "Numéro / référence du chèque" : "Référence de l'opération bancaire"}
            required
          />
        </div>
      ) : null}
    </Modal>
  );
}
export function openDecaisserModal(id: string) {
  if (!findDc(id)) return;
  openModal(<DecaisserModal id={id} />);
}
export async function decaisserFileChange(file: File | null | undefined): Promise<string | null> {
  if (!file) return null;
  return uploadAttachment(file, "decaissements");
}
const decaissementsEnCours = new Set<string>();

export async function comptableDecaisser(
  id: string,
  pieceJointe: string | null,
  moyenPaiement: MoyenPaiementDecaissement = "especes",
  referencePaiement: string | null = null,
): Promise<void> {
  const d = findDc(id);
  if (!d) return;
  if (d.statut !== "attente_decaissement" || !d.controleVerifiePar || !d.dgValidePar) {
    toast(`${d.ref} : décaissement impossible — il doit être vérifié par le Contrôle interne puis validé par le DG / DGA.`);
    return;
  }
  if (decaissementsEnCours.has(id)) return;
  decaissementsEnCours.add(id);
  try {
    const parBanque = moyenPaiement !== "especes";
    if (parBanque && !referencePaiement?.trim()) {
      toast("Saisissez la référence bancaire du chèque ou du virement.");
      return;
    }
    if (!(await sortieCaisseDecaissement(d.ref, Number(d.montant) || 0, parBanque))) return;
    const decaisseLe = todayISOGuinee();
    const decaissePar = currentPerson();
    const fichier = pieceJointe || d.pieceJointe || null;
    const ok = await dbUpdate("decaissements", d.ref, {
      statut: "decaisse", jours: 0, decaisse_le: decaisseLe, decaisse_par: decaissePar, piece_jointe: fichier,
      paye_par_banque: parBanque, moyen_paiement: moyenPaiement,
      reference_paiement: parBanque ? referencePaiement?.trim() : null,
    });
    if (!ok) {
      toast(`La sortie financière de ${d.ref} est enregistrée, mais son statut n'a pas changé. Réessayez sans recréer la sortie.`);
      return;
    }
    d.statut = "decaisse";
    d.jours = 0;
    d.decaisseLe = decaisseLe;
    d.decaissePar = decaissePar;
    d.pieceJointe = fichier;
    d.payeParBanque = parBanque;
    d.moyenPaiement = moyenPaiement;
    d.referencePaiement = parBanque ? referencePaiement?.trim() : null;
    closeModal();
    toast(`${d.ref} décaissé (${libelleMoyenPaiementDecaissement(moyenPaiement, parBanque)}).`);
    commit();
  } catch (error) {
    console.error("[confirmation du décaissement]", error);
    toast(`Le statut de ${d.ref} n'a pas été confirmé. Vérifiez-le avant de réessayer.`);
  } finally {
    decaissementsEnCours.delete(id);
  }
}

/* ---------------------------------------------------------------------- */
/* Historique & impression                                                  */
/* ---------------------------------------------------------------------- */
function DecaissementHistoriqueModal({ id }: { id: string }) {
  useData();
  const d = findDc(id);
  if (!d) return null;
  const etapes = [
    { label: "Soumission", par: d.creePar, le: d.dateCreation },
    { label: "Confirmation — Comptabilité", par: d.comptableConfirmePar, le: d.comptableConfirmeLe },
    { label: "Vérification — Contrôle Interne", par: d.controleVerifiePar, le: d.controleVerifieLe },
    { label: "Validation — DG/DGA", par: d.dgValidePar, le: d.dgValideLe },
    { label: "Décaissement exécuté", par: d.decaissePar, le: d.decaisseLe },
  ];
  return (
    <Modal title={`Historique — ${d.ref}`} sub={`${d.objet} · ${fmtGNF(d.montant)} · ${d.filiale}`} width={560}
      footer={<>
        <button className="btn ghost" onClick={() => imprimerDecaissement(d.id)}><Printer size={14} /> Imprimer</button>
        <button className="btn ghost" onClick={closeModal}>Fermer</button>
      </>}>
      <div style={{ marginTop: 12 }}>
        {d.statut === "decaisse" ? (
          <div className="rowsub" style={{ marginBottom: 8 }}>
            Moyen de paiement : {libelleMoyenPaiementDecaissement(d.moyenPaiement, d.payeParBanque)}
            {d.payeParBanque ? " — sortie des banques" : " — sortie de caisse"}
          </div>
        ) : null}
        {d.statut === "decaisse" && d.payeParBanque && d.referencePaiement ? (
          <div className="rowsub" style={{ marginBottom: 8 }}>Référence bancaire : {d.referencePaiement}</div>
        ) : null}
        {etapes.map((e) => (
          <div key={e.label} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 0", borderBottom: "1px solid var(--gray-100)" }}>
            <div className="rowtitle">{e.label}</div>
            <div className="rowsub" style={{ textAlign: "right" }}>
              {e.par ? <>{e.par}<br />{e.le || ""}</> : <span style={{ color: "var(--text-3)" }}>— pas encore —</span>}
            </div>
          </div>
        ))}
      </div>
      {d.pieceJointe ? <div className="rowsub" style={{ marginTop: 10 }}>Justificatif : <PJ value={d.pieceJointe} /></div> : null}
      {d.motif ? <div className="rowsub" style={{ marginTop: 10, color: "var(--red-dark)" }}><AlertTriangle size={13} /> Motif de refus le plus récent : {d.motif}</div> : null}
    </Modal>
  );
}
export function decaissementHistoriqueModal(id: string) {
  if (!findDc(id)) return;
  openModal(<DecaissementHistoriqueModal id={id} />);
}

export function imprimerDecaissement(id: string) {
  const d = findDc(id);
  if (!d) return;
  const e = escapeHtml;
  const check = (v: any) => (v ? "☑" : "☐");
  const etape = (num: number, titre: string, role: string, par: any, le: any, valide: boolean) => `
    <td style="border:1px solid #333;padding:8px;width:33.33%;vertical-align:top;">
      <div style="font-weight:700;font-size:11px;color:#16223e;">${num}. ${titre}</div>
      <div style="font-size:10px;color:#555;margin-bottom:8px;">${role}</div>
      <div style="font-size:10.5px;margin-bottom:3px;">Nom : ${par ? e(par) : "________________"}</div>
      <div style="font-size:10.5px;margin-bottom:8px;">Date : ${le ? e(le) : "________________"}</div>
      <div style="font-size:10.5px;margin-bottom:16px;">${check(valide)} Validé &nbsp;&nbsp; ${check(d.motif && !valide)} Rejeté</div>
      <div style="border-top:1px dashed #999;padding-top:4px;font-size:9.5px;color:#777;text-align:center;">Signature / cachet</div>
    </td>`;
  const corps = `
    <div style="text-align:center;background:#16223e;color:#fff;font-weight:700;font-size:13px;padding:8px;margin-bottom:14px;letter-spacing:.03em;">
      FICHE DE DÉCAISSEMENT &nbsp;&nbsp; N° ${e(d.ref)}
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:14px;">
      <tr>
        <td style="border:1px solid #333;padding:6px 8px;width:30%;"><b>FILIALE :</b></td>
        <td style="border:1px solid #333;padding:6px 8px;width:35%;">${e(d.filiale || "")}</td>
        <td style="border:1px solid #333;padding:6px 8px;width:15%;"><b>DATE :</b></td>
        <td style="border:1px solid #333;padding:6px 8px;width:20%;">${e(d.dateCreation || "")}</td>
      </tr>
      <tr>
        <td style="border:1px solid #333;padding:6px 8px;"><b>DEMANDEUR :</b></td>
        <td style="border:1px solid #333;padding:6px 8px;">${e(d.demandeur || "")}</td>
        <td style="border:1px solid #333;padding:6px 8px;"><b>CATÉGORIE :</b></td>
        <td style="border:1px solid #333;padding:6px 8px;">${e(CATEGORIES_DECAISSEMENT[d.categorie] || d.categorie || "")}</td>
      </tr>
      <tr>
        <td style="border:1px solid #333;padding:6px 8px;"><b>OBJET :</b></td>
        <td style="border:1px solid #333;padding:6px 8px;" colspan="3">${e(d.objet || "")}</td>
      </tr>
    </table>
    <table style="width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:6px;">
      <tr style="background:#f2f2f2;">
        <td style="border:1px solid #333;padding:6px 8px;width:10%;text-align:center;"><b>N°</b></td>
        <td style="border:1px solid #333;padding:6px 8px;width:65%;"><b>Désignation</b></td>
        <td style="border:1px solid #333;padding:6px 8px;width:25%;text-align:center;"><b>Quantité</b></td>
      </tr>
      ${(d.lignes && d.lignes.length ? d.lignes : [{ designation: "", quantite: "" }]).map((l: any, i: number) => `
      <tr>
        <td style="border:1px solid #333;padding:6px 8px;text-align:center;">${l.designation ? String(i + 1).padStart(2, "0") : ""}</td>
        <td style="border:1px solid #333;padding:6px 8px;">${e(l.designation || "")}</td>
        <td style="border:1px solid #333;padding:6px 8px;text-align:center;">${e(l.quantite || "")}</td>
      </tr>`).join("")}
    </table>
    <table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:16px;background:#f7f2e4;">
      <tr>
        <td style="border:1px solid #333;padding:8px;width:35%;"><b>MONTANT (GNF) :</b></td>
        <td style="border:1px solid #333;padding:8px;font-weight:700;">${d.montant ? fmtGNF(d.montant) : "— non renseigné —"}</td>
      </tr>
      ${d.statut === "decaisse" ? `<tr><td style="border:1px solid #333;padding:8px;"><b>MOYEN DE PAIEMENT :</b></td><td style="border:1px solid #333;padding:8px;">${e(libelleMoyenPaiementDecaissement(d.moyenPaiement, d.payeParBanque))} — ${d.payeParBanque ? "sortie des banques" : "sortie de caisse"}</td></tr>` : ""}
      ${d.statut === "decaisse" && d.payeParBanque && d.referencePaiement ? `<tr><td style="border:1px solid #333;padding:8px;"><b>RÉFÉRENCE BANCAIRE :</b></td><td style="border:1px solid #333;padding:8px;">${e(d.referencePaiement)}</td></tr>` : ""}
      ${d.pieceJointe ? `<tr><td style="border:1px solid #333;padding:8px;"><b>JUSTIFICATIF :</b></td><td style="border:1px solid #333;padding:8px;">${pjLabelHtml(d.pieceJointe)}</td></tr>` : ""}
    </table>
    <div style="font-size:11px;font-weight:700;color:#16223e;margin-bottom:6px;letter-spacing:.03em;">CIRCUIT DE VALIDATION INTERNE</div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:14px;">
      <tr>
        ${etape(1, "Comptabilité", "Confirmé par", d.comptableConfirmePar, d.comptableConfirmeLe, !!d.comptableConfirmePar)}
        ${etape(2, "Contrôle Interne", "Vérifié par", d.controleVerifiePar, d.controleVerifieLe, !!d.controleVerifiePar)}
        ${etape(3, "Direction Générale", "Autorisé par", d.dgValidePar, d.dgValideLe, !!d.dgValidePar)}
      </tr>
    </table>
    <table style="width:100%;border-collapse:collapse;font-size:11px;">
      <tr>
        <td style="border:1px solid #333;padding:6px 8px;width:50%;"><b>Décaissé par :</b> ${d.decaissePar ? e(d.decaissePar) : "________________"}</td>
        <td style="border:1px solid #333;padding:6px 8px;width:50%;"><b>Le :</b> ${d.decaisseLe ? e(d.decaisseLe) : "________________"}</td>
      </tr>
    </table>
    ${d.motif ? `<div style="font-size:10.5px;color:#9c3b3b;margin-top:10px;">⚠ Motif de refus le plus récent : ${e(d.motif)}</div>` : ""}`;
  printHtml(`
    <html><head><meta charset="utf-8"><title>${e(d.ref)}</title><style>
      @page { size: A4; margin: 0; }
      body{font-family:Arial,Helvetica,sans-serif;margin:0;color:#1a2133;}
      .gapd-page{position:relative;width:210mm;min-height:297mm;overflow:hidden;}
      .gapd-content{position:relative;z-index:1;padding:16mm 14mm 0 14mm;}
    </style></head><body onload="window.print()">
      <div class="gapd-page">
        <div class="gapd-content">${corps}</div>
      </div>
    </body></html>`);
}

/* ---------------------------------------------------------------------- */
/* Demande de suppression (exécutée par la Direction après approbation)      */
/* ---------------------------------------------------------------------- */
function SupprimerDecaissementModal({ id }: { id: string }) {
  const [motif, setMotif] = useState("");
  const d = findDc(id);
  if (!d) return null;
  const confirmer = async () => {
    const m = motif.trim();
    if (!m) { toast("Le motif de la suppression est obligatoire."); return; }
    closeModal();
    await supprimerDecaissement(id, m);
  };
  return (
    <Modal title={`Demander la suppression — ${d.ref}`} width={540}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn danger" onClick={confirmer}>Transmettre à la Direction</button>
      </>}>
      <div className="rowsub" style={{ margin: "4px 0 12px" }}>
        {d.objet} · {fmtGNF(d.montant || 0)}. La demande sera transmise au DG/DGA pour approbation. Le décaissement ne sera supprimé qu'après cette approbation.
      </div>
      <label className="field-label">Motif de la suppression <span style={{ color: "var(--red)" }}>*</span></label>
      <textarea className="field-input" rows={2} placeholder="Ex : doublon, erreur de saisie, demande annulée..." value={motif} onChange={(e) => setMotif(e.target.value)} autoFocus />
    </Modal>
  );
}
export function openSupprimerDecaissementModal(id: string) {
  if (!findDc(id)) return;
  if (!canRequestDeletion("decaissements")) {
    toast("Seul l'administrateur ou le Directeur Comptable peut demander cette suppression.");
    return;
  }
  openModal(<SupprimerDecaissementModal id={id} />);
}

export async function supprimerDecaissement(id: string, motif: string) {
  const d = findDc(id);
  if (!d) return;
  const result = await submitDeletionRequest("decaissements", d.id, motif);
  if (!result.ok) {
    toast(`Échec de la demande de suppression — ${result.message}`);
    return;
  }
  toast(`Demande de suppression de ${d.ref} transmise à la Direction pour approbation.`);
}
