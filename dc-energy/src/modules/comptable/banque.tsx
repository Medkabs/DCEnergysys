import { useState } from "react";
import { Plus } from "lucide-react";
import { DATA, commit, useData, scoped } from "@/store/data";
import { currentPerson } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais } from "@/lib/db";
import { toast, openModal, closeModal, Modal, confirmerSuppression, promptDialog } from "@/lib/ui";
import { uploadAttachment, PJ, ACCEPT_TABLEURS } from "@/lib/documents";
import { fmtGNF, uid, todayISOGuinee } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { EmptyRow, TableWrap } from "@/components/kit";
import { supprimerDeCollection, PickFile } from "./helpers";
import { DelaiCI, controleNePeutPasDecider, logValidation } from "@/modules/manuel/manuelViews";

export const BANQUE_STATUT_DECAISSEMENT: Record<string, { l: string; bg: string; c: string }> = {
  rejete: { l: "Rejeté", bg: "var(--red-bg)", c: "var(--red-dark)" },
  en_cours: { l: "En cours", bg: "var(--gold2-bg)", c: "var(--gold2-dark)" },
  decaisse: { l: "Décaissé", bg: "var(--green-bg)", c: "var(--green-dark)" },
};
export const BANQUE_STATUT_ENCAISSEMENT: Record<string, { l: string; bg: string; c: string }> = {
  rejete: { l: "Rejeté", bg: "var(--red-bg)", c: "var(--red-dark)" },
  en_cours: { l: "En cours", bg: "var(--gold2-bg)", c: "var(--gold2-dark)" },
  encaisse: { l: "Encaissé", bg: "var(--green-bg)", c: "var(--green-dark)" },
};
export function banqueStatutBadge(statut: string, map: Record<string, { l: string; bg: string; c: string }>) {
  const x = map[statut] || map.en_cours;
  return <span className="tag" style={{ background: x.bg, color: x.c }}>{x.l}</span>;
}

function tableBanque(collection: string) {
  return collection === "chequesFournisseurs" ? "cheques_fournisseurs" : collection === "ordresVirement" ? "ordres_virement" : "cheques_clients";
}

function PreuveCell({ value }: { value: any }) {
  return value ? <span className="rowsub"><PJ value={value} /></span> : null;
}

/* ---------------------------------------------------------------------- */
/* Formulaire commun (chèque fournisseur / ordre de virement / chèque client) */
/* ---------------------------------------------------------------------- */
interface BanqueFormConfig {
  title: string; tiersLabel: string; tiersPh: string; numeroLabel: string; numeroPh: string; montantPh: string;
  banqueEmPh: string; banqueBenPh: string; onSubmit: (v: BanqueFormValues) => any;
}
export interface BanqueFormValues { dateReception: string; tiers: string; numero: string; montant: string; banqueEmettrice: string; banqueBeneficiaire: string }

function BanqueFormModal({ cfg }: { cfg: BanqueFormConfig }) {
  const [v, setV] = useState<BanqueFormValues>({ dateReception: "", tiers: "", numero: "", montant: "", banqueEmettrice: "", banqueBeneficiaire: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof BanqueFormValues) => (e: any) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal
      title={cfg.title}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={busy} onClick={async () => { setBusy(true); try { await cfg.onSubmit(v); } finally { setBusy(false); } }}>Enregistrer</button>
      </>}
    >
      <label className="field-label">Date de réception</label>
      <input type="text" className="field-input" placeholder="Ex : 16 août 2026" value={v.dateReception} onChange={set("dateReception")} />
      <label className="field-label">{cfg.tiersLabel}</label>
      <input type="text" className="field-input" placeholder={cfg.tiersPh} value={v.tiers} onChange={set("tiers")} />
      <label className="field-label">{cfg.numeroLabel}</label>
      <input type="text" className="field-input" placeholder={cfg.numeroPh} value={v.numero} onChange={set("numero")} />
      <label className="field-label">Montant (GNF)</label>
      <input type="text" className="field-input" placeholder={cfg.montantPh} value={v.montant} onChange={set("montant")} />
      <div className="r-grid" style={{ gap: 10 }}>
        <div><label className="field-label">Banque émettrice</label><input type="text" className="field-input" placeholder={cfg.banqueEmPh} value={v.banqueEmettrice} onChange={set("banqueEmettrice")} /></div>
        <div><label className="field-label">Banque bénéficiaire</label><input type="text" className="field-input" placeholder={cfg.banqueBenPh} value={v.banqueBeneficiaire} onChange={set("banqueBeneficiaire")} /></div>
      </div>
    </Modal>
  );
}

