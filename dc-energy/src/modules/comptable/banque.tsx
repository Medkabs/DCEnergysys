import { useState } from "react";
import { Plus } from "lucide-react";
import { DATA, commit, useData, scoped } from "@/store/data";
import { currentIsDirector, isDomainDirector } from "@/store/positionAccess";
import { etatSortie, resoumettreSortie, sortieValidee } from "@/store/sortiesArgent";
import { EtatSortieTag } from "./sorties";
import { currentPerson } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais } from "@/lib/db";
import { toast, openModal, closeModal, Modal, confirmerSuppression, promptDialog } from "@/lib/ui";
import { uploadAttachment, PJ, ACCEPT_TABLEURS } from "@/lib/documents";
import {
  downloadSageTemplate, exportReconcileExcel, parseSageExcel, reconcileSageWithApp,
  type MatchPair, type SageResume,
} from "@/lib/sageImport";
import { fmtGNF, uid, todayISOGuinee } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { EmptyRow, Kpi, KpiGrid, MoneyInput, Panel, TableWrap } from "@/components/kit";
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
  return <span className={`tag ${["decaisse", "encaisse"].includes(statut) ? "tag-complete" : ""}`} style={{ background: x.bg, color: x.c }}>{x.l}</span>;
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
  banqueEmPh: string; banqueBenPh: string; requireProof?: boolean; onSubmit: (v: BanqueFormValues) => any;
}
export interface BanqueFormValues { dateReception: string; tiers: string; numero: string; montant: string; banqueEmettrice: string; banqueBeneficiaire: string; preuvePhysique?: string }

function BanqueFormModal({ cfg }: { cfg: BanqueFormConfig }) {
  const [v, setV] = useState<BanqueFormValues>({ dateReception: "", tiers: "", numero: "", montant: "", banqueEmettrice: "", banqueBeneficiaire: "", preuvePhysique: "" });
  const [busy, setBusy] = useState(false);
  const [proofUploading, setProofUploading] = useState(false);
  const set = (k: keyof BanqueFormValues) => (e: any) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal
      title={cfg.title}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={busy || proofUploading || (cfg.requireProof && !v.preuvePhysique)} onClick={async () => { setBusy(true); try { await cfg.onSubmit(v); } finally { setBusy(false); } }}>Enregistrer</button>
      </>}
    >
      <label className="field-label">Date de réception</label>
      <input type="text" className="field-input" placeholder="Ex : 16 août 2026" value={v.dateReception} onChange={set("dateReception")} />
      <label className="field-label">{cfg.tiersLabel}</label>
      <input type="text" className="field-input" placeholder={cfg.tiersPh} value={v.tiers} onChange={set("tiers")} />
      <label className="field-label">{cfg.numeroLabel}</label>
      <input type="text" className="field-input" placeholder={cfg.numeroPh} value={v.numero} onChange={set("numero")} />
      <label className="field-label">Montant (GNF)</label>
      <MoneyInput className="field-input" placeholder={cfg.montantPh} value={v.montant} onValueChange={(montant) => setV({ ...v, montant })} />
      <div className="r-grid" style={{ gap: 10 }}>
        <div><label className="field-label">Banque émettrice</label><input type="text" className="field-input" placeholder={cfg.banqueEmPh} value={v.banqueEmettrice} onChange={set("banqueEmettrice")} /></div>
        <div><label className="field-label">Banque bénéficiaire</label><input type="text" className="field-input" placeholder={cfg.banqueBenPh} value={v.banqueBeneficiaire} onChange={set("banqueBeneficiaire")} /></div>
      </div>
      {cfg.requireProof ? (
        <div style={{ marginTop: 12 }}>
          <label className="field-label">Preuve physique du chèque — obligatoire</label>
          <PickFile
            style={{ marginTop: 6 }}
            label={v.preuvePhysique ? "Remplacer la preuve" : "Joindre le chèque / la preuve"}
            value={v.preuvePhysique}
            onFile={async (file) => {
              setProofUploading(true);
              try {
                const preuve = await uploadAttachment(file, "preuves-banque-caisse");
                setV((prev) => ({ ...prev, preuvePhysique: preuve }));
              }
              finally { setProofUploading(false); }
            }}
          />
        </div>
      ) : null}
    </Modal>
  );
}

