import { useState } from "react";
import { DATA, commit, useData } from "@/store/data";
import { canPerformAs, currentRole } from "@/store/session";
import { currentIsDirector } from "@/store/positionAccess";
import { dbUpdate, sb } from "@/lib/db";
import { toast, openModal, closeModal, Modal } from "@/lib/ui";
import { uploadAttachment, PJ, printHtml } from "@/lib/documents";
import { fmtGNF, nombreEnLettresGNF, escapeHtml } from "@/lib/format";
import { ENTREPRISE, letterheadAbsoluteUrl } from "@/lib/config";
import { MoneyInput } from "@/components/kit";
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

type ChequeDeclare = { numero: string; montant: string; banque: string; preuve: string | null };

export function chequesDeclares(preuve: string | null | undefined): { numero?: string; montant?: number; banque?: string; preuve: string }[] {
  if (!preuve) return [];
  try {
    const parsed = JSON.parse(preuve);
    if (Array.isArray(parsed)) {
      return parsed.map((item: any) => ({
        numero: item?.numero || "",
        montant: Number(item?.montant) || 0,
        banque: item?.banque || "",
        preuve: typeof item?.preuve === "string" ? item.preuve : JSON.stringify(item?.preuve || item),
      }));
    }
  } catch { /* preuve unique, format historique */ }
  return [{ preuve }];
}

export function PreuvesCheques({ value }: { value: string | null | undefined }) {
  const cheques = chequesDeclares(value);
  if (!cheques.length) return null;
  return (
    <span>
      {cheques.map((cheque, index) => (
        <span key={`${cheque.preuve}-${index}`} className="rowsub" style={{ display: "block", marginTop: 2 }}>
          {cheque.numero ? `Chèque ${cheque.numero}` : `Chèque ${index + 1}`}
          {cheque.montant ? ` · ${fmtGNF(cheque.montant)}` : ""}
          {cheque.banque ? ` · ${cheque.banque}` : ""}
          {" · "}
          <PJ value={cheque.preuve} label="Voir la preuve" />
        </span>
      ))}
    </span>
  );
}

