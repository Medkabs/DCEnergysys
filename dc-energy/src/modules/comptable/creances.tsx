import { useState } from "react";
import { DATA, commit, useData } from "@/store/data";
import { canPerformAs } from "@/store/session";
import { dbUpdate, sb } from "@/lib/db";
import { toast, openModal, closeModal, Modal } from "@/lib/ui";
import { uploadAttachment, PJ, printHtml } from "@/lib/documents";
import { fmtGNF, nombreEnLettresGNF, escapeHtml } from "@/lib/format";
import { ENTREPRISE } from "@/lib/config";
import { PickFile } from "./helpers";

/** Recomputes each client's encours from the unpaid invoices (idempotent). */
export async function recalculerEncoursClients() {
  const totauxParClient: Record<string, number> = {};
  (DATA.creances || []).forEach((c: any) => {
    // Compatibilité avec les créances déjà chargées avant l'ajout de client_id.
    const clientId =
      c.clientId ||
      DATA.clients?.[c.client]?.id;

    if (!clientId) return;

    const montant = Number(c.montant) || 0;
    const montantEncaisse = Number(c.montantEncaisse) || 0;
    const resteDu = Math.max(0, montant - montantEncaisse);

    totauxParClient[clientId] =
      (totauxParClient[clientId] || 0) + resteDu;
  });

  let maj = 0;
  let echecs = 0;

  for (const [nom, client] of Object.entries(DATA.clients || {}) as [
    string,
    any
  ][]) {
    if (!client.id) {
      echecs++;
      continue;
    }

    const nouveauEncours = Math.round(totauxParClient[client.id] || 0);
    const ancienEncours = Number(client.encours) || 0;

    if (ancienEncours === nouveauEncours) continue;

    // Mise à jour optimiste locale, avec restauration si la base refuse.
    client.encours = nouveauEncours;

    const ok = await dbUpdate(
      "clients",
      client.id,
      { encours: nouveauEncours },
      "id"
    );

    if (ok) {
      maj++;
    } else {
      client.encours = ancienEncours;
      echecs++;
    }
  }

  commit();
  const total = maj + echecs;

  toast(
    echecs > 0
      ? `Encours recalculés — ${maj} sur ${total} clients mis à jour, ${echecs} échec${echecs > 1 ? "s" : ""}, réessaie pour ceux-là.`
      : `Encours recalculés à partir des factures non encaissées — ${maj} client${maj > 1 ? "s" : ""} mis à jour.`
  );
}