function lireFormulaire(v: BanqueFormValues) {
  return {
    dateReception: v.dateReception.trim(), tiers: v.tiers.trim(), numero: v.numero.trim(),
    montant: parseInt(v.montant.replace(/\D/g, ""), 10) || 0,
    banqueEmettrice: v.banqueEmettrice.trim(), banqueBeneficiaire: v.banqueBeneficiaire.trim(),
    preuvePhysique: v.preuvePhysique || "",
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
                    {sortieValidee(c.ref)
                      ? <button className="btn ghost sm" onClick={() => openBanqueStatutModal("chequesFournisseurs", c.id, "decaisse")}>Décaisser</button>
                      : <EtatSortieTag ref_={c.ref} />}{" "}
                    {etatSortie(c.ref) === "refusee" ? <button className="btn ghost sm" onClick={() => resoumettreSortie(c.ref)}>Resoumettre</button> : null}{" "}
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
                    {sortieValidee(c.ref)
                      ? <button className="btn ghost sm" onClick={() => openBanqueStatutModal("ordresVirement", c.id, "decaisse")}>Décaisser</button>
                      : <EtatSortieTag ref_={c.ref} />}{" "}
                    {etatSortie(c.ref) === "refusee" ? <button className="btn ghost sm" onClick={() => resoumettreSortie(c.ref)}>Resoumettre</button> : null}{" "}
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
export function ViewComptable_chequesClients({ modeCommercial = false }: { modeCommercial?: boolean } = {}) {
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
                  {!modeCommercial && c.statut === "en_cours" ? <>
                    <button className="btn gold sm" onClick={() => openBanqueStatutModal("chequesClients", c.id, "encaisse")}>Encaisser</button>{" "}
                    <button className="btn danger sm" onClick={() => banqueChangerStatut("chequesClients", c.id, "rejete")}>Rejeter</button>
                  </> : <PreuveCell value={c.preuvePhysique} />}
                  {!modeCommercial ? <>{" "}<button className="btn danger sm" onClick={() => supprimerOperationBanque("chequesClients", c.id, "cheques_clients")}>Supprimer</button></> : null}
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
    banqueEmPh: "Ex : Ecobank", banqueBenPh: "Ex : NSIA Banque", requireProof: true, onSubmit: chequeClientSubmit,
  }} />);
}