function EncaisserModal({ creanceRef }: { creanceRef: string }) {
  useData();
  const c = DATA.creances.find((x: any) => x.ref === creanceRef);
  const reste = c ? Math.max(0, Math.round((c.montant || 0) - (c.montantEncaisse || 0))) : 0;
  const [cheques, setCheques] = useState<ChequeDeclare[]>([{ numero: "", montant: String(reste), banque: "", preuve: null }]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  if (!c) return null;
  const total = cheques.reduce((sum, cheque) => sum + (parseInt((cheque.montant || "").replace(/\D/g, ""), 10) || 0), 0);
  const setCheque = (index: number, patch: Partial<ChequeDeclare>) => {
    setCheques((prev) => prev.map((cheque, i) => (i === index ? { ...cheque, ...patch } : cheque)));
  };
  const confirmer = async () => {
    if (cheques.some((cheque) => !cheque.numero.trim() || !cheque.preuve)) {
      toast("Chaque chèque doit avoir un numéro et sa preuve physique.");
      return;
    }
    if (total <= 0) { toast("Le montant des chèques est obligatoire."); return; }
    if (total > reste) { toast(`Le total des chèques dépasse le reste à payer (${fmtGNF(reste)}).`); return; }
    const payload = cheques.map((cheque) => ({
      numero: cheque.numero.trim(),
      montant: parseInt((cheque.montant || "").replace(/\D/g, ""), 10) || 0,
      banque: cheque.banque.trim(),
      preuve: cheque.preuve,
    }));
    const preuve = JSON.stringify(payload);
    setSaving(true);
    try {
      const { data, error } = await sb.rpc("signaler_paiement_creance", {
        p_ref: creanceRef,
        p_montant: total,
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
      toast(`${c.ref} — ${payload.length > 1 ? "chèques enregistrés" : "chèque enregistré"}, en attente d’encaissement Comptable.`);
    } catch (error) {
      console.error("[creance payment report]", error);
      toast(error instanceof Error ? error.message : "Le paiement n'a pas pu être signalé.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title={`Enregistrer les chèques — ${c.ref}`}
      sub={`${c.client} · Facture ${fmtGNF(c.montant)} · Reste à payer ${fmtGNF(reste)}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={uploading || saving} onClick={() => void confirmer()}>
          {saving ? "Enregistrement..." : "Enregistrer les chèques"}
        </button>
      </>}
    >
      <div className="rowsub" style={{ marginTop: 10 }}>
        Un ou plusieurs chèques. Le total peut être inférieur au reste à payer. Le solde reste dû après l’encaissement Comptable.
      </div>
      {cheques.map((cheque, index) => (
        <div key={index} style={{ marginTop: 14, paddingTop: 10, borderTop: "1px solid var(--gray-100)" }}>
          <div className="rowtitle">Chèque {index + 1}</div>
          <label className="field-label" style={{ marginTop: 8, display: "block" }}>Numéro <span style={{ color: "var(--red)" }}>*</span></label>
          <input type="text" className="field-input" value={cheque.numero} onChange={(e) => setCheque(index, { numero: e.target.value })} />
          <label className="field-label" style={{ marginTop: 8, display: "block" }}>Montant (GNF) <span style={{ color: "var(--red)" }}>*</span></label>
          <MoneyInput className="field-input" value={cheque.montant} onValueChange={(montant) => setCheque(index, { montant })} />
          <label className="field-label" style={{ marginTop: 8, display: "block" }}>Banque</label>
          <input type="text" className="field-input" value={cheque.banque} onChange={(e) => setCheque(index, { banque: e.target.value })} />
          <label className="field-label" style={{ marginTop: 8, display: "block" }}>Preuve physique <span style={{ color: "var(--red)" }}>*</span></label>
          <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "6px 0", flexWrap: "wrap" }}>
            <PickFile
              className="btn ghost sm"
              style={{ margin: 0 }}
              accept="image/*,.pdf"
              label={cheque.preuve ? "Remplacer la preuve" : "Joindre la preuve physique"}
              onFile={async (file) => {
                setUploading(true);
                try {
                  const stored = await uploadAttachment(file, "preuves-paiement-clients");
                  if (stored) setCheque(index, { preuve: stored });
                } catch (error) {
                  console.error("[creance payment proof upload]", error);
                  toast(error instanceof Error ? error.message : "La preuve du chèque n'a pas pu être chargée.");
                } finally {
                  setUploading(false);
                }
              }}
            />
            {cheque.preuve ? <span className="rowsub"><PJ value={cheque.preuve} /></span> : <span className="rowsub">Aucune preuve jointe</span>}
            {cheques.length > 1 ? (
              <button type="button" className="btn ghost sm" onClick={() => setCheques((prev) => prev.filter((_, i) => i !== index))}>Retirer</button>
            ) : null}
          </div>
        </div>
      ))}
      <button type="button" className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => setCheques((prev) => [...prev, { numero: "", montant: "", banque: "", preuve: null }])}>
        Ajouter un chèque
      </button>
      <div className="rowsub" style={{ marginTop: 10 }}>Total déclaré : {fmtGNF(total)} · Solde après ce paiement : {fmtGNF(Math.max(0, reste - total))}</div>
    </Modal>
  );
}
export function openSignalerPaiementModal(ref: string) {
  const role = currentRole();
  const responsable = currentIsDirector() || role?.key === "administrateur" || role?.key === "dg" || role?.key === "dga";
  if (!responsable) {
    toast("L'enregistrement des chèques est réservé au responsable commercial.");
    return;
  }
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
        Chèques fournis par le Commercial : <PreuvesCheques value={c.preuvePaiementSignalee} />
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
  const letterheadUrl = e(letterheadAbsoluteUrl());
  const montant = Number(c.montant).toLocaleString("fr-FR");
  const cleTva = client.cleTva || client.cle_tva || "—";
  const corps = `
    <div class="invoice-parties">
      <section class="party">
        <div class="party-name">DC ENERGY</div>
        <div><b>Adresse:</b> ${e(ENTREPRISE.siege)}</div>
        <div>${e(ENTREPRISE.rccm)}</div>
        <div><b>Email:</b> <i>${e(ENTREPRISE.email)}</i></div>
        <div><b>NIF:</b> ${e(ENTREPRISE.nif)} &nbsp;&nbsp; <b>Clé:</b> ${e(ENTREPRISE.cle)}</div>
        <div><b>Tél:</b> ${e(ENTREPRISE.tel)}</div>
      </section>
      <section class="party">
        <div class="party-name">Nom Client: <span>${e((c.client || "").toUpperCase())}</span></div>
        <div><b>Adresse:</b> ${e(client.adresse || "—")}</div>
        <div><b>NIF:</b> ${e(client.nif || "—")} &nbsp;&nbsp; <b>Clé TVA:</b> ${e(cleTva)}</div>
        <div><b>Site de livraison:</b> ${e((c.destination || "—").toUpperCase())}</div>
        <div><b>Réf. livraison:</b> ${e(c.blRef || "—")}</div>
        <div><b>Tél:</b> ${e(client.telephone || "—")}</div>
      </section>
    </div>
    <div class="invoice-meta">
      <div>FACTURE&nbsp;&nbsp;&nbsp;<b>${e(c.ref)}</b></div>
      <div>Date de facture:&nbsp;&nbsp;&nbsp;<b>${e(dateFacture)}</b></div>
    </div>
    <table class="invoice-lines">
      <colgroup><col style="width:10%"><col style="width:36%"><col style="width:14%"><col style="width:18%"><col style="width:22%"></colgroup>
      <thead><tr><th>N°</th><th>Désignation</th><th>Quantité</th><th>Prix unitaire</th><th>Montant</th></tr></thead>
      <tbody>
        <tr>
          <td>${c.blRef ? e(String(c.blRef).replace(/^BL-\d{4}-/, "")) : "—"}</td>
          <td>${e(designation)}</td>
          <td class="number">${c.quantite ? Number(c.quantite).toLocaleString("fr-FR") : "—"}</td>
          <td class="number">${c.prixUnitaire ? Number(c.prixUnitaire).toLocaleString("fr-FR") + ",000" : "—"}</td>
          <td class="number">${montant}</td>
        </tr>
        <tr class="invoice-fill"><td></td><td></td><td></td><td></td><td></td></tr>
      </tbody>
    </table>
    <div class="invoice-totals-row">
      <div class="payment-deadline"><span>Délai de paiement</span><b>${e(c.echeance || "—")}</b></div>
      <table class="invoice-totals">
        <tr><th>TOTAL HT</th><td>${montant}</td></tr>
        <tr><th>TVA</th><td>—</td></tr>
        <tr><th>TOTAL</th><td><b>${montant}</b></td></tr>
      </table>
    </div>
    <div class="payment-terms">
      Sauf erreur ou omission de notre part, cette facture est arrêtée à la somme de
      <b>${e(montantLettres)} francs guinéens</b>.<br>
      Mode de règlement : chèque ou virement bancaire.<br>
      N° compte bancaire : Afriland First Bank 021 <b>001 0103159801-42</b>
    </div>
    <div class="invoice-signature">LA COMPTABILITÉ</div>`;
  printHtml(`<!DOCTYPE html>
    <html lang="fr"><head><meta charset="utf-8"><title>${e(c.ref)}</title><style>
      @page { size: A4; margin: 0; }
      *{box-sizing:border-box}
      html,body{width:210mm;height:297mm;margin:0}
      body{font-family:Arial,Helvetica,sans-serif;color:#252525;-webkit-print-color-adjust:exact;print-color-adjust:exact}
      .invoice-page{position:relative;width:210mm;height:297mm;overflow:hidden;background:#fff}
      .letterhead{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}
      .invoice-content{position:absolute;top:44mm;left:10mm;right:10mm;z-index:1;font-size:10.5px}
      .invoice-parties{display:flex;gap:7mm;margin-bottom:3mm}
      .party{flex:1;min-width:0;height:37mm;border:1px solid #707070;border-radius:10mm;padding:5mm 5.5mm;line-height:1.45;overflow:hidden}
      .party-name{font-size:15px;font-weight:700;margin-bottom:2mm}
      .party-name span{font-size:11px}
      .invoice-meta{display:flex;justify-content:space-between;align-items:center;height:8mm;font-size:11.5px}
      .invoice-lines{width:100%;height:93mm;border-collapse:collapse;table-layout:fixed;font-size:10.5px}
      .invoice-lines th,.invoice-lines td{border:1px solid #3f3f3f;padding:2mm 1.5mm}
      .invoice-lines th{text-align:center;font-size:11px}
      .invoice-lines td{vertical-align:top}
      .invoice-lines .number{text-align:right;white-space:nowrap}
      .invoice-fill{height:68mm}
      .invoice-fill td{padding:0}
      .invoice-totals-row{display:flex;align-items:stretch;justify-content:space-between;margin-bottom:4mm}
      .payment-deadline{width:56%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:2mm;padding-bottom:2mm;font-size:11px}
      .payment-deadline b{display:block;min-width:45mm;padding:2mm 5mm;background:#eef2f5;text-align:center}
      .invoice-totals{width:44%;border-collapse:collapse;font-size:10.5px}
      .invoice-totals th,.invoice-totals td{border:1px solid #3f3f3f;padding:1.5mm 2mm}
      .invoice-totals th{text-align:center}
      .invoice-totals td{text-align:right;white-space:nowrap}
      .payment-terms{border:1px solid #555;padding:3mm 4mm;font-size:9.5px;font-style:italic;line-height:1.5}
      .invoice-signature{height:13mm;padding:3mm 8mm 0 0;text-align:right;font-size:10px;font-weight:700}
      @media print{html,body{width:210mm;height:297mm}.invoice-page{break-after:avoid}}
    </style></head><body onload="window.print()">
      <div class="invoice-page">
        <img class="letterhead" src="${letterheadUrl}" alt="">
        <main class="invoice-content">${corps}</main>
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
