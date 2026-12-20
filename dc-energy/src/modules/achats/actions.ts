import { DATA, commit } from "@/store/data";
import { currentPerson, currentRole } from "@/store/session";
import { dbInsert, dbSelect, dbUpdate, nextRefFrais } from "@/lib/db";
import { fromDbPaiement } from "@/store/mappers";
import { closeModal, promptDialog, toast } from "@/lib/ui";
import { prevenirDG } from "@/lib/notifierDG";
import { uploadAttachment, printHtml } from "@/lib/documents";
import { escapeHtml, fmtGNF, todayISOGuinee, uid } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { getAppConfig } from "@/store/appConfig";
import { enregistrerConfirmation } from "@/modules/dg/decision";
import { logValidation, controleNePeutPasDecider } from "@/modules/manuel/manuelViews";
import { recordWorkflowApproval, workflowServerActive } from "@/lib/workflowApproval";
import { canRequestDeletion, submitDeletionRequest } from "@/lib/deletionRequests";

const findDemande = (id: any) => (DATA.demandes || []).find((x: any) => x.id === id);
const receptionsFactureEnCours = new Set<string>();

export async function supprimerDemandeAchat(id: any) {
  const d = findDemande(id);
  if (!d) return;
  if (!canRequestDeletion("demandes_achat")) {
    toast("Seul l'administrateur ou le Directeur des Achats peut demander cette suppression.");
    return;
  }
  const liees = (DATA.paiements || []).filter((p: any) => p.dossierRef === d.ref);
  const paidStatuses = new Set(["payé", "payee", "payée", "paye", "paid", "effectué", "effectue"]);
  if (liees.some((p: any) => paidStatuses.has(String(p.statut || "").toLowerCase()))) {
    toast("Suppression bloquée : un paiement lié est déjà payé. Régularise en comptabilité.");
    return;
  }
  const motif = await promptDialog({
    title: `Supprimer ${d.ref}`,
    label: "Motif obligatoire (doublon, besoin annulé, erreur de saisie). La suppression sera exécutée après approbation par la Direction.",
    required: true, multiline: true, danger: true, confirmLabel: "Demander la suppression",
  });
  if (!motif) return;
  const result = await submitDeletionRequest("demandes_achat", d.id, motif);
  if (!result.ok) {
    toast(`Échec de la demande de suppression — ${result.message}`);
    return;
  }
  toast(`Demande de suppression de ${d.ref} transmise à la Direction pour approbation.`);
}

