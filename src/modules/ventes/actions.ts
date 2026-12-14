import { getAppConfig } from "@/store/appConfig";
import { DATA, commit } from "@/store/data";
import { currentPerson, currentRole } from "@/store/session";
import { dbDelete, dbInsert, dbUpdate, sb } from "@/lib/db";
import { toast, closeModal, confirmerSuppression, isModalOpen } from "@/lib/ui";
import { printHtml } from "@/lib/documents";
import { FILIALE } from "@/lib/config";
import { calculerEcheance } from "@/lib/statuts";
import { dateDuJourFR, escapeHtml, fmtLitres, nextRef, parseLitres, todayISOGuinee, uid } from "@/lib/format";
import { impacterEncoursClient } from "@/modules/comptable";
import { contratActifPour } from "@/modules/commercial";
import { transporteurBloque } from "@/modules/achats";
import { enregistrerConfirmation } from "@/modules/dg/decision";
import { controleNePeutPasDecider, logValidation } from "@/modules/manuel/manuelViews";
import { recordWorkflowApproval, workflowServerActive } from "@/lib/workflowApproval";
import { openBLModal, openDestinationLivraisonModal } from "./modals";
import { prevenirDG } from "@/lib/notifierDG";

function findCommande(id: string): any {
  return DATA.commandesClients.find((x: any) => x.id === id);
}

/** Original core helper supprimerDeCollection (not provided by the React core). */
async function supprimerDeCollection(collection: string, id: string, opts: any = {}) {
  const arr = DATA[collection];
  if (!Array.isArray(arr)) return;
  const idx = arr.findIndex((x: any) => x.id === id || x.ref === id);
  if (idx === -1) return;
  const item = arr[idx];
  arr.splice(idx, 1);
  commit();
  if (opts.dbTable) {
    const ok = await dbDelete(opts.dbTable, item[opts.dbRefField || "ref"], opts.dbRefCol || "ref");
    if (!ok) {
      arr.splice(idx, 0, item);
      commit();
      return;
    }
  }
  toast(`${opts.label || item.ref || item.nom || "Élément"} supprimé.`);
}

/* ---- Migration d'anciens dossiers ---- */
export async function migrerCommandeVersNouveauCircuit(
  id: string,
  motif: string
): Promise<boolean> {
  const c = findCommande(id);
  if (!c) {
    toast("Commande client introuvable.");
    return false;
  }

  if (!motif || motif.trim().length < 5) {
    toast("Un motif de migration d'au moins 5 caractères est obligatoire.");
    return false;
  }

  const { data, error } = await sb.rpc(
    "migrer_commande_client_nouveau_circuit",
    {
      p_commande_id: c.id,
      p_motif: motif.trim(),
    }
  );

  if (error) {
    toast(`Migration refusée — ${error.message}`);
    return false;
  }

  if (!data?.success) {
    toast("La migration n'a pas été confirmée par PostgreSQL.");
    return false;
  }

  c.statut = "attente_dg_final";
  c.jours = 0;

  commit();

  toast(
    `${c.ref} — migrée vers le nouveau circuit et transmise au DG/DGA.`
  );

  return true;
}

