import { useState } from "react";
import { Plus, Printer } from "lucide-react";
import { DATA, commit, useData, scoped } from "@/store/data";
import { currentPerson, currentRole } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais } from "@/lib/db";
import { toast, openModal, closeModal, Modal, openErrorBanner } from "@/lib/ui";
import { printHtml } from "@/lib/documents";
import { fmtGNF, fmtGNF2, uid, todayISOGuinee, escapeHtml } from "@/lib/format";
import { CatTag, Tag, TONES } from "@/lib/statuts";
import { FILIALE } from "@/lib/config";
import { Panel, EmptyRow, Field, FileDrop, TableWrap, AsyncButton, StatRow } from "@/components/kit";
import { transporteurEstActif, findFournisseurTransport } from "@/modules/achats";
import { transporteurNbIncidents, transporteurDepasseSeuil } from "@/modules/dg";
import { contratActifPour } from "@/modules/commercial";
import { FINANCE_MODES_REGLEMENT, nomTransporteur } from "./helpers";

const CATEGORIES_CHARGE: [string, string][] = [
  ["consommations", "Consommations"], ["transport", "Transport"], ["marchandises", "Marchandises"],
  ["fournitures", "Fournitures"], ["immobilisations", "Immobilisations"],
];

const prixBoxStyle = (marginBottom: number) => ({
  background: "var(--gold-light)", borderRadius: 8, padding: "12px 16px", display: "flex", justifyContent: "space-between", fontWeight: 700, marginBottom,
});

/* ---------------------------------------------------------------------- */
/* BL éligibles à la facturation transport                                  */
/* ---------------------------------------------------------------------- */
export const ftSelectedKeys = new Set<string>();

export function ftEligibleRows(): { c: any; ct: any; idx: number; key: string }[] {
  const rows: any[] = [];
  scoped(DATA.commandesClients).forEach((c: any) => {
    if (c.transporteur !== "kourako" || !c.citernes) return;
    c.citernes.forEach((ct: any, idx: number) => {
      if (ct.livre && !ct.factureTransportRef) rows.push({ c, ct, idx, key: `${c.id}|${idx}` });
    });
  });
  return rows;
}

export function ftToggleSelect(key: string) {
  if (ftSelectedKeys.has(key)) ftSelectedKeys.delete(key); else ftSelectedKeys.add(key);
  commit();
}