function EncaisserModal({ creanceRef }: { creanceRef: string }) {
  useData();
  const c = DATA.creances.find((x: any) => x.ref === creanceRef);
  const reste = c ? Math.max(0, Math.round((c.montant || 0) - (c.montantEncaisse || 0))) : 0;
  const [montantTxt, setMontantTxt] = useState(String(reste));
  const [preuve, setPreuve] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  if (!c) return null;
  const confirmer = async () => {
    const montant = parseInt((montantTxt || "").replace(/\D/g, ""), 10) || 0;
    if (montant <= 0) { toast("Le montant du paiement signalé est obligatoire."); return; }
    if (montant > reste) { toast(`Le montant dépasse le reste à payer (${fmtGNF(reste)}).`); return; }
    if (!preuve) { toast("Le chèque signé est obligatoire."); return; }
    setSaving(true);
    try {
      const { data, error } = await sb.rpc("signaler_paiement_creance", {
        p_ref: creanceRef,
        p_montant: montant,
        p_preuve: preuve,
      });
      if (error) throw new Error(error.message);
      const result = rpcObject(data);
      if (
        !result
        || result.success !== true
        || typeof result.paiement_signale_at !== "string"
        || typeof result.montant_paiement_signale !== "number"
        || typeof result.preuve_paiement_signalee !== "string"
      ) {
        throw new Error("La base n'a pas confirmé la déclaration de paiement.");
      }
      c.paiementSignaleAt = result.paiement_signale_at;
      c.paiementSignalePar = typeof result.paiement_signale_par === "string" ? result.paiement_signale_par : null;
      c.montantPaiementSignale = result.montant_paiement_signale;
      c.preuvePaiementSignalee = result.preuve_paiement_signalee;
      commit();
      closeModal();
      toast(`${c.ref} — chèque signé déclaré, en attente d’encaissement Comptable.`);
    } catch (error) {
      console.error("[creance payment report]", error);
      toast(error instanceof Error ? error.message : "Le paiement n'a pas pu être signalé.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title={`Déclarer la facture payée — ${c.ref}`}
      sub={`${c.client} · Facture ${fmtGNF(c.montant)}${c.montantEncaisse > 0 ? ` · Déjà encaissé ${fmtGNF(c.montantEncaisse)} · Reste à payer ${fmtGNF(reste)}` : ""}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={uploading || saving || !preuve} onClick={() => void confirmer()}>
          {saving ? "Enregistrement..." : "Déclarer payée"}
        </button>
      </>}
    >
      <label className="field-label" style={{ marginTop: 10, display: "block" }}>Montant payé (GNF) <span style={{ color: "var(--red)" }}>*</span></label>
      <input type="text" inputMode="numeric" className="field-input" value={montantTxt} onChange={(e) => setMontantTxt(e.target.value)} />
      <div className="rowsub" style={{ marginTop: 2 }}>Un paiement partiel est possible; le solde restera à payer après confirmation Comptable.</div>
      <label className="field-label" style={{ marginTop: 14, display: "block" }}>Chèque signé <span style={{ color: "var(--red)" }}>*</span></label>
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "6px 0 16px", flexWrap: "wrap" }}>
        <PickFile
          className="btn ghost sm"
          style={{ margin: 0 }}
          accept="image/*,.pdf"
          label={preuve ? "Remplacer le chèque signé" : "Joindre le chèque signé"}
          onFile={async (file) => {
            setUploading(true);
            try {
              const stored = await uploadAttachment(file, "preuves-paiement-clients");
              if (stored) setPreuve(stored);
            } catch (error) {
              console.error("[creance payment proof upload]", error);
              toast(error instanceof Error ? error.message : "Le chèque signé n'a pas pu être chargé.");
            } finally {
              setUploading(false);
            }
          }}
        />
        {preuve ? <span className="rowsub"><PJ value={preuve} /></span> : <span className="rowsub">Aucun chèque signé joint</span>}
      </div>
    </Modal>
  );
}
export function openSignalerPaiementModal(ref: string) {
  const c = DATA.creances.find((x: any) => x.ref === ref);
  if (!c || c.statut === "encaissee" || c.paiementSignaleAt) return;
  openModal(<EncaisserModal creanceRef={ref} />);
}

function rpcObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function ConfirmerEncaissementModal({ creanceRef }: { creanceRef: string }) {
  useData();
  const c = DATA.creances.find((x: any) => x.ref === creanceRef);
  const [saving, setSaving] = useState(false);
  const [rapproche, setRapproche] = useState(false);
  const [recuBanque, setRecuBanque] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  if (!c) return null;

  const confirmer = async () => {
    if (!c.paiementSignaleAt) return;
    if (!rapproche) { toast("Confirmez d'abord que le rapprochement bancaire de ce paiement est effectué."); return; }
    if (!recuBanque) { toast("Le reçu de la Banque est obligatoire pour encaisser."); return; }
    setSaving(true);
    try {
      const { data, error } = await sb.rpc("confirmer_encaissement_creance", { p_ref: creanceRef, p_recu_banque: recuBanque });
      if (error) throw new Error(error.message);
      const result = rpcObject(data);
      if (
        !result
        || result.success !== true
        || typeof result.statut !== "string"
        || typeof result.montant_encaisse !== "number"
        || !Array.isArray(result.historique_encaissements)
      ) {
        throw new Error("La base n'a pas confirmé l'encaissement.");
      }
      const montantConfirme = Number(c.montantPaiementSignale) || 0;
      c.statut = result.statut;
      c.montantEncaisse = result.montant_encaisse;
      c.historiqueEncaissements = result.historique_encaissements;
      c.pieceJointePaiement = typeof result.piece_jointe_paiement === "string" ? result.piece_jointe_paiement : null;
      c.recuBanque = typeof result.recu_banque === "string" ? result.recu_banque : recuBanque;
      c.dateEncaissement = typeof result.date_encaissement === "string" ? result.date_encaissement : null;
      c.retard = typeof result.retard === "number" ? result.retard : c.retard;
      c.paiementSignaleAt = null;
      c.paiementSignalePar = null;
      c.montantPaiementSignale = null;
      c.preuvePaiementSignalee = null;
      if (c.client && DATA.clients[c.client]) {
        DATA.clients[c.client].encours = typeof result.client_encours === "number"
          ? result.client_encours
          : Math.max(0, (Number(DATA.clients[c.client].encours) || 0) - montantConfirme);
      }
      commit();
      closeModal();
      toast(c.statut === "encaissee"
        ? `${c.ref} confirmée encaissée.`
        : `${c.ref} — paiement confirmé; le solde reste à recouvrer.`);
    } catch (error) {
      console.error("[creance payment confirmation]", error);
      toast(error instanceof Error ? error.message : "L'encaissement n'a pas pu être confirmé.");
    } finally {
      setSaving(false);
    }
  };

  const montant = Number(c.montantPaiementSignale) || 0;
  return (
    <Modal
      title={`Confirmer l'encaissement — ${c.ref}`}
      sub={`${c.client} · Paiement signalé ${fmtGNF(montant)} sur une facture de ${fmtGNF(c.montant)}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={saving || uploading || !rapproche || !recuBanque} onClick={() => void confirmer()}>
          {saving ? "Enregistrement..." : "Encaisser"}
        </button>
      </>}
    >
      <div className="rowsub" style={{ marginTop: 10 }}>
        Chèque signé fourni par le Commercial : <PJ value={c.preuvePaiementSignalee} label="Voir le chèque signé" />
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 12 }}>
        <input type="checkbox" checked={rapproche} onChange={(e) => setRapproche(e.target.checked)} />
        <span>Le rapprochement bancaire de ce paiement est effectué.</span>
      </label>
      <label className="field-label" style={{ marginTop: 14, display: "block" }}>Reçu de la Banque <span style={{ color: "var(--red)" }}>*</span></label>
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "6px 0 16px", flexWrap: "wrap" }}>
        <PickFile
          className="btn ghost sm"
          style={{ margin: 0 }}
          accept="image/*,.pdf"
          label={recuBanque ? "Remplacer le reçu de la Banque" : "Joindre le reçu de la Banque"}
          onFile={async (file) => {
            setUploading(true);
            try {
              const stored = await uploadAttachment(file, "recus-banque-encaissement");
              if (stored) setRecuBanque(stored);
            } catch (error) {
              console.error("[bank receipt upload]", error);
              toast(error instanceof Error ? error.message : "Le reçu de la Banque n'a pas pu être chargé.");
            } finally {
              setUploading(false);
            }
          }}
        />
        {recuBanque ? <span className="rowsub"><PJ value={recuBanque} /></span> : <span className="rowsub">Aucun reçu de la Banque joint</span>}
      </div>
    </Modal>
  );
}

export function openConfirmerEncaissementModal(ref: string) {
  const c = DATA.creances.find((x: any) => x.ref === ref);
  if (!c?.paiementSignaleAt) return;
  openModal(<ConfirmerEncaissementModal creanceRef={ref} />);
}

export function creanceRelancer(ref: string) {
  toast(`Relance envoyée au client pour la facture ${ref}.`);
}

/** Prints the client invoice; printing moves it from "Factures clients" (à imprimer) to "Recouvrement". */
export function imprimerFactureClient(ref: string) {
  const c = (DATA.creances || []).find((x: any) => x.ref === ref);
  if (!c) return;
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
        <td style="${cell}">${e(designation)}<div style="font-size:10px;margin-top:3px;">Le transport n'est pas facturé au client.</div></td>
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

  if (!c.factureImprimeeAt && canPerformAs("comptable")) {
    void (async () => {
      try {
        const { data, error } = await sb.rpc("marquer_facture_client_imprimee", { p_ref: c.ref });
        if (error) throw new Error(error.message);
        const result = rpcObject(data);
        if (
          !result
          || result.success !== true
          || typeof result.facture_imprimee_at !== "string"
          || typeof result.statut !== "string"
        ) {
          throw new Error("La base n'a pas confirmé l'impression de la facture.");
        }
        c.factureImprimeeAt = result.facture_imprimee_at;
        c.statut = result.statut;
        commit();
        toast(`${c.ref} imprimée — transférée au Recouvrement.`);
      } catch (error) {
        console.error("[client invoice print]", error);
        toast(error instanceof Error ? error.message : `L'impression de ${c.ref} n'a pas pu être enregistrée.`);
      }
    })();
  }
}
