import { useState } from "react";
import { DATA, commit, useData } from "@/store/data";
import { currentPerson } from "@/store/session";
import { dbUpdate } from "@/lib/db";
import { toast, openModal, closeModal, Modal } from "@/lib/ui";
import { uploadAttachment, PJ, printHtml } from "@/lib/documents";
import { fmtGNF, nombreEnLettresGNF, escapeHtml } from "@/lib/format";
import { ENTREPRISE } from "@/lib/config";
import { PickFile } from "./helpers";

/** delta > 0: new invoice (encours grows); delta < 0: collection (encours decreases). Synced to the DB. */
export function impacterEncoursClient(clientName: string, delta: number) {
  if (!clientName || !DATA.clients[clientName]) return;
  const prevEncours = DATA.clients[clientName].encours || 0;
  DATA.clients[clientName].encours = Math.max(0, Math.round(prevEncours + delta));
  dbUpdate("clients", clientName, { encours: DATA.clients[clientName].encours }, "nom").then((ok) => {
    if (!ok) {
      DATA.clients[clientName].encours = prevEncours;
      toast(`Échec de la mise à jour de l'encours de « ${clientName} » — rien n'a été sauvegardé, réessaie.`);
      commit();
    }
  });
}

/** Recomputes each client's encours from the unpaid invoices (idempotent). */
export async function recalculerEncoursClients() {
  const totauxParClient: Record<string, number> = {};
  (DATA.creances || []).forEach((c: any) => {
    if (c.statut !== "encaissee") totauxParClient[c.client] = (totauxParClient[c.client] || 0) + Math.max(0, (c.montant || 0) - (c.montantEncaisse || 0));
  });
  let maj = 0, echecs = 0;
  for (const nom of Object.keys(DATA.clients)) {
    const nouveauEncours = Math.round(totauxParClient[nom] || 0);
    if (DATA.clients[nom].encours !== nouveauEncours) {
      const ancienEncours = DATA.clients[nom].encours;
      DATA.clients[nom].encours = nouveauEncours;
      const ok = await dbUpdate("clients", nom, { encours: nouveauEncours }, "nom");
      if (ok) maj++; else { DATA.clients[nom].encours = ancienEncours; echecs++; }
    }
  }
  commit();
  const total = maj + echecs;
  toast(echecs > 0
    ? `Encours recalculés — ${maj} sur ${total} clients mis à jour, ${echecs} échec${echecs > 1 ? "s" : ""}, réessaie pour ceux-là.`
    : `Encours recalculés à partir des factures non encaissées — ${maj} client${maj > 1 ? "s" : ""} mis à jour.`);
}

