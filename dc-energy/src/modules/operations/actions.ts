import { getAppConfig } from "@/store/appConfig";
import { DATA, commit } from "@/store/data";
import { currentPerson } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais, invokeFunction } from "@/lib/db";
import { toast, closeModal } from "@/lib/ui";
import { uploadAttachment } from "@/lib/documents";
import { fmtLitres, uid } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { valoriserCommande } from "@/lib/carburant";
import { findGapdById, findIntention } from "./helpers";
import { prevenirDG } from "@/lib/notifierDG";

const digits = (v: any) => parseInt(String(v || "").replace(/\D/g, ""), 10);

/* ---------------------------------------------------------------------- */
/* Rapprochement physique du stock                                          */
/* ---------------------------------------------------------------------- */
export function saveRapprochementPhysique(input: { produit: string; quantite: string; commentaire: string }) {
  const produit = input.produit;
  const stockPhysique = digits(input.quantite);
  const commentaire = (input.commentaire || "").trim();
  if (isNaN(stockPhysique)) { toast("Indique la quantité constatée."); return; }
  const stockSysteme = DATA.stockCarburant[produit] || 0;
  const ecart = stockPhysique - stockSysteme;
  const rec: any = { id: uid("rpp"), date: DATA.today, produit, stockSysteme, stockPhysique, ecart, constatePar: currentPerson(), commentaire };
  DATA.rapprochementsStock = DATA.rapprochementsStock || [];
  DATA.rapprochementsStock.push(rec);
  const seuilInv = Math.max(0, Number(getAppConfig().opsEcartStockInvestigationLitres) || 500);
  const absEcart = Math.abs(ecart);
  if (absEcart > 0) {
    toast(`Rapprochement enregistré — écart de ${fmtLitres(absEcart)} à investiguer.`);
  } else {
    toast("Rapprochement enregistré — aucun écart constaté.");
  }
  closeModal(); commit();
  dbInsert("rapprochements_stock_physique", { date: rec.date, produit: rec.produit, stock_systeme: rec.stockSysteme, stock_physique: rec.stockPhysique, constate_par: rec.constatePar, commentaire: rec.commentaire }).then((ins) => {
    if (ins) rec.id = ins.id;
    else {
      DATA.rapprochementsStock = (DATA.rapprochementsStock || []).filter((x: any) => x !== rec);
      toast("Échec — le rapprochement n'a pas été enregistré, réessaie.");
      commit();
      return;
    }
    if (absEcart >= seuilInv) {
      void import("@/modules/controle/ciControl").then((m) => m.ouvrirInvestigation({
        type: "fraude_carburant",
        sourceRef: `STOCK-${produit}-${rec.date}`,
        titre: `Écart stock ${produit} — ${fmtLitres(absEcart)}`,
        description: `Rapprochement physique : système ${fmtLitres(stockSysteme)}, constaté ${fmtLitres(stockPhysique)}. ${commentaire || ""}`.trim(),
      }));
    }
  });
}