export function achatsValider(id: any) {
  const d = findDemande(id);
  if (!d) return;
  const prev = { statut: d.statut, jours: d.jours, achatsValidePar: d.achatsValidePar, achatsValideLe: d.achatsValideLe };
  d.statut = "attente_dg"; d.jours = 0;
  d.achatsValidePar = currentPerson(); d.achatsValideLe = todayISOGuinee();
  toast(`${d.ref} validée — transmise au Directeur Général pour confirmation.`);
  prevenirDG(`Demande d'achat ${d.ref} — ${d.titre || ""} (${d.montant || 0} GNF) attend votre confirmation.`);
  commit();
  dbUpdate("demandes_achat", d.ref, { statut: d.statut, jours: d.jours, achats_valide_par: d.achatsValidePar, achats_valide_le: d.achatsValideLe }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — la validation de ${d.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export async function dgConfirmerAchat(id: any) {
  const d = findDemande(id);
  if (!d) return;
  const pool = poolFournisseursConsultation(d);
  if (pool.length === 0) {
    toast(`Impossible de lancer la consultation — aucun fournisseur enregistré dans « Fournisseurs — autres services & produits » (DC Energy). Demande aux Achats d'en enregistrer au moins un.`);
    return;
  }
  if (workflowServerActive()) {
    const res = await recordWorkflowApproval({
      table: "demandes_achat", recordId: d.id, recordRef: d.ref,
      stage: "dg_confirmation", decision: "approved",
      comment: "Validation de la Direction Générale",
    });
    if (!res.ok) { toast(res.message); return; }
    d.offreRetenue = null;
    d.statut = "consultation_fournisseurs"; d.jours = 0;
    d.dgConfirmePar = currentPerson(); d.dgConfirmeLe = todayISOGuinee();
    d.decisionConfirmeePar = currentPerson();
    d.decisionConfirmeeProfil = currentRole()?.label || "";
    d.decisionConfirmeeLe = DATA.today;
    logValidation({ dossier: d.ref, action: "Confirmation de la demande d'achat", montant: d.montant });
    toast(`${d.ref} confirmée par la DG — sélectionne le fournisseur retenu dans « Sélectionner le fournisseur ».`);
    commit();
    return;
  }
  const prev1 = { statut: d.statut, jours: d.jours, offreRetenue: d.offreRetenue, dgConfirmePar: d.dgConfirmePar, dgConfirmeLe: d.dgConfirmeLe };
  d.offreRetenue = null;
  d.statut = "consultation_fournisseurs"; d.jours = 0;
  d.dgConfirmePar = currentPerson(); d.dgConfirmeLe = todayISOGuinee();
  enregistrerConfirmation(d, "demandes_achat");
  toast(`${d.ref} confirmée par la DG — sélectionne le fournisseur retenu dans « Sélectionner le fournisseur ».`);
  commit();
  dbUpdate("demandes_achat", d.ref, { statut: d.statut, jours: d.jours, offre_retenue: d.offreRetenue, dg_confirme_par: d.dgConfirmePar, dg_confirme_le: d.dgConfirmeLe }).then((ok) => {
    if (!ok) { Object.assign(d, prev1); toast(`Échec — la confirmation de ${d.ref} n'a pas été enregistrée, réessaie.`); commit(); return; }
    logValidation({ dossier: d.ref, action: "Confirmation de la demande d'achat", montant: d.montant });
  });
}

export async function dgRejeterAchat(id: any) {
  const d = findDemande(id);
  if (!d) return;
  if (workflowServerActive()) {
    const res = await recordWorkflowApproval({
      table: "demandes_achat", recordId: d.id, recordRef: d.ref,
      stage: "dg_confirmation", decision: "rejected",
      comment: "Refusée par la Direction Générale",
    });
    if (!res.ok) { toast(res.message); return; }
    d.statut = "attente_achats"; d.jours = 0;
    logValidation({ dossier: d.ref, action: "Refus de la demande d'achat", montant: d.montant, motif: "Refusée par la Direction Générale" });
    toast(`${d.ref} refusée par la DG — retour au Directeur des Achats.`);
    commit();
    return;
  }
  const prev = { statut: d.statut, jours: d.jours };
  d.statut = "attente_achats"; d.jours = 0;
  toast(`${d.ref} refusée par la DG — retour au Directeur des Achats.`);
  commit();
  dbUpdate("demandes_achat", d.ref, { statut: d.statut, jours: d.jours }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — le refus de ${d.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

/** Issues the purchase order for the supplier selected directly by Achats (d.offreRetenue). */
export function achatsEmettreBC(demandeId: any, motif?: string) {
  const d = findDemande(demandeId);
  if (!d) return;
  const prev = { statut: d.statut, jours: d.jours, offreRetenue: d.offreRetenue, motifSelection: d.motifSelection, bcEmisPar: d.bcEmisPar, bcEmisLe: d.bcEmisLe };
  if (!d.offreRetenue || !d.offreRetenue.fournisseur) { toast(`${d.ref} — aucun fournisseur retenu enregistré pour ce dossier.`); return; }
  d.motifSelection = motif || "Fournisseur sélectionné directement par les Achats.";
  d.statut = "bc_emis"; d.jours = 0;
  d.bcEmisPar = currentPerson(); d.bcEmisLe = todayISOGuinee();
  toast(`Bon de commande émis pour ${d.ref} — envoyé à ${d.offreRetenue.fournisseur}.`);
  closeModal();
  commit();
  dbUpdate("demandes_achat", d.ref, { statut: d.statut, jours: d.jours, offre_retenue: d.offreRetenue, motif_selection: d.motifSelection, bc_emis_par: d.bcEmisPar, bc_emis_le: d.bcEmisLe }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — l'émission du bon de commande pour ${d.ref} n'a pas été enregistrée, réessaie.`); commit(); return; }
    logValidation({ dossier: d.ref, action: "Bon de commande émis", montant: d.offreRetenue?.montant || d.montant, motif: d.motifSelection });
  });
  imprimerBonCommande(d.ref);
}

/** Above the configured supplier-validation threshold the chosen supplier is reviewed by Contrôle Interne, then the DG, before the BC. */
export function achatsTransmettreFournisseurAuControle(demandeId: any, motif: string) {
  const d = findDemande(demandeId);
  if (!d) return;
  const seuil = getAppConfig().seuilValidationFournisseur;
  const prev = { statut: d.statut, jours: d.jours, offreRetenue: d.offreRetenue, motifSelection: d.motifSelection, fournisseurProposePar: d.fournisseurProposePar, fournisseurProposeLe: d.fournisseurProposeLe };
  d.motifSelection = motif;
  d.fournisseurProposePar = currentPerson();
  d.fournisseurProposeLe = todayISOGuinee();
  d.statut = "attente_validation_fournisseur"; d.jours = 0;
  toast(`${d.ref} — fournisseur transmis au Contrôle Interne pour validation (achat > ${fmtGNF(seuil)}).`);
  closeModal();
  commit();
  dbUpdate("demandes_achat", d.ref, { statut: d.statut, jours: d.jours, offre_retenue: d.offreRetenue, motif_selection: d.motifSelection, fournisseur_propose_par: d.fournisseurProposePar, fournisseur_propose_le: d.fournisseurProposeLe }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — la transmission de ${d.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export function controleValiderFournisseurAchat(demandeId: any) {
  const d = findDemande(demandeId);
  if (!d || !d.offreRetenue || !d.offreRetenue.fournisseur) {
    toast(`${d ? d.ref : ""} — ce dossier n'a pas de fournisseur enregistré (incident lié à une tentative précédente). Utilise "Renvoyer aux Achats" pour qu'ils resélectionnent le fournisseur.`);
    return;
  }
  if (controleNePeutPasDecider(d.ref, d.creePar, d.demandeur)) return;
  const prev = { statut: d.statut, jours: d.jours, motifSelection: d.motifSelection, controleValideFournisseurPar: d.controleValideFournisseurPar, controleValideFournisseurLe: d.controleValideFournisseurLe };
  d.motifSelection = `Fournisseur validé par le Contrôle Interne (achat > ${fmtGNF(getAppConfig().seuilValidationFournisseur)}).` + (d.motifSelection ? ` ${d.motifSelection}` : "");
  d.controleValideFournisseurPar = currentPerson();
  d.controleValideFournisseurLe = todayISOGuinee();
  d.statut = "attente_validation_dg_fournisseur"; d.jours = 0;
  logValidation({ dossier: d.ref, action: "Fournisseur visé — transmis à la Direction", montant: d.montant || 0, motif: d.offreRetenue.fournisseur });
  toast(`${d.ref} — fournisseur visé par le Contrôle Interne, transmis à la Direction pour validation finale.`);
  prevenirDG(`Fournisseur retenu pour ${d.ref} — validation DG requise.`);
  commit();
  dbUpdate("demandes_achat", d.ref, { statut: d.statut, jours: d.jours, motif_selection: d.motifSelection, controle_valide_fournisseur_par: d.controleValideFournisseurPar, controle_valide_fournisseur_le: d.controleValideFournisseurLe }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — la transmission de ${d.ref} à la Direction n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

/** Final approval by the Direction (after Contrôle Interne) — only now is the BC issued. */
export function dgValiderFournisseurAchat(demandeId: any) {
  const d = findDemande(demandeId);
  if (!d || !d.offreRetenue || !d.offreRetenue.fournisseur) {
    toast(`${d ? d.ref : ""} — ce dossier n'a pas de fournisseur enregistré (incident technique). Utilise "Renvoyer aux Achats" pour qu'ils resélectionnent le fournisseur.`);
    return;
  }
  const motif = `Fournisseur validé par la Direction.` + (d.motifSelection ? ` ${d.motifSelection}` : "");
  enregistrerConfirmation(d, "demandes_achat");
  achatsEmettreBC(demandeId, motif);
}

function renvoyerAuxAchats(d: any, message: string, echec: string) {
  const prev = { statut: d.statut, jours: d.jours, offreRetenue: d.offreRetenue };
  d.statut = "consultation_fournisseurs"; d.jours = 0;
  d.offreRetenue = null;
  toast(message);
  commit();
  dbUpdate("demandes_achat", d.ref, { statut: d.statut, jours: d.jours, offre_retenue: d.offreRetenue }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(echec); commit(); }
  });
}

export async function dgRejeterFournisseurAchat(demandeId: any) {
  const d = findDemande(demandeId);
  if (!d) return;
  const motif = await promptDialog({ title: "Motif du refus (visible par les Achats) :", multiline: true, confirmLabel: "Refuser", danger: true });
  if (motif === null) return;
  renvoyerAuxAchats(d, `${d.ref} — fournisseur refusé par la Direction, retour aux Achats. ${motif ? `Motif : ${motif}` : ""}`, `Échec — le refus de ${d.ref} n'a pas été enregistré, réessaie.`);
}

export function dgRenvoyerFournisseurIncomplet(demandeId: any) {
  const d = findDemande(demandeId);
  if (!d) return;
  renvoyerAuxAchats(d, `${d.ref} — dossier incomplet renvoyé aux Achats pour resélection du fournisseur.`, `Échec — le renvoi de ${d.ref} n'a pas été enregistré, réessaie.`);
}

export async function controleRejeterFournisseurAchat(demandeId: any) {
  const d = findDemande(demandeId);
  if (!d) return;
  const motif = await promptDialog({ title: "Motif du refus (visible par les Achats) :", multiline: true, confirmLabel: "Refuser", danger: true });
  if (motif === null) return;
  renvoyerAuxAchats(d, `${d.ref} — fournisseur refusé par le Contrôle Interne, retour aux Achats. ${motif ? `Motif : ${motif}` : ""}`, `Échec — le refus de ${d.ref} n'a pas été enregistré, réessaie.`);
}

/** Recovers a file stuck without a recorded supplier: sends it back to Achats, no reason required. */
export function controleRenvoyerFournisseurIncomplet(demandeId: any) {
  const d = findDemande(demandeId);
  if (!d) return;
  renvoyerAuxAchats(d, `${d.ref} — dossier incomplet renvoyé aux Achats pour resélection du fournisseur.`, `Échec — le renvoi de ${d.ref} n'a pas été enregistré, réessaie.`);
}

export function imprimerBonCommande(ref: string) {
  const d = (DATA.demandes || []).find((x: any) => x.ref === ref);
  if (!d || !d.offreRetenue) return;
  const o = d.offreRetenue;
  const e = escapeHtml;
  const lignes = d.lignes && d.lignes.length ? d.lignes : [{ designation: d.titre || "", quantite: "" }];
  const td = "border:1px solid #333;padding:6px 8px;";
  const corps = `
    <div style="text-align:center;background:#1a2133;color:#fff;font-weight:700;font-size:13px;padding:6px;margin-bottom:14px;letter-spacing:.03em;">
      BON DE COMMANDE &nbsp;&nbsp;N° ${e(d.ref)}
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:14px;">
      <tr>
        <td style="${td}width:30%;"><b>DATE :</b></td>
        <td style="${td}width:35%;">${e(DATA.today || "")}</td>
        <td rowspan="2" style="${td}width:35%;vertical-align:top;"><b>Filiale</b><br/>${e(d.filiale || "")}</td>
      </tr>
      <tr>
        <td style="${td}"><b>FOURNISSEUR RETENU :</b></td>
        <td style="${td}">${e(o.fournisseur)}</td>
      </tr>
      <tr>
        <td style="${td}"><b>OBJET :</b></td>
        <td style="${td}" colspan="2">${e(d.titre || "")}</td>
      </tr>
    </table>
    <table style="width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:14px;">
      <tr style="background:#f2f2f2;">
        <td style="${td}width:10%;text-align:center;"><b>N°</b></td>
        <td style="${td}width:55%;"><b>Désignation</b></td>
        <td style="${td}width:20%;text-align:center;"><b>Quantité</b></td>
      </tr>
      ${lignes.map((l: any, i: number) => `
      <tr>
        <td style="${td}text-align:center;">${String(i + 1).padStart(2, "0")}</td>
        <td style="${td}">${e(l.designation || "")}</td>
        <td style="${td}text-align:center;">${e(l.quantite || "")}</td>
      </tr>`).join("")}
    </table>
    <table style="width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:14px;">
      <tr>
        <td style="${td}width:25%;"><b>Montant retenu :</b></td>
        <td style="${td}width:25%;">${fmtGNF(o.montant)}</td>
        <td style="${td}width:25%;"><b>Délai de livraison :</b></td>
        <td style="${td}width:25%;">${e(o.delai || "—")}</td>
      </tr>
      <tr>
        <td style="${td}"><b>Modalités de paiement :</b></td>
        <td style="${td}">${e(o.modalites || "—")}</td>
        <td style="${td}"><b>Garantie :</b></td>
        <td style="${td}">${e(o.garantie || "—")}</td>
      </tr>
    </table>
    <div style="font-size:11px;color:#444;margin-bottom:16px;"><b>Motif de sélection :</b> ${e(d.motifSelection || "—")}</div>
    <table style="width:100%;border-collapse:collapse;font-size:11.5px;">
      <tr style="background:#f2f2f2;">
        <td style="${td}width:50%;text-align:center;"><b>Signature Responsable des Achats</b></td>
        <td style="${td}width:50%;text-align:center;"><b>Cachet / Accusé de réception fournisseur</b></td>
      </tr>
      <tr>
        <td style="${td}height:70px;"></td>
        <td style="${td}"></td>
      </tr>
    </table>`;
  printHtml(`<!DOCTYPE html>
    <html lang="fr"><head><meta charset="utf-8"><title>${e(d.ref)}</title><style>
      @page { size: A4; margin: 0; }
      body{font-family:Arial,Helvetica,sans-serif;margin:0;color:#1a2133;}
      .gapd-page{position:relative;width:210mm;min-height:297mm;overflow:hidden;}
      .gapd-content{position:relative;z-index:1;padding:20mm 16mm 0 16mm;}
    </style></head><body onload="window.print()">
      <div class="gapd-page">
        <div class="gapd-content">${corps}</div>
      </div>
    </body></html>`);
}

export async function achatsReceptionFacture(id: any) {
  const d = findDemande(id);
  if (!d || !d.offreRetenue) return;
  if (d.statut !== "bc_emis") {
    toast(`${d.ref} n'est plus en attente de réception de facture.`);
    return;
  }
  if (receptionsFactureEnCours.has(d.ref)) {
    toast(`La réception de facture de ${d.ref} est déjà en cours.`);
    return;
  }

  receptionsFactureEnCours.add(d.ref);
  try {
    const existing = await dbSelect("autorisations_paiement", { eq: { dossier_ref: d.ref }, limit: 2 });
    if (existing.error) {
      console.error(`[autorisations_paiement] failed to check existing payment for ${d.ref}: ${existing.error.message}`);
      toast(`Impossible de vérifier si une autorisation existe déjà pour ${d.ref}. Réessaie.`);
      return;
    }

    const existingRows = existing.data || [];
    if (existingRows.length > 1) {
      toast(`Plusieurs autorisations de paiement existent déjà pour ${d.ref}. La demande reste ouverte pour vérification.`);
      return;
    }

    let paiement: any = existingRows.length === 1 ? fromDbPaiement(existingRows[0]) : null;
    if (!paiement) {
      const ref = await nextRefFrais("autorisations_paiement", "AP-2026-", DATA.paiements);
      const newPaiement: any = {
        id: uid("p"), ref, dossierRef: d.ref, fournisseur: d.offreRetenue.fournisseur, filiale: d.filiale || FILIALE, categorie: d.categorie,
        montant: d.offreRetenue.montant, statut: "attente_controle_interne", jours: 0, ecart: 0, motif: null,
      };
      const inserted = await dbInsert("autorisations_paiement", {
        ref, dossier_ref: d.ref, fournisseur: newPaiement.fournisseur, filiale: newPaiement.filiale, categorie: newPaiement.categorie,
        montant: newPaiement.montant, statut: "attente_controle_interne", jours: 0, ecart: 0,
      });
      if (!inserted) return;
      paiement = { ...newPaiement, id: inserted.id };
    }

    const localIndex = (DATA.paiements || []).findIndex((p: any) => p.dossierRef === d.ref);
    if (localIndex >= 0) DATA.paiements[localIndex] = paiement;
    else DATA.paiements.push(paiement);
    commit();

    const cloturePar = currentPerson();
    const clotureLe = todayISOGuinee();
    const updated = await dbUpdate("demandes_achat", d.ref, {
      statut: "cloture_achat",
      cloture_par: cloturePar,
      cloture_le: clotureLe,
    });
    if (!updated) {
      toast(`L'autorisation ${paiement.ref} est enregistrée, mais ${d.ref} reste ouvert. Réessaie pour clôturer sans créer une autre autorisation.`);
      return;
    }

    d.statut = "cloture_achat";
    d.cloturePar = cloturePar;
    d.clotureLe = clotureLe;
    toast(`Facture définitive reçue pour ${d.ref} — autorisation ${paiement.ref} transmise au Contrôle Interne.`);
    commit();
  } finally {
    receptionsFactureEnCours.delete(d.ref);
  }
}

/** Supplier pool offered in the consultation (DC Energy: « autres services & produits »). */
export function poolFournisseursConsultation(_d?: any): any[] {
  return (DATA.fournisseursAutres || []).filter((f: any) => f.filiale === FILIALE);
}

export function findLiasseForPaiement(p: any): any {
  if (p.dossierRef && p.dossierRef.startsWith("DA-")) {
    const d = (DATA.demandes || []).find((x: any) => x.ref === p.dossierRef);
    if (d) {
      const pieceJointe = (d.offreRetenue && d.offreRetenue.factureFichier) || d.bcFichier || null;
      return { type: "achat", titre: d.titre, service: d.service, categorie: d.categorie, montant: d.montant, pieceJointe, dateCreation: d.dateCreation };
    }
  }
  if (p.dossierRef && p.dossierRef.startsWith("FT-")) {
    const ft = (DATA.facturesTransport || []).find((x: any) => x.ref === p.dossierRef);
    if (ft) {
      let commande: any = null, citerne: any = null;
      (DATA.commandesClients || []).forEach((c: any) => { (c.citernes || []).forEach((ct: any) => { if (ct.ref === ft.blRef || (ct.numeroBLReel && ct.numeroBLReel === ft.blRef)) { commande = c; citerne = ct; } }); });
      return {
        type: "transport", titre: `Transport — BL ${ft.blRef}`, service: commande ? commande.destination : "—",
        categorie: ft.categorie, montant: ft.montant, pieceJointe: commande ? commande.pieceJointe : null, blRef: ft.blRef, client: ft.client,
        blLivre: citerne ? citerne.livre : null, blDateLivraison: citerne ? citerne.dateLivraison : null, blQuantite: citerne ? parseInt(citerne.quantite, 10) || 0 : null,
      };
    }
  }
  return null;
}

/* ---- Bon de commande: attached document ---- */
export let bcUploading: any = null;

export async function achatsBcFileChange(id: any, input: HTMLInputElement | File | null) {
  const d = findDemande(id);
  const file = input instanceof File ? input : input && input.files && input.files[0];
  if (!d || !file) return;
  bcUploading = id;
  commit();
  const stored = await uploadAttachment(file, "bons-de-commande");
  const prevBcFichier = d.bcFichier;
  d.bcFichier = stored;
  bcUploading = null;
  toast(`Document joint au bon de commande ${d.ref}.`);
  commit();
  dbUpdate("demandes_achat", d.ref, { bc_fichier: d.bcFichier }).then((ok) => {
    if (!ok) { d.bcFichier = prevBcFichier; toast(`Échec — le document du bon de commande ${d.ref} n'a pas pu être enregistré, réessaie.`); commit(); }
  });
}

export function achatsConfirmerReception(id: any, statut: string, commentaire: string, blFichier: any) {
  const d = findDemande(id);
  if (!d) return;
  const prev = { receptionStatut: d.receptionStatut, receptionDate: d.receptionDate, receptionCommentaire: d.receptionCommentaire, receptionBlFichier: d.receptionBlFichier };
  d.receptionStatut = statut;
  d.receptionDate = todayISOGuinee();
  d.receptionCommentaire = commentaire || null;
  d.receptionBlFichier = blFichier || d.receptionBlFichier || null;
  closeModal();
  if (statut === "non_conforme") {
    toast(`${d.ref} — livraison marquée non conforme. Le paiement reste bloqué jusqu'à résolution du litige.`);
  } else {
    toast(`${d.ref} — réception ${statut === "partielle" ? "partielle enregistrée" : "conforme enregistrée"}, bon de livraison joint. Vous pouvez maintenant recevoir la facture.`);
  }
  commit();
  dbUpdate("demandes_achat", d.ref, { reception_statut: d.receptionStatut, reception_date: d.receptionDate, reception_commentaire: d.receptionCommentaire, reception_bl_fichier: d.receptionBlFichier }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — la réception pour ${d.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}