export function ViewComptable_facturesTransport() {
  const data = useData();
  const list = data.facturesTransport || [];
  const eligibles = ftEligibleRows();
  const nSel = ftSelectedKeys.size;
  return (
    <>
      <Panel
        title="BL livrés en attente de facturation"
        count={`${eligibles.length} BL éligible${eligibles.length > 1 ? "s" : ""}`}
        sub="Seuls les BL livrés dont le transport a été organisé par Kourako Group (facturé à DC Energy) apparaissent ici. Cochez les BL à facturer, puis émettez."
      >
        <TableWrap>
          <table>
            <thead><tr><th></th><th>N° BL</th><th>Commande</th><th>Client</th><th>Quantité</th><th>Livré le</th><th>Statut</th></tr></thead>
            <tbody>
              {eligibles.length === 0 ? <EmptyRow cols={7}>Aucun BL livré en attente de facturation.</EmptyRow> : null}
              {eligibles.map(({ c, ct, key }) => {
                const contrat = contratActifPour(c.client);
                const echeance = (ct.joursLivraison || 0) >= 3;
                return (
                  <tr key={key}>
                    <td><input type="checkbox" checked={ftSelectedKeys.has(key)} onChange={() => ftToggleSelect(key)} style={{ width: 18, height: 18, cursor: "pointer" }} /></td>
                    <td className="ref">{ct.ref}</td>
                    <td className="rowsub">{c.ref}</td>
                    <td className="rowtitle">{c.client}</td>
                    <td className="amount">{Number(ct.quantite).toLocaleString("fr-FR")} L</td>
                    <td>{ct.dateLivraison || "—"}</td>
                    <td>
                      {echeance ? <Tag {...TONES.red}>Échéance dépassée ({ct.joursLivraison}j)</Tag> : <span className="tag tag-neutral">Dans les délais</span>}
                      {!contrat ? <div className="rowsub" style={{ color: "var(--gold2-dark)", marginTop: 3 }}>⚠ Aucun contrat signé pour {c.client}</div> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
        <button className="btn gold sm" style={{ marginTop: 12 }} disabled={nSel === 0} onClick={() => openFactureTransportModal()}>
          <Plus size={14} /> Émettre la facture pour la sélection ({nSel})
        </button>
      </Panel>
      <Panel
        title="Factures transport fournisseurs"
        count={`${list.length} facture${list.length > 1 ? "s" : ""}`}
        sub="Générées à la livraison. Elles vont dans les Achats pour le paiement, et restent visibles ici par le Comptable. Le transport n’est pas facturé au client."
      >
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>BL correspondant</th><th>Client</th><th>Transporteur</th><th>Montant</th><th>État</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={7}>Aucune facture transport fournisseur.</EmptyRow> : null}
              {list.map((f: any) => {
                const paiement = (DATA.paiements || []).find((p: any) => p.dossierRef === f.ref);
                return (
                  <tr key={f.id || f.ref}>
                    <td className="ref">{f.ref}</td>
                    <td>{f.blRef}</td>
                    <td>{f.client}</td>
                    <td>{f.transporteur || "—"}</td>
                    <td className="amount">{fmtGNF(f.montant)}</td>
                    <td>
                      {paiement
                        ? <span className="tag tag-neutral">{paiement.statut === "payee" ? "Payée" : paiement.statut}</span>
                        : <span className="tag" style={{ color: "var(--gold2-dark)", background: "var(--gold2-bg)" }}>Chez les Achats — en attente de paiement</span>}
                    </td>
                    <td><button className="btn ghost sm" onClick={() => imprimerFactureTransport(f.ref)}><Printer size={14} /> Imprimer</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function imprimerFactureTransport(ref: string) {
  const f = (DATA.facturesTransport || []).find((x: any) => x.ref === ref);
  if (!f) return;
  const e = escapeHtml;
  printHtml(`
    <html><head><meta charset="utf-8"><title>${e(f.ref)}</title>
    <style>
      body{font-family:Arial,sans-serif;padding:50px;color:#111;}
      .entete{text-align:center;margin-bottom:30px;}
      h1{font-size:18px;text-transform:uppercase;}
      table{width:100%;border-collapse:collapse;margin-top:20px;}
      td,th{padding:8px;border:1px solid #ccc;font-size:13px;text-align:left;}
      .total{font-weight:bold;background:#f5f5f5;}
    </style></head>
    <body>
      <div class="entete"><h1>Facture Transport fournisseur — ${e(f.ref)}</h1><div>DC Energy</div><div>Facture fournisseur. Le transport n'est pas facturé au client.</div></div>
      <table>
        <tr><td><b>BL correspondant</b></td><td>${e(f.blRef)}</td></tr>
        <tr><td><b>Client</b></td><td>${e(f.client)}</td></tr>
        <tr><td><b>Transporteur</b></td><td>${e(f.transporteur)}</td></tr>
        <tr><td><b>Destination</b></td><td>${e(f.destination || "—")}</td></tr>
        <tr><td><b>Quantité</b></td><td>${f.quantite ? Number(f.quantite).toLocaleString("fr-FR") + " L" : "—"}</td></tr>
        <tr><td><b>Prix / litre</b></td><td>${f.prixLitre ? fmtGNF2(f.prixLitre) : "—"}</td></tr>
        <tr class="total"><td><b>Montant total</b></td><td>${fmtGNF(f.montant)}</td></tr>
      </table>
    </body></html>`);
}

/* ---------------------------------------------------------------------- */
/* Émission de la facture transport (choix du tarif)                        */
/* ---------------------------------------------------------------------- */
export let ftState: any = null;

function ftCurrentPrixLitre(s: any): number | null {
  if (s.mode === "destination") {
    const t = (DATA.tarifsTransport || []).find((x: any) => x.depotOrigine === s.depot && x.destination === s.destination);
    return t ? t.prix : null;
  }
  const f = (DATA.forfaitsCategories || []).find((x: any) => x.categorie === s.forfaitCat);
  return f ? f.prix : null;
}

function transporteurOptionSuffix(t: any, avecIncidents: boolean): string {
  if (!transporteurEstActif(t)) return "— BLOQUÉ (quitus expiré)";
  if (t.statut !== "actif") return "— dossier non actif";
  if (avecIncidents && transporteurDepasseSeuil(t)) return `— ⚠ ${transporteurNbIncidents(t)} incidents`;
  return "";
}

function TransporteurSelect({ value, onChange, avecIncidents }: { value: string; onChange: (v: string) => void; avecIncidents: boolean }) {
  const list = DATA.fournisseursTransport || [];
  return (
    <Field label={<>Transporteur à payer {list.length === 0 ? <span style={{ color: "var(--red)" }}>— aucun transporteur enregistré</span> : null}</>}>
      <select className="field-input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— Choisir un transporteur —</option>
        {list.map((t: any) => (
          <option key={t.id} value={t.id} disabled={!transporteurEstActif(t)}>
            {nomTransporteur(t)} {transporteurOptionSuffix(t, avecIncidents)}
          </option>
        ))}
      </select>
    </Field>
  );
}

function CategorieChargeSelect({ value, onChange, ordre }: { value: string; onChange: (v: string) => void; ordre?: string[] }) {
  const opts = ordre ? ordre.map((k) => CATEGORIES_CHARGE.find((c) => c[0] === k)!) : CATEGORIES_CHARGE;
  return (
    <Field label="Catégorie de charge">
      <select className="field-input" value={value} onChange={(e) => onChange(e.target.value)}>
        {opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </Field>
  );
}

function FactureTransportModal({ selection }: { selection: any[] }) {
  useData();
  const [, setTick] = useState(0);
  const s = ftState;
  const upd = (patch: any) => { Object.assign(ftState, patch); setTick((t) => t + 1); };
  const depots = [...new Set((DATA.tarifsTransport || []).map((t: any) => t.depotOrigine))] as string[];
  const destinationsForDepot = (DATA.tarifsTransport || []).filter((t: any) => t.depotOrigine === s.depot);
  const prixLitre = ftCurrentPrixLitre(s);
  const totalLitres = selection.reduce((sum, r) => sum + (parseInt(r.ct.quantite, 10) || 0), 0);
  const montantTotal = prixLitre != null ? Math.round(prixLitre * totalLitres) : null;
  const nonConformes = selection.filter((r) => r.ct.destinationLivree && !r.ct.destinationConforme);
  const canSubmit = prixLitre != null && s.transporteurId && s.facturePhysique && s.blPhysique;
  return (
    <Modal
      title="Émettre la facture transport"
      sub={`${selection.length} BL sélectionné${selection.length > 1 ? "s" : ""} — le même tarif s'applique à toute la sélection`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={!canSubmit} onClick={() => openAPTransportFormModal(selection, montantTotal)}>Continuer — Autorisation de paiement</button>
      </>}
    >
      <div style={{ maxHeight: 130, overflowY: "auto", border: "1px solid var(--gray-100)", borderRadius: 8, padding: "8px 10px", marginBottom: 14 }}>
        {selection.map((r) => (
          <div key={r.key} className="stat-row" style={{ padding: "5px 0" }}><span>{r.ct.ref} — {r.c.client}</span><span className="v">{Number(r.ct.quantite).toLocaleString("fr-FR")} L</span></div>
        ))}
      </div>

      <TransporteurSelect value={s.transporteurId} onChange={(v) => upd({ transporteurId: v })} avecIncidents />
      <div className="rowsub" style={{ marginBottom: 14 }}>Un transporteur au quitus fiscal expiré ou au dossier non actif ne peut pas être sélectionné.</div>

      <div className="radio2">
        <label className={s.mode === "destination" ? "picked-ok" : ""}>
          <input type="radio" name="ft-mode" value="destination" checked={s.mode === "destination"} onChange={() => upd({ mode: "destination" })} /> Tarif par destination
        </label>
        <label className={s.mode === "forfait" ? "picked-ok" : ""}>
          <input type="radio" name="ft-mode" value="forfait" checked={s.mode === "forfait"} onChange={() => upd({ mode: "forfait" })} /> Forfait par catégorie
        </label>
      </div>

      {s.mode === "destination" ? (
        <>
          <Field label="Dépôt d'origine">
            <select className="field-input" value={s.depot} onChange={(e) => upd({ depot: e.target.value, destination: "" })}>
              <option value="">— Choisir —</option>
              {depots.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </Field>
          {s.depot ? (
            <Field label="Destination">
              <select className="field-input" value={s.destination} onChange={(e) => upd({ destination: e.target.value })}>
                <option value="">— Choisir —</option>
                {destinationsForDepot.map((t: any) => <option key={t.id || t.destination} value={t.destination}>{t.destination} — {fmtGNF2(t.prix)}</option>)}
              </select>
            </Field>
          ) : null}
        </>
      ) : (
        <Field label="Catégorie de client">
          <select className="field-input" value={s.forfaitCat} onChange={(e) => upd({ forfaitCat: e.target.value })}>
            <option value="">— Choisir —</option>
            {(DATA.forfaitsCategories || []).map((f: any) => <option key={f.id || f.categorie} value={f.categorie}>{f.categorie} — {fmtGNF2(f.prix)}</option>)}
          </select>
        </Field>
      )}

      <CategorieChargeSelect value={s.categorie} onChange={(v) => upd({ categorie: v })} />

      <div className="cit" style={prixBoxStyle(4)}>
        <span>Prix / litre</span><span>{prixLitre != null ? fmtGNF2(prixLitre) : "—"}</span>
      </div>
      <div className="cit" style={prixBoxStyle(16)}>
        <span>Montant total ({totalLitres.toLocaleString("fr-FR")} L, {selection.length} facture{selection.length > 1 ? "s" : ""})</span>
        <span>{montantTotal != null ? fmtGNF(montantTotal) : "—"}</span>
      </div>
      {nonConformes.length > 0 ? (
        <div className="rowsub" style={{ color: "var(--gold2-dark)", marginBottom: 12 }}>
          ⚠ Destination réelle de livraison différente de la destination initiale du bon de commande pour {nonConformes.map((r) => r.ct.ref).join(", ")} — le tarif appliqué doit correspondre à la destination réelle.
        </div>
      ) : null}

      <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>Pièces physiques du transporteur (obligatoires)</div>
      <Field label="Copie de la facture transporteur">
        <FileDrop folder="pieces-facture-transport" value={s.facturePhysique} label="Cliquer pour charger la facture (PDF, Word, Excel, CSV, photo…)"
          onChange={(stored) => { ftPieceChange("facturePhysique", stored); setTick((t) => t + 1); }} />
      </Field>
      <Field label="Copie des BL transporteur">
        <FileDrop folder="pieces-facture-transport" value={s.blPhysique} label="Cliquer pour charger les BL (PDF, Word, Excel, CSV, photo…)"
          onChange={(stored) => { ftPieceChange("blPhysique", stored); setTick((t) => t + 1); }} />
      </Field>
    </Modal>
  );
}

export function openFactureTransportModal() {
  const selection = ftEligibleRows().filter((r) => ftSelectedKeys.has(r.key));
  if (selection.length === 0) { toast("Sélectionnez au moins un BL à facturer."); return; }
  const destinationsLivrees = [...new Set(selection.map((r) => r.ct.destinationLivree).filter(Boolean))];
  const destinationParDefaut = destinationsLivrees.length === 1 ? destinationsLivrees[0] : "";
  ftState = { mode: "destination", depot: "", destination: destinationParDefaut, forfaitCat: "", categorie: "consommations", transporteurId: "", facturePhysique: "", blPhysique: "" };
  openModal(<FactureTransportModal selection={selection} />);
}

export function ftPieceChange(key: "facturePhysique" | "blPhysique", stored: string) {
  if (!ftState) return;
  ftState[key] = stored;
}

/* ---------------------------------------------------------------------- */
/* AP transport manuelle (sans BL suivi)                                    */
/* ---------------------------------------------------------------------- */
export let apManuel: any = null;

function apManuelComplet(s: any): boolean {
  const montantNum = parseInt(String(s.montant).replace(/\D/g, ""), 10) || 0;
  return !!(s.transporteurId && montantNum > 0 && s.numeroFacture.trim() && s.dateEmission && s.modalitePaiement && s.beneficiaireAdresse.trim() && s.motif.trim());
}

function SignataireLine() {
  const r = currentRole();
  return <div className="rowsub" style={{ marginTop: 10 }}>Signataire autorisé (émetteur) : {currentPerson()} — {r?.label}</div>;
}

function APFields({ s, upd }: { s: any; upd: (p: any) => void }) {
  return (
    <>
      <Field label="N° de facture">
        <input type="text" className="field-input" value={s.numeroFacture} onChange={(e) => upd({ numeroFacture: e.target.value })} placeholder="Numéro indiqué sur la facture du transporteur" />
      </Field>
      <Field label="Date d'émission">
        <input type="date" className="field-input" value={s.dateEmission} onChange={(e) => upd({ dateEmission: e.target.value })} />
      </Field>
      <Field label="Modalité de paiement">
        <select className="field-input" value={s.modalitePaiement} onChange={(e) => upd({ modalitePaiement: e.target.value })}>
          <option value="">— Choisir —</option>
          {FINANCE_MODES_REGLEMENT.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </Field>
      <Field label="Adresse du bénéficiaire">
        <input type="text" className="field-input" value={s.beneficiaireAdresse} onChange={(e) => upd({ beneficiaireAdresse: e.target.value })} />
      </Field>
      <Field label="Motif du paiement">
        <textarea className="field-input" rows={2} value={s.motif} onChange={(e) => upd({ motif: e.target.value })} placeholder="Ex : règlement facture transport carburant..." />
      </Field>
    </>
  );
}

function APTransportManuelleModal() {
  useData();
  const [, setTick] = useState(0);
  const s = apManuel;
  const upd = (patch: any) => { Object.assign(apManuel, patch); setTick((t) => t + 1); };
  return (
    <Modal
      title="Nouvelle autorisation de paiement — facture transporteur"
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <AsyncButton className="btn gold" disabled={!apManuelComplet(s)} busyLabel="Enregistrement en cours..." onClick={apManuelSubmit}>Émettre l'autorisation de paiement</AsyncButton>
      </>}
    >
      <div className="rowsub" style={{ marginBottom: 12 }}>À remplir par la Comptabilité, même format que le formulaire papier "Autorisation de paiement". Pour une facture liée à un BL suivi dans le système, utilisez plutôt "Gestion facture transport".</div>
      <TransporteurSelect value={s.transporteurId} onChange={(v) => upd({ transporteurId: v })} avecIncidents={false} />
      <CategorieChargeSelect value={s.categorie} onChange={(v) => upd({ categorie: v })} ordre={["transport", "consommations", "marchandises", "fournitures", "immobilisations"]} />
      <Field label="Montant (GNF)">
        <input type="text" className="field-input" value={s.montant} onChange={(e) => upd({ montant: e.target.value })} placeholder="Ex : 12 500 000" />
      </Field>
      <APFields s={s} upd={upd} />
      <Field label="Copie de la facture transporteur">
        <FileDrop folder="pieces-facture-transport" value={s.facturePhysique} label="Cliquer pour charger la facture (PDF, Word, Excel, CSV, photo…)"
          onChange={(stored) => { apManuelPieceChange(stored); setTick((t) => t + 1); }} />
      </Field>
      <SignataireLine />
    </Modal>
  );
}

export function ouvrirNouvelleAPTransportManuelle() {
  apManuel = { transporteurId: "", categorie: "transport", montant: "", numeroFacture: "", dateEmission: todayISOGuinee(), modalitePaiement: "", beneficiaireAdresse: "Conakry", motif: "", facturePhysique: "" };
  openModal(<APTransportManuelleModal />);
}

export function apManuelPieceChange(stored: string) {
  if (!apManuel) return;
  apManuel.facturePhysique = stored;
}

export async function apManuelSubmit() {
  const s = apManuel;
  if (!s) return;
  const transporteur = findFournisseurTransport(s.transporteurId);
  if (!transporteur) { toast("Merci de choisir un transporteur à payer."); return; }
  if (!transporteurEstActif(transporteur)) { toast(`${transporteur.nom} est bloqué (quitus fiscal expiré) — impossible de le payer.`); return; }
  const montant = parseInt(String(s.montant).replace(/\D/g, ""), 10) || 0;
  if (montant <= 0) { toast("Merci de saisir un montant."); return; }
  if (!s.numeroFacture.trim() || !s.dateEmission || !s.modalitePaiement || !s.beneficiaireAdresse.trim() || !s.motif.trim()) { toast("Merci de compléter l'autorisation de paiement."); return; }
  const nom = nomTransporteur(transporteur);
  const emisPar = currentPerson();

  const apRef = await nextRefFrais("autorisations_paiement", "AP-2026-", DATA.paiements);
  const piecesJointes = s.facturePhysique ? [{ nom: "Facture transporteur (physique)", fichier: s.facturePhysique }] : [];
  const newAP: any = {
    id: uid("p"), ref: apRef, dossierRef: apRef, fournisseur: nom, filiale: FILIALE, categorie: s.categorie,
    montant, statut: "attente_controle_interne", jours: 0, ecart: false, motif: s.motif, piecesJointes,
    numeroFacture: s.numeroFacture, dateEmission: s.dateEmission, modalitePaiement: s.modalitePaiement,
    beneficiaireAdresse: s.beneficiaireAdresse, emisPar,
  };
  const apInserted = await dbInsert("autorisations_paiement", {
    ref: apRef, dossier_ref: apRef, fournisseur: nom, filiale: FILIALE, categorie: s.categorie,
    montant, statut: "attente_controle_interne", jours: 0, ecart: false, motif: s.motif, pieces_jointes: piecesJointes,
    numero_facture: s.numeroFacture, date_emission: s.dateEmission, modalite_paiement: s.modalitePaiement,
    beneficiaire_adresse: s.beneficiaireAdresse, emis_par: emisPar,
  });
  if (!apInserted) {
    openErrorBanner(`Échec de l'enregistrement de l'autorisation de paiement sur la base. Rien n'a été validé — ouvrez la console du navigateur (F12) pour voir le message d'erreur exact, ou vérifiez les policies RLS sur "autorisations_paiement".`);
    return;
  }
  newAP.id = apInserted.id;
  DATA.paiements.push(newAP);
  closeModal();
  toast(`${apRef} émise — autorisation de paiement transmise au Contrôle Interne.`);
  commit();
}

/* ---------------------------------------------------------------------- */
/* Autorisation de paiement liée à la facture transport                     */
/* ---------------------------------------------------------------------- */
export let apTransportForm: any = null;

function APTransportFormModal({ selection, montantTotal }: { selection: any[]; montantTotal: number | null }) {
  const [, setTick] = useState(0);
  const f = apTransportForm;
  const upd = (patch: any) => { Object.assign(apTransportForm, patch); setTick((t) => t + 1); };
  const transporteur = findFournisseurTransport(ftState?.transporteurId);
  const nom = transporteur ? nomTransporteur(transporteur) : "—";
  const clients = [...new Set(selection.map((r) => r.c.client))].join(", ");
  const complet = f.numeroFacture.trim() && f.dateEmission && f.modalitePaiement && f.beneficiaireAdresse.trim() && f.motif.trim();
  return (
    <Modal
      title="Autorisation de paiement — à remplir"
      sub={`${nom} · ${montantTotal != null ? fmtGNF(montantTotal) : "—"}`}
      footer={<>
        <button className="btn ghost" onClick={() => { closeModal(); openFactureTransportModal(); }}>Retour</button>
        <AsyncButton className="btn gold" disabled={!complet} busyLabel="Enregistrement en cours..." onClick={() => factureTransportSubmit(selection, f)}>
          Émettre {selection.length > 1 ? `(${selection.length} factures)` : ""}
        </AsyncButton>
      </>}
    >
      <div className="rowsub" style={{ marginBottom: 12 }}>Émise par la Comptabilité avant transmission au Contrôle Interne — mêmes informations que le formulaire papier "Autorisation de paiement".</div>
      <StatRow label="Fournisseur / bénéficiaire" value={nom} />
      <StatRow label="Client(s)" value={clients || "—"} />
      <StatRow label="Montant (GNF)" value={montantTotal != null ? fmtGNF(montantTotal) : "—"} />
      <div style={{ marginTop: 10 }} />
      <APFields s={f} upd={upd} />
      <SignataireLine />
    </Modal>
  );
}

export function openAPTransportFormModal(selection: any[], montantTotal: number | null) {
  apTransportForm = { numeroFacture: "", dateEmission: todayISOGuinee(), modalitePaiement: "", beneficiaireAdresse: "Conakry", motif: "" };
  closeModal();
  openModal(<APTransportFormModal selection={selection} montantTotal={montantTotal} />);
}

export async function factureTransportSubmit(selection: any[], apForm: any) {
  const s = ftState;
  if (!s) return;
  const prixLitre = s.mode === "destination"
    ? ((DATA.tarifsTransport || []).find((x: any) => x.depotOrigine === s.depot && x.destination === s.destination) || {}).prix
    : ((DATA.forfaitsCategories || []).find((x: any) => x.categorie === s.forfaitCat) || {}).prix;
  if (prixLitre == null) { toast("Merci de choisir un tarif."); return; }
  const transporteur = findFournisseurTransport(s.transporteurId);
  if (!transporteur) { toast("Merci de choisir un transporteur à payer."); return; }
  if (!transporteurEstActif(transporteur)) { toast(`${transporteur.nom} est bloqué (quitus fiscal expiré) — impossible de le payer.`); return; }
  if (!apForm || !apForm.numeroFacture || !apForm.dateEmission || !apForm.modalitePaiement || !apForm.beneficiaireAdresse || !apForm.motif) { toast("Merci de compléter l'autorisation de paiement."); return; }
  const categorie = s.categorie;
  const nom = nomTransporteur(transporteur);
  const emisPar = currentPerson();

  const refs: string[] = [];
  let echecEnregistrement = false;
  for (const { c, ct } of selection) {
    const quantite = parseInt(ct.quantite, 10) || 0;
    const montant = Math.round(prixLitre * quantite);
    const ref = await nextRefFrais("factures_transport", "FT-2026-", DATA.facturesTransport);
    const destination = s.mode === "destination" ? s.destination : s.forfaitCat;
    const blRefOfficiel = ct.numeroBLReel || ct.ref;
    const newFT: any = { ref, blRef: blRefOfficiel, client: c.client, transporteur: nom, montant, categorie, destination, quantite, prixLitre, filiale: FILIALE };

    const piecesJointes = [
      { nom: "Facture transporteur (physique)", fichier: s.facturePhysique },
      { nom: "BL transporteur (physique)", fichier: s.blPhysique },
      { nom: "Facture transport (système)", fichier: `facture_systeme_${ref}.pdf` },
    ];
    const apRef = await nextRefFrais("autorisations_paiement", "AP-2026-", DATA.paiements);
    const newAP: any = {
      id: uid("p"), ref: apRef, dossierRef: ref, fournisseur: nom, filiale: FILIALE, categorie,
      montant, statut: "attente_controle_interne", jours: 0, ecart: false, motif: apForm.motif, piecesJointes,
      numeroFacture: apForm.numeroFacture, dateEmission: apForm.dateEmission, modalitePaiement: apForm.modalitePaiement,
      beneficiaireAdresse: apForm.beneficiaireAdresse, emisPar,
    };

    const ftInserted = await dbInsert("factures_transport", { ref, bl_ref: blRefOfficiel, client: c.client, transporteur: nom, montant, categorie, destination, quantite, prix_litre: prixLitre, filiale: FILIALE });
    const apInserted = await dbInsert("autorisations_paiement", {
      ref: apRef, dossier_ref: ref, fournisseur: nom, filiale: FILIALE, categorie,
      montant, statut: "attente_controle_interne", jours: 0, ecart: false, motif: apForm.motif, pieces_jointes: piecesJointes,
      numero_facture: apForm.numeroFacture, date_emission: apForm.dateEmission, modalite_paiement: apForm.modalitePaiement,
      beneficiaire_adresse: apForm.beneficiaireAdresse, emis_par: emisPar,
    });
    if (!ftInserted || !apInserted) {
      echecEnregistrement = true;
      continue;
    }
    newFT.id = ftInserted.id;
    newAP.id = apInserted.id;

    DATA.facturesTransport = DATA.facturesTransport || [];
    DATA.facturesTransport.push(newFT);
    DATA.paiements.push(newAP);
    const prevFactureTransportRef = ct.factureTransportRef;
    ct.factureTransportRef = ref;
    refs.push(ref);
    dbUpdate("commandes_clients", c.ref, { citernes: c.citernes }).then((ok) => {
      if (!ok) {
        ct.factureTransportRef = prevFactureTransportRef;
        toast(`Échec de la liaison de la facture ${ref} au BL ${ct.ref} — rien n'a été sauvegardé pour ce lien, réessaie.`);
        commit();
      }
    });
  }

  if (refs.length > 0 || !echecEnregistrement) closeModal();
  if (echecEnregistrement) {
    openErrorBanner(`Échec de l'enregistrement sur la base pour ${selection.length - refs.length} facture(s) sur ${selection.length}. Rien n'a été validé pour ces dossiers — ouvrez la console du navigateur (F12) pour voir le message d'erreur exact de Supabase, ou vérifiez les policies RLS sur "factures_transport" et "autorisations_paiement".`);
  }
  if (refs.length > 0) {
    ftSelectedKeys.clear();
    toast(`${refs.length} facture${refs.length > 1 ? "s" : ""} transport émise${refs.length > 1 ? "s" : ""} et confirmée${refs.length > 1 ? "s" : ""} en base — autorisation${refs.length > 1 ? "s" : ""} de paiement transmise${refs.length > 1 ? "s" : ""} directement au Contrôle Interne.`);
  }
  commit();
}
