/*
 * Sorties d'argent — suivi Comptable, vérification Contrôle interne, validation DG / DGA.
 * Règle : aucune sortie ne s'exécute sans visa du Contrôle interne PUIS du DG / DGA.
 */
import { useState } from "react";
import { DATA, commit, persistProcedureState, useData } from "@/store/data";
import { currentPerson, currentRole } from "@/store/session";
import { Modal, closeModal, openModal, promptDialog, toast } from "@/lib/ui";
import { fmtGNF, todayISOGuinee } from "@/lib/format";
import { Empty, Kpi, KpiGrid, Panel, TableWrap } from "@/components/kit";
import { logValidation } from "@/modules/manuel/manuelViews";
import {
  ETAT_LABEL, KIND_LABEL, collectSorties, etatSortie, refuserSortie, resoumettreSortie, sortieValidee,
  sortiesPourControle, sortiesPourDG, viserControle, viserDG, type SortieItem,
} from "@/store/sortiesArgent";

function ensureSorties() {
  if (!DATA.caisse) DATA.caisse = { ouverture: null, mouvements: [], appros: [], comptages: [] };
  DATA.caisse.sorties = DATA.caisse.sorties || [];
  return DATA.caisse.sorties as any[];
}

const TONE: Record<string, { bg: string; c: string }> = {
  attente_controle: { bg: "var(--amber-bg, #fef3c7)", c: "var(--amber-dark, #92400e)" },
  attente_dg: { bg: "var(--blue-bg, #dbeafe)", c: "var(--blue-dark, #1e40af)" },
  validee: { bg: "var(--green-bg)", c: "var(--green-dark)" },
  refusee: { bg: "var(--red-bg)", c: "var(--red-dark)" },
};
export function EtatSortieTag({ ref_ }: { ref_: string }) {
  const e = etatSortie(ref_);
  return <span className="tag" style={{ background: TONE[e].bg, color: TONE[e].c }}>{ETAT_LABEL[e]}</span>;
}

/* ---- Demande de sortie de caisse (remplace la saisie libre « − Sortie ») ---- */
export function demanderSortieCaisse(libelle: string, montant: number, beneficiaire: string) {
  const liste = ensureSorties();
  if (DATA.caisse.ouverture == null) { toast("Saisis d'abord le solde d'ouverture."); return false; }
  if (!montant || !libelle.trim()) { toast("Libellé et montant obligatoires, avec pièce."); return false; }
  const ref = `SC-${Date.now().toString().slice(-7)}`;
  liste.unshift({
    ref, libelle: libelle.trim(), montant, beneficiaire: beneficiaire.trim() || null, statut: "demandee",
    date: DATA.today, iso: todayISOGuinee(), par: currentPerson(),
  });
  commit();
  void persistProcedureState().then((ok) => {
    if (!ok) toast("Échec d'enregistrement de la sortie de caisse — réessaie.");
  });
  toast(`Sortie de caisse ${ref} soumise au Contrôle interne — elle sera exécutable après visa Contrôle puis DG / DGA.`);
  return true;
}

export function executerSortieCaisse(ref: string) {
  const s = ensureSorties().find((x) => x.ref === ref);
  if (!s) return;
  if (!sortieValidee(ref)) { toast(`${ref} : sortie non validée (Contrôle interne puis DG / DGA obligatoires).`); return; }
  if (s.statut !== "demandee") return;
  s.statut = "executee"; s.executeeLe = todayISOGuinee(); s.executeePar = currentPerson();
  DATA.caisse.mouvements.push({
    sens: "sortie", libelle: s.libelle, montant: s.montant, date: DATA.today, iso: todayISOGuinee(),
    par: currentPerson(), piece: true, dossier: ref,
  });
  logValidation({ dossier: ref, action: "Sortie de caisse exécutée", montant: s.montant });
  commit();
  void persistProcedureState().then((ok) => {
    if (!ok) toast("Échec d'enregistrement de la sortie de caisse — réessaie.");
  });
  toast(`${ref} exécutée — sortie de caisse enregistrée.`);
}

/* ---- Actions de visa ---- */
async function refuser(item: SortieItem, etape: "controle" | "dg") {
  const motif = await promptDialog({
    title: `Refuser — ${item.ref}`, label: "Motif du refus (visible par la Comptabilité) :", multiline: true, confirmLabel: "Refuser", danger: true,
  });
  if (motif === null) return;
  if (await refuserSortie(item.ref, etape, motif)) {
    logValidation({ dossier: item.ref, action: `${KIND_LABEL[item.kind]} refusé${etape === "dg" ? " (DG/DGA)" : " (Contrôle)"}`, montant: item.montant, motif });
    toast(`${item.ref} refusé — retour à la Comptabilité.`);
  }
}
async function viserCI(item: SortieItem) {
  if (await viserControle(item.ref, item.creePar)) {
    logValidation({ dossier: item.ref, action: `${KIND_LABEL[item.kind]} conforme — transmis au DG`, montant: item.montant });
    toast(`${item.ref} vérifié — transmis au DG / DGA.`);
  }
}
async function validerDG(item: SortieItem) {
  if (await viserDG(item.ref)) {
    logValidation({ dossier: item.ref, action: `${KIND_LABEL[item.kind]} validé par la Direction Générale`, montant: item.montant });
    toast(`${item.ref} validé — le Comptable peut exécuter la sortie.`);
  }
}

