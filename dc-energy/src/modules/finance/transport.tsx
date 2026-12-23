import { useEffect, useState } from "react";
import { Plus, Printer } from "lucide-react";
import { DATA, commit, refreshFournisseursTransport, useData, scoped } from "@/store/data";
import { currentPerson, currentRole } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais, sb, uploadFile } from "@/lib/db";
import { toast, openModal, closeModal, Modal, openErrorBanner } from "@/lib/ui";
import { imprimerFactureTransport } from "@/modules/achats/facturesTransport";
import { fmtGNF, fmtGNF2, uid, todayISOGuinee } from "@/lib/format";
import { CatTag, Tag, TONES } from "@/lib/statuts";
import { FILIALE } from "@/lib/config";
import { Panel, EmptyRow, Field, FileDrop, MoneyInput, TableWrap, AsyncButton, StatRow } from "@/components/kit";
import { transporteurEstActif, findFournisseurTransport } from "@/modules/achats";
import { transporteurNbIncidents, transporteurDepasseSeuil } from "@/modules/dg";
import { contratActifPour } from "@/modules/commercial";
import { FINANCE_MODES_REGLEMENT, nomTransporteur } from "./helpers";
import { genererPdfFactureTransport } from "./transportPdf";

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
let ftSubmitting = false;