/* ---------------------------------------------------------------------- */
/* Mise à disposition SONAP (GAPD → stock disponible)                      */
/* ---------------------------------------------------------------------- */
export function miseADispositionSubmit(idOrRef: any, input: { quantite: string; reference: string }) {
  const g = findGapdById(idOrRef);
  if (!g) return;
  if (g.lettreStatut !== "signee" || g.controleStatut !== "valide") {
    toast("Cette GAPD n'a pas été validée par le Contrôle Interne.");
    return;
  }
  const quantite = digits(input.quantite) || 0;
  const refSonap = (input.reference || "").trim();
  if (!quantite) { toast("Merci de saisir la quantité mise à disposition."); return; }

  const prevStock = DATA.stockCarburant[g.typeProduit];
  const prevCumule = g.quantiteMiseADispositionCumulee;
  DATA.stockCarburant[g.typeProduit] = (DATA.stockCarburant[g.typeProduit] || 0) + quantite;
  g.quantiteMiseADispositionCumulee = (g.quantiteMiseADispositionCumulee || 0) + quantite;

  const reference = `Mise à disposition SONAP — ${g.ref}${refSonap ? ` (${refSonap})` : ""}`;
  DATA.mouvementsStock = DATA.mouvementsStock || [];
  DATA.mouvementsStock.push({ id: uid("mvt"), type: "entree", produit: g.typeProduit, quantite, date: DATA.today, reference, filiale: FILIALE });

  closeModal();
  const restantApres = (g.quantiteLitres || 0) - g.quantiteMiseADispositionCumulee;
  toast(`${fmtLitres(quantite)} de ${g.typeProduit} mis à disposition — stock crédité. Restant garanti sur ${g.ref} : ${fmtLitres(Math.max(0, restantApres))}.`);
  commit();
  const mv = DATA.mouvementsStock[DATA.mouvementsStock.length - 1];
  const mvInserted = dbInsert("mouvements_stock", { type: "entree", produit: g.typeProduit, quantite, date: DATA.today, reference, filiale: FILIALE }).then((ins) => {
    if (ins && mv) mv.id = ins.id;
    return !!ins;
  });
  const stockUpdated = dbUpdate("stock_carburant", FILIALE, { gasoil: DATA.stockCarburant.Gasoil, essence: DATA.stockCarburant.Essence });
  const gapdUpdated = dbUpdate("gapd_dossiers", g.ref, { quantite_mise_a_disposition_cumulee: g.quantiteMiseADispositionCumulee });
  Promise.all([mvInserted, stockUpdated, gapdUpdated]).then((results) => {
    if (results.some((ok) => !ok)) {
      DATA.stockCarburant[g.typeProduit] = prevStock;
      g.quantiteMiseADispositionCumulee = prevCumule;
      DATA.mouvementsStock = (DATA.mouvementsStock || []).filter((x: any) => x !== mv);
      toast(`Échec — la mise à disposition ${g.ref} n'a pas été entièrement enregistrée, réessaie.`);
      commit();
    }
  });
}

/* ---------------------------------------------------------------------- */
/* Ajustement manuel de stock                                               */
/* ---------------------------------------------------------------------- */
export function mouvementStockSubmit(type: "entree" | "sortie", input: { produit: string; quantite: string; reference: string }) {
  const produit = input.produit;
  const quantite = digits(input.quantite) || 0;
  const reference = (input.reference || "").trim();
  if (!quantite || !reference) { toast("Merci de compléter la quantité et la référence."); return; }
  if (type === "sortie" && quantite > DATA.stockCarburant[produit]) { toast("Quantité supérieure au stock disponible."); return; }
  const prevStock = DATA.stockCarburant[produit];
  DATA.stockCarburant[produit] = (DATA.stockCarburant[produit] || 0) + (type === "entree" ? quantite : -quantite);
  DATA.mouvementsStock = DATA.mouvementsStock || [];
  const mv: any = { id: uid("mvt"), type, produit, quantite, date: DATA.today, reference, motif: reference, filiale: FILIALE };
  DATA.mouvementsStock.push(mv);
  closeModal();
  toast(`Stock ${produit} mis à jour : ${type === "entree" ? "+" : "-"}${fmtLitres(quantite)}.`);
  commit();
  const mvInserted = dbInsert("mouvements_stock", { type, produit, quantite, date: DATA.today, reference, filiale: FILIALE }).then((ins) => { if (ins) mv.id = ins.id; return !!ins; });
  const stockUpdated = dbUpdate("stock_carburant", FILIALE, { gasoil: DATA.stockCarburant.Gasoil, essence: DATA.stockCarburant.Essence });
  Promise.all([mvInserted, stockUpdated]).then((results) => {
    if (results.some((ok) => !ok)) {
      DATA.stockCarburant[produit] = prevStock;
      DATA.mouvementsStock = (DATA.mouvementsStock || []).filter((x: any) => x !== mv);
      toast(`Échec de l'enregistrement du mouvement de stock ${produit} — rien n'a été sauvegardé, réessaie.`);
      commit();
    }
  });
}