function lireFormulaire(v: BanqueFormValues) {
  return {
    dateReception: v.dateReception.trim(), tiers: v.tiers.trim(), numero: v.numero.trim(),
    montant: parseInt(v.montant.replace(/\D/g, ""), 10) || 0,
    banqueEmettrice: v.banqueEmettrice.trim(), banqueBeneficiaire: v.banqueBeneficiaire.trim(),
  };
}

/* ---------------------------------------------------------------------- */
/* Chèques fournisseurs                                                    */
/* ---------------------------------------------------------------------- */
export function ViewComptable_chequesFournisseurs() {
  useData();
  const list = scoped(DATA.chequesFournisseurs || []).slice().reverse();
  return (
    <div className="panel">
      <div className="panel-head"><h3>Chèques fournisseurs</h3>
        <button className="btn gold sm" onClick={() => openChequeFournisseurModal()}><Plus size={14} /> Nouveau chèque</button>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Date réception</th><th>Fournisseur</th><th>N° chèque</th><th>Montant</th><th>Banques</th><th>Statut</th><th>Date décaissement</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={9}>Aucun chèque fournisseur enregistré.</EmptyRow> : null}
            {list.map((c: any) => (
              <tr key={c.id}>
                <td className="ref">{c.ref}</td>
                <td className="rowsub">{c.dateReception}</td>
                <td className="rowtitle">{c.fournisseur}</td>
                <td className="rowsub">{c.numeroCheque}</td>
                <td className="amount">{fmtGNF(c.montant)}</td>
                <td className="rowsub">{c.banqueEmettrice} → {c.banqueBeneficiaire}</td>
                <td>{banqueStatutBadge(c.statut, BANQUE_STATUT_DECAISSEMENT)}</td>
                <td className="rowsub">{c.dateDecaissement || "—"}</td>
                <td>
                  {c.statut === "en_cours" ? <>
                    <button className="btn ghost sm" onClick={() => openBanqueStatutModal("chequesFournisseurs", c.id, "decaisse")}>Décaisser</button>{" "}
                    <button className="btn danger sm" onClick={() => banqueChangerStatut("chequesFournisseurs", c.id, "rejete")}>Rejeter</button>
                  </> : <PreuveCell value={c.preuvePhysique} />}
                  {" "}<button className="btn danger sm" onClick={() => supprimerOperationBanque("chequesFournisseurs", c.id, "cheques_fournisseurs")}>Supprimer</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

export function openChequeFournisseurModal() {
  openModal(<BanqueFormModal cfg={{
    title: "Nouveau chèque fournisseur", tiersLabel: "Nom du fournisseur", tiersPh: "Ex : Trans-Guinée Logistique",
    numeroLabel: "Numéro du chèque", numeroPh: "Ex : 0044521", montantPh: "Ex : 9800000",
    banqueEmPh: "Ex : NSIA Banque", banqueBenPh: "Ex : Ecobank", onSubmit: chequeFournisseurSubmit,
  }} />);
}

export async function chequeFournisseurSubmit(values: BanqueFormValues) {
  const { dateReception, tiers: fournisseur, numero: numeroCheque, montant, banqueEmettrice, banqueBeneficiaire } = lireFormulaire(values);
  if (!dateReception || !fournisseur || !numeroCheque || !montant || !banqueEmettrice || !banqueBeneficiaire) { toast("Merci de compléter tous les champs."); return; }
  const ref = await nextRefFrais("cheques_fournisseurs", "CHF-2026-", DATA.chequesFournisseurs);
  const newC: any = {
    id: uid("chf"), ref, dateReception, fournisseur, numeroCheque, montant, banqueEmettrice, banqueBeneficiaire,
    statut: "en_cours", dateDecaissement: null, preuvePhysique: null, filiale: FILIALE, creePar: currentPerson(), dateCreation: DATA.today,
  };
  DATA.chequesFournisseurs = DATA.chequesFournisseurs || [];
  DATA.chequesFournisseurs.push(newC);
  closeModal();
  toast(`${ref} enregistré.`);
  commit();
  dbInsert("cheques_fournisseurs", {
    ref, date_reception: dateReception, fournisseur, numero_cheque: numeroCheque, montant, banque_emettrice: banqueEmettrice,
    banque_beneficiaire: banqueBeneficiaire, statut: "en_cours", filiale: FILIALE, cree_par: newC.creePar, date_creation: newC.dateCreation,
  }).then((inserted) => {
    if (inserted) { newC.id = inserted.id; commit(); }
    else {
      DATA.chequesFournisseurs = (DATA.chequesFournisseurs || []).filter((x: any) => x !== newC);
      toast(`Échec de l'enregistrement de ${ref} — réessaie de l'enregistrer.`);
      commit();
    }
  });
}

/* ---------------------------------------------------------------------- */
/* Ordres de virement                                                      */
/* ---------------------------------------------------------------------- */
export function ViewComptable_ordresVirement() {
  useData();
  const list = scoped(DATA.ordresVirement || []).slice().reverse();
  return (
    <div className="panel">
      <div className="panel-head"><h3>Ordres de virement</h3>
        <button className="btn gold sm" onClick={() => openOrdreVirementModal()}><Plus size={14} /> Nouvel ordre</button>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Date réception</th><th>Fournisseur</th><th>N° ordre</th><th>Montant</th><th>Banques</th><th>Statut</th><th>Date décaissement</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={9}>Aucun ordre de virement enregistré.</EmptyRow> : null}
            {list.map((c: any) => (
              <tr key={c.id}>
                <td className="ref">{c.ref}</td>
                <td className="rowsub">{c.dateReception}</td>
                <td className="rowtitle">{c.fournisseur}</td>
                <td className="rowsub">{c.numeroOrdre}</td>
                <td className="amount">{fmtGNF(c.montant)}</td>
                <td className="rowsub">{c.banqueEmettrice} → {c.banqueBeneficiaire}</td>
                <td>{banqueStatutBadge(c.statut, BANQUE_STATUT_DECAISSEMENT)}</td>
                <td className="rowsub">{c.dateDecaissement || "—"}</td>
                <td>
                  {c.statut === "en_cours" ? <>
                    <button className="btn ghost sm" onClick={() => openBanqueStatutModal("ordresVirement", c.id, "decaisse")}>Décaisser</button>{" "}
                    <button className="btn danger sm" onClick={() => banqueChangerStatut("ordresVirement", c.id, "rejete")}>Rejeter</button>
                  </> : <PreuveCell value={c.preuvePhysique} />}
                  {" "}<button className="btn danger sm" onClick={() => supprimerOperationBanque("ordresVirement", c.id, "ordres_virement")}>Supprimer</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

export function openOrdreVirementModal() {
  openModal(<BanqueFormModal cfg={{
    title: "Nouvel ordre de virement", tiersLabel: "Nom du fournisseur", tiersPh: "Ex : SONAP",
    numeroLabel: "Numéro de l'ordre", numeroPh: "Ex : OV-88231", montantPh: "Ex : 312000000",
    banqueEmPh: "Ex : NSIA Banque", banqueBenPh: "Ex : NSIA Compte SONAP", onSubmit: ordreVirementSubmit,
  }} />);
}

export async function ordreVirementSubmit(values: BanqueFormValues) {
  const { dateReception, tiers: fournisseur, numero: numeroOrdre, montant, banqueEmettrice, banqueBeneficiaire } = lireFormulaire(values);
  if (!dateReception || !fournisseur || !numeroOrdre || !montant || !banqueEmettrice || !banqueBeneficiaire) { toast("Merci de compléter tous les champs."); return; }
  const ref = await nextRefFrais("ordres_virement", "ORDV-2026-", DATA.ordresVirement);
  const newC: any = {
    id: uid("ordv"), ref, dateReception, fournisseur, numeroOrdre, montant, banqueEmettrice, banqueBeneficiaire,
    statut: "en_cours", dateDecaissement: null, preuvePhysique: null, filiale: FILIALE, creePar: currentPerson(), dateCreation: DATA.today,
  };
  DATA.ordresVirement = DATA.ordresVirement || [];
  DATA.ordresVirement.push(newC);
  closeModal();
  toast(`${ref} enregistré.`);
  commit();
  dbInsert("ordres_virement", {
    ref, date_reception: dateReception, fournisseur, numero_ordre: numeroOrdre, montant, banque_emettrice: banqueEmettrice,
    banque_beneficiaire: banqueBeneficiaire, statut: "en_cours", filiale: FILIALE, cree_par: newC.creePar, date_creation: newC.dateCreation,
  }).then((inserted) => {
    if (inserted) { newC.id = inserted.id; commit(); }
    else {
      DATA.ordresVirement = (DATA.ordresVirement || []).filter((x: any) => x !== newC);
      toast(`Échec de l'enregistrement de ${ref} — réessaie de l'enregistrer.`);
      commit();
    }
  });
}

/* ---------------------------------------------------------------------- */
/* Chèques clients                                                         */
/* ---------------------------------------------------------------------- */
export function ViewComptable_chequesClients() {
  useData();
  const list = scoped(DATA.chequesClients || []).slice().reverse();
  return (
    <div className="panel">
      <div className="panel-head"><h3>Chèques clients</h3>
        <button className="btn gold sm" onClick={() => openChequeClientModal()}><Plus size={14} /> Nouveau chèque</button>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Date réception</th><th>Client</th><th>N° chèque</th><th>Montant</th><th>Banques</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={8}>Aucun chèque client enregistré.</EmptyRow> : null}
            {list.map((c: any) => (
              <tr key={c.id}>
                <td className="ref">{c.ref}</td>
                <td className="rowsub">{c.dateReception}</td>
                <td className="rowtitle">{c.client}</td>
                <td className="rowsub">{c.numeroCheque}</td>
                <td className="amount">{fmtGNF(c.montant)}</td>
                <td className="rowsub">{c.banqueEmettrice} → {c.banqueBeneficiaire}</td>
                <td>{banqueStatutBadge(c.statut, BANQUE_STATUT_ENCAISSEMENT)}</td>
                <td>
                  {c.statut === "en_cours" ? <>
                    <button className="btn gold sm" onClick={() => openBanqueStatutModal("chequesClients", c.id, "encaisse")}>Encaisser</button>{" "}
                    <button className="btn danger sm" onClick={() => banqueChangerStatut("chequesClients", c.id, "rejete")}>Rejeter</button>
                  </> : <PreuveCell value={c.preuvePhysique} />}
                  {" "}<button className="btn danger sm" onClick={() => supprimerOperationBanque("chequesClients", c.id, "cheques_clients")}>Supprimer</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

export function supprimerOperationBanque(collection: string, id: any, dbTable: string) {
  const item = (DATA[collection] || []).find((x: any) => x.id === id);
  if (!item) return;
  confirmerSuppression(`Supprimer « ${item.ref} » ?`, "", () => {
    supprimerDeCollection(collection, id, { label: item.ref, dbTable, dbRefField: "ref", dbRefCol: "ref" });
  });
}

export function openChequeClientModal() {
  openModal(<BanqueFormModal cfg={{
    title: "Nouveau chèque client", tiersLabel: "Client", tiersPh: "Ex : GUICOM",
    numeroLabel: "Numéro du chèque", numeroPh: "Ex : CGU-3321", montantPh: "Ex : 15400000",
    banqueEmPh: "Ex : Ecobank", banqueBenPh: "Ex : NSIA Banque", onSubmit: chequeClientSubmit,
  }} />);
}

export async function chequeClientSubmit(values: BanqueFormValues) {
  const { dateReception, tiers: client, numero: numeroCheque, montant, banqueEmettrice, banqueBeneficiaire } = lireFormulaire(values);
  if (!dateReception || !client || !numeroCheque || !montant || !banqueEmettrice || !banqueBeneficiaire) { toast("Merci de compléter tous les champs."); return; }
  const ref = await nextRefFrais("cheques_clients", "CHC-2026-", DATA.chequesClients);
  const newC: any = {
    id: uid("chc"), ref, dateReception, client, numeroCheque, montant, banqueEmettrice, banqueBeneficiaire,
    statut: "en_cours", preuvePhysique: null, filiale: FILIALE, creePar: currentPerson(), dateCreation: DATA.today,
  };
  DATA.chequesClients = DATA.chequesClients || [];
  DATA.chequesClients.push(newC);
  closeModal();
  toast(`${ref} enregistré.`);
  commit();
  dbInsert("cheques_clients", {
    ref, date_reception: dateReception, client, numero_cheque: numeroCheque, montant, banque_emettrice: banqueEmettrice,
    banque_beneficiaire: banqueBeneficiaire, statut: "en_cours", filiale: FILIALE, cree_par: newC.creePar, date_creation: newC.dateCreation,
  }).then((inserted) => {
    if (inserted) { newC.id = inserted.id; commit(); }
    else {
      DATA.chequesClients = (DATA.chequesClients || []).filter((x: any) => x !== newC);
      toast(`Échec de l'enregistrement de ${ref} — réessaie de l'enregistrer.`);
      commit();
    }
  });
}

/* ---------------------------------------------------------------------- */
/* Changement de statut avec preuve physique obligatoire                   */
/* ---------------------------------------------------------------------- */
export async function banquePJChange(file: File): Promise<string> {
  if (!file) return "";
  return (await uploadAttachment(file, "preuves-banque-caisse")) || "";
}

function BanqueStatutModal({ collection, id, nouveauStatut }: { collection: string; id: any; nouveauStatut: string }) {
  const [pj, setPj] = useState("");
  const isEncaissement = nouveauStatut === "encaisse";
  return (
    <Modal
      title={`${isEncaissement ? "Encaisser" : "Décaisser"} — preuve physique requise`}
      sub={`${isEncaissement ? "Copie du reçu de la banque" : "Copie du chèque/de l'ordre déchargé"} obligatoire avant de confirmer.`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={!pj} onClick={() => banqueChangerStatutAvecPreuve(collection, id, nouveauStatut, pj)}>{isEncaissement ? "Confirmer l'encaissement" : "Confirmer le décaissement"}</button>
      </>}
    >
      <PickFile style={{ marginTop: 10 }} label="Cliquer pour charger la preuve (PDF, Word, Excel, CSV, photo…)" value={pj} onFile={async (f) => setPj(await banquePJChange(f))} />
    </Modal>
  );
}
export function openBanqueStatutModal(collection: string, id: any, nouveauStatut: string) {
  openModal(<BanqueStatutModal collection={collection} id={id} nouveauStatut={nouveauStatut} />);
}

export function banqueChangerStatutAvecPreuve(collection: string, id: any, nouveauStatut: string, preuve: string) {
  const item = (DATA[collection] || []).find((x: any) => x.id === id);
  if (!preuve) { toast("La preuve physique est obligatoire."); return; }
  if (!item) return;
  const prev = { statut: item.statut, preuvePhysique: item.preuvePhysique, dateDecaissement: item.dateDecaissement, dateEncaissement: item.dateEncaissement };
  item.statut = nouveauStatut;
  item.preuvePhysique = preuve;
  if (nouveauStatut === "decaisse") item.dateDecaissement = DATA.today;
  if (nouveauStatut === "encaisse") item.dateEncaissement = DATA.today;
  closeModal();
  toast(`${item.ref} — ${nouveauStatut === "decaisse" ? "décaissé" : "encaissé"}, preuve jointe.`);
  commit();
  dbUpdate(tableBanque(collection), item.ref, {
    statut: nouveauStatut, preuve_physique: item.preuvePhysique, date_decaissement: item.dateDecaissement || null, date_encaissement: item.dateEncaissement || null,
  }).then((ok) => {
    if (!ok) { Object.assign(item, prev); toast(`Échec — l'opération sur ${item.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export function banqueChangerStatut(collection: string, id: any, nouveauStatut: string) {
  const item = (DATA[collection] || []).find((x: any) => x.id === id);
  if (!item) return;
  const prevStatut = item.statut;
  item.statut = nouveauStatut;
  toast(`${item.ref} marqué « rejeté ».`);
  commit();
  dbUpdate(tableBanque(collection), item.ref, { statut: nouveauStatut }).then((ok) => {
    if (!ok) { item.statut = prevStatut; toast(`Échec — le changement de statut de ${item.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

/* ---------------------------------------------------------------------- */
/* Rapprochement bancaire                                                  */
/* ---------------------------------------------------------------------- */
export function rapprochementStatutBadge(r: any) {
  if (r.statut === "valide") return <span className="tag tag-neutral">Validé par le Contrôle</span>;
  if (r.statut === "rejete") return <span className="tag" style={{ color: "var(--red-dark)" }}>Rejeté — à corriger</span>;
  return <span className="tag">En attente Contrôle Interne</span>;
}

export function ViewComptable_rapprochementBancaire() {
  useData();
  const decaissements = [
    ...scoped(DATA.chequesFournisseurs || []).filter((c: any) => c.statut === "decaisse"),
    ...scoped(DATA.ordresVirement || []).filter((c: any) => c.statut === "decaisse"),
  ];
  const encaissements = scoped(DATA.chequesClients || []).filter((c: any) => c.statut === "encaisse");
  const rapprochements = (DATA.rapprochementsBancaires || []).slice().reverse();
  return (
    <>
      <div className="panel">
        <div className="panel-head"><h3>Rapprochement bancaire</h3>
          <button className="btn gold sm" onClick={() => openRapprochementModal()}><Plus size={14} /> Charger le grand livre (Excel)</button>
        </div>
        <div className="rowsub" style={{ marginBottom: 12 }}>Croisez les décaissements et encaissements de l'outil avec le grand livre comptable SAGE pour identifier les écarts non tracés. Chaque rapprochement chargé est revu par le Contrôle Interne avant d'être considéré clos.</div>
        <TableWrap>
          <table style={{ marginBottom: 16 }}>
            <thead><tr><th>Référence</th><th>Grand livre chargé</th><th>Période</th><th>Chargé le</th><th>Observations</th><th>Statut</th></tr></thead>
            <tbody>
              {rapprochements.length === 0 ? <EmptyRow cols={6}>Aucun rapprochement effectué.</EmptyRow> : null}
              {rapprochements.map((r: any) => (
                <tr key={r.id}><td className="ref">{r.ref}</td><td className="rowsub"><PJ value={r.grandLivreFichier} /></td><td className="rowsub">{r.periode}</td><td className="rowsub">{r.dateChargement}</td><td className="rowsub">{r.observations || "—"}</td><td>{rapprochementStatutBadge(r)}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </div>
      <div className="panel">
        <div className="panel-head"><h3>Décaissements de l'outil (à rapprocher)</h3><span className="count">{decaissements.length}</span></div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Tiers</th><th>Montant</th><th>Date</th></tr></thead>
            <tbody>
              {decaissements.length === 0 ? <EmptyRow cols={4}>Aucun décaissement.</EmptyRow> : null}
              {decaissements.map((d: any) => <tr key={d.id}><td className="ref">{d.ref}</td><td className="rowtitle">{d.fournisseur}</td><td className="amount">{fmtGNF(d.montant)}</td><td className="rowsub">{d.dateDecaissement}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
      </div>
      <div className="panel">
        <div className="panel-head"><h3>Encaissements de l'outil (à rapprocher)</h3><span className="count">{encaissements.length}</span></div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Client</th><th>Montant</th><th>Date</th></tr></thead>
            <tbody>
              {encaissements.length === 0 ? <EmptyRow cols={4}>Aucun encaissement.</EmptyRow> : null}
              {encaissements.map((e: any) => <tr key={e.id}><td className="ref">{e.ref}</td><td className="rowtitle">{e.client}</td><td className="amount">{fmtGNF(e.montant)}</td><td className="rowsub">{e.dateEncaissement}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
      </div>
    </>
  );
}

export async function rapprochementFileChange(file: File): Promise<string> {
  if (!file) return "";
  return (await uploadAttachment(file, "rapprochements-bancaires")) || "";
}

function RapprochementModal() {
  const [periode, setPeriode] = useState("");
  const [observations, setObservations] = useState("");
  const [fichier, setFichier] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Charger le grand livre comptable"
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={busy} onClick={async () => { setBusy(true); try { await rapprochementSubmit(periode, observations, fichier); } finally { setBusy(false); } }}>Enregistrer</button>
      </>}
    >
      <label className="field-label">Période concernée</label>
      <input type="text" className="field-input" placeholder="Ex : Août 2026" value={periode} onChange={(e) => setPeriode(e.target.value)} />
      <label className="field-label">Fichier Excel du grand livre (export SAGE)</label>
      <PickFile style={{ marginBottom: 6 }} accept={ACCEPT_TABLEURS} label="Cliquer pour charger le fichier Excel ou CSV" value={fichier} onFile={async (f) => setFichier(await rapprochementFileChange(f))} />
      <label className="field-label">Observations</label>
      <textarea className="field-input" rows={2} placeholder="Écarts constatés, montants non tracés..." value={observations} onChange={(e) => setObservations(e.target.value)} />
    </Modal>
  );
}
export function openRapprochementModal() {
  openModal(<RapprochementModal />);
}

export async function rapprochementSubmit(periodeTxt: string, observationsTxt: string, fichier: string) {
  const periode = (periodeTxt || "").trim();
  const observations = (observationsTxt || "").trim();
  if (!periode || !fichier) { toast("Merci de préciser la période et de charger le fichier."); return; }
  const ref = await nextRefFrais("rapprochements_bancaires", "RAPPR-2026-", DATA.rapprochementsBancaires);
  // "attente_controle": reviewed by the Contrôle Interne before the period is closed (segregation of duties).
  const newR: any = { id: uid("rappr"), ref, periode, grandLivreFichier: fichier, dateChargement: DATA.today, observations: observations || null, creePar: currentPerson(), statut: "attente_controle" };
  DATA.rapprochementsBancaires = DATA.rapprochementsBancaires || [];
  DATA.rapprochementsBancaires.push(newR);
  closeModal();
  toast(`${ref} enregistré pour la période ${periode} — transmis au Contrôle Interne pour vérification.`);
  commit();
  dbInsert("rapprochements_bancaires", { ref, periode, grand_livre_fichier: fichier, date_chargement: newR.dateChargement, observations: newR.observations, cree_par: newR.creePar, statut: newR.statut })
    .then((inserted) => {
      if (inserted) { newR.id = inserted.id; commit(); }
      else {
        DATA.rapprochementsBancaires = (DATA.rapprochementsBancaires || []).filter((x: any) => x !== newR);
        toast(`Échec de l'enregistrement de ${ref} — réessaie de charger le grand livre.`);
        commit();
      }
    });
}

/* ---------------------------------------------------------------------- */
/* Contrôle Interne — supervision trésorerie & rapprochements              */
/* ---------------------------------------------------------------------- */
export function ViewControle_chequesVirements() {
  useData();
  const chf = scoped(DATA.chequesFournisseurs || []).slice().reverse();
  const ov = scoped(DATA.ordresVirement || []).slice().reverse();
  const chc = scoped(DATA.chequesClients || []).slice().reverse();
  const preuve = (c: any) => (c.preuvePhysique ? <PJ value={c.preuvePhysique} /> : "—");
  return (
    <>
      <div className="panel">
        <div className="panel-head"><h3>Chèques fournisseurs</h3><span className="count">{chf.length}</span></div>
        <div className="rowsub" style={{ marginBottom: 10 }}>Consultation seule — émis par la Comptabilité, aucune action possible ici.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date réception</th><th>Fournisseur</th><th>N° chèque</th><th>Montant</th><th>Statut</th><th>Date décaissement</th><th>Preuve</th></tr></thead>
            <tbody>
              {chf.length === 0 ? <EmptyRow cols={8}>Aucun chèque fournisseur.</EmptyRow> : null}
              {chf.map((c: any) => <tr key={c.id}><td className="ref">{c.ref}</td><td className="rowsub">{c.dateReception || "—"}</td><td className="rowtitle">{c.fournisseur}</td><td className="rowsub">{c.numeroCheque || "—"}</td><td className="amount">{fmtGNF(c.montant)}</td><td>{banqueStatutBadge(c.statut, BANQUE_STATUT_DECAISSEMENT)}</td><td className="rowsub">{c.dateDecaissement || "—"}</td><td className="rowsub">{preuve(c)}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
      </div>
      <div className="panel">
        <div className="panel-head"><h3>Ordres de virement</h3><span className="count">{ov.length}</span></div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Fournisseur</th><th>Montant</th><th>Statut</th><th>Date décaissement</th><th>Preuve</th></tr></thead>
            <tbody>
              {ov.length === 0 ? <EmptyRow cols={6}>Aucun ordre de virement.</EmptyRow> : null}
              {ov.map((c: any) => <tr key={c.id}><td className="ref">{c.ref}</td><td className="rowtitle">{c.fournisseur}</td><td className="amount">{fmtGNF(c.montant)}</td><td>{banqueStatutBadge(c.statut, BANQUE_STATUT_DECAISSEMENT)}</td><td className="rowsub">{c.dateDecaissement || "—"}</td><td className="rowsub">{preuve(c)}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
      </div>
      <div className="panel">
        <div className="panel-head"><h3>Chèques clients</h3><span className="count">{chc.length}</span></div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Client</th><th>Montant</th><th>Statut</th><th>Date encaissement</th><th>Preuve</th></tr></thead>
            <tbody>
              {chc.length === 0 ? <EmptyRow cols={6}>Aucun chèque client.</EmptyRow> : null}
              {chc.map((c: any) => <tr key={c.id}><td className="ref">{c.ref}</td><td className="rowtitle">{c.client}</td><td className="amount">{fmtGNF(c.montant)}</td><td>{banqueStatutBadge(c.statut, BANQUE_STATUT_ENCAISSEMENT)}</td><td className="rowsub">{c.dateEncaissement || "—"}</td><td className="rowsub">{preuve(c)}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
      </div>
    </>
  );
}

export function ViewControle_rapprochementsAValider() {
  useData();
  const list = (DATA.rapprochementsBancaires || []).filter((r: any) => r.statut === "attente_controle");
  const traites = (DATA.rapprochementsBancaires || []).filter((r: any) => r.statut && r.statut !== "attente_controle");
  return (
    <>
      <div className="panel">
        <div className="panel-head"><h3>Rapprochements bancaires à valider</h3><span className="count">{list.length} en attente</span></div>
        <div className="rowsub" style={{ marginBottom: 10 }}>Grand livre chargé par la Comptabilité — à revoir avant clôture de la période (séparation des tâches : celui qui tient la caisse/banque ne valide pas seul son propre rapprochement).</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Période</th><th>Grand livre</th><th>Chargé le</th><th>Observations</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={6}>Aucun rapprochement en attente.</EmptyRow> : null}
              {list.map((r: any) => (
                <tr key={r.id}>
                  <td className="ref">{r.ref}</td>
                  <td className="rowsub">{r.periode}</td>
                  <td className="rowsub"><PJ value={r.grandLivreFichier} /></td>
                  <td className="rowsub">{r.dateChargement}<DelaiCI depuis={r.dateChargement} delai="5j" /></td>
                  <td className="rowsub">{r.observations || "—"}</td>
                  <td><button className="btn gold sm" onClick={() => controleValiderRapprochement(r.id)}>Valider</button>{" "}<button className="btn danger sm" onClick={() => controleRejeterRapprochement(r.id)}>Rejeter</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </div>
      <div className="panel">
        <div className="panel-head"><h3>Historique</h3><span className="count">{traites.length}</span></div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Période</th><th>Statut</th><th>Vérifié par</th></tr></thead>
            <tbody>
              {traites.length === 0 ? <EmptyRow cols={4}>Aucun historique.</EmptyRow> : null}
              {traites.map((r: any) => (
                <tr key={r.id}>
                  <td className="ref">{r.ref}</td>
                  <td className="rowsub">{r.periode}</td>
                  <td><span className={`tag ${r.statut === "valide" ? "tag-neutral" : ""}`} style={r.statut === "rejete" ? { color: "var(--red-dark)" } : undefined}>{r.statut === "valide" ? "Validé" : "Rejeté — à corriger"}</span></td>
                  <td className="rowsub">{r.controleVerifiePar || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </div>
    </>
  );
}

export function controleValiderRapprochement(id: any) {
  const r = (DATA.rapprochementsBancaires || []).find((x: any) => x.id === id);
  if (!r) return;
  if (controleNePeutPasDecider(r.ref, r.creePar)) return;
  const prev = { statut: r.statut, controleVerifiePar: r.controleVerifiePar, controleVerifieLe: r.controleVerifieLe };
  r.statut = "valide";
  r.controleVerifiePar = currentPerson(); r.controleVerifieLe = todayISOGuinee();
  logValidation({ dossier: r.ref, action: "Rapprochement bancaire validé" });
  toast(`Rapprochement ${r.ref} validé par le Contrôle Interne.`);
  commit();
  dbUpdate("rapprochements_bancaires", r.ref, { statut: r.statut, controle_verifie_par: r.controleVerifiePar, controle_verifie_le: r.controleVerifieLe }).then((ok) => {
    if (!ok) { Object.assign(r, prev); toast(`Échec — la validation de ${r.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export async function controleRejeterRapprochement(id: any) {
  const r = (DATA.rapprochementsBancaires || []).find((x: any) => x.id === id);
  if (!r) return;
  const motif = await promptDialog({ title: "Rejeter le rapprochement", label: "Motif du rejet (visible par la Comptabilité) :", multiline: true, confirmLabel: "Rejeter", danger: true });
  if (motif === null) return;
  if (!String(motif).trim()) { toast("Le rejet exige un motif."); return; }
  if (controleNePeutPasDecider(r.ref, r.creePar)) return;
  const prev = { statut: r.statut, observations: r.observations, controleVerifiePar: r.controleVerifiePar, controleVerifieLe: r.controleVerifieLe };
  r.statut = "rejete";
  r.observations = `${r.observations ? r.observations + " — " : ""}Rejeté par le Contrôle Interne : ${motif}`;
  r.controleVerifiePar = currentPerson(); r.controleVerifieLe = todayISOGuinee();
  logValidation({ dossier: r.ref, action: "Rapprochement bancaire rejeté", motif: String(motif) });
  toast(`Rapprochement ${r.ref} rejeté — retour à la Comptabilité.`);
  commit();
  dbUpdate("rapprochements_bancaires", r.ref, { statut: r.statut, observations: r.observations, controle_verifie_par: r.controleVerifiePar, controle_verifie_le: r.controleVerifieLe }).then((ok) => {
    if (!ok) { Object.assign(r, prev); toast(`Échec — le rejet de ${r.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