/* ---- Commandes clients : validation Commerciale ---- */
export function commercialValiderCommande(id: string) {
  const c = findCommande(id);
  const prev = { statut: c.statut, jours: c.jours };
  c.statut = "attente_comptable_seuil"; c.jours = 0;
  toast(`${c.ref} validée — transmise à la Comptabilité pour vérification du seuil de créance.`);
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, jours: c.jours }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — la validation de ${c.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}
export function commercialRejeterCommande(id: string, motif?: string) {
  const c = findCommande(id);
  const prev = { statut: c.statut, motif: c.motif, jours: c.jours };
  c.statut = "rejetee_client"; c.motif = motif || null; c.jours = 0;
  toast(`${c.ref} rejetée — retour au client avec motif.`);
  closeModal();
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, motif: c.motif, jours: c.jours }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — le rejet de ${c.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

/**
 * Circuit carburant DC Energy : tout bon de commande doit être visé par le Contrôle Interne avant
 * prise en charge par les Opérations (et donc avant émission d'un BL) — contrôle anti-fraude.
 */
export function isCarburantDCEnergy(c: any): boolean {
  return !!c && c.filiale === FILIALE && c.type === "produit" && (c.objet || "").toLowerCase().includes("carburant");
}

/* ---- Commandes clients : seuil de créance Comptabilité ---- */
export function comptableConfirmerCommandeClient(id: string) {
  const c = findCommande(id);
  const prev = { statut: c.statut, jours: c.jours, comptableSeuilValidePar: c.comptableSeuilValidePar, comptableSeuilValideLe: c.comptableSeuilValideLe };
  c.statut = "attente_dg_final"; c.jours = 0;
  c.comptableSeuilValidePar = currentPerson(); c.comptableSeuilValideLe = todayISOGuinee();
  toast(`${c.ref} confirmée — transmise au DG/DGA pour validation finale.`);
  closeModal();
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, jours: c.jours, comptable_seuil_valide_par: c.comptableSeuilValidePar, comptable_seuil_valide_le: c.comptableSeuilValideLe }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — la confirmation de ${c.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}
/** Dépassement de seuil : le Comptable transmet au Contrôle Interne (il ne peut plus passer outre seul). */
export function comptableTransmettreDepassementSeuil(id: string) {
  const c = findCommande(id);
  const prev = { statut: c.statut, jours: c.jours, comptableSeuilValidePar: c.comptableSeuilValidePar, comptableSeuilValideLe: c.comptableSeuilValideLe };
  c.statut = "attente_controle_seuil"; c.jours = 0;
  c.comptableSeuilValidePar = currentPerson(); c.comptableSeuilValideLe = todayISOGuinee();
  toast(`${c.ref} — dépassement de seuil transmis au Contrôle Interne pour validation.`);
  closeModal();
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, jours: c.jours, comptable_seuil_valide_par: c.comptableSeuilValidePar, comptable_seuil_valide_le: c.comptableSeuilValideLe }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — la transmission de ${c.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}
export function controleValiderSeuilDepasse(id: string) {
  const c = findCommande(id);
  if (isCarburantDCEnergy(c) && !c.pieceJointe) { toast(`${c.ref} — aucun bon de commande joint. Rejetez le dépassement.`); return; }
  const prev = { statut: c.statut, jours: c.jours, controleSeuilValidePar: c.controleSeuilValidePar, controleSeuilValideLe: c.controleSeuilValideLe, bcVisePar: c.bcVisePar, bcViseLe: c.bcViseLe };
  c.statut = "attente_operations"; c.jours = 0;
  c.controleSeuilValidePar = currentPerson(); c.controleSeuilValideLe = todayISOGuinee();
  // The dossier is already being examined: the attached purchase order is visa'd in the same action.
  if (isCarburantDCEnergy(c) && !c.bcVisePar) { c.bcVisePar = currentPerson(); c.bcViseLe = todayISOGuinee(); }
  logValidation({ dossier: c.ref, action: "Dépassement de seuil validé", montant: c.montant });
  toast(`${c.ref} — dépassement de seuil validé par le Contrôle Interne, transmise aux Opérations.`);
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, jours: c.jours, controle_seuil_valide_par: c.controleSeuilValidePar, controle_seuil_valide_le: c.controleSeuilValideLe, bc_vise_par: c.bcVisePar, bc_vise_le: c.bcViseLe }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — la validation de ${c.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}
/* ---- Commandes clients carburant : visa du bon de commande par le Contrôle Interne ---- */
export async function controleViserBC(id: string) {
  const c = findCommande(id);
  if (!c.pieceJointe) { toast(`${c.ref} n'a aucun document joint. Rejetez le bon de commande.`); return; }
  if (controleNePeutPasDecider(c.ref, c.creePar)) return;
  const prev = { statut: c.statut, jours: c.jours, bcVisePar: c.bcVisePar, bcViseLe: c.bcViseLe };
  const patch = {
    statut: "attente_operations",
    jours: 0,
    bc_vise_par: currentPerson(),
    bc_vise_le: todayISOGuinee(),
  };
  const ok = await dbUpdate("commandes_clients", c.ref, patch);
  if (!ok) {
    toast(`Échec — le visa de ${c.ref} n'a pas été enregistré, réessaie.`);
    return;
  }
  c.statut = "attente_operations"; c.jours = 0;
  c.bcVisePar = patch.bc_vise_par; c.bcViseLe = patch.bc_vise_le;
  logValidation({ dossier: c.ref, action: "Bon de commande visé", montant: c.montant });
  toast(`${c.ref} — bon de commande vérifié et visé, transmise aux Opérations.`);
  commit();
  void prev;
}
export function controleRejeterBC(id: string, motif?: string) {
  const c = findCommande(id);
  if (!String(motif || "").trim()) { toast("Le refus du bon de commande exige un motif."); return; }
  const prev = { statut: c.statut, motif: c.motif, jours: c.jours };
  c.statut = "refusee_bc"; c.motif = String(motif).trim(); c.jours = 0;
  logValidation({ dossier: c.ref, action: "Bon de commande refusé", montant: c.montant, motif: c.motif });
  toast(`${c.ref} refusée — bon de commande non conforme, retour à la Direction Commerciale.`);
  closeModal();
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, motif: c.motif, jours: c.jours }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — le refus de ${c.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
export function controleRejeterSeuilDepasse(id: string, motif?: string) {
  const c = findCommande(id);
  if (!String(motif || "").trim()) { toast("Le refus du dépassement exige un motif."); return; }
  const prev = { statut: c.statut, motif: c.motif, jours: c.jours };
  c.statut = "refusee_seuil"; c.motif = String(motif).trim(); c.jours = 0;
  logValidation({ dossier: c.ref, action: "Dépassement de seuil refusé", montant: c.montant, motif: c.motif });
  toast(`${c.ref} refusée par le Contrôle Interne — retour à la Direction Commerciale.`);
  closeModal();
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, motif: c.motif, jours: c.jours }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — le refus de ${c.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
export async function comptableRefuserCommandeClient(
  id: string,
  motif?: string
) {
  const c = findCommande(id);
  const motifFinal = motif?.trim() ?? "";

  if (motifFinal.length < 5) {
    toast("Un motif de refus de 5 caractères minimum est obligatoire.");
    return;
  }

  const { data, error } = await sb.rpc(
    "comptabilite_refuser_commande_client",
    {
      p_commande_id: c.id,
      p_motif: motifFinal,
    }
  );

  if (error || !data?.success) {
    toast(error?.message ?? "Le refus n'a pas pu être enregistré.");
    return;
  }

  c.statut = "refusee_seuil";
  c.motif = motifFinal;
  c.jours = 0;

  closeModal();
  commit();

  toast(`${c.ref} refusée — retour à la Direction Commerciale.`);
}

/* ---- Commandes clients : Opérations ---- */
export function operationsPriseEnCharge(id: string, equipe: string) {
  const c = findCommande(id);
  const prev = { statut: c.statut, equipe: c.equipe, jours: c.jours };
  c.equipe = equipe; c.jours = 0;
  // Circuit carburant : Comptable (seuil) → Opérations (prise en charge) → DG/DGA (validation finale + stock) → Opérations (livraison).
  c.statut = "attente_dg_final";
  toast(`${c.ref} prise en charge par ${equipe} — transmise au DG/DGA pour validation finale.`);
  prevenirDG(`Commande client ${c.ref} — ${c.client || ""} prise en charge, validation DG requise.`);
  closeModal();
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, equipe: c.equipe, jours: c.jours }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — la prise en charge de ${c.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}
/* ---- Commandes clients : Contrôle Interne (anciens dossiers en attente de son avis) ---- */
export function controleValiderCommandeClientVente(id: string) {
  const c = findCommande(id);
  const prev = { statut: c.statut, jours: c.jours, controleValidePar: c.controleValidePar, controleValideLe: c.controleValideLe };
  c.statut = "attente_dg_final"; c.jours = 0;
  c.controleValidePar = currentPerson(); c.controleValideLe = DATA.today;
  toast(`${c.ref} vérifiée par le Contrôle Interne — transmise au DG/DGA pour validation finale.`);
  prevenirDG(`Commande client ${c.ref} — ${c.client || ""} vérifiée par le Contrôle, validation DG requise.`);
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, jours: c.jours, controle_valide_par: c.controleValidePar, controle_valide_le: c.controleValideLe }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — la vérification de ${c.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}
export function controleRejeterCommandeClientVente(id: string, motif?: string) {
  const c = findCommande(id);
  const prev = { statut: c.statut, motif: c.motif, jours: c.jours };
  c.statut = "attente_operations"; c.motif = motif || null; c.jours = 0;
  toast(`${c.ref} refusée par le Contrôle Interne — retour aux Opérations.`);
  closeModal();
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, motif: c.motif, jours: c.jours }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — le refus de ${c.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
export async function dgValiderCommandeClient(id: string) {
  const c = findCommande(id);
  if (c.filiale === FILIALE && c.type === "produit" && c.produitCarburant) {
    const demande = parseLitres(c.quantite);
    const dispo = DATA.stockCarburant[c.produitCarburant] || 0;
    if (demande > dispo) {
      toast(`Validation impossible — stock ${c.produitCarburant} insuffisant (${fmtLitres(dispo)} disponibles pour ${fmtLitres(demande)} demandés).`);
      return;
    }
  }
  const r = currentRole();
  if (workflowServerActive()) {
    const res = await recordWorkflowApproval({
      table: "commandes_clients", recordId: c.id, recordRef: c.ref,
      stage: "customer_order", decision: "approved",
      comment: "Validation finale de la commande",
    });
    if (!res.ok) { toast(res.message); return; }
    c.statut = "en_cours"; c.jours = 0;
    c.valideParDgDga = r.person; c.valideParDgDgaLe = DATA.today;
    c.decisionConfirmeePar = r.person;
    c.decisionConfirmeeProfil = r.label || "";
    c.decisionConfirmeeLe = DATA.today;
    logValidation({ dossier: c.ref, action: "Validation finale de la commande", montant: c.montant });
    toast(`${c.ref} validée par ${r.roleBase === "dga" ? "le DGA" : "le DG"} — transmise aux Opérations pour livraison.`);
    commit();
    return;
  }
  enregistrerConfirmation(c, "commandes_clients");
  const prev = { statut: c.statut, jours: c.jours, valideParDgDga: c.valideParDgDga, valideParDgDgaLe: c.valideParDgDgaLe };
  c.statut = "en_cours"; c.jours = 0;
  c.valideParDgDga = r.person; c.valideParDgDgaLe = DATA.today;
  toast(`${c.ref} validée par ${r.roleBase === "dga" ? "le DGA" : "le DG"} — transmise aux Opérations pour livraison.`);
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, jours: c.jours, valide_par_dg_dga: c.valideParDgDga, valide_par_dg_dga_le: c.valideParDgDgaLe }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — la validation de ${c.ref} n'a pas été enregistrée, réessaie.`); commit(); return; }
    logValidation({ dossier: c.ref, action: "Validation finale de la commande", montant: c.montant });
  });
}
export async function dgRejeterCommandeClient(id: string, motif?: string) {
  const c = findCommande(id);
  if (workflowServerActive()) {
    const res = await recordWorkflowApproval({
      table: "commandes_clients", recordId: c.id, recordRef: c.ref,
      stage: "customer_order", decision: "rejected",
      comment: motif || "Refusée par la Direction Générale",
    });
    if (!res.ok) { toast(res.message); return; }
    c.statut = "refusee_dg"; c.motif = motif || null; c.jours = 0;
    logValidation({ dossier: c.ref, action: "Refus de la commande", montant: c.montant, motif: motif || "" });
    toast(`${c.ref} refusée par la Direction Générale.`);
    closeModal();
    commit();
    return;
  }
  const prev = { statut: c.statut, motif: c.motif, jours: c.jours };
  c.statut = "refusee_dg"; c.motif = motif || null; c.jours = 0;
  toast(`${c.ref} refusée par la Direction Générale.`);
  closeModal();
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut, motif: c.motif, jours: c.jours }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — le refus de ${c.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
export function operationsLivrer(id: string) {
  const c = findCommande(id);
  const prevStatutLivraison = c.statut;
  c.statut = "livree";
  // Fuel orders are invoiced BL by BL (genererFactureClientPourBL), everything else on delivery.
  const estCarburant = (c.objet || "").toLowerCase().includes("carburant");
  if (!estCarburant) genererFactureClientPourCommande(c);
  toast(`${c.ref} livrée / réalisée${estCarburant ? " — facturation transport gérée via les BL." : " — facture générée automatiquement, transmise à la Comptabilité."}`);
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: c.statut }).then((ok) => {
    if (!ok) { c.statut = prevStatutLivraison; toast(`Échec — la livraison de ${c.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

/* ---- Bons de livraison (BL) — 1 citerne = 1 BL ---- */
export function blAjouterCiterne(commandeId: string) {
  const c = findCommande(commandeId);
  const prevCiternes = c.citernes.map((ct: any) => ({ ...ct }));
  const n = c.citernes.length + 1;
  c.citernes.push({ numero: n, ref: `BL-2026-${c.ref.split("-")[2]}-${n}`, quantite: "", statut: "en_attente", livre: false, dateLiquidation: null, dateChargement: null, dateLivraison: null, factureTransportRef: null });
  commit();
  dbUpdate("commandes_clients", c.ref, { citernes: c.citernes }).then((ok) => {
    if (!ok) { c.citernes = prevCiternes; toast(`Échec de l'ajout du BL pour ${c.ref} — rien n'a été enregistré, réessaie.`); commit(); }
  });
}

/** Moves stock for a citerne (sortie on liquidation, entrée on cancellation) and persists everything. */
function mouvementStockCiterne(c: any, ct: any, prevCt: any, sens: "sortie" | "entree", reference: string, echec: string) {
  let stockTouched = false, prevStock: any = null, qte = 0, mvt: any = null;
  if (c.filiale === FILIALE && c.produitCarburant && DATA.stockCarburant[c.produitCarburant] != null) {
    qte = parseInt(ct.quantite, 10) || 0;
    if (qte > 0) {
      stockTouched = true;
      prevStock = DATA.stockCarburant[c.produitCarburant];
      DATA.stockCarburant[c.produitCarburant] += sens === "sortie" ? -qte : qte;
      mvt = { id: uid("mvt"), type: sens, produit: c.produitCarburant, quantite: qte, date: DATA.today, reference, filiale: FILIALE };
      DATA.mouvementsStock = DATA.mouvementsStock || [];
      DATA.mouvementsStock.push(mvt);
    }
  }
  return () => {
    const revert = () => {
      Object.assign(ct, prevCt);
      if (stockTouched) {
        DATA.stockCarburant[c.produitCarburant] = prevStock;
        DATA.mouvementsStock = (DATA.mouvementsStock || []).filter((x: any) => x !== mvt);
      }
      toast(echec);
      commit();
    };
    const steps: Promise<boolean>[] = [];
    if (stockTouched) {
      steps.push(dbInsert("mouvements_stock", { type: sens, produit: c.produitCarburant, quantite: qte, date: DATA.today, reference: mvt.reference, filiale: FILIALE }).then((ins) => { if (ins) mvt.id = ins.id; return !!ins; }));
      steps.push(dbUpdate("stock_carburant", FILIALE, { gasoil: DATA.stockCarburant.Gasoil, essence: DATA.stockCarburant.Essence }));
    }
    steps.push(dbUpdate("commandes_clients", c.ref, { citernes: c.citernes }));
    Promise.all(steps).then((results) => { if (results.some((ok) => !ok)) revert(); });
  };
}

/** Étape 1 — Liquidation : impacte le stock (sortie effective du dépôt), ne veut pas dire livré. */
export function blMarquerLiquidee(commandeId: string, idx: number) {
  const c = findCommande(commandeId);
  const ct = c.citernes[idx];
  if ((ct.statut || "en_attente") !== "en_attente") return;
  const prevCt = { statut: ct.statut, dateLiquidation: ct.dateLiquidation };
  ct.statut = "liquidee";
  ct.dateLiquidation = DATA.today;
  const persist = mouvementStockCiterne(c, ct, prevCt, "sortie", `Liquidation ${ct.ref} — ${c.client}`,
    `Échec de l'enregistrement de la liquidation de ${ct.ref} — rien n'a été sauvegardé, réessaie.`);
  toast(`${ct.ref} marqué liquidé — sortie de stock enregistrée.`);
  commit();
  persist();
}
export function blAnnulerLiquidation(commandeId: string, idx: number) {
  const c = findCommande(commandeId);
  const ct = c.citernes[idx];
  if (ct.statut !== "liquidee") return;
  const prevCt = { statut: ct.statut, dateLiquidation: ct.dateLiquidation };
  ct.statut = "en_attente";
  ct.dateLiquidation = null;
  const persist = mouvementStockCiterne(c, ct, prevCt, "entree", `Annulation liquidation ${ct.ref} — ${c.client}`,
    `Échec de l'annulation de la liquidation de ${ct.ref} — rien n'a été sauvegardé, réessaie.`);
  toast(`${ct.ref} — liquidation annulée, stock recrédité.`);
  commit();
  persist();
}
/** Étape 2 — Chargement : le camion est chargé, en cours de livraison. Aucun impact stock. */
export function blMarquerChargee(commandeId: string, idx: number) {
  const c = findCommande(commandeId);
  const ct = c.citernes[idx];
  if (ct.statut !== "liquidee") return;
  const prevCt = { statut: ct.statut, dateChargement: ct.dateChargement };
  ct.statut = "chargee";
  ct.dateChargement = DATA.today;
  toast(`${ct.ref} marqué chargé — en cours de livraison.`);
  commit();
  dbUpdate("commandes_clients", c.ref, { citernes: c.citernes }).then((ok) => {
    if (!ok) { Object.assign(ct, prevCt); toast(`Échec — le passage en chargement de ${ct.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
export function blRevenirLiquidee(commandeId: string, idx: number) {
  const c = findCommande(commandeId);
  const ct = c.citernes[idx];
  if (ct.statut !== "chargee") return;
  const prevCt = { statut: ct.statut, dateChargement: ct.dateChargement };
  ct.statut = "liquidee";
  ct.dateChargement = null;
  commit();
  dbUpdate("commandes_clients", c.ref, { citernes: c.citernes }).then((ok) => {
    if (!ok) { Object.assign(ct, prevCt); toast(`Échec — le retour au statut liquidé de ${ct.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
/** Étape 3 — Livraison : confirmation de la destination réelle + facturation client. */
export function blToggleLivreClick(commandeId: string, idx: number) {
  const c = findCommande(commandeId);
  const ct = c.citernes[idx];
  if (ct.statut !== "chargee") { toast("Le BL doit d'abord être marqué chargé avant de pouvoir être marqué livré."); return; }
  openDestinationLivraisonModal(commandeId, idx);
}
export function blToggleLivre(commandeId: string, idx: number, destinationReelle?: string, blSigneUrl?: string | null) {
  const c = findCommande(commandeId);
  const ct = c.citernes[idx];
  if (!blSigneUrl && !ct.blSigneUrl) { toast("Le scan du BL signé est obligatoire pour déclarer la livraison."); return; }
  const prevCt = { statut: ct.statut, livre: ct.livre, dateLivraison: ct.dateLivraison, destinationLivree: ct.destinationLivree, destinationConforme: ct.destinationConforme, blSigneUrl: ct.blSigneUrl };
  const prevC = { statut: c.statut };
  ct.statut = "livree";
  ct.livre = true;
  ct.dateLivraison = DATA.today;
  ct.blSigneUrl = blSigneUrl || ct.blSigneUrl;
  if (destinationReelle) {
    ct.destinationLivree = destinationReelle;
    ct.destinationConforme = destinationReelle === (c.destination || "");
  }

  let commandeCompletee = false;
  if (c.statut !== "livree" && commandeCarburantEstComplete(c)) {
    c.statut = "livree";
    commandeCompletee = true;
  }

  commit();
  dbUpdate("commandes_clients", c.ref, { citernes: c.citernes, statut: c.statut }).then((ok) => {
    if (!ok) {
      Object.assign(ct, prevCt);
      Object.assign(c, prevC);
      toast(`Échec de l'enregistrement de la livraison de ${ct.ref} — rien n'a été sauvegardé, réessaie.`);
      commit();
    }
  });
  if (isModalOpen()) closeModal();
  const alerteDestination = ct.destinationLivree && !ct.destinationConforme ? ` ⚠ Destination réelle (${ct.destinationLivree}) différente de la destination initiale (${c.destination || "—"}) — la facturation transport utilisera la destination réelle.` : "";
  toast(`${ct.ref} déclaré livré — facture client générée automatiquement, facture transport disponible côté Comptabilité.${commandeCompletee ? ` ${c.ref} entièrement livrée — commande clôturée.` : ""}${alerteDestination}`);
  genererFactureClientPourBL(c, ct);
}
/** Entièrement livrée = tous les BL livrés et quantité livrée ≥ quantité commandée. */
export function commandeCarburantEstComplete(c: any): boolean {
  const citernes = c.citernes || [];
  if (citernes.length === 0) return false;
  const toutesLivrees = citernes.every((ct: any) => ct.statut === "livree" || ct.livre);
  if (!toutesLivrees) return false;
  const totalCommande = parseLitres(c.quantite) || 0;
  const totalLivre = citernes.reduce((s: number, ct: any) => s + (parseInt(ct.quantite, 10) || 0), 0);
  return totalCommande <= 0 || totalLivre >= totalCommande;
}
/** The referenced invoice must really exist in creances (a failed insert can leave a "ghost" ref). */
export function factureClientExiste(ref: any): boolean {
  return !!ref && (DATA.creances || []).some((cr: any) => cr.ref === ref);
}
function delaiPaiementClient(client: string): number {
  const contrat = contratActifPour(client);
  const clientProfil = DATA.clients[client];
  return contrat ? contrat.delaiPaiementJours : (clientProfil ? clientProfil.echeanceJours : getAppConfig().echeanceClientJours || 30);
}
/** Facture client automatique au prorata de la quantité livrée sur ce BL. */
export function genererFactureClientPourBL(c: any, ct: any) {
  if (factureClientExiste(ct.factureClientRef)) return;
  const totalCommande = parseLitres(c.quantite) || 1;
  const quantiteBL = parseInt(ct.quantite, 10) || 0;
  const montantFacture = Math.round((c.montant || 0) * (quantiteBL / totalCommande));
  if (montantFacture <= 0) return;

  const delaiJours = delaiPaiementClient(c.client);
  const ref = nextRef("FC-2026-", DATA.creances);
  const prixUnitaire = quantiteBL > 0 ? Math.round(montantFacture / quantiteBL) : null;
  const dateFacturation = DATA.today;
  // "a_facturer": waits to be printed by Comptabilité. The official BL number is the one typed from the paper BL.
  const blRefOfficiel = ct.numeroBLReel || ct.ref;
  const newCreance: any = {
    ref, client: c.client, filiale: c.filiale, dateFacturation, echeance: calculerEcheance(delaiJours), montant: montantFacture, retard: 0, statut: "a_facturer",
    produit: c.produitCarburant || null, quantite: quantiteBL || null, prixUnitaire, destination: ct.destinationLivree || c.destination || null, blRef: blRefOfficiel,
  };
  DATA.creances.push(newCreance);
  ct.factureClientRef = ref;
  impacterEncoursClient(c.client, montantFacture);
  commit();
  dbInsert("creances", {
    ref, client: c.client, filiale: c.filiale, date_facturation: dateFacturation, echeance: newCreance.echeance, montant: montantFacture, retard: 0, statut: "a_facturer",
    produit: newCreance.produit, quantite: newCreance.quantite, prix_unitaire: prixUnitaire, destination: newCreance.destination, bl_ref: blRefOfficiel,
  }).then((inserted) => {
    if (inserted) { newCreance.id = inserted.id; }
    else {
      DATA.creances = (DATA.creances || []).filter((x: any) => x !== newCreance);
      ct.factureClientRef = null;
      impacterEncoursClient(c.client, -montantFacture);
      toast(`Échec de l'enregistrement de la facture ${ref} — réessaie de générer la facture pour ${ct.ref}.`);
      commit();
    }
  });
  dbUpdate("commandes_clients", c.ref, { citernes: c.citernes });
}
/** Facture client automatique pour une commande hors carburant, à la livraison. */
export function genererFactureClientPourCommande(c: any) {
  if (factureClientExiste(c.factureClientRef)) return;
  const montantFacture = Math.round(c.montant || 0);
  if (montantFacture <= 0) return;

  const delaiJours = delaiPaiementClient(c.client);
  const ref = nextRef("FC-2026-", DATA.creances);
  const dateFacturation = DATA.today;
  const newCreance: any = {
    ref, client: c.client, filiale: c.filiale, dateFacturation, echeance: calculerEcheance(delaiJours), montant: montantFacture, retard: 0, statut: "a_facturer",
    produit: c.objet || null, quantite: null, prixUnitaire: null, destination: c.destination || null, blRef: c.numeroBlBc || c.ref,
  };
  DATA.creances.push(newCreance);
  c.factureClientRef = ref;
  impacterEncoursClient(c.client, montantFacture);
  dbInsert("creances", {
    ref, client: c.client, filiale: c.filiale, date_facturation: dateFacturation, echeance: newCreance.echeance, montant: montantFacture, retard: 0, statut: "a_facturer",
    produit: newCreance.produit, quantite: null, prix_unitaire: null, destination: newCreance.destination, bl_ref: newCreance.blRef,
  }).then((inserted) => {
    if (inserted) { newCreance.id = inserted.id; }
    else {
      DATA.creances = (DATA.creances || []).filter((x: any) => x !== newCreance);
      c.factureClientRef = null;
      impacterEncoursClient(c.client, -montantFacture);
      toast(`Échec de l'enregistrement de la facture ${ref} — réessaie de générer la facture pour ${c.ref}.`);
      commit();
    }
  });
  dbUpdate("commandes_clients", c.ref, { facture_client_ref: c.factureClientRef });
}
/** Rattrapage — génère les factures manquantes des livraisons déjà effectuées (rejouable sans doublon). */
export function rattraperFacturationLivraisons() {
  let n = 0;
  (DATA.commandesClients || []).forEach((c: any) => {
    const estCarburant = (c.objet || "").toLowerCase().includes("carburant");
    if (estCarburant) {
      (c.citernes || []).forEach((ct: any) => {
        const ctLivree = ct.statut === "livree" || ct.livre;
        if (ctLivree && !factureClientExiste(ct.factureClientRef)) { genererFactureClientPourBL(c, ct); n++; }
      });
    } else if (c.statut === "livree" && !factureClientExiste(c.factureClientRef)) {
      genererFactureClientPourCommande(c); n++;
    }
  });
  commit();
  toast(n > 0 ? `${n} facture${n > 1 ? "s" : ""} manquante${n > 1 ? "s" : ""} générée${n > 1 ? "s" : ""} pour les livraisons déjà effectuées.` : "Aucune facture manquante — tout est déjà à jour.");
}
export function blSupprimerCiterne(commandeId: string, idx: number) {
  const c = findCommande(commandeId);
  const prevCiternes = c.citernes.map((ct: any) => ({ ...ct }));
  c.citernes.splice(idx, 1);
  c.citernes.forEach((ct: any, i: number) => { ct.numero = i + 1; ct.ref = `BL-2026-${c.ref.split("-")[2]}-${i + 1}`; });
  commit();
  dbUpdate("commandes_clients", c.ref, { citernes: c.citernes }).then((ok) => {
    if (!ok) { c.citernes = prevCiternes; toast(`Échec de la suppression du BL pour ${c.ref} — rien n'a été enregistré, réessaie.`); commit(); }
  });
}
let blSaveTimer: any = null;
export function blSetQuantite(commandeId: string, idx: number, val: string) {
  const c = findCommande(commandeId);
  const quantite = parseInt(String(val || "").replace(/\D/g, ""), 10) || 0;
  if (quantite <= 0 || quantite > 40000) {
    toast("Une citerne doit contenir entre 1 et 40 000 litres.");
    return;
  }
  const prevQuantite = c.citernes[idx].quantite;
  c.citernes[idx].quantite = String(quantite);
  commit();
  clearTimeout(blSaveTimer);
  blSaveTimer = setTimeout(() => {
    dbUpdate("commandes_clients", c.ref, { citernes: c.citernes }).then((ok) => {
      if (!ok) {
        c.citernes[idx].quantite = prevQuantite;
        toast(`Échec de l'enregistrement de la quantité pour ${c.citernes[idx].ref} — rien n'a été sauvegardé, réessaie.`);
        commit();
      }
    });
  }, 500);
}
export function blQuantiteTotale(c: any): number {
  const m = String(c.quantite || "").match(/[\d\s]+/);
  return m ? parseInt(m[0].replace(/\s/g, ""), 10) || 0 : 0;
}
export function blQuantiteRepartie(c: any): number {
  return (c.citernes || []).reduce((s: number, ct: any) => s + (parseInt(ct.quantite, 10) || 0), 0);
}
export function blReporterReliquat(commandeId: string, nouvelleRef: string) {
  toast(`Reliquat reporté sur ${nouvelleRef}, en accord avec le client.`);
  closeModal();
  openBLModal(commandeId);
}
export function blSetChamp(commandeId: string, idx: number, champ: string, val: string) {
  const c = findCommande(commandeId);
  c.citernes[idx][champ] = val;
  clearTimeout(blSaveTimer);
  blSaveTimer = setTimeout(() => dbUpdate("commandes_clients", c.ref, { citernes: c.citernes }), 500);
}
export function regimeDouanier(regime: any): string | null {
  const r = String(regime || "").toUpperCase();
  if (r.includes("SPIC")) return "4072-713";
  if (r.includes("CDM")) return "4072-346";
  if (r.includes("BELAIR")) return "4072-319";
  if (r.includes("TTC")) return "4072-000";
  return null;
}
export function blImprimer(commandeId: string, idx: number) {
  const c = findCommande(commandeId);
  const ct = c.citernes[idx];
  const e = escapeHtml;
  const clientProfil = DATA.clients[c.client] || {};
  const transporteurNom = ct.transporteurNom || (c.transporteur === "client" ? "" : c.transporteur === "enregistre" ? (c.transporteursNoms || []).join(", ") : "Interne");
  const chauffeur = ct.chauffeur || (c.transporteur === "client" ? c.chauffeur : "");
  const camion = ct.camion || (c.transporteur === "client" ? c.camion : "");
  const telephoneChauffeur = ct.telephoneChauffeur || "";
  const refCourte = c.produitCarburant === "Essence" ? "ESS" : "GO";
  const destinationPerequation = ct.destinationLivree || c.destination || "";
  const lieuLivraisonVal = c.lieuLivraison || "";
  const depotChargement = ct.depotChargement || "SGP Conakry";
  const numeroBLReel = ct.numeroBLReel || "";
  const regimeDouanierVal = regimeDouanier(c.regime);
  const now = new Date();
  const dateHeureImpression = `${dateDuJourFR().split(" ").slice(1).join(" ")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const warn = `<span class="warn">⚠ à renseigner</span>`;
  printHtml(`
    <html><head><meta charset="utf-8"><title>${e(numeroBLReel || ct.ref)}</title><style>
      body{font-family:Arial,Helvetica,sans-serif;padding:24px;color:#1a2133;font-size:12px;}
      .topline{display:flex;justify-content:space-between;font-size:10px;color:#555;margin-bottom:10px;}
      h1{text-align:center;font-size:14px;margin:0 0 16px;}
      table{width:100%;border-collapse:collapse;margin-bottom:16px;}
      td, th{border:1px solid #333;padding:6px 10px;vertical-align:top;font-size:11.5px;}
      .lbl{font-weight:700;background:#f4f4f4;width:22%;}
      .warn{color:#a15c00;}
      .section-title{text-align:center;font-weight:700;background:#eee;padding:4px;border:1px solid #333;font-size:11px;}
      .visas td{height:70px;vertical-align:top;font-weight:700;}
    </style></head><body onload="window.print()">
      <div class="topline"><span>${e(dateHeureImpression)}</span><span>${numeroBLReel ? e(numeroBLReel) : `Réf. interne ${e(ct.ref)}`}</span></div>
      <h1>BON DE LIVRAISON — DC ENERGY</h1>
      <table>
        <tr><td class="lbl">DATE</td><td>${e(DATA.today.split(",")[0] || DATA.today)}</td><td class="lbl">DEPOT DE CHARGEMENT</td><td>${e(depotChargement)}</td></tr>
        <tr><td class="lbl">N° du BL</td><td>${numeroBLReel ? e(numeroBLReel) : `<span class="warn">⚠ à renseigner (N° BL réel non saisi)</span>`}</td><td class="lbl">REGIME DOUANIER</td><td>${regimeDouanierVal ? e(regimeDouanierVal) : warn}</td></tr>
        <tr><td class="lbl">CLIENT</td><td>${e(c.client)}</td><td class="lbl">DESTINATION</td><td>${destinationPerequation ? e(destinationPerequation) : warn}</td></tr>
        <tr><td class="lbl">TEL CLIENT</td><td>${clientProfil.telephone ? e(clientProfil.telephone) : warn}</td><td class="lbl">LIEU DE LIVRAISON</td><td>${lieuLivraisonVal ? e(lieuLivraisonVal) : warn}</td></tr>
      </table>
      <table>
        <tr><td class="section-title" colspan="4">REFERENCES</td></tr>
        <tr><td class="lbl">REFERENCE</td><td class="lbl">PRODUIT</td><td class="lbl">QUANTITE</td><td class="lbl">UNITE</td></tr>
        <tr><td>${refCourte}</td><td>${e(c.produitCarburant || "—")}</td><td>${ct.quantite ? Number(ct.quantite).toLocaleString("fr-FR") : "—"}</td><td>LITRE</td></tr>
      </table>
      <table>
        <tr><td class="lbl">TRANSPORTEUR</td><td>${transporteurNom ? e(transporteurNom) : warn}</td><td class="lbl">CHAUFFEUR</td><td>${chauffeur ? e(chauffeur) : warn}</td></tr>
        <tr><td class="lbl">IMATRICULATION</td><td>${camion ? e(camion) : warn}</td><td class="lbl">TELEPHONE</td><td>${telephoneChauffeur ? e(telephoneChauffeur) : warn}</td></tr>
      </table>
      <table>
        <tr><td class="section-title" colspan="4">VALIDATION</td></tr>
        <tr><td class="lbl">DC ENERGY</td><td class="lbl">SGP</td><td class="lbl">DOUANE</td><td class="lbl">OBSERVATION CLIENT</td></tr>
        <tr class="visas"><td></td><td></td><td></td><td></td></tr>
      </table>
    </body></html>`);
}

/* ---- Opportunités ---- */
export async function opportuniteAvancer(id: string) {
  const o = DATA.opportunites.find((x: any) => x.id === id);
  if (o.etape === "prospection") {
    const prev = { etape: o.etape, sansReponse: o.sansReponse };
    o.etape = "devis_envoye"; o.sansReponse = 0;
    toast(`${o.ref} — facture proforma envoyée au client.`);
    commit();
    dbUpdate("opportunites", o.ref, { etape: o.etape, sans_reponse: o.sansReponse }).then((ok) => {
      if (!ok) { Object.assign(o, prev); toast(`Échec — l'avancement de ${o.ref} n'a pas été enregistré, réessaie.`); commit(); }
    });
  } else if (o.etape === "negociation") {
    const prevEtape = o.etape;
    o.etape = "gagne";
    toast(`${o.ref} — contrat signé ! Transmission automatique à la Comptabilité pour facturation.`);
    commit();
    dbUpdate("opportunites", o.ref, { etape: o.etape }).then((ok) => {
      if (!ok) { o.etape = prevEtape; toast(`Échec — le passage en « gagné » de ${o.ref} n'a pas été enregistré, réessaie.`); commit(); }
    });
    if (!o.transmis) {
      o.transmis = true;
      const ref = nextRef("FC-2026-", DATA.creances);
      const montant = Math.round(o.montant * 0.35);
      const newCreance: any = { ref, client: o.client, filiale: o.filiale, echeance: "à définir", montant, retard: 0, statut: "a_echoir" };
      DATA.creances.push(newCreance);
      impacterEncoursClient(o.client, montant);
      commit();
      dbUpdate("opportunites", o.ref, { transmis: true }).then((ok) => {
        if (!ok) { o.transmis = false; toast(`Échec — le marquage « transmis » de ${o.ref} n'a pas été enregistré, réessaie.`); commit(); }
      });
      const inserted = await dbInsert("creances", { ref, client: o.client, filiale: o.filiale, echeance: "à définir", montant, retard: 0, statut: "a_echoir" });
      if (inserted) { newCreance.id = inserted.id; }
      else {
        DATA.creances = (DATA.creances || []).filter((x: any) => x !== newCreance);
        impacterEncoursClient(o.client, -montant);
        toast(`Échec de l'enregistrement de la facture ${ref} — réessaie de faire avancer l'opportunité ${o.ref}.`);
        commit();
      }
    }
  }
}
export function opportuniteRelancer(id: string) {
  const o = DATA.opportunites.find((x: any) => x.id === id);
  const prev = { sansReponse: o.sansReponse, relance: o.relance };
  o.sansReponse = 0; o.relance = true;
  toast(`Relance envoyée au client pour ${o.ref}.`);
  commit();
  dbUpdate("opportunites", o.ref, { sans_reponse: 0, relance: true }).then((ok) => {
    if (!ok) { Object.assign(o, prev); toast(`Échec — la relance de ${o.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

/* ---- Suppressions ---- */
export function supprimerCommandeClient(id: string) {
  const c = findCommande(id);
  if (!c) return;
  confirmerSuppression(`Supprimer la commande « ${c.ref} — ${c.client} » ?`, "Les factures déjà générées à partir de cette commande resteront dans l'historique.", () => {
    supprimerDeCollection("commandesClients", id, { label: `Commande ${c.ref}`, dbTable: "commandes_clients", dbRefField: "ref", dbRefCol: "ref" });
  });
}
export function supprimerOpportunite(id: string, ref: string) {
  const o = DATA.opportunites.find((x: any) => x.id === id);
  if (!o) return;
  confirmerSuppression(`Supprimer l'opportunité « ${ref} — ${o.client} » ?`, "", () => {
    supprimerDeCollection("opportunites", id, { label: `Opportunité ${ref}`, dbTable: "opportunites", dbRefField: "ref", dbRefCol: "ref" });
  });
}

/** Transporteurs (enregistrés) d'une commande dont le quitus fiscal a expiré. */
export function commandeTransporteursBloques(c: any): string[] {
  if (c.transporteur !== "enregistre" || !(c.transporteursNoms || []).length) return [];
  return (c.transporteursNoms || []).filter((nom: string) => {
    const t = (DATA.fournisseursTransport || []).find((x: any) => `${x.nom}${x.prenom ? " " + x.prenom : ""}` === nom);
    return t && transporteurBloque(t);
  });
}