/* ---------------------------------------------------------------------- */
/* Intentions de commande — Opérations → DG/DGA → envoi SONAP → réponse    */
/* ---------------------------------------------------------------------- */
export function resetIcDraft() {
  return { produit: "Gasoil", quantite: "", justification: "", errors: {} as Record<string, boolean> };
}

export async function intentionCommandeSubmit(input: { produit: string; quantite: string; justification: string }) {
  const produit = input.produit;
  const quantite = digits(input.quantite) || 0;
  const justification = (input.justification || "").trim();
  if (!quantite || !justification) { toast("Merci de compléter la quantité et la justification."); return; }
  const ref = await nextRefFrais("intentions_commande", "IC-2026-", DATA.intentionsCommande);
  const newIC: any = {
    id: uid("ic"), ref, produit, quantite, justification, statut: "attente_dg",
    creePar: currentPerson(), dateCreation: DATA.today,
    dgValidePar: null, dgValideLe: null, dgMotif: null, dateEnvoiSonap: null,
    quantiteValideeSonap: null, dateReponseSonap: null, documentSonap: null, enregistrePar: null, dateEnregistrement: null,
    recueLe: null, recueParDispatchingRef: null, filiale: FILIALE,
  };
  DATA.intentionsCommande = DATA.intentionsCommande || [];
  DATA.intentionsCommande.push(newIC);
  closeModal();
  toast(`${ref} soumise au DG/DGA pour validation.`);
  prevenirDG(`Intention de commande ${ref} — ${produit} (${quantite}) attend votre validation.`);
  commit();
  dbInsert("intentions_commande", { ref, produit, quantite, justification, statut: "attente_dg", cree_par: newIC.creePar, date_creation: newIC.dateCreation, filiale: FILIALE })
    .then((inserted) => {
      if (inserted) { newIC.id = inserted.id; commit(); }
      else {
        DATA.intentionsCommande = (DATA.intentionsCommande || []).filter((x: any) => x !== newIC);
        toast(`Échec de l'enregistrement de ${ref} — réessaie de soumettre l'intention de commande.`);
        commit();
      }
    });
}