export async function chequeClientSubmit(values: BanqueFormValues) {
  const { dateReception, tiers: client, numero: numeroCheque, montant, banqueEmettrice, banqueBeneficiaire, preuvePhysique } = lireFormulaire(values);
  if (!dateReception || !client || !numeroCheque || !montant || !banqueEmettrice || !banqueBeneficiaire) { toast("Merci de compléter tous les champs."); return; }
  if (!preuvePhysique) { toast("La preuve physique du chèque est obligatoire."); return; }
  const ref = await nextRefFrais("cheques_clients", "CHC-2026-", DATA.chequesClients);
  const newC: any = {
    id: uid("chc"), ref, dateReception, client, numeroCheque, montant, banqueEmettrice, banqueBeneficiaire,
    statut: "en_cours", preuvePhysique, filiale: FILIALE, creePar: currentPerson(), dateCreation: DATA.today,
  };
  DATA.chequesClients = DATA.chequesClients || [];
  DATA.chequesClients.push(newC);
  closeModal();
  toast(`${ref} enregistré.`);
  commit();
  dbInsert("cheques_clients", {
    ref, date_reception: dateReception, client, numero_cheque: numeroCheque, montant, banque_emettrice: banqueEmettrice,
    banque_beneficiaire: banqueBeneficiaire, statut: "en_cours", preuve_physique: preuvePhysique,
    filiale: FILIALE, cree_par: newC.creePar, date_creation: newC.dateCreation,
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
  // Toute sortie d'argent (chèque fournisseur / ordre de virement) : visa Contrôle interne puis DG / DGA.
  if (nouveauStatut === "decaisse" && collection !== "chequesClients" && !sortieValidee(item.ref)) {
    toast(`${item.ref} : décaissement impossible — validation du Contrôle interne puis du DG / DGA requise.`);
    return;
  }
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

const IMPORT_SOURCES: { value: string; label: string }[] = [
  { value: "sage", label: "Sage" },
  { value: "banque", label: "Extrait bancaire" },
  { value: "autre", label: "Autre logiciel comptable" },
  { value: "manuel", label: "Fichier préparé manuellement" },
];
function sourceLabel(src?: string | null) {
  return IMPORT_SOURCES.find((s) => s.value === src)?.label || src || "Excel / CSV";
}

export function ViewComptable_rapprochementBancaire() {
  useData();
  const chef = isDomainDirector("comptable") || currentIsDirector();
  const decaissements = [
    ...scoped(DATA.chequesFournisseurs || []).filter((c: any) => c.statut === "decaisse"),
    ...scoped(DATA.ordresVirement || []).filter((c: any) => c.statut === "decaisse"),
  ];
  const encaissements = scoped(DATA.chequesClients || []).filter((c: any) => c.statut === "encaisse");
  const payees = scoped(DATA.paiements || []).filter((p: any) => p.statut === "payee");
  const rapprochements = (DATA.rapprochementsBancaires || []).slice().reverse();
  const dernier = rapprochements[0];
  const resume = dernier?.resume || null;

  return (
    <>
      <Panel
        title="Import Excel / Rapprochement comptable"
        sub={chef
          ? "Chef Comptable — importer un Excel/CSV (Sage, banque, autre logiciel), synchroniser avec l'app, puis transmettre au Contrôle Interne."
          : "Comptable — importer un Excel/CSV et croiser avec chèques, virements, paiements, créances et caisse."}
        actions={
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn ghost sm" onClick={() => downloadSageTemplate()}>Modèle Excel</button>
            <button type="button" className="btn gold sm" onClick={() => openRapprochementModal()}>
              <Plus size={14} /> Importer Excel / CSV
            </button>
          </div>
        }
      >
        <div className="rowsub" style={{ marginBottom: 12 }}>
          Accepte tout fichier .xlsx / .xls / .csv — Sage, extrait bancaire ou autre export comptable.
          Colonnes reconnues : Date, Libellé, N° pièce / Réf., Compte, Tiers, Débit, Crédit (ou Montant).
          Appariement auto par montant + date (±7 j) + référence / tiers.
        </div>
        {resume ? (
          <KpiGrid cols={4}>
            <Kpi label="Dernier import — matchés" value={resume.matched ?? "—"} tone="success" />
            <Kpi label="Orphelins fichier" value={resume.orphanSage ?? "—"} tone={resume.orphanSage ? "danger" : undefined} />
            <Kpi label="Orphelins app" value={resume.orphanApp ?? "—"} tone={resume.orphanApp ? "danger" : undefined} />
            <Kpi label="Écarts" value={resume.ecarts ?? "—"} tone={resume.ecarts ? "danger" : undefined} />
          </KpiGrid>
        ) : (
          <KpiGrid cols={4}>
            <Kpi label="Décaissements app" value={decaissements.length} />
            <Kpi label="Encaissements app" value={encaissements.length} />
            <Kpi label="Paiements payés" value={payees.length} />
            <Kpi label="Rapprochements" value={rapprochements.length} />
          </KpiGrid>
        )}
      </Panel>

      <Panel title="Historique des imports Excel" count={`${rapprochements.length}`}>
        <TableWrap>
          <table>
            <thead>
              <tr>
                <th>Référence</th><th>Période</th><th>Source</th><th>Fichier</th><th>Chargé le</th>
                <th>Matchés</th><th>Écarts</th><th>Observations</th><th>Statut</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rapprochements.length === 0 ? <EmptyRow cols={10}>Aucun import Excel pour l'instant.</EmptyRow> : null}
              {rapprochements.map((r: any) => (
                <tr key={r.id || r.ref}>
                  <td className="ref">{r.ref}</td>
                  <td className="rowsub">{r.periode}</td>
                  <td className="rowsub">{sourceLabel(r.source)}</td>
                  <td className="rowsub"><PJ value={r.grandLivreFichier} /></td>
                  <td className="rowsub">{r.dateChargement}</td>
                  <td className="rowsub">{r.resume?.matched ?? "—"}</td>
                  <td className="rowsub" style={r.resume?.ecarts ? { color: "var(--red-dark)", fontWeight: 600 } : undefined}>{r.resume?.ecarts ?? "—"}</td>
                  <td className="rowsub">{r.observations || "—"}</td>
                  <td>{rapprochementStatutBadge(r)}</td>
                  <td><button type="button" className="btn ghost sm" onClick={() => openRapprochementDetail(r.id || r.ref)}>Détail</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel title="Mouvements app — base de rapprochement" sub="Ces lignes sont croisées automatiquement avec le fichier importé.">
        <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
          <span className="tag tag-neutral">Décaissements {decaissements.length}</span>
          <span className="tag tag-neutral">Encaissements {encaissements.length}</span>
          <span className="tag tag-neutral">Paiements payés {payees.length}</span>
        </div>
        <TableWrap>
          <table>
            <thead><tr><th>Type</th><th>Référence</th><th>Tiers</th><th>Montant</th><th>Date</th></tr></thead>
            <tbody>
              {decaissements.slice(0, 30).map((d: any) => (
                <tr key={`d-${d.id}`}><td className="rowsub">Décaissement</td><td className="ref">{d.ref}</td><td className="rowtitle">{d.fournisseur}</td><td className="amount">{fmtGNF(d.montant)}</td><td className="rowsub">{d.dateDecaissement}</td></tr>
              ))}
              {encaissements.slice(0, 30).map((e: any) => (
                <tr key={`e-${e.id}`}><td className="rowsub">Encaissement</td><td className="ref">{e.ref}</td><td className="rowtitle">{e.client}</td><td className="amount">{fmtGNF(e.montant)}</td><td className="rowsub">{e.dateEncaissement}</td></tr>
              ))}
              {payees.slice(0, 20).map((p: any) => (
                <tr key={`p-${p.id}`}><td className="rowsub">Paiement</td><td className="ref">{p.ref}</td><td className="rowtitle">{p.fournisseur || "—"}</td><td className="amount">{fmtGNF(p.montant)}</td><td className="rowsub">{p.datePaiement || p.dateExecution || "—"}</td></tr>
              ))}
              {decaissements.length + encaissements.length + payees.length === 0 ? <EmptyRow cols={5}>Aucun mouvement financier à rapprocher.</EmptyRow> : null}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export async function rapprochementFileChange(file: File): Promise<string> {
  if (!file) return "";
  return (await uploadAttachment(file, "rapprochements-bancaires")) || "";
}

function RapprochementModal() {
  const [periode, setPeriode] = useState("");
  const [source, setSource] = useState("sage");
  const [observations, setObservations] = useState("");
  const [fichier, setFichier] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [pairs, setPairs] = useState<MatchPair[]>([]);
  const [orphansApp, setOrphansApp] = useState<MatchPair[]>([]);
  const [resume, setResume] = useState<SageResume | null>(null);
  const [onglet, setOnglet] = useState<"matched" | "orphan_sage" | "orphan_app">("matched");

  const onPick = async (f: File) => {
    setParsing(true);
    try {
      const parsed = await parseSageExcel(f);
      if (!parsed.lignes.length) {
        toast("Aucune ligne exploitable — vérifie les colonnes Date / Débit / Crédit / Montant.");
        setPairs([]); setOrphansApp([]); setResume(null);
      } else {
        const result = reconcileSageWithApp(parsed.lignes);
        setPairs(result.pairs);
        setOrphansApp(result.orphansApp);
        setResume(result.resume);
        toast(`${parsed.lignes.length} lignes · ${result.resume.matched} matchées · ${result.resume.ecarts} écarts`);
      }
      setFileName(f.name);
      const url = await rapprochementFileChange(f);
      setFichier(url || f.name);
    } catch (e: any) {
      toast(`Lecture Excel impossible — ${e?.message || "fichier invalide"}`);
    } finally {
      setParsing(false);
    }
  };

  const list =
    onglet === "matched" ? pairs.filter((p) => p.statut === "matched")
      : onglet === "orphan_sage" ? pairs.filter((p) => p.statut === "orphan_sage")
        : orphansApp;

  return (
    <Modal
      title="Importer un Excel / CSV — rapprochement"
      width={820}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        {resume ? (
          <button type="button" className="btn ghost" onClick={() => exportReconcileExcel(pairs, orphansApp)}>Exporter écarts</button>
        ) : null}
        <button
          className="btn gold"
          disabled={busy || parsing || !resume}
          onClick={async () => {
            setBusy(true);
            try { await rapprochementSubmit(periode, observations, fichier, { pairs, orphansApp, resume }, source); }
            finally { setBusy(false); }
          }}
        >
          Enregistrer & envoyer au CI
        </button>
      </>}
    >
      <div className="r-grid" style={{ gap: 12, marginBottom: 4 }}>
        <div>
          <label className="field-label">Période concernée</label>
          <input type="text" className="field-input" placeholder="Ex : Décembre 2026" value={periode} onChange={(e) => setPeriode(e.target.value)} />
        </div>
        <div>
          <label className="field-label">Origine du fichier</label>
          <select className="field-input" value={source} onChange={(e) => setSource(e.target.value)}>
            {IMPORT_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
      </div>
      <label className="field-label">Fichier Excel / CSV</label>
      <PickFile
        style={{ marginBottom: 6 }}
        accept={ACCEPT_TABLEURS}
        label={parsing ? "Analyse en cours…" : fileName || "Cliquer ici pour ajouter le fichier (.xlsx, .xls, .csv)"}
        value={fichier}
        onFile={onPick}
      />
      <div className="rowsub" style={{ marginBottom: 8 }}>
        Ajoute le fichier ici — Sage, extrait bancaire ou autre export.{" "}
        <button type="button" className="btn ghost sm" onClick={() => downloadSageTemplate()}>Modèle de colonnes</button>
      </div>
      {resume ? (
        <>
          <KpiGrid cols={4}>
            <Kpi label="Lignes fichier" value={resume.totalSage} />
            <Kpi label="Matchées" value={resume.matched} tone="success" />
            <Kpi label="Orphelins fichier" value={resume.orphanSage} tone={resume.orphanSage ? "danger" : undefined} />
            <Kpi label="Orphelins app" value={resume.orphanApp} tone={resume.orphanApp ? "danger" : undefined} />
          </KpiGrid>
          <div className="row wrap" style={{ gap: 8, margin: "12px 0" }}>
            <button type="button" className={`btn sm ${onglet === "matched" ? "gold" : "ghost"}`} onClick={() => setOnglet("matched")}>Matchés</button>
            <button type="button" className={`btn sm ${onglet === "orphan_sage" ? "gold" : "ghost"}`} onClick={() => setOnglet("orphan_sage")}>Absents app</button>
            <button type="button" className={`btn sm ${onglet === "orphan_app" ? "gold" : "ghost"}`} onClick={() => setOnglet("orphan_app")}>Absents fichier</button>
          </div>
          <TableWrap>
            <table>
              <thead>
                <tr>
                  <th>Fichier</th><th>Montant</th><th>App</th><th>Type</th><th>Score</th>
                </tr>
              </thead>
              <tbody>
                {list.length === 0 ? <EmptyRow cols={5}>Aucune ligne dans ce filtre.</EmptyRow> : null}
                {list.slice(0, 40).map((p, i) => (
                  <tr key={`${p.sage.id}-${i}`} style={p.statut !== "matched" ? { background: "var(--red-bg)" } : undefined}>
                    <td>
                      <div className="rowtitle">{p.sage.libelle || p.sage.piece || "—"}</div>
                      <div className="rowsub">{p.sage.date || "—"} · {p.sage.tiers || p.sage.compte || "—"}</div>
                    </td>
                    <td className="amount">{fmtGNF(Math.abs(p.sage.montant || p.app?.montant || 0))}</td>
                    <td>
                      {p.app ? (
                        <>
                          <div className="ref">{p.app.ref}</div>
                          <div className="rowsub">{p.app.tiers || "—"}</div>
                        </>
                      ) : <span className="rowsub">—</span>}
                    </td>
                    <td className="rowsub">{p.app?.kind || p.statut}</td>
                    <td className="rowsub">{p.score || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </>
      ) : null}
      <label className="field-label">Observations</label>
      <textarea className="field-input" rows={2} placeholder="Écarts à expliquer, écritures hors app…" value={observations} onChange={(e) => setObservations(e.target.value)} />
    </Modal>
  );
}
export function openRapprochementModal() {
  openModal(<RapprochementModal />);
}

function RapprochementDetailModal({ idOrRef }: { idOrRef: any }) {
  useData();
  const r = (DATA.rapprochementsBancaires || []).find((x: any) => x.id === idOrRef || x.ref === idOrRef);
  if (!r) return <Modal title="Rapprochement introuvable" />;
  const lignes: MatchPair[] = Array.isArray(r.lignes) ? r.lignes : [];
  const matched = lignes.filter((p) => p.statut === "matched");
  const orphans = lignes.filter((p) => p.statut !== "matched");
  return (
    <Modal
      title={`${r.ref} — ${r.periode}`}
      width={780}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Fermer</button>
          {lignes.length ? (
            <button type="button" className="btn ghost" onClick={() => exportReconcileExcel(
              lignes.filter((p) => p.statut !== "orphan_app"),
              lignes.filter((p) => p.statut === "orphan_app"),
              r.ref,
            )}>Exporter Excel</button>
          ) : null}
        </>
      }
    >
      <div className="stat-row"><span>Fichier</span><span className="v"><PJ value={r.grandLivreFichier} /></span></div>
      <div className="stat-row"><span>Chargé le</span><span className="v">{r.dateChargement} · {r.creePar || "—"}</span></div>
      <div className="stat-row"><span>Statut</span><span className="v">{rapprochementStatutBadge(r)}</span></div>
      {r.resume ? (
        <KpiGrid cols={4}>
          <Kpi label="Matchés" value={r.resume.matched} tone="success" />
          <Kpi label="Orphelins fichier" value={r.resume.orphanSage} tone={r.resume.orphanSage ? "danger" : undefined} />
          <Kpi label="Orphelins app" value={r.resume.orphanApp} tone={r.resume.orphanApp ? "danger" : undefined} />
          <Kpi label="Écarts" value={r.resume.ecarts} />
        </KpiGrid>
      ) : null}
      <div className="stat-row"><span>Source</span><span className="v">{sourceLabel(r.source)}</span></div>
      {r.observations ? <div className="rowsub" style={{ marginTop: 10 }}>{r.observations}</div> : null}
      <div className="rowsub" style={{ fontWeight: 700, margin: "14px 0 8px" }}>Correspondances ({matched.length})</div>
      <TableWrap>
        <table>
          <thead><tr><th>Fichier</th><th>Montant</th><th>App</th><th>Score</th></tr></thead>
          <tbody>
            {matched.length === 0 ? <EmptyRow cols={4}>Aucune correspondance enregistrée (import antérieur sans parsing).</EmptyRow> : null}
            {matched.slice(0, 50).map((p, i) => (
              <tr key={`m-${i}`}>
                <td><div className="rowtitle">{p.sage?.libelle || p.sage?.piece || "—"}</div><div className="rowsub">{p.sage?.date}</div></td>
                <td className="amount">{fmtGNF(Math.abs(p.sage?.montant || 0))}</td>
                <td className="ref">{p.app?.ref || "—"} <span className="rowsub">{p.app?.kind}</span></td>
                <td className="rowsub">{p.score}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <div className="rowsub" style={{ fontWeight: 700, margin: "14px 0 8px" }}>Écarts ({orphans.length})</div>
      <TableWrap>
        <table>
          <thead><tr><th>Statut</th><th>Détail</th><th>Montant</th></tr></thead>
          <tbody>
            {orphans.length === 0 ? <EmptyRow cols={3}>Aucun écart.</EmptyRow> : null}
            {orphans.slice(0, 50).map((p, i) => (
              <tr key={`o-${i}`} style={{ background: "var(--red-bg)" }}>
                <td className="rowsub">{p.statut === "orphan_sage" ? "Absent app" : "Absent fichier"}</td>
                <td>
                  <div className="rowtitle">{p.sage?.libelle || p.app?.ref || "—"}</div>
                  <div className="rowsub">{p.note || p.app?.kind || ""}</div>
                </td>
                <td className="amount">{fmtGNF(Math.abs(p.sage?.montant || p.app?.montant || 0))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Modal>
  );
}

export function openRapprochementDetail(idOrRef: any) {
  openModal(<RapprochementDetailModal idOrRef={idOrRef} />);
}

export async function rapprochementSubmit(
  periodeTxt: string,
  observationsTxt: string,
  fichier: string,
  reconcile?: { pairs: MatchPair[]; orphansApp: MatchPair[]; resume: SageResume | null },
  source = "sage",
) {
  const periode = (periodeTxt || "").trim();
  const observations = (observationsTxt || "").trim();
  if (!periode || !fichier) { toast("Merci de préciser la période et d'ajouter le fichier."); return; }
  if (!reconcile?.resume) { toast("Ajoute d'abord un Excel / CSV pour lancer le rapprochement."); return; }
  const ref = await nextRefFrais("rapprochements_bancaires", "RAPPR-2026-", DATA.rapprochementsBancaires);
  const lignes = [...(reconcile.pairs || []), ...(reconcile.orphansApp || [])];
  const resume = reconcile.resume;
  const src = IMPORT_SOURCES.some((s) => s.value === source) ? source : "autre";
  // "attente_controle": reviewed by the Contrôle Interne before the period is closed (segregation of duties).
  const newR: any = {
    id: uid("rappr"), ref, periode, grandLivreFichier: fichier, dateChargement: DATA.today,
    observations: observations || null, creePar: currentPerson(), statut: "attente_controle",
    source: src, lignes, resume, filiale: FILIALE,
  };
  DATA.rapprochementsBancaires = DATA.rapprochementsBancaires || [];
  DATA.rapprochementsBancaires.push(newR);
  closeModal();
  toast(`${ref} — ${resume.matched} matchés, ${resume.ecarts} écarts — transmis au Contrôle Interne.`);
  commit();
  dbInsert("rapprochements_bancaires", {
    ref, periode, grand_livre_fichier: fichier, date_chargement: newR.dateChargement,
    observations: newR.observations, cree_par: newR.creePar, statut: newR.statut,
    source: src, lignes, resume, filiale: FILIALE,
  })
    .then((inserted) => {
      if (inserted) { newR.id = inserted.id; commit(); }
      else {
        DATA.rapprochementsBancaires = (DATA.rapprochementsBancaires || []).filter((x: any) => x !== newR);
        toast(`Échec de l'enregistrement de ${ref} — réessaie l'import.`);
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
        <div className="rowsub" style={{ marginBottom: 10 }}>Import Excel/CSV par la Comptabilité — revoir les écarts (orphelins fichier / app) avant clôture. Séparation des tâches : celui qui tient la caisse/banque ne valide pas seul son propre rapprochement.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Période</th><th>Grand livre</th><th>Matchés</th><th>Écarts</th><th>Chargé le</th><th>Observations</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={8}>Aucun rapprochement en attente.</EmptyRow> : null}
              {list.map((r: any) => (
                <tr key={r.id} style={r.resume?.ecarts ? { background: "var(--gold-light)" } : undefined}>
                  <td className="ref">{r.ref}</td>
                  <td className="rowsub">{r.periode}</td>
                  <td className="rowsub"><PJ value={r.grandLivreFichier} /></td>
                  <td className="rowsub">{r.resume?.matched ?? "—"}</td>
                  <td className="rowsub" style={r.resume?.ecarts ? { color: "var(--red-dark)", fontWeight: 600 } : undefined}>{r.resume?.ecarts ?? "—"}</td>
                  <td className="rowsub">{r.dateChargement}<DelaiCI depuis={r.dateChargement} delai="5j" /></td>
                  <td className="rowsub">{r.observations || "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="btn ghost sm" onClick={() => openRapprochementDetail(r.id)}>Détail</button>{" "}
                    <button className="btn gold sm validate-action" onClick={() => controleValiderRapprochement(r.id)}>Valider</button>{" "}
                    <button className="btn danger sm" onClick={() => controleRejeterRapprochement(r.id)}>Rejeter</button>
                  </td>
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