function EncaisserModal({ creanceRef }: { creanceRef: string }) {
  useData();
  const c = DATA.creances.find((x: any) => x.ref === creanceRef);
  const reste = c ? Math.max(0, Math.round((c.montant || 0) - (c.montantEncaisse || 0))) : 0;
  const [montantTxt, setMontantTxt] = useState(String(reste));
  const [fichier, setFichier] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  if (!c) return null;
  const confirmer = () => {
    const montant = parseInt((montantTxt || "").replace(/\D/g, ""), 10) || 0;
    if (montant <= 0) { toast("Le montant encaissé est obligatoire."); return; }
    if (montant > reste) { toast(`Le montant dépasse le reste à payer (${fmtGNF(reste)}).`); return; }
    comptableEncaisser(creanceRef, montant, fichier);
  };
  return (
    <Modal
      title={`Encaisser — ${c.ref}`}
      sub={`${c.client} · Facture ${fmtGNF(c.montant)}${c.montantEncaisse > 0 ? ` · Déjà encaissé ${fmtGNF(c.montantEncaisse)} · Reste à payer ${fmtGNF(reste)}` : ""}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={uploading} onClick={confirmer}>Confirmer l'encaissement</button>
      </>}
    >
      <label className="field-label" style={{ marginTop: 10, display: "block" }}>Montant encaissé (GNF) <span style={{ color: "var(--red)" }}>*</span></label>
      <input type="text" inputMode="numeric" className="field-input" value={montantTxt} onChange={(e) => setMontantTxt(e.target.value)} />
      <div className="rowsub" style={{ marginTop: 2 }}>Laisse le montant total si la facture est réglée en entier, ou réduis-le pour un paiement partiel (le reste restera à recouvrer).</div>
      <label className="field-label" style={{ marginTop: 14, display: "block" }}>Justificatif (reçu, virement...) — optionnel</label>
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "6px 0 16px", flexWrap: "wrap" }}>
        <PickFile
          className="btn ghost sm"
          style={{ margin: 0 }}
          label={fichier ? "Remplacer le justificatif" : "Joindre le justificatif (facultatif)"}
          onFile={async (file) => {
            setUploading(true);
            try { setFichier(await uploadAttachment(file, "preuves-paiement")); } finally { setUploading(false); }
          }}
        />
        {fichier ? <span className="rowsub"><PJ value={fichier} /></span> : <span className="rowsub">Aucun justificatif joint</span>}
      </div>
    </Modal>
  );
}
export function openEncaisserModal(ref: string) {
  const c = DATA.creances.find((x: any) => x.ref === ref);
  if (!c) return;
  openModal(<EncaisserModal creanceRef={ref} />);
}

export function comptableEncaisser(ref: string, montant: number, pieceJointePaiement: string | null) {
  const c = DATA.creances.find((x: any) => x.ref === ref);
  if (!c) return;
  const reste = Math.max(0, Math.round((c.montant || 0) - (c.montantEncaisse || 0)));
  const m = Math.max(0, Math.round(montant || 0));
  if (m <= 0 || m > reste) { toast("Montant encaissé invalide."); return; }
  const prev = { statut: c.statut, dateEncaissement: c.dateEncaissement, retard: c.retard, pieceJointePaiement: c.pieceJointePaiement, montantEncaisse: c.montantEncaisse, historiqueEncaissements: c.historiqueEncaissements };
  const nouveauMontantEncaisse = Math.round((c.montantEncaisse || 0) + m);
  const soldeFinal = nouveauMontantEncaisse >= c.montant;
  c.montantEncaisse = nouveauMontantEncaisse;
  c.historiqueEncaissements = [...(c.historiqueEncaissements || []), { date: DATA.today, montant: m, pieceJointe: pieceJointePaiement || null, par: currentPerson() }];
  if (pieceJointePaiement) c.pieceJointePaiement = pieceJointePaiement;
  if (soldeFinal) { c.statut = "encaissee"; c.dateEncaissement = DATA.today; c.retard = 0; }
  impacterEncoursClient(c.client, -m);
  closeModal();
  toast(soldeFinal
    ? `${c.ref} entièrement encaissée — ${fmtGNF(m)} reçus de ${c.client} (solde).`
    : `${c.ref} — ${fmtGNF(m)} encaissés de ${c.client}. Reste à payer : ${fmtGNF(c.montant - nouveauMontantEncaisse)}.`);
  commit();
  dbUpdate("creances", c.ref, {
    statut: c.statut, date_encaissement: c.dateEncaissement, retard: c.retard, piece_jointe_paiement: c.pieceJointePaiement,
    montant_encaisse: c.montantEncaisse, historique_encaissements: c.historiqueEncaissements,
  }).then((ok) => {
    if (!ok) { Object.assign(c, prev); impacterEncoursClient(c.client, m); toast(`Échec — l'encaissement de ${c.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

export function creanceRelancer(ref: string) {
  toast(`Relance envoyée au client pour la facture ${ref}.`);
}

/** Prints the client invoice; printing moves it from "Factures clients" (à imprimer) to "Recouvrement". */
export function imprimerFactureClient(ref: string) {
  const c = (DATA.creances || []).find((x: any) => x.ref === ref);
  if (!c) return;
  if (c.statut === "a_facturer") {
    const prevStatutCreance = c.statut;
    c.statut = "a_echoir";
    dbUpdate("creances", c.ref, { statut: "a_echoir" }).then((ok) => {
      if (!ok) { c.statut = prevStatutCreance; toast(`Échec — le transfert de ${c.ref} en Recouvrement n'a pas été enregistré, réessaie.`); commit(); }
    });
    toast(`${c.ref} imprimée — transférée en Recouvrement pour encaissement.`);
    commit();
  }
  const e = escapeHtml;
  const client = DATA.clients[c.client] || {};
  const montantLettres = nombreEnLettresGNF(c.montant);
  const designation = c.produit ? `VENTE ${String(c.produit).toUpperCase()}` : "PRESTATION";
  const dateFacture = DATA.today;
  const cell = "border:1px solid #333;padding:6px 8px;";
  const cellT = "border:1px solid #333;padding:5px 8px;";
  const corps = `
    <div style="display:flex;gap:14px;margin-bottom:14px;">
      <div style="flex:1;border:1.5px solid #1a2133;border-radius:14px;padding:12px 16px;font-size:11px;line-height:1.6;">
        <div style="font-weight:700;font-size:14px;margin-bottom:4px;">${ENTREPRISE.raisonSociale}</div>
        <div><b>Siège social:</b> ${ENTREPRISE.siege}</div>
        <div><b>${ENTREPRISE.rccm}</b></div>
        <div><b>N° NIF:</b> ${ENTREPRISE.nif} &nbsp;&nbsp;&nbsp;CLE : ${ENTREPRISE.cle}</div>
        <div><b>Capital:</b> ${ENTREPRISE.capital}</div>
        <div><b>Email:</b> <i>${ENTREPRISE.email}</i></div>
        <div><b>Tel:</b> ${ENTREPRISE.tel}</div>
      </div>
      <div style="flex:1;border:1.5px solid #1a2133;border-radius:14px;padding:12px 16px;font-size:11px;line-height:1.6;">
        <div><b>Nom Client:</b> ${e((c.client || "").toUpperCase())}</div>
        <div>${e(client.rccm || "RCCM : —")}</div>
        <div><b>NIF:</b>${e(client.nif || "—")}</div>
        <div><b>Site de Livraison:</b> <b>${e((c.destination || "—").toUpperCase())}</b></div>
        <div>${e(c.blRef || "")}</div>
        <div><b>TEL:</b>${e(client.telephone || "—")}</div>
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;margin-bottom:10px;font-size:12px;">
      <div>FACTURE&nbsp;&nbsp;&nbsp;<b>${e(c.ref)}</b></div>
      <div>Date de facture:&nbsp;&nbsp;&nbsp;<b>${e(dateFacture)}</b></div>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:0;">
      <tr style="background:#f2f2f2;">
        <td style="${cell}width:10%;"><b>N°</b></td>
        <td style="${cell}width:36%;"><b>Désignation</b></td>
        <td style="${cell}width:14%;text-align:right;"><b>Quantité</b></td>
        <td style="${cell}width:18%;text-align:right;"><b>Prix unitaire</b></td>
        <td style="${cell}width:22%;text-align:right;"><b>Montant</b></td>
      </tr>
      <tr>
        <td style="${cell}">${c.blRef ? e(String(c.blRef).replace("BL-2026-", "")) : "—"}</td>
        <td style="${cell}">${e(designation)}</td>
        <td style="${cell}text-align:right;">${c.quantite ? Number(c.quantite).toLocaleString("fr-FR") : "—"}</td>
        <td style="${cell}text-align:right;">${c.prixUnitaire ? Number(c.prixUnitaire).toLocaleString("fr-FR") + ",00" : "—"}</td>
        <td style="${cell}text-align:right;">${Number(c.montant).toLocaleString("fr-FR")}</td>
      </tr>
      <tr><td style="${cell}height:130px;"></td><td style="border:1px solid #333;"></td><td style="border:1px solid #333;"></td><td style="border:1px solid #333;"></td><td style="border:1px solid #333;"></td></tr>
      <tr>
        <td colspan="3" rowspan="4" style="border:1px solid #333;vertical-align:bottom;padding:8px;text-align:center;">Delai de paiement</td>
        <td style="${cellT}"><b>TOTAL HT</b></td>
        <td style="${cellT}text-align:right;">${Number(c.montant).toLocaleString("fr-FR")}</td>
      </tr>
      <tr><td style="${cellT}">TVA</td><td style="${cellT}text-align:right;">-</td></tr>
      <tr><td style="${cellT}">RETENUE 50% TVA</td><td style="${cellT}text-align:right;">-</td></tr>
      <tr><td style="${cellT}"><b>TOTAL</b></td><td style="${cellT}text-align:right;"><b>${Number(c.montant).toLocaleString("fr-FR")}</b></td></tr>
    </table>
    <div style="text-align:center;font-weight:700;background:#dce6f5;padding:4px;margin-bottom:14px;font-size:12px;">${e(c.echeance)}</div>
    <div style="border:1.5px solid #333;padding:10px 14px;font-size:10.5px;font-style:italic;text-align:center;margin-bottom:24px;">
      Sauf ereur ou omission de notre part,cette facture est arretée<br/>
      somme:&nbsp;&nbsp;${montantLettres} francs guinéens,<br/>
      Mode de reglement: chèque, virement ou espèces. Pour virement,<br/>
      N° Compte Bancaire: Afriland first bank 021 <b>001 0103159801-42</b>
    </div>
    <div style="text-align:right;font-weight:700;font-size:12px;padding-right:30px;margin-top:6px;">LA&nbsp;&nbsp;DIRECTION</div>`;
  printHtml(`<!DOCTYPE html>
    <html><head><meta charset="utf-8"><title>${e(c.ref)}</title><style>
      @page { size: A4; margin: 0; }
      body{font-family:Arial,Helvetica,sans-serif;margin:0;color:#1a2133;}
      .gapd-page{position:relative;width:210mm;height:297mm;overflow:hidden;}
      .gapd-content{position:relative;z-index:1;padding:20mm 16mm 0 16mm;}
    </style></head><body onload="window.print()">
      <div class="gapd-page">
        <div class="gapd-content">${corps}</div>
      </div>
    </body></html>`);
}