export async function intentionEnvoyerSonap(id: any) {
  const it = findIntention(id);
  if (!it) return;
  const sujet = `Intention de commande DC Energy — ${it.ref}`;
  const corps =
`Madame, Monsieur,

Par la présente, DC Energy sollicite la fourniture de ${Number(it.quantite).toLocaleString("fr-FR")} litres de ${it.produit}.

Référence interne : ${it.ref}
Justification : ${it.justification}
Validé par : ${it.dgValidePar} le ${it.dgValideLe}

Nous restons à votre disposition pour toute précision complémentaire.

Cordialement,
DC Energy — Direction des Opérations`;

  let envoiReel = false;
  try {
    const { data, error } = await invokeFunction("send-email", { to: "contact@sonap.gn", subject: sujet, text: corps, replyTo: null });
    if (!error && data && data.ok) envoiReel = true;
  } catch { /* fonction pas encore déployée — bascule sur mailto */ }
  if (!envoiReel) {
    window.open(`mailto:contact@sonap.gn?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(corps)}`, "_blank");
    toast(`${it.ref} — envoi automatique indisponible : ouverture de votre messagerie (vérifiez l'envoi manuellement).`);
  } else {
    toast(`${it.ref} envoyée à la SONAP par email — envoi confirmé.`);
  }
  const prev = { statut: it.statut, dateEnvoiSonap: it.dateEnvoiSonap, envoiConfirme: it.envoiConfirme };
  it.statut = "envoyee_sonap";
  it.dateEnvoiSonap = DATA.today;
  it.envoiConfirme = envoiReel;
  commit();
  dbUpdate("intentions_commande", it.ref, { statut: "envoyee_sonap", date_envoi_sonap: it.dateEnvoiSonap, envoi_confirme: envoiReel }).then((ok) => {
    if (!ok) { Object.assign(it, prev); toast(`Échec — l'envoi de ${it.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

/** Uploads the official SONAP document; returns the stored attachment string. */
export async function reponseSonapFileChange(file: File | null | undefined): Promise<string> {
  if (!file) return "";
  return uploadAttachment(file, "intentions-commande");
}

export function reponseSonapSubmit(id: any, input: { quantite: string; date: string; document: string }) {
  const it = findIntention(id);
  if (!it) return;
  const quantiteValidee = digits(input.quantite) || 0;
  const date = input.date;
  const document_ = input.document;
  if (!quantiteValidee || !date || !document_) { toast("Merci de compléter la quantité, la date et le document."); return; }
  const prev = { quantiteValideeSonap: it.quantiteValideeSonap, dateReponseSonap: it.dateReponseSonap, documentSonap: it.documentSonap, enregistrePar: it.enregistrePar, dateEnregistrement: it.dateEnregistrement, statut: it.statut };
  it.quantiteValideeSonap = quantiteValidee;
  it.dateReponseSonap = date;
  it.documentSonap = document_;
  it.enregistrePar = currentPerson();
  it.dateEnregistrement = DATA.today;
  it.statut = "validee_sonap";
  closeModal();
  toast(`Réponse SONAP enregistrée pour ${it.ref} — ${fmtLitres(quantiteValidee)} validés.`);
  commit();
  dbUpdate("intentions_commande", it.ref, {
    statut: "validee_sonap", quantite_validee_sonap: quantiteValidee, date_reponse_sonap: date,
    document_sonap: document_, enregistre_par: it.enregistrePar, date_enregistrement: it.dateEnregistrement,
  }).then((ok) => {
    if (!ok) { Object.assign(it, prev); toast(`Échec — la réponse SONAP pour ${it.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export function intentionValiderDG(id: any) {
  const it = findIntention(id);
  if (!it) return;
  const prev = { statut: it.statut, dgValidePar: it.dgValidePar, dgValideLe: it.dgValideLe, montantEstime: it.montantEstime, regimeId: it.regimeId };
  it.statut = "validee";
  it.dgValidePar = currentPerson();
  it.dgValideLe = DATA.today;
  const v = valoriserCommande({ quantite: it.quantite, produit: it.produit || "Gasoil", regime: it.regimeId || "ttc_reseau" });
  it.regimeId = v.regimeId;
  it.montantEstime = v.montant;
  toast(`${it.ref} validée — prête à être envoyée à SONAP${it.montantEstime ? ` · valorisation ${Number(it.montantEstime).toLocaleString("fr-FR")} GNF` : ""}.`);
  commit();
  dbUpdate("intentions_commande", it.ref, { statut: "validee", dg_valide_par: it.dgValidePar, dg_valide_le: it.dgValideLe }).then((ok) => {
    if (!ok) { Object.assign(it, prev); toast(`Échec — la validation de ${it.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export function intentionRejeterDGSubmit(id: any, motifRaw: string) {
  const it = findIntention(id);
  if (!it) return;
  const motif = (motifRaw || "").trim();
  if (!motif) { toast("Merci d'indiquer un motif."); return; }
  const prev = { statut: it.statut, dgMotif: it.dgMotif };
  it.statut = "rejetee";
  it.dgMotif = motif;
  closeModal();
  toast(`${it.ref} rejetée.`);
  commit();
  dbUpdate("intentions_commande", it.ref, { statut: "rejetee", dg_motif: motif }).then((ok) => {
    if (!ok) { Object.assign(it, prev); toast(`Échec — le rejet de ${it.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