function ftNormalizeTransporteur(nom: string): string {
  return nom.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

async function supprimerPdfTransport(path: string): Promise<string | null> {
  try {
    const { error } = await sb.storage.from("documents").remove([path]);
    if (error) {
      console.error("[factureTransportSubmit] Failed to remove temporary PDF:", { path, error });
      return error.message;
    }
    return null;
  } catch (error) {
    console.error("[factureTransportSubmit] Failed to remove temporary PDF:", { path, error });
    return error instanceof Error ? error.message : String(error);
  }
}

function ftPayeesPourBL(c: any, ct: any): string[] {
  const identity = (label: string) =>
    label.trim().replace(/\s+/g, " ");
  const nomBL = String(ct.transporteurNom || "").trim();
  if (nomBL) return [identity(nomBL)];

  if (c.transporteur === "client") {
    const client = String(c.client || "Client").trim();
    return [`Client lui-même — ${identity(client)}`];
  }

  if (c.transporteur === "enregistre") {
    return (c.transporteursNoms || [])
      .map((nom: string) => String(nom).trim())
      .filter(Boolean)
      .map(identity);
  }

  if (c.transporteur === "interne") {
    return ["Interne"];
  }

  return c.transporteur ? [identity(String(c.transporteur))] : [];
}

function ftCleTransporteurPourBL(c: any, ct: any): string {
  return ftPayeesPourBL(c, ct)
    .map(ftNormalizeTransporteur)
    .sort()
    .join("|");
}

function ftPayeesPourSelection(selection: any[]): string[] {
  const payees = new Map<string, string>();
  for (const { c, ct } of selection) {
    for (const payee of ftPayeesPourBL(c, ct)) {
      const key = payee.toLocaleLowerCase();
      if (!payees.has(key)) payees.set(key, payee);
    }
  }
  return [...payees.values()].sort((a, b) => a.localeCompare(b));
}

export function ftEligibleRows(): { c: any; ct: any; idx: number; key: string; transporteur: string; transporteurKey: string }[] {
  const rows: any[] = [];
  scoped(DATA.commandesClients).forEach((c: any) => {
    if (!c.citernes) return;
    c.citernes.forEach((ct: any, idx: number) => {
      if (ct.livre && !ct.factureTransportRef) {
        const payees = ftPayeesPourBL(c, ct);
        rows.push({
          c,
          ct,
          idx,
          key: `${c.id}|${idx}`,
          transporteur: payees.join(" + ") || "Non renseigné",
          transporteurKey: ftCleTransporteurPourBL(c, ct),
        });
      }
    });
  });
  return rows;
}

export function ftToggleSelect(key: string) {
  const eligible = ftEligibleRows();
  if (ftSelectedKeys.has(key)) {
    ftSelectedKeys.delete(key);
  } else {
    const row = eligible.find((r) => r.key === key);
    if (!row) return;
    if (ftPayeesPourBL(row.c, row.ct).length !== 1) {
      toast("Chaque BL consolidé doit avoir un seul transporteur renseigné.");
      return;
    }
    const selectedTransporteurs = new Set(
      eligible
        .filter((r) => ftSelectedKeys.has(r.key))
        .map((r) => r.transporteurKey)
    );
    if (selectedTransporteurs.size && !selectedTransporteurs.has(row.transporteurKey)) {
      toast("Une facture consolidée ne peut regrouper que des BL du même transporteur.");
      return;
    }
    ftSelectedKeys.add(key);
  }
  commit();
}

export function ViewComptable_facturesTransport() {
  const data = useData();
  const list = data.facturesTransport || [];
  const eligibles = ftEligibleRows();
  const nSel = eligibles.filter((r) => ftSelectedKeys.has(r.key)).length;
  return (
    <>
      <Panel
        title="BL livrés en attente de facturation"
        count={`${eligibles.length} BL éligible${eligibles.length > 1 ? "s" : ""}`}
        sub="Tous les BL livrés sans facture transport apparaissent ici, quel que soit le transporteur. Une facture consolidée ne peut regrouper que des BL du même transporteur."
      >
        <TableWrap>
          <table>
            <thead><tr><th></th><th>N° BL</th><th>Transporteur</th><th>Commande</th><th>Client</th><th>Quantité</th><th>Livré le</th><th>Statut</th></tr></thead>
            <tbody>
              {eligibles.length === 0 ? <EmptyRow cols={8}>Aucun BL livré en attente de facturation.</EmptyRow> : null}
              {eligibles.map(({ c, ct, key, transporteur }) => {
                const contrat = contratActifPour(c.client);
                const echeance = (ct.joursLivraison || 0) >= 3;
                return (
                  <tr key={key}>
                    <td><input type="checkbox" checked={ftSelectedKeys.has(key)} onChange={() => ftToggleSelect(key)} style={{ width: 18, height: 18, cursor: "pointer" }} /></td>
                    <td className="ref">{ct.ref}</td>
                    <td className="rowsub">{transporteur}</td>
                    <td className="rowsub">{c.ref}</td>
                    <td className="rowtitle">{c.client}</td>
                    <td className="amount">{Number(ct.quantiteLivree ?? ct.quantite).toLocaleString("fr-FR")} L</td>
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
        sub="Générées à partir des BL livrés. La Comptabilité consolide la facture fournisseur et transmet directement l'autorisation au Contrôle Interne. Le transport n’est pas facturé au client."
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
                        ? <span className={`tag ${paiement.statut === "payee" ? "tag-complete" : "tag-neutral"}`}>{paiement.statut === "payee" ? "Payée" : paiement.statut}</span>
                        : <span className="tag" style={{ color: "var(--gold2-dark)", background: "var(--gold2-bg)" }}>En attente Contrôle Interne</span>}
                    </td>
                    <td>
                      <button
                        className="btn ghost sm"
                        title="Imprimer la facture de transport"
                        onClick={() => imprimerFactureTransport(f.ref)}
                      >
                        <Printer size={14} />
                        Imprimer
                      </button>
                    </td>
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

/* ---------------------------------------------------------------------- */
/* Émission de la facture transport (choix du tarif)                        */
/* ---------------------------------------------------------------------- */
export let ftState: any = null;

function ftCurrentPrixLitre(s: any): number | null {
  if (s.mode === "destination") {
    const t = (DATA.tarifsTransport || []).find((x: any) => x.depotOrigine === s.depot && x.destination === s.destination);
    return t ? t.prix : null;
  }
  return null;
}

function ftForfaitSelection(s: any): number | null {
  if (s.mode !== "forfait") return null;
  const f = (DATA.forfaitsCategories || []).find((x: any) => x.categorie === s.forfaitCat);
  return f ? Number(f.prix) : null;
}

function ftModeTarif(s: any): "litre" | "forfait_bl" | "forfait_global" {
  if (s.mode === "destination") return "litre";
  if (s.forfaitMode === "bl") return "forfait_bl";
  return "forfait_global";
}

function ftMontantTransport(s: any, selection: any[]): number | null {
  const totalLitres = selection.reduce(
    (sum, r) => sum + Number(r.ct.quantiteLivree ?? r.ct.quantite ?? 0),
    0
  );
  const mode = ftModeTarif(s);
  if (mode === "litre") {
    const prix = ftCurrentPrixLitre(s);
    return prix != null ? Math.round(prix * totalLitres) : null;
  }
  const forfait = ftForfaitSelection(s);
  if (forfait == null) return null;
  if (mode === "forfait_bl") return Math.round(forfait * selection.length);
  return Math.round(forfait);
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
  const payees = ftPayeesPourSelection(selection);
  const depots = [...new Set((DATA.tarifsTransport || []).map((t: any) => t.depotOrigine))] as string[];
  const destinationsForDepot = (DATA.tarifsTransport || []).filter((t: any) => t.depotOrigine === s.depot);
  const prixLitre = ftCurrentPrixLitre(s);
  const forfait = ftForfaitSelection(s);
  const totalLitres = selection.reduce(
    (sum, r) =>
      sum + Number(r.ct.quantiteLivree ?? r.ct.quantite ?? 0),
    0
  );
  const montantTotal = ftMontantTransport(s, selection);
  const nonConformes = selection.filter((r) => r.ct.destinationLivree && !r.ct.destinationConforme);
  const modeTarif = ftModeTarif(s);
  const tariffReady = modeTarif === "litre"
    ? prixLitre != null && prixLitre > 0
    : forfait != null && forfait > 0;
  const canSubmit = tariffReady && payees.length === 1 && s.facturePhysique && s.blPhysique;
  return (
    <Modal
      title="Émettre la facture transport"
      sub={`${selection.length} BL sélectionné${selection.length > 1 ? "s" : ""} — un seul transporteur pour toute la sélection`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={!canSubmit} onClick={() => openAPTransportFormModal(selection, montantTotal)}>Continuer — Autorisation de paiement</button>
      </>}
    >
      <div style={{ maxHeight: 130, overflowY: "auto", border: "1px solid var(--gray-100)", borderRadius: 8, padding: "8px 10px", marginBottom: 14 }}>
        {selection.map((r) => (
          <div key={r.key} className="stat-row" style={{ padding: "5px 0" }}><span>{r.ct.ref} — {r.c.client} · {r.transporteur}</span><span className="v">{Number(r.ct.quantiteLivree ?? r.ct.quantite).toLocaleString("fr-FR")} L</span></div>
        ))}
      </div>

      <div className="rowsub" style={{ marginBottom: 14 }}>
        Transporteur et bénéficiaire détecté depuis les BL : <strong>{payees[0] || "Non renseigné"}</strong>
      </div>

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
        <>
          <Field label="Mode du forfait">
            <select className="field-input" value={s.forfaitMode} onChange={(e) => upd({ forfaitMode: e.target.value })}>
              <option value="bl">Forfait par BL</option>
              <option value="global">Forfait global pour toute la sélection</option>
            </select>
          </Field>
          <Field label="Catégorie de client">
            <select className="field-input" value={s.forfaitCat} onChange={(e) => upd({ forfaitCat: e.target.value })}>
              <option value="">— Choisir —</option>
              {(DATA.forfaitsCategories || []).map((f: any) => <option key={f.id || f.categorie} value={f.categorie}>{f.categorie} — {fmtGNF2(f.prix)}</option>)}
            </select>
          </Field>
        </>
      )}

      <CategorieChargeSelect value={s.categorie} onChange={(v) => upd({ categorie: v })} />

      <div className="cit" style={prixBoxStyle(4)}>
        <span>{modeTarif === "litre" ? "Prix / litre" : "Montant forfaitaire"}</span>
        <span>{modeTarif === "litre" ? (prixLitre != null ? fmtGNF2(prixLitre) : "—") : (forfait != null ? fmtGNF(forfait) : "—")}</span>
      </div>
      <div className="cit" style={prixBoxStyle(16)}>
        <span>Montant total ({totalLitres.toLocaleString("fr-FR")} L, {selection.length} BL)</span>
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
  const payees = ftPayeesPourSelection(selection);
  if (payees.length !== 1 || selection.some((r) => ftPayeesPourBL(r.c, r.ct).length !== 1)) {
    toast("Les BL sélectionnés doivent avoir exactement le même transporteur.");
    return;
  }
  if (new Set(selection.map((r) => r.transporteurKey)).size !== 1) {
    toast("Une facture consolidée ne peut regrouper que des BL du même transporteur.");
    return;
  }
  const destinationsLivrees = [...new Set(selection.map((r) => r.ct.destinationLivree).filter(Boolean))];
  const destinationParDefaut = destinationsLivrees.length === 1 ? destinationsLivrees[0] : "";
  ftState = { mode: "destination", depot: "", destination: destinationParDefaut, forfaitCat: "", forfaitMode: "bl", categorie: "consommations", facturePhysique: "", blPhysique: "" };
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
  useEffect(() => {
    void refreshFournisseursTransport().then((ok) => {
      if (!ok) openErrorBanner("Impossible de charger les fournisseurs transport. Vérifiez votre connexion et réessayez.");
    }).catch((error) => {
      console.error("[fournisseurs_transport] failed to refresh:", error);
      openErrorBanner("Impossible de charger les fournisseurs transport. Vérifiez votre connexion et réessayez.");
    });
  }, []);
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
        <MoneyInput className="field-input" value={s.montant} onValueChange={(montant) => upd({ montant })} placeholder="Ex : 12 500 000" />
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
  if (!transporteur) {
    toast("Merci de choisir un transporteur à payer.");
    return;
  }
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
    montant, statut: "attente_controle_interne", jours: 0, ecart: 0, motif: s.motif, piecesJointes,
    numeroFacture: s.numeroFacture, dateEmission: s.dateEmission, modalitePaiement: s.modalitePaiement,
    beneficiaireAdresse: s.beneficiaireAdresse, emisPar,
  };
  const apInserted = await dbInsert("autorisations_paiement", {
    ref: apRef, dossier_ref: apRef, fournisseur: nom, filiale: FILIALE, categorie: s.categorie,
    montant, statut: "attente_controle_interne", jours: 0, ecart: 0, motif: s.motif, pieces_jointes: piecesJointes,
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
  const payees = ftPayeesPourSelection(selection);
  const nom = payees.join(" + ") || "—";
  const clients = [...new Set(selection.map((r) => r.c.client))].join(", ");
  const complet = f.numeroFacture.trim() && f.dateEmission && f.modalitePaiement && f.beneficiaireAdresse.trim() && f.motif.trim();
  return (
    <Modal
      title="Autorisation de paiement — à remplir"
      sub={`${nom} · ${montantTotal != null ? fmtGNF(montantTotal) : "—"}`}
      footer={<>
        <button className="btn ghost" onClick={() => { closeModal(); openFactureTransportModal(); }}>Retour</button>
        <AsyncButton className="btn gold" disabled={!complet} busyLabel="Enregistrement en cours..." onClick={() => factureTransportSubmit(selection, f)}>
          Émettre une facture{selection.length > 1 ? ` (${selection.length} BL)` : ""}
        </AsyncButton>
      </>}
    >
      <div className="rowsub" style={{ marginBottom: 12 }}>Une seule autorisation couvrira le montant total et le bénéficiaire détecté dans les BL. Émise par la Comptabilité avant transmission au Contrôle Interne.</div>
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

export async function factureTransportSubmit(
  selection: any[],
  apForm: any
) {
  if (ftSubmitting) {
    toast("Enregistrement déjà en cours. Merci de patienter.");
    return;
  }

  ftSubmitting = true;
  let pdfStoragePath: string | null = null;
  let rpcSucceeded = false;
  let factureWindow: Window | null = null;

  try {
    const s = ftState;
    if (!s) return;

    if (!selection?.length) {
      toast("Sélectionnez au moins un BL à facturer.");
      return;
    }

    const transporteursSelectionnes = new Set(
      selection.map((item) => ftCleTransporteurPourBL(item.c, item.ct))
    );
    if (
      transporteursSelectionnes.size !== 1 ||
      selection.some((item) => ftPayeesPourBL(item.c, item.ct).length !== 1)
    ) {
      throw new Error("Les BL sélectionnés doivent avoir exactement le même transporteur.");
    }

    if (
      !apForm ||
      !apForm.numeroFacture ||
      !apForm.dateEmission ||
      !apForm.modalitePaiement ||
      !apForm.beneficiaireAdresse ||
      !apForm.motif
    ) {
      toast("Merci de compléter l'autorisation de paiement.");
      return;
    }

    const emisPar = currentPerson();

    // Prepare and validate every selected BL.
    const bls = selection.map(({ c, ct }: any) => {
      if (!c?.id || !ct?.ref) {
        throw new Error(
          "Une commande ou une référence interne de BL est manquante."
        );
      }

      if (ct.factureTransportRef) {
        throw new Error(
          `Le BL ${ct.numeroBLReel || ct.ref} est déjà lié à la facture ${ct.factureTransportRef}.`
        );
      }

      const quantite = Number(
        ct.quantiteLivree ?? ct.quantite ?? 0
      );

      if (!Number.isFinite(quantite) || quantite <= 0) {
        throw new Error(
          `Quantité livrée invalide pour le BL ${ct.ref}.`
        );
      }

      return {
        c,
        ct,
        payload: {
          commande_id: c.id,
          bl_interne_ref: ct.ref,
          bl_ref: ct.numeroBLReel || ct.ref,
          quantite,
        },
      };
    });

    const payees = ftPayeesPourSelection(bls);
    if (
      payees.length !== 1 ||
      new Set(bls.map((item) => ftCleTransporteurPourBL(item.c, item.ct))).size !== 1
    ) {
      throw new Error("Les BL sélectionnés doivent avoir exactement le même transporteur.");
    }
    const nom = payees[0];

    for (const payee of payees) {
      const normalizedPayee = ftNormalizeTransporteur(payee);
      const fournisseur = (DATA.fournisseursTransport || []).find(
        (item: any) =>
          ftNormalizeTransporteur(nomTransporteur(item)) === normalizedPayee
      );
      if (fournisseur && !transporteurEstActif(fournisseur)) {
        throw new Error(
          `${payee} est bloqué (quitus fiscal expiré ou dossier non actif) — impossible de le payer.`
        );
      }
    }

    // Do not allow the same official BL twice in one selection.
    const officialRefs = bls.map((x) => x.payload.bl_ref);

    if (new Set(officialRefs).size !== officialRefs.length) {
      throw new Error(
        "La sélection contient plusieurs fois le même numéro de BL."
      );
    }

    const totalLitres = bls.reduce(
      (sum, item) => sum + item.payload.quantite,
      0
    );

    const modeTarif = ftModeTarif(s);
    const forfait = ftForfaitSelection(s);
    const prixLitre = modeTarif === "litre" ? ftCurrentPrixLitre(s) : null;
    let montantForfait: number | null = null;

    if (modeTarif === "litre") {
      if (prixLitre == null || prixLitre <= 0) {
        throw new Error("Merci de choisir un tarif valide.");
      }
    } else {
      if (forfait == null || forfait <= 0) {
        throw new Error("Merci de choisir un forfait valide.");
      }
      montantForfait = Math.round(forfait);
    }

    const montantTotal = modeTarif === "litre"
      ? Math.round((prixLitre as number) * totalLitres)
      : montantForfait as number;

    if (montantTotal <= 0) {
      throw new Error("Le montant total de la facture est invalide.");
    }

    factureWindow = window.open("", "_blank");
    if (factureWindow) {
      factureWindow.opener = null;
      factureWindow.document.title = "Facture transport";
      factureWindow.document.body.textContent = "Création de la facture en cours…";
    }

    const { data: refsData, error: refsError } = await sb.rpc(
      "reserver_refs_facture_transport"
    );

    if (
      refsError ||
      !refsData?.facture_ref ||
      !refsData?.autorisation_ref
    ) {
      console.error(
        "[factureTransportSubmit] Réservation références:",
        refsError
      );

      throw new Error(
        refsError?.message ||
        "Impossible de réserver les références de facturation transport."
      );
    }

    const ref: string = refsData.facture_ref;
    const apRef: string = refsData.autorisation_ref;

    const destination =
      s.mode === "destination" ? s.destination : s.forfaitCat;

    const blRefs = officialRefs
      .slice()
      .sort()
      .join(" + ");

    const clients = [
      ...new Set(
        bls
          .map((x) => x.c.client)
          .filter(Boolean)
      ),
    ];

    const client = clients.join(" + ");

    const facturePayload = {
      ref,
      bl_ref: blRefs,
      client,
      transporteur: nom,
      montant: montantTotal,
      categorie: "transport",
      destination,
      depot_origine: s.depot || null,
      quantite: totalLitres,
      prix_litre: prixLitre,
      mode_tarif: modeTarif,
      montant_forfait: montantForfait,
      filiale: FILIALE,
    };

    const pdfFile = await genererPdfFactureTransport({
      ref,
      numeroFacture: apForm.numeroFacture,
      dateEmission: apForm.dateEmission,
      transporteur: nom,
      client,
      blRef: blRefs,
      destination: destination || null,
      depotOrigine: s.depot || null,
      quantite: totalLitres,
      modeTarif,
      prixLitre,
      montantForfait,
      montant: montantTotal,
      modalitePaiement: apForm.modalitePaiement,
      beneficiaireAdresse: apForm.beneficiaireAdresse,
      motif: apForm.motif,
      emisPar,
    });
    pdfStoragePath = await uploadFile(pdfFile, "factures-transport");
    if (!pdfStoragePath) {
      throw new Error("Le PDF de la facture n'a pas pu être enregistré. La facture n'a pas été créée.");
    }

    const piecesJointes = [
      {
        nom: "Facture transporteur (physique)",
        fichier: s.facturePhysique,
      },
      {
        nom: "BL transporteur (physique)",
        fichier: s.blPhysique,
      },
      {
        nom: "Facture transport (système)",
        fichier: JSON.stringify({ name: pdfFile.name, url: pdfStoragePath }),
      },
    ];

    const autorisationPayload = {
      ref: apRef,
      dossier_ref: ref,
      fournisseur: nom,
      filiale: FILIALE,
      categorie: "transport",
      montant: montantTotal,
      statut: "attente_controle_interne",
      jours: 0,
      ecart: 0,
      motif: apForm.motif,
      pieces_jointes: JSON.parse(JSON.stringify(piecesJointes)),
      numero_facture: apForm.numeroFacture,
      date_emission: apForm.dateEmission,
      modalite_paiement: apForm.modalitePaiement,
      beneficiaire_adresse: apForm.beneficiaireAdresse,
      emis_par: emisPar,
    };

    const rpcPayload = {
      p_facture: facturePayload,
      p_autorisation: autorisationPayload,
      p_bls: bls.map((x) => x.payload),
    };
    console.log(
      "[factureTransportSubmit] Payload JSON",
      JSON.stringify(rpcPayload, null, 2)
    );

    // One atomic transaction for the invoice, payment authorization
    // and links to every selected BL across all customer orders.
    const { data, error } = await sb.rpc(
      "creer_facture_transport_consolidee",
      rpcPayload
    );

    if (error) {
      console.error(
        `[factureTransportSubmit] Consolidated invoice failed: ${JSON.stringify({
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
          payload: rpcPayload,
        })}`
      );

      const cleanupError = pdfStoragePath
        ? await supprimerPdfTransport(pdfStoragePath)
        : null;
      if (!cleanupError) pdfStoragePath = null;
      factureWindow?.close();
      factureWindow = null;

      openErrorBanner(
        `Facturation impossible : ${error.message || "erreur Supabase"}. Aucun BL de cette sélection n'a été facturé.${cleanupError ? ` Le PDF temporaire (${pdfStoragePath}) n'a pas pu être supprimé du stockage : ${cleanupError}` : ""}`
      );
      return;
    }

    rpcSucceeded = true;

    if (!data?.facture || !data?.autorisation) {
      console.error(
        "[factureTransportSubmit] Invalid RPC response:",
        data
      );

      factureWindow?.close();
      factureWindow = null;
      openErrorBanner(
        `La base n'a pas retourné la facture et son autorisation. Le PDF généré (${pdfStoragePath}) a été conservé dans le stockage; vérifiez l'état de la facture avant de recommencer.`
      );
      return;
    }

    const ftInserted = data.facture;
    const apInserted = data.autorisation;

    // Update the local application state only after database success.
    DATA.facturesTransport = DATA.facturesTransport || [];
    DATA.paiements = DATA.paiements || [];

    DATA.facturesTransport.push({
      id: ftInserted.id,
      ref: ftInserted.ref,
      blRef: ftInserted.bl_ref,
      client: ftInserted.client,
      transporteur: ftInserted.transporteur,
      montant: Number(ftInserted.montant),
      categorie: ftInserted.categorie,
      destination: ftInserted.destination,
      depotOrigine: ftInserted.depot_origine || null,
      quantite: Number(ftInserted.quantite),
      prixLitre: ftInserted.prix_litre != null ? Number(ftInserted.prix_litre) : null,
      modeTarif: ftInserted.mode_tarif || modeTarif,
      montantForfait: ftInserted.montant_forfait != null ? Number(ftInserted.montant_forfait) : null,
      filiale: ftInserted.filiale,
    });

    DATA.paiements.push({
      id: apInserted.id,
      ref: apInserted.ref,
      dossierRef: apInserted.dossier_ref,
      fournisseur: apInserted.fournisseur,
      filiale: apInserted.filiale,
      categorie: apInserted.categorie,
      montant: Number(apInserted.montant),
      statut: apInserted.statut,
      jours: apInserted.jours,
      ecart: apInserted.ecart,
      motif: apInserted.motif,
      piecesJointes,
      numeroFacture: apInserted.numero_facture,
      dateEmission: apInserted.date_emission,
      modalitePaiement: apInserted.modalite_paiement,
      beneficiaireAdresse: apInserted.beneficiaire_adresse,
      emisPar: apInserted.emis_par,
    });

    // All selected BLs now share the same invoice reference.
    for (const item of bls) {
      item.ct.factureTransportRef = ref;
    }

    ftSelectedKeys.clear();
    closeModal();

    toast(
      `${bls.length} BL consolidé(s) dans une seule facture ${ref} de ${montantTotal.toLocaleString("fr-FR")} GNF. Une seule autorisation ${apRef} a été créée.`
    );

    commit();

    if (!factureWindow) {
      toast("Facture créée, mais le navigateur a bloqué l'ouverture du PDF. Autorisez les fenêtres surgissantes pour ce site.");
      return;
    }

    try {
      const { data: pdfUrl, error: pdfUrlError } = await sb.storage
        .from("documents")
        .createSignedUrl(pdfStoragePath, 600);
      if (pdfUrlError || !pdfUrl?.signedUrl) {
        console.error("[factureTransportSubmit] PDF signed URL:", pdfUrlError);
        factureWindow.close();
        factureWindow = null;
        toast(`Facture ${ref} créée, mais le PDF n'a pas pu être ouvert : ${pdfUrlError?.message || "URL signée indisponible"}.`);
        return;
      }
      factureWindow.location.replace(pdfUrl.signedUrl);
      factureWindow = null;
    } catch (error) {
      console.error("[factureTransportSubmit] PDF signed URL:", error);
      factureWindow.close();
      factureWindow = null;
      toast(`Facture ${ref} créée, mais le PDF n'a pas pu être ouvert : ${error instanceof Error ? error.message : String(error)}.`);
    }
  } catch (error: any) {
    console.error("[factureTransportSubmit]", error);
    factureWindow?.close();

    let cleanupWarning = "";
    if (pdfStoragePath && !rpcSucceeded) {
      const cleanupError = await supprimerPdfTransport(pdfStoragePath);
      if (cleanupError) {
        cleanupWarning = ` Le PDF temporaire reste dans le stockage (${pdfStoragePath}) : ${cleanupError}`;
      } else {
        pdfStoragePath = null;
      }
    }

    openErrorBanner(
      `${error?.message || "Une erreur est survenue pendant la facturation."}${cleanupWarning}`
    );
  } finally {
    ftSubmitting = false;
  }
}
