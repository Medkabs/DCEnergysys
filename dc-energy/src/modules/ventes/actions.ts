import { getAppConfig } from "@/store/appConfig";
import { DATA, commit, loadAll } from "@/store/data";
import { currentPerson, currentRole } from "@/store/session";
import { dbDelete, dbInsert, dbUpdate, sb } from "@/lib/db";
import { toast, closeModal, confirmerSuppression, isModalOpen } from "@/lib/ui";
import { printHtml } from "@/lib/documents";
import { ENTREPRISE, FILIALE, publicAssetUrl } from "@/lib/config";
import { calculerEcheance } from "@/lib/statuts";
import { dateDuJourFR, escapeHtml, fmtLitres, nextRef, parseLitres, todayISOGuinee, uid } from "@/lib/format";
import { contratActifPour } from "@/modules/commercial";
import { transporteurBloque } from "@/modules/achats";
import { enregistrerConfirmation } from "@/modules/dg/decision";
import { controleNePeutPasDecider, logValidation } from "@/modules/manuel/manuelViews";
import { recordWorkflowApproval, workflowServerActive } from "@/lib/workflowApproval";
import { openBLModal, openDestinationLivraisonModal } from "./modals";
import { prevenirDG } from "@/lib/notifierDG";
import { controleSeuilsCommande } from "@/store/clientSettings";

function findCommande(id: string): any {
  return DATA.commandesClients.find((x: any) => x.id === id);
}

