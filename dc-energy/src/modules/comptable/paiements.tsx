import { useState } from "react";
import { getAppConfig } from "@/store/appConfig";
import { DATA, commit, persistRestes, useData } from "@/store/data";
import { currentIsDirector, requireDirector } from "@/store/positionAccess";
import { currentPerson, currentProfile, currentRole } from "@/store/session";
import { recordWorkflowApproval, workflowServerActive } from "@/lib/workflowApproval";
import { dbUpdate, sb } from "@/lib/db";
import { toast, openModal, closeModal, Modal, confirmerSuppression } from "@/lib/ui";
import { uploadAttachment, PJ } from "@/lib/documents";
import { fmtGNF } from "@/lib/format";
import { CatTag, statutLabel } from "@/lib/statuts";
import { findLiasseForPaiement, openDemanderJustificatifAchatsModal } from "@/modules/achats";
import { estDecisionAutorisee, enregistrerConfirmation, marquerDecisionAutorisee } from "@/modules/dg/decision";
import { AckChecks, VisaLigne } from "@/modules/dg/decisionAck";
import { logValidation, controleNePeutPasDecider } from "@/modules/manuel/manuelViews";
import { prevenirDG } from "@/lib/notifierDG";

function apJustificationMin(): number {
  return Math.max(1, Number(getAppConfig().apJustificationEcartMin) || 12);
}

function poserVisaPaiement(p: any) {
  p.decisionConfirmeePar = currentPerson();
  p.decisionConfirmeeProfil = currentRole()?.label || "";
  p.decisionConfirmeeLe = DATA.today;
}

function poserAutorisationPaiement(p: any, partiel?: { pct: number; directive: string; part: number }) {
  p.decisionAutorisee = true;
  p.decisionAutoriseePar = currentPerson();
  p.decisionAutoriseeParId = currentProfile()?.id || null;
  p.decisionAutoriseeProfil = currentRole()?.label || "";
  p.decisionAutoriseeLe = DATA.today;
  p.autorisePar = currentPerson();
  p.autoriseLe = DATA.today;
  p.jours = 0;
  if (partiel) {
    p.decisionPartiel = true;
    p.decisionPct = partiel.pct;
    p.decisionDirective = partiel.directive;
    p.montantAutorise = partiel.part;
    p.directive = partiel.directive;
  }
}

function deposerReste(p: any) {
  const part = Number(p.montantAutorise);
  if (!(part > 0) || part >= Number(p.montant)) return;
  DATA.restesAPayer = DATA.restesAPayer || [];
  const ref = `${p.ref}-R1`;
  if (DATA.restesAPayer.some((r: any) => r.ref === ref)) return;
  DATA.restesAPayer.push({ ref, origine: p.ref, montant: p.montant - part, directive: p.directive, statut: "reste_a_payer", fournisseur: p.fournisseur });
  persistRestes();
}