function Table({ rows, actions }: { rows: SortieItem[]; actions: (s: SortieItem) => React.ReactNode }) {
  if (rows.length === 0) return <Empty>Aucune sortie d'argent en attente.</Empty>;
  return (
    <TableWrap>
      <table>
        <thead><tr><th>Réf.</th><th>Nature</th><th>Bénéficiaire</th><th>Montant</th><th>Saisi par</th><th>État</th><th /></tr></thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.ref}>
              <td className="ref">{s.ref}<div className="rowsub">{s.date}</div></td>
              <td><div className="rowtitle">{KIND_LABEL[s.kind]}</div><div className="rowsub">{s.libelle}</div></td>
              <td>{s.tiers}</td>
              <td className="amount">{fmtGNF(s.montant)}</td>
              <td className="rowsub">{s.creePar || "—"}</td>
              <td>
                <EtatSortieTag ref_={s.ref} />
                {s.visas.controle ? <div className="rowsub">Contrôle : {s.visas.controle.par}</div> : null}
                {s.visas.refus ? <div className="rowsub">Refus : {s.visas.refus.motif}</div> : null}
              </td>
              <td style={{ whiteSpace: "nowrap" }}>{actions(s)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/* ---- Contrôle interne ---- */
export function ViewControle_sortiesAVerifier() {
  useData();
  const rows = sortiesPourControle();
  return (
    <Panel
      title="Sorties d'argent à vérifier"
      sub="Chèques fournisseurs, ordres de virement, sorties et approvisionnements de caisse : aucune sortie n'est exécutable sans votre visa, puis celui du DG / DGA."
      count={`${rows.length}`}
    >
      <Table rows={rows} actions={(s) => (
        <>
          <button className="btn gold sm" onClick={() => void viserCI(s)}>Conforme → DG</button>{" "}
          <button className="btn danger sm" onClick={() => void refuser(s, "controle")}>Refuser</button>
        </>
      )} />
    </Panel>
  );
}

/* ---- DG / DGA ---- */
export function ViewDG_sortiesAValider() {
  useData();
  const rows = sortiesPourDG().filter((s) => s.kind !== "appro_caisse");
  return (
    <Panel
      title="Sorties d'argent à valider"
      sub="Seules les sorties déjà vérifiées par le Contrôle interne arrivent ici. Les approvisionnements de caisse se décident dans « Approvisionnements de caisse »."
      count={`${rows.length}`}
    >
      <Table rows={rows} actions={(s) => (
        <>
          <button className="btn gold sm validate-action" onClick={() => void validerDG(s)}>Valider la sortie</button>{" "}
          <button className="btn danger sm" onClick={() => void refuser(s, "dg")}>Refuser</button>
        </>
      )} />
    </Panel>
  );
}

/* ---- Comptable : suivi + exécution ---- */
function NouvelleSortieCaisseModal() {
  const [libelle, setLibelle] = useState("");
  const [montant, setMontant] = useState("");
  const [benef, setBenef] = useState("");
  return (
    <Modal title="Nouvelle sortie de caisse" sub="Soumise au Contrôle interne puis au DG / DGA avant tout décaissement."
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" onClick={() => { if (demanderSortieCaisse(libelle, Number(montant.replace(/\s/g, "")), benef)) closeModal(); }}>Soumettre</button>
      </>}>
      <div className="field"><label className="field-label">Libellé (pièce obligatoire)</label><input className="field-input" value={libelle} onChange={(e) => setLibelle(e.target.value)} /></div>
      <div className="field"><label className="field-label">Bénéficiaire</label><input className="field-input" value={benef} onChange={(e) => setBenef(e.target.value)} /></div>
      <div className="field"><label className="field-label">Montant (GNF)</label><input className="field-input" inputMode="numeric" value={montant} onChange={(e) => setMontant(e.target.value)} /></div>
    </Modal>
  );
}
export function openNouvelleSortieCaisse() { openModal(<NouvelleSortieCaisseModal />); }

export function ViewComptable_sortiesSuivi() {
  useData();
  const all = collectSorties();
  const nb = (e: string) => all.filter((s) => s.etat === e).length;
  const role = currentRole();
  void role;
  return (
    <>
      <Panel
        title="Sorties d'argent — suivi de validation"
        sub="Circuit unique : Comptable → Contrôle interne → DG / DGA. Une sortie ne peut être exécutée qu'une fois validée."
        actions={<button className="btn gold sm" onClick={openNouvelleSortieCaisse}>+ Sortie de caisse</button>}
      >
        <KpiGrid>
          <Kpi label="Chez le Contrôle" value={nb("attente_controle")} />
          <Kpi label="Chez DG / DGA" value={nb("attente_dg")} />
          <Kpi label="Validées (à exécuter)" value={nb("validee")} tone={nb("validee") ? "success" : undefined} />
          <Kpi label="Refusées" value={nb("refusee")} tone={nb("refusee") ? "danger" : undefined} />
        </KpiGrid>
        <Table rows={all} actions={(s) => {
          if (s.etat === "refusee") return <button className="btn ghost sm" onClick={() => resoumettreSortie(s.ref)}>Corriger / resoumettre</button>;
          if (s.etat === "validee" && s.kind === "sortie_caisse") return <button className="btn gold sm" onClick={() => executerSortieCaisse(s.ref)}>Exécuter la sortie</button>;
          if (s.etat === "validee") return <span className="rowsub">Exécutable depuis {s.kind === "cheque_fournisseur" ? "Chèques fournisseurs" : s.kind === "ordre_virement" ? "Ordres de virement" : "Appros de caisse"}</span>;
          return null;
        }} />
      </Panel>
    </>
  );
}