function ajusterEncoursClientLocal(clientName: string, delta: number) {
  const client = DATA.clients?.[clientName];
  if (!client) return;

  client.encours = Math.max(
    0,
    Math.round((Number(client.encours) || 0) + delta)
  );

  commit();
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
export async function comptableConfirmerCommandeClient(id: string, justification?: string) {
  const c = findCommande(id);
  const controle = controleSeuilsCommande(c);
  const texte = String(justification ?? "").trim();

  if (controle.depasse && texte.length < 10) {
    toast("Une justification d'au moins 10 caractères est obligatoire pour valider un dépassement de seuil.");
    return;
  }

  if (controle.depasse) {
    const prevJustif = c.justificationSeuil;
    c.justificationSeuil = texte;
    commit();
    const justifOk = await dbUpdate("commandes_clients", c.ref, { justification_seuil: texte });
    if (!justifOk) {
      c.justificationSeuil = prevJustif;
      commit();
      return;
    }
  }

  const prev = {
    statut: c.statut,
    jours: c.jours,
    comptableSeuilValidePar: c.comptableSeuilValidePar,
    comptableSeuilValideLe: c.comptableSeuilValideLe,
  };

  c.statut = "attente_dg_final";
  c.jours = 0;
  c.comptableSeuilValidePar = currentPerson();
  c.comptableSeuilValideLe = todayISOGuinee();

  toast(controle.depasse
    ? `${c.ref} — dépassement justifié, transmis au DG/DGA pour validation.`
    : `${c.ref} confirmée — transmise au DG/DGA pour validation finale.`);

  closeModal();
  commit();

  const ok = await dbUpdate("commandes_clients", c.ref, {
    statut: c.statut,
    jours: c.jours,
    ...(controle.depasse ? { justification_seuil: texte } : {}),
    comptable_seuil_valide_par: c.comptableSeuilValidePar,
    comptable_seuil_valide_le: c.comptableSeuilValideLe,
  });
  if (!ok) {
    Object.assign(c, prev);
    toast(`Échec — la confirmation de ${c.ref} n'a pas été enregistrée, réessaie.`);
    commit();
  }
}
/** Dépassement de seuil : la justification est déjà enregistrée, puis la validation comptable part au DG/DGA. */
export function comptableTransmettreDepassementSeuil(id: string, justification?: string) {
  return comptableConfirmerCommandeClient(id, justification);
}
export function controleValiderSeuilDepasse(_id: string) {
  toast("Le Contrôle Interne ne valide plus les dépassements de seuil. La Comptabilité justifie, puis le DG/DGA valide.");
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

  c.equipe = equipe;
  c.jours = 0;

  // Le DG/DGA a déjà validé la commande.
  // La prise en charge ne nécessite aucune deuxième validation.
  c.statut = "en_cours";

  closeModal();
  commit();

  dbUpdate("commandes_clients", c.ref, {
    statut: "en_cours",
    equipe: c.equipe,
    jours: c.jours,
  }).then((ok) => {
    if (!ok) {
      Object.assign(c, prev);
      toast(`Échec — la prise en charge de ${c.ref} n'a pas été enregistrée, réessaie.`);
      commit();
      return;
    }

    toast(`${c.ref} prise en charge par ${equipe}. Ajoutez les citernes pour générer les BL.`);
    commit();
    const carburant =
      (c.objet || "").toLowerCase().includes("carburant") ||
      ["gasoil", "essence"].includes(String(c.produitCarburant || "").toLowerCase());
    if (carburant) openBLModal(c.id);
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
    c.statut = "attente_operations"; c.jours = 0;
    c.valideParDgDga = r.person; c.valideParDgDgaLe = DATA.today;
    c.decisionConfirmeePar = r.person;
    c.decisionConfirmeeProfil = r.label || "";
    c.decisionConfirmeeLe = DATA.today;
    logValidation({ dossier: c.ref, action: "Validation finale de la commande", montant: c.montant });
    toast(`${c.ref} validée par ${r.roleBase === "dga" ? "le DGA" : "le DG"} — transmise au Directeur des Opérations pour prise en charge.`);
    commit();
    return;
  }
  enregistrerConfirmation(c, "commandes_clients");
  const prev = { statut: c.statut, jours: c.jours, valideParDgDga: c.valideParDgDga, valideParDgDgaLe: c.valideParDgDgaLe };
  c.statut = "attente_operations"; c.jours = 0;
  c.valideParDgDga = r.person; c.valideParDgDgaLe = DATA.today;
  toast(`${c.ref} validée par ${r.roleBase === "dga" ? "le DGA" : "le DG"} — transmise au Directeur des Opérations pour prise en charge.`);
  commit();
  dbUpdate("commandes_clients", c.ref, { statut: "attente_operations", jours: c.jours, valide_par_dg_dga: c.valideParDgDga, valide_par_dg_dga_le: c.valideParDgDgaLe }).then((ok) => {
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

  const estCarburant =
    (c.objet || "").toLowerCase().includes("carburant") ||
    ["gasoil", "essence"].includes(
      (c.produitCarburant || "").toLowerCase()
    );

  if (estCarburant) {
    toast(
      `${c.ref} : livraison directe interdite. ` +
      `Crée les citernes et traite les BL individuellement.`
    );
    return;
  }

  if (c.statut !== "en_cours") {
    toast("Cette commande n'est pas en cours d'exécution.");
    return;
  }

  const prevStatutLivraison = c.statut;

  c.statut = "livree";
  genererFactureClientPourCommande(c);

  toast(
    `${c.ref} livrée / réalisée — facture client générée. Le transport sera facturé par la Comptabilité; l'autorisation de paiement ira directement au Contrôle Interne.`
  );

  commit();

  dbUpdate("commandes_clients", c.ref, { statut: c.statut }).then((ok) => {
    if (!ok) {
      c.statut = prevStatutLivraison;
      toast(`Échec — la livraison de ${c.ref} n'a pas été enregistrée, réessaie.`);
      commit();
    }
  });
}

/* ---- Bons de livraison (BL) — 1 citerne = 1 BL ---- */
function codeCommandePourBL(ref: string): string | null {
  const segments = String(ref || "").split("-").filter(Boolean);
  return segments.length >= 3 ? segments[2] : segments[segments.length - 1] || null;
}

function referenceInterneBL(codeCommande: string, numero: number): string {
  return `BL-2026-${codeCommande}-${numero}`;
}

export function blAjouterCiterne(commandeId: string) {
  const c = findCommande(commandeId);
  const codeCommande = codeCommandePourBL(c.ref);
  if (!codeCommande) {
    toast(`Impossible de créer un BL : référence de commande invalide (${c.ref || "vide"}).`);
    return;
  }
  const prevCiternes = c.citernes.map((ct: any) => ({ ...ct }));
  const n = c.citernes.length + 1;
  c.citernes.push({ numero: n, ref: referenceInterneBL(codeCommande, n), quantite: "", statut: "en_attente", livre: false, dateLiquidation: null, dateChargement: null, dateLivraison: null, factureTransportRef: null });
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
/** Étape 3 — Départ : la citerne chargée est en cours de livraison. */
export function blMarquerEnLivraison(commandeId: string, idx: number) {
  const c = findCommande(commandeId);
  const ct = c.citernes[idx];
  if (ct.statut !== "chargee") return;
  const prevCt = { statut: ct.statut, dateDepart: ct.dateDepart };
  ct.statut = "en_livraison";
  ct.dateDepart = DATA.today;
  toast(`${ct.ref} — en cours de livraison.`);
  commit();
  dbUpdate("commandes_clients", c.ref, { citernes: c.citernes }).then((ok) => {
    if (!ok) { Object.assign(ct, prevCt); toast(`Échec — le départ de ${ct.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
export function blRevenirChargee(commandeId: string, idx: number) {
  const c = findCommande(commandeId);
  const ct = c.citernes[idx];
  if (ct.statut !== "en_livraison") return;
  const prevCt = { statut: ct.statut, dateDepart: ct.dateDepart };
  ct.statut = "chargee";
  ct.dateDepart = null;
  commit();
  dbUpdate("commandes_clients", c.ref, { citernes: c.citernes }).then((ok) => {
    if (!ok) { Object.assign(ct, prevCt); toast(`Échec — le retour au statut chargé de ${ct.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
/** Étape 4 — Livraison : confirmation de la destination réelle + facturation client. */
export function blToggleLivreClick(commandeId: string, idx: number) {
  const c = findCommande(commandeId);
  const ct = c.citernes[idx];
  if (ct.statut !== "en_livraison") { toast("Le BL doit d'abord être marqué en cours de livraison."); return; }
  openDestinationLivraisonModal(commandeId, idx);
}
function parseLitresPrecise(value: any): number | null {
  const normalized = String(value ?? "").replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}
export function blToggleLivre(
  commandeId: string,
  idx: number,
  destinationReelle: string,
  blSigneUrl: string,
  quantiteLivree: string
) {
  const c = findCommande(commandeId);
  const ct = c.citernes[idx];
  if (!blSigneUrl && !ct.blSigneUrl) { toast("Le scan du BL signé est obligatoire pour déclarer la livraison."); return; }
  const quantiteLivreeValidee = parseLitresPrecise(quantiteLivree);
  if (quantiteLivreeValidee == null || quantiteLivreeValidee <= 0 || quantiteLivreeValidee > 40000) {
    toast("La quantité réellement livrée doit être comprise entre 1 et 40 000 litres.");
    return;
  }
  const prevCt = { statut: ct.statut, livre: ct.livre, dateLivraison: ct.dateLivraison, destinationLivree: ct.destinationLivree, destinationConforme: ct.destinationConforme, blSigneUrl: ct.blSigneUrl, quantiteLivree: ct.quantiteLivree };
  const prevC = { statut: c.statut };
  ct.statut = "livree";
  ct.livre = true;
  ct.dateLivraison = DATA.today;
  ct.blSigneUrl = blSigneUrl || ct.blSigneUrl;
  ct.quantiteLivree = String(quantiteLivreeValidee);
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
  dbUpdate("commandes_clients", c.ref, { citernes: c.citernes, statut: c.statut }).then(async (ok) => {
    if (!ok) {
      Object.assign(ct, prevCt);
      Object.assign(c, prevC);
      toast(`Échec de l'enregistrement de la livraison de ${ct.ref} — rien n'a été sauvegardé, réessaie.`);
      commit();
      return;
    }

    if (isModalOpen()) closeModal();
    await genererFactureClientPourBL(c, ct);

    const alerteDestination =
      ct.destinationLivree && !ct.destinationConforme
        ? ` ⚠ Destination réelle (${ct.destinationLivree}) différente de la destination initiale (${c.destination || "—"}) — la facturation transport utilisera la destination réelle.`
        : "";
    toast(
      `${ct.ref} déclaré livré — facture client en attente chez le Commercial. Le BL est transmis à la Comptabilité pour facturation consolidée du transport.${commandeCompletee ? ` ${c.ref} entièrement livrée — commande clôturée.` : ""}${alerteDestination}`
    );
  });
}
/** Entièrement livrée = tous les BL livrés et quantité livrée ≥ quantité commandée. */
export function commandeCarburantEstComplete(c: any): boolean {
  const citernes = c.citernes || [];
  if (citernes.length === 0) return false;
  const toutesLivrees = citernes.every((ct: any) => ct.statut === "livree" || ct.livre);
  if (!toutesLivrees) return false;
  const totalCommande = parseLitresPrecise(c.quantite) || 0;
  const totalLivre = citernes.reduce(
    (s: number, ct: any) =>
      s + (parseLitresPrecise(ct.quantiteLivree ?? ct.quantite) || 0),
    0
  );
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
/** Facture client d'un BL : PostgreSQL génère la référence, le client et la date. */
export async function genererFactureClientPourBL(c: any, ct: any) {
  if (!c?.id || !ct?.ref) {
    toast("Commande ou référence BL manquante.");
    return;
  }

  const { data, error } = await sb.rpc(
    "dce_generer_facture_client_bl",
    {
      p_commande_id: c.id,
      p_bl_interne_ref: ct.ref,
    }
  );

  if (error) {
    toast(`Échec de facturation du BL ${ct.ref} : ${error.message}`);
    return;
  }

  if (!data?.success || !data?.facture_ref) {
    toast(`La facture du BL ${ct.ref} n'a pas été confirmée.`);
    return;
  }

  await loadAll();

  toast(
    data.already_exists
      ? `Le BL ${ct.ref} possède déjà la facture client ${data.facture_ref}.`
      : `Facture client ${data.facture_ref} créée avec succès.`
  );
}
/** Facture client automatique pour une commande hors carburant, à la livraison. */
export function genererFactureClientPourCommande(c: any) {
  if (factureClientExiste(c.factureClientRef)) return;
  const montantFacture = Math.round(c.montant || 0);
  if (montantFacture <= 0) return;

  const clientId = DATA.clients?.[c.client]?.id;
  if (!clientId) {
    toast(`Facturation impossible : client « ${c.client} » introuvable.`);
    return;
  }

  const delaiJours = delaiPaiementClient(c.client);
  const ref = nextRef("FC-2026-", DATA.creances);
  const dateFacturation = DATA.today;
  const newCreance: any = {
    ref, client: c.client, clientId, filiale: c.filiale, dateFacturation, echeance: calculerEcheance(delaiJours), montant: montantFacture, retard: 0, statut: "a_facturer",
    produit: c.objet || null, quantite: null, prixUnitaire: null, destination: c.destination || null, blRef: c.numeroBlBc || c.ref,
  };
  DATA.creances.push(newCreance);
  c.factureClientRef = ref;
  dbInsert("creances", {
    ref, client: c.client, client_id: clientId, filiale: c.filiale, date_facturation: dateFacturation, echeance: newCreance.echeance, montant: montantFacture, retard: 0, statut: "a_facturer",
    produit: newCreance.produit, quantite: null, prix_unitaire: null, destination: newCreance.destination, bl_ref: newCreance.blRef,
  }).then((inserted) => {
    if (inserted) {
      newCreance.id = inserted.id;
      ajusterEncoursClientLocal(c.client, montantFacture);
    }
    else {
      DATA.creances = (DATA.creances || []).filter((x: any) => x !== newCreance);
      c.factureClientRef = null;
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
    } else if (c.statut === "livree") {
      if (!factureClientExiste(c.factureClientRef)) { genererFactureClientPourCommande(c); n++; }
    }
  });
  commit();
  toast(n > 0 ? `${n} facture${n > 1 ? "s" : ""} manquante${n > 1 ? "s" : ""} générée${n > 1 ? "s" : ""} pour les livraisons déjà effectuées.` : "Aucune facture manquante — tout est déjà à jour.");
}
export function blSupprimerCiterne(commandeId: string, idx: number) {
  const c = findCommande(commandeId);
  const codeCommande = codeCommandePourBL(c.ref);
  if (!codeCommande) {
    toast(`Impossible de renuméroter les BL : référence de commande invalide (${c.ref || "vide"}).`);
    return;
  }
  const prevCiternes = c.citernes.map((ct: any) => ({ ...ct }));
  c.citernes.splice(idx, 1);
  c.citernes.forEach((ct: any, i: number) => { ct.numero = i + 1; ct.ref = referenceInterneBL(codeCommande, i + 1); });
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
/** Quantité commandée, quantité déjà livrée et citernes livrées — affiché en permanence. */
export function avancementLivraison(c: any) {
  const commandee = blQuantiteTotale(c);
  const citernes = (c.citernes || []).filter((ct: any) => parseInt(ct.quantite, 10) > 0);
  const livrees = citernes.filter((ct: any) => ct.statut === "livree" || ct.livre);
  const livree = livrees.reduce((s: number, ct: any) => s + (parseLitresPrecise(ct.quantiteLivree ?? ct.quantite) || 0), 0);
  return { commandee, livree, citernes: citernes.length, citernesLivrees: livrees.length };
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
  const dateBL = ct.dateChargement || DATA.today;
  const logoUrl = new URL(publicAssetUrl("dc-energy-logo-clear.png"), window.location.origin).href;
  const telephonesEntreprise = ENTREPRISE.tel.split(" / ").map(e).join("<br/>");
  const warn = `<span class="warn">À renseigner</span>`;
  printHtml(`
    <!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${e(numeroBLReel || ct.ref)}</title><style>
      @page{size:A4 portrait;margin:0}
      *{box-sizing:border-box}
      body{margin:0;background:#fff;color:#263449;font-family:Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
      .sheet{position:relative;width:210mm;min-height:297mm;margin:0 auto;padding:11mm 13mm 9mm;overflow:hidden}
      .content{position:relative;z-index:1;display:flex;flex-direction:column;min-height:277mm}
      .watermark{position:absolute;z-index:0;left:50%;top:54%;transform:translate(-50%,-50%) rotate(-34deg);white-space:nowrap;color:rgba(71,85,105,.055);font-size:58pt;font-weight:800;letter-spacing:5px}
      .header{height:43mm;display:flex;align-items:flex-start;justify-content:space-between}
      .logo-box{width:29mm;height:34mm;padding:1mm;background:#171717;display:flex;align-items:center;justify-content:center;overflow:hidden}
      .logo{display:block;width:100%;height:100%;object-fit:cover;object-position:center top}
      .tagline{margin-top:4mm;font-size:11pt;color:#687386;letter-spacing:.15px}
      .details{display:grid;grid-template-columns:1fr 1fr;gap:16mm;margin-top:8mm}
      table{border-collapse:collapse}
      .detail-table{width:100%;table-layout:fixed}
      .detail-table th,.detail-table td,.ref-table th,.ref-table td,.transport-table th,.transport-table td,.validation th,.validation td{border:1px solid #667085;padding:3.2mm 2.5mm;vertical-align:middle;font-size:9.5pt}
      .detail-table th,.transport-table th{width:46%;text-align:left;font-weight:700}
      .detail-table td,.transport-table td{font-weight:600}
      .section-title{text-align:center;font-size:10pt;font-weight:700;letter-spacing:.5px;margin-bottom:2mm}
      .references{width:82%;margin:12mm auto 15mm}
      .ref-table{width:100%;table-layout:fixed}
      .ref-table th{text-align:center;font-weight:700}
      .ref-table td{text-align:center;height:15mm;font-weight:600}
      .transport{display:grid;grid-template-columns:1.15fr .85fr;gap:16mm;margin-bottom:10mm}
      .transport-table{width:100%;table-layout:fixed}
      .validation{margin-top:0}
      .validation table{width:100%;table-layout:fixed}
      .validation th{text-align:center;font-weight:700}
      .validation td{height:39mm;vertical-align:top}
      .warn{color:#9a5b00;font-weight:600}
      .footer{margin-top:auto;padding-top:7mm;display:grid;grid-template-columns:1fr 1.25fr 1fr;gap:5mm;align-items:end;color:#626c7b;font-size:8pt;line-height:1.45}
      .footer>div:nth-child(2){text-align:center}
      .footer>div:last-child{text-align:right}
      .company{font-weight:700;color:#344054}
      @media screen{
        body{background:#e9edf2;padding:12px 0}
        .sheet{box-shadow:0 2px 18px rgba(16,24,40,.16)}
      }
      @media print{
        .sheet{margin:0;width:210mm;min-height:297mm;height:297mm}
      }
    </style></head><body onload="window.print()">
      <main class="sheet">
        <div class="watermark" aria-hidden="true">DC ENERGY</div>
        <div class="content">
          <header class="header">
            <div class="logo-box"><img class="logo" src="${e(logoUrl)}" alt="DC Energy"/></div>
            <div class="tagline">Énergie, transport et fiabilité à chaque étape</div>
          </header>
          <section class="details">
            <table class="detail-table">
              <tbody>
                <tr><th>DATE</th><td>${e(dateBL)}</td></tr>
                <tr><th>N° DU BL</th><td>${numeroBLReel ? e(numeroBLReel) : warn}</td></tr>
                <tr><th>CLIENT</th><td>${e(c.client)}</td></tr>
                <tr><th>TÉL. CLIENT</th><td>${clientProfil.telephone ? e(clientProfil.telephone) : warn}</td></tr>
              </tbody>
            </table>
            <table class="detail-table">
              <tbody>
                <tr><th>DÉPÔT DE CHARGEMENT</th><td>${e(depotChargement)}</td></tr>
                <tr><th>RÉGIME DOUANIER</th><td>${regimeDouanierVal ? e(regimeDouanierVal) : warn}</td></tr>
                <tr><th>DESTINATION</th><td>${destinationPerequation ? e(destinationPerequation) : warn}</td></tr>
                <tr><th>LIEU DE LIVRAISON</th><td>${lieuLivraisonVal ? e(lieuLivraisonVal) : warn}</td></tr>
              </tbody>
            </table>
          </section>
          <section class="references">
            <div class="section-title">RÉFÉRENCES</div>
            <table class="ref-table">
              <thead><tr><th>RÉFÉRENCE</th><th>PRODUIT</th><th>QUANTITÉ</th><th>UNITÉ</th></tr></thead>
              <tbody><tr><td>${e(refCourte)}</td><td>${e(c.produitCarburant || "—")}</td><td>${ct.quantite ? Number(ct.quantite).toLocaleString("fr-FR") : "—"}</td><td>LITRE</td></tr></tbody>
            </table>
          </section>
          <section class="transport">
            <table class="transport-table">
              <tbody>
                <tr><th>TRANSPORTEUR</th><td>${transporteurNom ? e(transporteurNom) : warn}</td></tr>
                <tr><th>IMMATRICULATION</th><td>${camion ? e(camion) : warn}</td></tr>
              </tbody>
            </table>
            <table class="transport-table">
              <tbody>
                <tr><th>CHAUFFEUR</th><td>${chauffeur ? e(chauffeur) : warn}</td></tr>
                <tr><th>TÉLÉPHONE</th><td>${telephoneChauffeur ? e(telephoneChauffeur) : warn}</td></tr>
              </tbody>
            </table>
          </section>
          <section class="validation">
            <div class="section-title">VALIDATION</div>
            <table>
              <thead><tr><th>DC ENERGY</th><th>SGP</th><th>DOUANE</th><th>OBSERVATION CLIENT</th></tr></thead>
              <tbody><tr><td></td><td></td><td></td><td></td></tr></tbody>
            </table>
          </section>
          <footer class="footer">
            <div><div>Téléphone</div><div>${telephonesEntreprise}</div></div>
            <div>
              <div class="company">${e(ENTREPRISE.raisonSociale)}</div>
              <div>CAPITAL : ${e(ENTREPRISE.capital)} · ${e(ENTREPRISE.rccm)}</div>
              <div>N° NIF : ${e(ENTREPRISE.nif)} · CLÉ : ${e(ENTREPRISE.cle)}</div>
            </div>
            <div>
              <div>Siège social</div>
              <div>${e(ENTREPRISE.siege)}</div>
              <div>${e(ENTREPRISE.email)}</div>
            </div>
          </footer>
        </div>
      </main>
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
    const clientId = DATA.clients?.[o.client]?.id;
    if (!clientId) {
      toast(`Facturation impossible : client « ${o.client} » introuvable.`);
      return;
    }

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
      const newCreance: any = { ref, client: o.client, clientId, filiale: o.filiale, echeance: "à définir", montant, retard: 0, statut: "a_echoir" };
      DATA.creances.push(newCreance);
      commit();
      dbUpdate("opportunites", o.ref, { transmis: true }).then((ok) => {
        if (!ok) { o.transmis = false; toast(`Échec — le marquage « transmis » de ${o.ref} n'a pas été enregistré, réessaie.`); commit(); }
      });
      const inserted = await dbInsert("creances", { ref, client: o.client, client_id: clientId, filiale: o.filiale, echeance: "à définir", montant, retard: 0, statut: "a_echoir" });
      if (inserted) {
        newCreance.id = inserted.id;
        ajusterEncoursClientLocal(o.client, montant);
      }
      else {
        DATA.creances = (DATA.creances || []).filter((x: any) => x !== newCreance);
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