export async function dgAutoriserPartiel(paiementId: string, pct: number, directive: string) {
  const p = DATA.paiements.find((x: any) => x.id === paiementId);
  if (!p) return;
  if (p.statut !== "attente_dg") { toast(`${p.ref} : l'autorisation n'a pas été vérifiée par le Contrôle interne — circuit Comptable → Contrôle → DG.`); return; }
  if (!(pct > 0 && pct < 100)) { toast("Le paiement partiel est un pourcentage entre 1 et 99."); return; }
  if (!directive.includes(String(pct))) { toast("La directive doit reprendre le même pourcentage que celui saisi."); return; }
  const part = Math.round(p.montant * pct / 100);
  if (workflowServerActive()) {
    const res = await recordWorkflowApproval({
      table: "autorisations_paiement", recordId: p.id, recordRef: p.ref,
      stage: "payment_authorization", decision: "approved", comment: directive,
    });
    if (!res.ok) { toast(res.message); return; }
    const partiel = await sb.rpc("enregistrer_autorisation_partielle", { p_id: p.id, p_pct: pct, p_directive: directive });
    if (partiel.error) { toast(`Paiement partiel non enregistré — ${partiel.error.message}`); return; }
    poserAutorisationPaiement(p, { pct, directive, part });
    p.statut = "attente_dg";
    logValidation({ dossier: p.ref, action: `Autorisation ${pct} %`, montant: part, motif: directive });
    toast(`${p.ref} autorisée à ${pct} %. Un autre responsable DG ou DGA doit confirmer.`);
    commit();
    return;
  }
  const prev = {
    statut: p.statut, jours: p.jours, montantAutorise: p.montantAutorise, directive: p.directive,
    autorisePar: p.autorisePar, autoriseLe: p.autoriseLe, decisionAutorisee: p.decisionAutorisee,
  };
  marquerDecisionAutorisee(p, "autorisations_paiement", { decisionPartiel: true, decisionPct: pct, decisionDirective: directive });
  enregistrerConfirmation(p, "autorisations_paiement");
  DATA.restesAPayer = DATA.restesAPayer || [];
  p.montantAutorise = part;
  p.statut = "autorisee";
  p.jours = 0;
  p.directive = directive;
  p.autorisePar = currentPerson();
  p.autoriseLe = DATA.today;
  const reste = p.montant - part;
  DATA.restesAPayer.push({ ref: `${p.ref}-R1`, origine: p.ref, montant: reste, directive, statut: "reste_a_payer", fournisseur: p.fournisseur });
  void persistRestes();
  logValidation({ dossier: p.ref, action: `Autorisation ${pct} %`, montant: part, motif: directive });
  commit();
  dbUpdate("autorisations_paiement", p.ref, { statut: p.statut, jours: 0, montant_autorise: part, directive }).then((ok) => {
    if (!ok) {
      Object.assign(p, prev);
      DATA.restesAPayer = (DATA.restesAPayer || []).filter((r: any) => r.ref !== `${p.ref}-R1`);
      toast(`Échec — l'autorisation partielle de ${p.ref} n'a pas été enregistrée, réessaie.`);
      commit();
    }
  });
  toast(`${p.ref} autorisée à ${pct} %. Reste en ${p.ref}-R1.`);
}
import { supprimerDeCollection, PickFile, PiecesList } from "./helpers";

/* ---------------------------------------------------------------------- */
/* Autorisations de paiement — actions                                     */
/* ---------------------------------------------------------------------- */
export function supprimerAutorisationPaiement(id: any) {
  const p = DATA.paiements.find((x: any) => x.id === id);
  if (!p) return;
  confirmerSuppression(`Supprimer l'autorisation « ${p.ref} — ${p.fournisseur} » ?`, "", () => {
    supprimerDeCollection("paiements", id, { label: `Autorisation ${p.ref}`, dbTable: "autorisations_paiement", dbRefField: "ref", dbRefCol: "ref" });
  });
}

export function comptableValider(id: any) {
  const p = DATA.paiements.find((x: any) => x.id === id);
  const prev = { statut: p.statut, jours: p.jours };
  p.statut = "attente_controle_interne"; p.jours = 0;
  toast(`${p.ref} validée par la Comptabilité — transmise au Contrôle Interne.`);
  commit();
  dbUpdate("autorisations_paiement", p.ref, { statut: p.statut, jours: p.jours }).then((ok) => {
    if (!ok) { Object.assign(p, prev); toast(`Échec — la validation de ${p.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

/** Comptable action on an AP: first validation, return from a Contrôle Interne rejection, or final payment. */
export function comptableActionBtn(p: any) {
  if (p.statut === "attente_comptable") {
    if (p.motif) {
      const aUneDemandeAchatOrigine = !!(p.dossierRef && DATA.demandes.find((d: any) => d.ref === p.dossierRef));
      return (
        <>
          <button className="btn gold" onClick={() => openComptableCorrectionModal(p.id)}>Corriger &amp; renvoyer au contrôle</button>
          {aUneDemandeAchatOrigine ? <> <button className="btn ghost" onClick={() => openDemanderJustificatifAchatsModal(p.id, "paiement")}>Demander la facture aux Achats</button></> : null}
        </>
      );
    }
    return <button className="btn gold" onClick={() => comptableValider(p.id)}>Valider</button>;
  }
  if (p.statut === "autorisee") return <button className="btn gold" onClick={() => openConfirmerPaiementModal(p.id)}>Payer</button>;
  return null;
}

export function comptableRenvoyerControle(id: any, nouvellesPieces: any[], commentaire: string) {
  const p = DATA.paiements.find((x: any) => x.id === id);
  const prev = { piecesJointes: p.piecesJointes, commentaireComptable: p.commentaireComptable, statut: p.statut, jours: p.jours };
  p.piecesJointes = [...(p.piecesJointes || []), ...(nouvellesPieces || [])];
  p.commentaireComptable = commentaire || null;
  p.statut = "attente_controle_interne"; p.jours = 0;
  closeModal();
  const n = nouvellesPieces ? nouvellesPieces.length : 0;
  toast(`${p.ref} renvoyée au Contrôle Interne${n > 0 ? ` avec ${n} pièce${n > 1 ? "s" : ""} complémentaire${n > 1 ? "s" : ""}` : ""}.`);
  commit();
  dbUpdate("autorisations_paiement", p.ref, { statut: p.statut, jours: p.jours, pieces_jointes: p.piecesJointes, commentaire_comptable: p.commentaireComptable }).then((ok) => {
    if (!ok) { Object.assign(p, prev); toast(`Échec — le renvoi de ${p.ref} au Contrôle Interne n'a pas été enregistré, réessaie.`); commit(); }
  });
}

export function comptablePayer(id: any, preuvePaiement: string) {
  const p = DATA.paiements.find((x: any) => x.id === id);
  if (!preuvePaiement) { toast("Merci de joindre la preuve de paiement avant de confirmer."); return; }
  if (p.statut !== "autorisee") { toast(`${p.ref} : paiement impossible — il doit être autorisé par le DG / DGA après vérification du Contrôle interne.`); return; }
  const plafond = Number(getAppConfig().comptaPlafondPaiementEmploye) || 0;
  const montant = Number(p.montantAutorise || p.montant) || 0;
  if (plafond > 0 && montant > plafond && !currentIsDirector()) {
    if (!requireDirector(`confirmer un paiement au-dessus de ${fmtGNF(plafond)}`)) return;
  }
  const prev = { statut: p.statut, datePaiement: p.datePaiement, preuvePaiement: p.preuvePaiement };
  p.statut = "payee";
  p.datePaiement = DATA.today;
  p.preuvePaiement = preuvePaiement;
  closeModal();
  toast(`${p.ref} payée et clôturée.`);
  commit();
  dbUpdate("autorisations_paiement", p.ref, { statut: p.statut, date_paiement: p.datePaiement, preuve_paiement: p.preuvePaiement }).then((ok) => {
    if (!ok) { Object.assign(p, prev); toast(`Échec — le paiement de ${p.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

export function controleVerifier(id: any, conforme: boolean, commentaire: string) {
  const p = DATA.paiements.find((x: any) => x.id === id);
  if (!p) return;
  const demande = (DATA.demandes || []).find((d: any) => d.ref === p.dossierRef);
  if (controleNePeutPasDecider(p.ref, p.emisPar, demande?.creePar, demande?.demandeur)) return;
  const motif = String(commentaire || "").trim();
  const bulletin = p.categorie === "salaire" ? (DATA.bulletinsPaie || []).find((b: any) => b.ref === p.dossierRef) : null;
  const hasPieces = (p.piecesJointes && p.piecesJointes.length > 0) || !!findLiasseForPaiement(p)?.pieceJointe || !!bulletin;
  if (!conforme && !motif) { toast("Un refus exige un motif précis et la pièce attendue."); return; }
  if (conforme && p.categorie === "salaire") {
    const emp = bulletin ? (DATA.employes || []).find((e: any) => e.ref === bulletin.employeRef) : null;
    if (!emp || emp.statutValidationDG !== "valide") { toast(`${p.ref} : salaire d'un employé dont le dossier n'est pas validé. Refusez le dossier.`); return; }
    if (Number(bulletin.salaireNet) !== Number(p.montant)) { toast(`${p.ref} : le montant ne correspond pas au salaire net du bulletin. Refusez le dossier.`); return; }
  }
  if (conforme && !hasPieces) { toast("Aucune pièce jointe. Refusez le dossier : pièce justificative manquante."); return; }
  if (conforme && p.ecart && motif.length < apJustificationMin()) { toast("Un écart facture / bon de commande ne peut être jugé conforme sans une justification écrite."); return; }
  const prev = { motif: p.motif, statut: p.statut, jours: p.jours };
  p.motif = motif || null;
  if (conforme) {
    p.statut = "attente_dg";
    toast(`${p.ref} jugée conforme — transmise au Directeur Général.`);
    prevenirDG(`Autorisation de paiement ${p.ref} — ${p.fournisseur || ""} (${p.montant || 0} GNF) attend votre autorisation.`);
  }
  else { p.statut = "attente_comptable"; toast(`${p.ref} retournée au Comptable — motif de non-conformité enregistré.`); }
  p.jours = 0;
  logValidation({ dossier: p.ref, action: conforme ? "Conforme — transmis au DG" : "Non conforme", montant: p.montant, motif: motif || undefined });
  closeModal();
  commit();
  dbUpdate("autorisations_paiement", p.ref, { statut: p.statut, jours: p.jours, motif: p.motif }).then((ok) => {
    if (!ok) { Object.assign(p, prev); toast(`Échec — la vérification de ${p.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export async function dgAutoriserPaiement(id: any) {
  const p = DATA.paiements.find((x: any) => x.id === id);
  if (!p) return;
  if (p.statut !== "attente_dg") { toast(`${p.ref} : l'autorisation n'a pas été vérifiée par le Contrôle interne — circuit Comptable → Contrôle → DG.`); return; }
  if (workflowServerActive()) {
    const res = await recordWorkflowApproval({
      table: "autorisations_paiement", recordId: p.id, recordRef: p.ref,
      stage: "payment_authorization", decision: "approved",
      comment: "Paiement autorisé",
    });
    if (!res.ok) { toast(res.message); return; }
    poserAutorisationPaiement(p);
    p.statut = "attente_dg";
    logValidation({ dossier: p.ref, action: "Autorisation de paiement", montant: p.montant });
    toast(`${p.ref} autorisée. Un autre responsable DG ou DGA doit confirmer avant le paiement.`);
    commit();
    return;
  }
  const prev = { statut: p.statut, jours: p.jours, decisionAutorisee: p.decisionAutorisee };
  if (!estDecisionAutorisee(p)) marquerDecisionAutorisee(p, "autorisations_paiement");
  enregistrerConfirmation(p, "autorisations_paiement");
  p.statut = "autorisee"; p.jours = 0;
  p.autorisePar = currentPerson(); p.autoriseLe = DATA.today;
  logValidation({ dossier: p.ref, action: "Autorisation de paiement", montant: p.montant });
  toast(`${p.ref} autorisée par la DG — prête à payer.`);
  commit();
  dbUpdate("autorisations_paiement", p.ref, { statut: p.statut, jours: p.jours }).then((ok) => {
    if (!ok) { Object.assign(p, prev); toast(`Échec — l'autorisation de ${p.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

/** Second DG/DGA. The database refuses this when it is the same person who authorized. */
export async function dgConfirmerPaiement(id: any) {
  const p = DATA.paiements.find((x: any) => x.id === id);
  if (!p) return;
  if (p.statut !== "attente_dg" || !p.decisionAutorisee) { toast(`${p.ref} : confirmation impossible — le Contrôle interne puis une première autorisation DG/DGA sont requis.`); return; }
  const res = await recordWorkflowApproval({
    table: "autorisations_paiement", recordId: p.id, recordRef: p.ref,
    stage: "payment_confirmation", decision: "approved",
    comment: p.directive || "Double validation effectuée",
  });
  if (!res.ok) { toast(res.message); return; }
  poserVisaPaiement(p);
  p.statut = "autorisee";
  p.jours = 0;
  deposerReste(p);
  logValidation({ dossier: p.ref, action: "Confirmation de paiement", montant: p.montantAutorise || p.montant, motif: p.directive });
  toast(`${p.ref} confirmée par un second responsable — prête à payer.`);
  commit();
}

export async function dgRejeterPaiement(id: any) {
  const p = DATA.paiements.find((x: any) => x.id === id);
  if (!p) return;
  if (workflowServerActive()) {
    const res = await recordWorkflowApproval({
      table: "autorisations_paiement", recordId: p.id, recordRef: p.ref,
      stage: p.decisionAutorisee ? "payment_confirmation" : "payment_authorization",
      decision: "rejected",
      comment: "Refusée par la Direction Générale",
    });
    if (!res.ok) { toast(res.message); return; }
    p.statut = "attente_controle_interne";
    p.jours = 0;
    p.decisionAutorisee = false;
    logValidation({ dossier: p.ref, action: "Refus de paiement", montant: p.montant, motif: "Refusée par la Direction Générale" });
    toast(`${p.ref} refusée par la DG — retour au Contrôle Interne.`);
    commit();
    return;
  }
  const prev = { statut: p.statut, jours: p.jours };
  p.statut = "attente_controle_interne"; p.jours = 0;
  toast(`${p.ref} refusée par la DG — retour au Contrôle Interne.`);
  commit();
  dbUpdate("autorisations_paiement", p.ref, { statut: p.statut, jours: p.jours }).then((ok) => {
    if (!ok) { Object.assign(p, prev); toast(`Échec — le refus de ${p.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

export function paiementStatutBadge(p: any) {
  if (p.statut === "payee") return <span className="tag" style={{ color: "var(--green-dark)", background: "var(--green-bg)" }}>Payée</span>;
  if (p.jours >= 5) return <span className="tag" style={{ color: "var(--red-dark)", background: "var(--red-bg)" }}>Échue ({p.jours}j)</span>;
  return <span className="tag tag-neutral">{statutLabel(p.statut)}</span>;
}

/* ---------------------------------------------------------------------- */
/* Confirmation du paiement (preuve obligatoire)                           */
/* ---------------------------------------------------------------------- */
export async function preuvePaiementPieceChange(file: File): Promise<string> {
  if (!file) return "";
  const fichier = await uploadAttachment(file, "preuves-paiement");
  return fichier || "";
}

function ConfirmerPaiementModal({ id }: { id: any }) {
  useData();
  const p = DATA.paiements.find((x: any) => x.id === id);
  const [fichier, setFichier] = useState("");
  if (!p) return null;
  return (
    <Modal
      title={`Confirmer le paiement — ${p.ref}`}
      sub={`${p.fournisseur} · ${fmtGNF(p.montant)}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={!fichier} onClick={() => comptablePayer(id, fichier)}>Confirmer le paiement</button>
      </>}
    >
      <div className="rowsub" style={{ marginBottom: 12 }}>La preuve de paiement (reçu de virement, chèque signé, accusé Mobile Money...) est obligatoire avant de clôturer le dossier.</div>
      <label className="field-label">Preuve de paiement</label>
      <PickFile
        style={{ margin: "4px 0 6px" }}
        label="Cliquer pour charger la preuve (PDF, Word, Excel, CSV, photo…)"
        value={fichier}
        onFile={async (f) => setFichier(await preuvePaiementPieceChange(f))}
      />
    </Modal>
  );
}
export function openConfirmerPaiementModal(id: any) {
  openModal(<ConfirmerPaiementModal id={id} />);
}

/* ---------------------------------------------------------------------- */
/* Retour du Contrôle Interne — correction par la Comptabilité             */
/* ---------------------------------------------------------------------- */
function ComptableCorrectionModal({ id }: { id: any }) {
  useData();
  const p = DATA.paiements.find((x: any) => x.id === id);
  const [nouvellesPieces, setNouvellesPieces] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);
  const [txt, setTxt] = useState("Pièces complémentaires jointes suite au retour du Contrôle Interne.");
  if (!p) return null;
  return (
    <Modal
      title={`Retour du Contrôle Interne — ${p.ref}`}
      sub={`${p.fournisseur} · ${fmtGNF(p.montant)}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={uploading} onClick={() => comptableRenvoyerControle(id, nouvellesPieces, txt.trim())}>Renvoyer au Contrôle Interne</button>
      </>}
    >
      <div className="alert-item" style={{ border: "1px solid var(--red)", borderRadius: 8, padding: 10, marginBottom: 12, background: "var(--red-bg)" }}>
        <span className="ic warn">!</span>
        <div><div className="tt">Motif du rejet</div><div className="ds">{p.motif || "—"}</div></div>
      </div>
      {p.piecesJointes && p.piecesJointes.length > 0 ? <PiecesList titre={`Pièces déjà jointes (${p.piecesJointes.length})`} pieces={p.piecesJointes} /> : null}
      {nouvellesPieces.length > 0 ? <PiecesList titre={`Nouvelles pièces (${nouvellesPieces.length})`} pieces={nouvellesPieces} style={{ background: "var(--gray-50)" }} /> : null}
      <div style={{ margin: "6px 0 14px" }}>
        <PickFile
          className="btn ghost sm"
          style={{ margin: 0 }}
          label="Joindre une pièce complémentaire"
          onFile={async (file) => {
            setUploading(true);
            try {
              const fichier = await uploadAttachment(file, "autorisations-paiement");
              setNouvellesPieces((l) => [...l, { nom: file.name, fichier }]);
            } finally { setUploading(false); }
          }}
        />
      </div>
      <label className="field-label">Commentaire pour le Contrôle Interne</label>
      <textarea className="field-input" rows={2} placeholder="Ex : pièces manquantes ajoutées, montant corrigé..." value={txt} onChange={(e) => setTxt(e.target.value)} />
    </Modal>
  );
}
export function openComptableCorrectionModal(id: any) {
  openModal(<ComptableCorrectionModal id={id} />);
}

/* ---------------------------------------------------------------------- */
/* Bloc "Autorisation de paiement" + modals Contrôle / DG                   */
/* ---------------------------------------------------------------------- */
export function apFormBlock(p: any) {
  if (!p.numeroFacture) return null;
  return (
    <div style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 12 }}>
      <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>Autorisation de paiement — remplie par la Comptabilité</div>
      <div className="stat-row"><span>N° de facture</span><span className="v">{p.numeroFacture}</span></div>
      <div className="stat-row"><span>Date d'émission</span><span className="v">{p.dateEmission || "—"}</span></div>
      <div className="stat-row"><span>Modalité de paiement</span><span className="v">{p.modalitePaiement || "—"}</span></div>
      <div className="stat-row"><span>Bénéficiaire</span><span className="v">{p.fournisseur}{p.beneficiaireAdresse ? ` — ${p.beneficiaireAdresse}` : ""}</span></div>
      {p.motif ? <div className="stat-row"><span>Motif du paiement</span><span className="v">{p.motif}</span></div> : null}
      {p.emisPar ? <div className="stat-row"><span>Émis par (Comptabilité)</span><span className="v">{p.emisPar}</span></div> : null}
    </div>
  );
}

function LiasseBlock({ liasse }: { liasse: any }) {
  return (
    <div style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 12, background: "var(--gray-50)" }}>
      <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>Liasse du dossier</div>
      <div className="stat-row"><span>Dossier</span><span className="v">{liasse.titre}</span></div>
      <div className="stat-row"><span>Date de création du dossier</span><span className="v">{liasse.dateCreation || "—"}</span></div>
      <div className="stat-row"><span>Service / destination</span><span className="v">{liasse.service}</span></div>
      <div className="stat-row"><span>Catégorie</span><span className="v"><CatTag cat={liasse.categorie} /></span></div>
      <div className="stat-row"><span>Montant du dossier</span><span className="v">{fmtGNF(liasse.montant)}</span></div>
      {liasse.pieceJointe ? <div className="stat-row"><span>Pièce jointe</span><span className="v"><PJ value={liasse.pieceJointe} /></span></div> : null}
    </div>
  );
}

function EcartAlert({ p }: { p: any }) {
  return (
    <div className="alert-item" style={{ border: "1px solid var(--red)", borderRadius: 8, padding: 10, background: "var(--red-bg)" }}>
      <span className="ic warn">!</span>
      <div><div className="tt">Écart montant facture / bon de commande</div><div className="ds">Facture {fmtGNF(p.montant)} vs BC {fmtGNF(p.montantBC)}</div></div>
    </div>
  );
}

function ControleModal({ paiementId }: { paiementId: any }) {
  useData();
  const p = DATA.paiements.find((x: any) => x.id === paiementId);
  const [decision, setDecision] = useState<"oui" | "non">(p && p.ecart ? "non" : "oui");
  const [pjVerifiee, setPjVerifiee] = useState(false);
  const [comment, setComment] = useState(p && p.ecart ? "Écart à faire justifier par le fournisseur avant paiement." : "Pièces jointes vérifiées, montants cohérents avec le bon de commande.");
  if (!p) return null;
  const liasse = findLiasseForPaiement(p);
  const hasPieces = p.piecesJointes && p.piecesJointes.length > 0;
  const bulletin = p.categorie === "salaire" ? (DATA.bulletinsPaie || []).find((b: any) => b.ref === p.dossierRef) : null;
  const hasPJ = !!((liasse && liasse.pieceJointe) || hasPieces || bulletin);
  return (
    <Modal
      title={`Vérification de conformité — ${p.ref}`}
      sub={`${p.fournisseur} · ${fmtGNF(p.montant)}${p.ecart ? ` · Bon de commande : ${fmtGNF(p.montantBC)}` : ""}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={(decision === "oui" && hasPJ && !pjVerifiee) || (decision === "oui" && !hasPJ) || (decision === "non" && !comment.trim()) || (decision === "oui" && p.ecart && comment.trim().length < apJustificationMin())} onClick={() => controleVerifier(paiementId, decision === "oui", comment)}>Enregistrer la décision</button>
      </>}
    >
      {apFormBlock(p)}
      {liasse ? (
        <>
          <LiasseBlock liasse={liasse} />
          {liasse.type === "transport" ? (
            <div style={{ border: `1px solid ${liasse.blLivre ? "var(--green)" : "var(--red)"}`, borderRadius: 8, padding: "10px 12px", marginBottom: 12, background: liasse.blLivre ? "var(--green-bg)" : "var(--red-bg)" }}>
              <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>Conformité facture transport ↔ BL livré</div>
              <div className="stat-row"><span>BL correspondant</span><span className="v">{liasse.blRef}</span></div>
              <div className="stat-row"><span>Quantité déclarée livrée sur le BL</span><span className="v">{liasse.blQuantite != null ? Number(liasse.blQuantite).toLocaleString("fr-FR") + " L" : "—"}</span></div>
              <div className="stat-row"><span>Statut de livraison du BL</span><span className="v">{liasse.blLivre ? `✓ Déclaré livré le ${liasse.blDateLivraison}` : "⚠ BL non déclaré livré — vérifier avant de valider"}</span></div>
            </div>
          ) : null}
        </>
      ) : null}
      {hasPieces ? (
        <div style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 12 }}>
          <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>Pièces jointes du dossier ({p.piecesJointes.length})</div>
          {p.piecesJointes.map((pj: any, i: number) => <div className="stat-row" key={i}><span>{pj.nom}</span><span className="v"><PJ value={pj.fichier} /></span></div>)}
          <div className="rowsub" style={{ marginTop: 8 }}>Vérifiez la cohérence entre les quantités, destinations et prix déclarés sur ces pièces et ceux de la facture système.</div>
        </div>
      ) : null}
      {hasPJ ? (
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--text-1)", marginBottom: 12, cursor: "pointer" }}>
          <input type="checkbox" checked={pjVerifiee} onChange={(e) => setPjVerifiee(e.target.checked)} style={{ width: 16, height: 16 }} />
          J'ai ouvert et vérifié {hasPieces ? "les pièces jointes" : "la pièce jointe"} du dossier
        </label>
      ) : (
        <div className="rowsub" style={{ color: "var(--red-dark)", marginBottom: 12 }}>⚠ Aucune pièce justificative jointe à ce dossier — la validation doit être accompagnée d'une pièce que vous pouvez apprécier.</div>
      )}
      {p.ecart ? <EcartAlert p={p} /> : null}
      <div className="radio2">
        <label className={decision === "oui" ? "picked-ok" : ""}><input type="radio" name="ci" value="oui" checked={decision === "oui"} onChange={() => setDecision("oui")} /> Conforme</label>
        <label className={decision === "non" ? "picked-bad" : ""}><input type="radio" name="ci" value="non" checked={decision === "non"} onChange={() => setDecision("non")} /> Non conforme</label>
      </div>
      <label className="field-label">Commentaire</label>
      <textarea className="field-input" rows={2} placeholder="Observation, justificatif vérifié..." value={comment} onChange={(e) => setComment(e.target.value)} />
    </Modal>
  );
}
export function openControleModal(paiementId: any) {
  openModal(<ControleModal paiementId={paiementId} />);
}

/** DG/DGA review before payment authorisation — same attachments and liasse as the Contrôle Interne. */
function DGPaiementModal({ paiementId }: { paiementId: any }) {
  useData();
  const p = DATA.paiements.find((x: any) => x.id === paiementId);
  const [pjVerifiee, setPjVerifiee] = useState(false);
  const [lu, setLu] = useState(false);
  const [autorise, setAutorise] = useState(false);
  const [partiel, setPartiel] = useState(false);
  const [pct, setPct] = useState("60");
  const [directive, setDirective] = useState("");
  if (!p) return null;
  const liasse = findLiasseForPaiement(p);
  return (
    <Modal
      title={`Autorisation de paiement — ${p.ref}`}
      sub={`${p.fournisseur} · ${fmtGNF(p.montant)}${p.ecart ? ` · Bon de commande : ${fmtGNF(p.montantBC)}` : ""}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn danger sm" onClick={() => { dgRejeterPaiement(p.id); closeModal(); }}>Refuser</button>
        <button className="btn gold" disabled={!pjVerifiee || !lu || !autorise || (workflowServerActive() && p.decisionAutorisee && p.decisionAutoriseeParId === currentProfile()?.id)} onClick={() => {
          if (workflowServerActive() && p.decisionAutorisee) {
            closeModal();
            void dgConfirmerPaiement(p.id);
            return;
          }
          if (partiel) {
            if (!(Number(pct) > 0 && Number(pct) < 100)) { toast("Le paiement partiel est un pourcentage entre 1 et 99."); return; }
            if (!directive.includes(String(pct))) { toast("La directive doit reprendre le même pourcentage que celui saisi."); return; }
          }
          closeModal();
          if (partiel) void dgAutoriserPartiel(p.id, Number(pct), directive);
          else void dgAutoriserPaiement(p.id);
        }}>{workflowServerActive() && p.decisionAutorisee ? (p.decisionAutoriseeParId === currentProfile()?.id ? "En attente de l'autre responsable" : "Confirmer") : "Autoriser"}</button>
      </>}
    >
      {apFormBlock(p)}
      {p.motif && !p.numeroFacture ? <div className="rowsub" style={{ marginBottom: 10 }}>Note du Contrôle Interne : {p.motif}</div> : null}
      {liasse ? <LiasseBlock liasse={liasse} /> : null}
      {p.piecesJointes && p.piecesJointes.length > 0 ? (
        <PiecesList titre={`Pièces jointes du dossier (${p.piecesJointes.length})`} pieces={p.piecesJointes} />
      ) : (
        <div className="rowsub" style={{ color: "var(--red-dark)", marginBottom: 12 }}>⚠ Aucune pièce justificative jointe à ce dossier.</div>
      )}
      {p.ecart ? <EcartAlert p={p} /> : null}
      {workflowServerActive() && p.decisionAutorisee ? (
        <div className="rowsub" style={{ marginTop: 8 }}>
          Autorisé par {p.decisionAutoriseePar || "un responsable"}. La confirmation doit être faite par l'autre responsable, DG ou DGA.
        </div>
      ) : null}
      {!(workflowServerActive() && p.decisionAutorisee) ? (
        <>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, marginTop: 8 }}>
            <input type="checkbox" checked={partiel} onChange={(e) => setPartiel(e.target.checked)} /> Autoriser seulement une partie (directive DG)
          </label>
          {partiel && (
            <div className="r-grid" style={{ margin: "8px 0" }}>
              <input className="field-input" type="number" min={1} max={99} value={pct} onChange={(e) => setPct(e.target.value)} placeholder="%" />
              <textarea className="field-input" rows={2} value={directive} onChange={(e) => setDirective(e.target.value)} placeholder={`Directive — doit contenir ${pct} %`} />
            </div>
          )}
        </>
      ) : null}
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--text-1)", margin: "12px 0", cursor: "pointer" }}>
        <input type="checkbox" checked={pjVerifiee} onChange={(e) => setPjVerifiee(e.target.checked)} style={{ width: 16, height: 16 }} />
        J'ai ouvert et vérifié les pièces jointes du dossier
      </label>
      <VisaLigne row={p} />
      <AckChecks
        lu={lu}
        autorise={autorise}
        onLu={setLu}
        onAutorise={(v) => {
          setAutorise(v);
          if (v && !estDecisionAutorisee(p) && !(workflowServerActive() && p.decisionAutorisee)) {
            marquerDecisionAutorisee(p, "autorisations_paiement");
          }
        }}
      />
    </Modal>
  );
}
export function openDGPaiementModal(paiementId: any) {
  openModal(<DGPaiementModal paiementId={paiementId} />);
}
