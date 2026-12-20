import { useEffect, useState, type ReactNode } from "react";
import { getAppConfig, persistAppConfig } from "@/store/appConfig";
import { DATA, commit, useData, scoped, currentFiliale } from "@/store/data";
import { canPerformAs, currentPerson, currentRole, go, useSession } from "@/store/session";

import { dbInsert, dbUpdate, dbUpsert, insertAvecRefUnique, nextRefFrais, sb } from "@/lib/db";
import { recordWorkflowApproval, workflowServerActive } from "@/lib/workflowApproval";
import { toast, openModal, closeModal, Modal } from "@/lib/ui";
import { fmtGNF, uid, todayISOGuinee, parseMontant } from "@/lib/format";
import { printHtml } from "@/lib/documents";
import { FILIALE } from "@/lib/config";
import { DIRECTION_LABELS, POSITION_LABELS } from "@/store/roles";
import type { Department, PositionLevel } from "@/types/auth";
import { compteExistantPourEmploye, openCreateEmployeeAccountModal } from "@/modules/dg/admin";
import { ouvrirFicheEmploye } from "./effectifs";
import { Panel, KpiGrid, Kpi, EmptyRow, Field, Grid, TableWrap, AsyncButton, StatRow } from "@/components/kit";
import { createStore } from "./store";
import { supprimerSG } from "./sg";
import { DelaiCI, controleNePeutPasDecider, logValidation } from "@/modules/manuel/manuelViews";
import { envoyerAuxRoles } from "@/app/Messagerie";
import { prevenirDG } from "@/lib/notifierDG";
import { TYPES_CONGE } from "./congesTypes";

const decideurDG = () => ["dg", "dga"].includes(currentRole()?.key || "");

/** RH sends a file waiting for the DG to the DG and DGA inboxes. */
async function transmettreAuDG(ref: string, objet: string, details: string, vue: string) {
  const envoyes = await envoyerAuxRoles(["dg", "dga"],
    `[À valider] ${objet} — ${ref}\n${details}\nTransmis par ${currentPerson()} (RH). À traiter dans « ${vue} ».`);
  toast(envoyes ? `${ref} transmis au DG/DGA pour validation.` : "Aucun compte DG/DGA actif pour recevoir la demande.");
}

function BoutonTransmettreDG(props: { ref_: string; objet: string; details: string; vue: string }) {
  if (decideurDG()) return null;
  return (
    <AsyncButton className="btn gold sm" onClick={() => transmettreAuDG(props.ref_, props.objet, props.details, props.vue)}>
      Transmettre au DG
    </AsyncButton>
  );
}
const plural = (n: number, s = "s") => (n > 1 ? s : "");
const TYPES_CONTRAT = ["CDI", "CDD", "Consultant", "Stage"];

export function findEmploye(idOrRef: any) {
  return (DATA.employes || []).find((e: any) => (e.id && e.id === idOrRef) || e.ref === idOrRef);
}

/* ---------- Moteur de paie légal guinéen (barèmes standards — à ajuster si besoin précis) ---------- */
export function calculerITS(brutImposable: number) {
  const tranches = [
    { max: 1000000, taux: 0 },
    { max: 3000000, taux: 0.05 },
    { max: 5000000, taux: 0.08 },
    { max: 10000000, taux: 0.10 },
    { max: 20000000, taux: 0.15 },
    { max: Infinity, taux: 0.20 },
  ];
  let its = 0, dernierMax = 0;
  for (const t of tranches) {
    if (brutImposable > dernierMax) {
      const portion = Math.min(brutImposable, t.max) - dernierMax;
      its += portion * t.taux;
      dernierMax = t.max;
    } else break;
  }
  return Math.round(its);
}
// primes et heures supplémentaires : imposables et soumises à cotisation comme le salaire de base.
// avanceSurSalaire : déjà versée à l'employé, vient directement en déduction du net à payer.
export function calculerPaie(salaireBase: number, deductionPerformance?: number, primes?: number, heuresSupMontant?: number, avanceSurSalaire?: number) {
  deductionPerformance = deductionPerformance || 0;
  primes = primes || 0;
  heuresSupMontant = heuresSupMontant || 0;
  avanceSurSalaire = avanceSurSalaire || 0;
  const brut = salaireBase + primes + heuresSupMontant;
  const baseCnss = Math.min(brut, 2500000);
  const cnssEmploye = Math.round(baseCnss * 0.05);
  const cnssEmployeur = Math.round(baseCnss * 0.18);
  const its = calculerITS(brut);
  const prestationsFamiliales = Math.round(baseCnss * 0.06);
  const versementForfaitaire = Math.round(brut * 0.06);
  const onfpp = Math.round(brut * 0.015);
  const salaireNet = brut - cnssEmploye - its - deductionPerformance - avanceSurSalaire;
  return { brut, baseCnss, cnssEmploye, cnssEmployeur, its, prestationsFamiliales, versementForfaitaire, onfpp, salaireNet };
}

function tauxDeductionRH() {
  return (DATA.parametresRH || {}).tauxDeductionRetardPct != null ? DATA.parametresRH.tauxDeductionRetardPct : 0.2;
}
/**
 * Dossier ready for RH ops (contrats, paie, pointage…).
 * Blocked only while the RH validation pipeline is open (CI → DG/DGA) or rejected.
 * Admin exemption, direct Supabase inserts (actif), and DG/DGA-validated dossiers are ready.
 */
export function employeDossierPret(e: any): boolean {
  if (!e) return false;
  if (e.approvalExempt) return true;
  const s = e.statutValidationDG;
  if (s === "attente_controle_interne" || s === "attente_dg" || s === "rejete") return false;
  return true;
}

function employesValides() {
  return employesPourRh().filter((e: any) => employeDossierPret(e));
}

/**
 * People in the RH employee pool.
 * Directors of directions are employees; only Administrateur, DG, DGA,
 * and Contrôle interne spécialiste are excluded.
 */
function employeExcluRh(e: any): boolean {
  if (!e) return true;
  const level = e.positionLevel || "employee";
  if (level === "administrator" || level === "executive") return true;
  if (e.department === "controle" && level === "specialist") return true;
  const profile = (DATA.profilesComptes || []).find((p: any) => p.employee_id && e.id && p.employee_id === e.id);
  if (profile) {
    const role = String(profile.role || "");
    if (role === "administrateur" || role === "dg" || role === "dga") return true;
    const pLevel = profile.position_level || profile.positionLevel;
    if (role === "controle" && pLevel === "specialist") return true;
  }
  return false;
}

function employesPourRh() {
  return (DATA.employes || [])
    .filter((e: any) => !employeExcluRh(e))
    .slice()
    .sort((a: any, b: any) => String(a.nom || "").localeCompare(String(b.nom || ""), "fr"));
}

function contratsDeEmploye(employeRef: string) {
  const ref = String(employeRef || "").trim().toLocaleUpperCase();
  return (DATA.contratsTravail || []).filter((c: any) =>
    String(c.employeRef || "").trim().toLocaleUpperCase() === ref
  );
}
function contratOf(id: any) {
  return (DATA.contratsTravail || []).find((x: any) => x.id === id);
}
function congeOf(id: any) {
  return (DATA.conges || []).find((x: any) => x.id === id);
}
function bulletinOf(id: any) {
  return (DATA.bulletinsPaie || []).find((x: any) => x.id === id);
}

const EMP_STATUT: Record<string, { l: string; c: string }> = {
  attente_controle_interne: { l: "En attente Contrôle Interne", c: "var(--gold-dark)" },
  attente_dg: { l: "En attente DG", c: "var(--gold-dark)" },
  valide: { l: "Validé (DG/DGA)", c: "var(--green-dark)" },
  exempt_admin: { l: "Créé par admin — validation non requise", c: "var(--green-dark)" },
  actif: { l: "Actif", c: "var(--green-dark)" },
  rejete: { l: "Rejeté", c: "var(--red-dark)" },
};
export function employeStatutBadge(e: any): ReactNode {
  const key = e?.approvalExempt && e?.statutValidationDG !== "valide" && e?.statutValidationDG !== "rejete"
    ? "exempt_admin"
    : e?.statutValidationDG;
  const s = EMP_STATUT[key] || EMP_STATUT.actif;
  return <span className="tag" style={{ color: s.c, background: "var(--gray-50)" }}>{s.l}</span>;
}
function contratTravailValidationBadge(c: any): ReactNode {
  const s = EMP_STATUT[c?.statut] || EMP_STATUT.attente_controle_interne;
  return <span className="tag" style={{ color: s.c, background: "var(--gray-50)" }}>{s.l}</span>;
}
function congeStatutBadge(c: any): ReactNode {
  const m: Record<string, { l: string; color: string }> = {
    attente_controle_interne: { l: "En attente Contrôle Interne", color: "var(--gold-dark)" },
    attente_dg: { l: "En attente DG", color: "var(--gold-dark)" },
    valide: { l: "Validé", color: "var(--green-dark)" },
    rejete: { l: "Rejeté", color: "var(--red-dark)" },
  };
  const s = m[c?.statut] || m.attente_dg;
  return <span className="tag" style={{ color: s.color, background: "var(--gray-50)" }}>{s.l}</span>;
}
function contratTravailStatutExpiration(c: any) {
  if (!c.dateFin) return { l: "Indéterminé", color: "var(--text-2)" };
  const j = Math.round((new Date(c.dateFin).getTime() - Date.now()) / 86400000);
  if (j < 0) return { l: "Expiré", color: "var(--red-dark)" };
  if (j <= 30) return { l: `Expire dans ${j}j`, color: "var(--gold-dark)" };
  return { l: `Expire le ${c.dateFin}`, color: "var(--green-dark)" };
}
function filialeVisible(filiale: any) {
  if (filiale == null || String(filiale).trim() === "") return true;
  return filiale === currentFiliale();
}

/* ======================================================================== */
/* Tableau de bord                                                           */
/* ======================================================================== */
export function ViewRH_dashboard() {
  const data = useData();
  const employes = data.employes || [];
  const conges = data.conges || [];
  const pointages = data.pointages || [];
  const contrats = data.contratsTravail || [];
  const enAttenteControle = employes.filter((e: any) => e.statutValidationDG === "attente_controle_interne").length;
  const enAttenteDG = employes.filter((e: any) => e.statutValidationDG === "attente_dg").length;
  const congesEnAttente = conges.filter((c: any) => c.statut === "attente_dg" || c.statut === "attente_controle_interne");
  const retards = pointages.filter((p: any) => p.type === "retard");
  const absences = pointages.filter((p: any) => p.type === "absence");
  const minutesRetard = retards.reduce((sum: number, p: any) => sum + (Number(p.minutesRetard) || 0), 0);
  const contratsExpirant = contrats.filter((c: any) => {
    if (!c.dateFin) return false;
    const j = (new Date(c.dateFin).getTime() - Date.now()) / 86400000;
    return j >= 0 && j <= 30;
  });
  const soldeBas = employes.filter((e: any) => Number(e.soldeConges) <= 5);
  const performances = data.performances || [];
  return (
    <>
      <Panel title="Tableau de bord — Ressources Humaines" sub="Effectifs, congés, retards et contrats. Pas de données carburant.">
        <KpiGrid cols={4}>
          <Kpi label="Employés" value={employes.length} />
          <Kpi label="Dossiers à valider" value={enAttenteControle + enAttenteDG} tone={enAttenteControle + enAttenteDG > 0 ? "danger" : undefined} />
          <Kpi label="Congés en attente" value={congesEnAttente.length} tone={congesEnAttente.length > 0 ? "danger" : undefined} />
          <Kpi label="Retards enregistrés" value={retards.length} sub={`${minutesRetard} min au total`} />
          <Kpi label="Absences" value={absences.length} />
          <Kpi label="Contrats < 30 jours" value={contratsExpirant.length} tone={contratsExpirant.length > 0 ? "danger" : undefined} />
          <Kpi label="Soldes de congés ≤ 5 j" value={soldeBas.length} />
          <Kpi label="Rapports de performance" value={performances.length} />
        </KpiGrid>
        <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn gold sm" onClick={() => go("rh_nouveau_conge")}>Nouveau congé</button>
          <button type="button" className="btn ghost sm" onClick={() => go("rh_pointage")}>Signaler pointage</button>
          <button type="button" className="btn ghost sm" onClick={() => go("rh_alertes")}>Alertes contrats</button>
          <button type="button" className="btn ghost sm" onClick={() => void import("./rhExpand").then((m) => m.envoyerRappelsContrats())}>Envoyer rappels contrats</button>
          <button type="button" className="btn ghost sm" onClick={() => go("rh_dossiers")}>Dossiers</button>
          <button type="button" className="btn ghost sm" onClick={() => go("pilotage_equipe")}>Ma file</button>
        </div>
      </Panel>
      <div className="layout2">
        <Panel title="Congés à traiter" count={`${congesEnAttente.length}`}>
          <TableWrap>
            <table>
              <thead><tr><th>Employé</th><th>Type</th><th>Jours</th><th>Statut</th><th></th></tr></thead>
              <tbody>
                {congesEnAttente.length === 0 ? <EmptyRow cols={5}>Aucune demande de congé en attente.</EmptyRow> : null}
                {congesEnAttente.slice(0, 8).map((c: any) => (
                  <tr key={c.id || c.ref}>
                    <td className="rowtitle">{c.employeNom}</td>
                    <td>{c.type}</td>
                    <td>{c.jours}</td>
                    <td>{c.statut}</td>
                    <td><button type="button" className="btn gold sm" onClick={() => go("rh_conges")}>Traiter</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <button type="button" className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => go("rh_conges")}>Ouvrir les congés</button>
        </Panel>
        <Panel title="Derniers retards et absences" count={`${pointages.length}`}>
          <TableWrap>
            <table>
              <thead><tr><th>Employé</th><th>Date</th><th>Type</th><th>Durée</th><th></th></tr></thead>
              <tbody>
                {pointages.length === 0 ? <EmptyRow cols={5}>Aucun pointage.</EmptyRow> : null}
                {[...pointages].slice(-8).reverse().map((p: any) => (
                  <tr key={p.id}>
                    <td className="rowtitle">{p.employeNom}</td>
                    <td className="rowsub">{p.date}</td>
                    <td>{p.type === "absence" ? "Absence" : "Retard"}</td>
                    <td>{p.type === "retard" ? `${p.minutesRetard || 0} min` : "—"}</td>
                    <td>
                      <button type="button" className="btn ghost sm" onClick={() => {
                        ptDraft.set({ employeRef: p.employeRef || "", type: p.type || "retard", minutes: "", commentaire: "" });
                        go("rh_pointage");
                      }}>Resignaler</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <button type="button" className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => go("rh_pointage")}>Ouvrir le pointage</button>
        </Panel>
      </div>
    </>
  );
}

/* ======================================================================== */
/* Dossiers employés                                                         */
/* ======================================================================== */
export function ViewRH_dossiers() {
  const data = useData();
  const { role } = useSession();
  const canManageAccounts = ["administrateur", "dg", "dga", "rh"].includes(role?.roleBase || "");
  const canManageEmployeeRecords = role?.roleBase === "administrateur" || canPerformAs("rh");
  const profiles: any[] = data.profilesComptes || [];
  const list = (data.employes || []).slice().reverse();
  return (
    <Panel title="Dossiers employés" count={`${list.length} employé${plural(list.length)}`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Un employé doit être validé par le DG de sa filiale avant d'être éligible à la paie, aux congés et au suivi de performance. Toute modification du dossier est soumise au Contrôle Interne puis au DG/DGA avant application.</div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Nom</th><th>Poste</th><th>Direction / service</th><th>Niveau / code</th><th>Filiale</th><th>Salaire de base</th><th>Statut</th><th>Compte</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={10}>Aucun employé enregistré.</EmptyRow> : null}
            {list.map((e: any) => {
              const linkedAccount = compteExistantPourEmploye(e, profiles);
              return (
                <tr key={e.id}>
                  <td className="ref">{e.ref}</td>
                  <td className="rowtitle">{e.nom}</td>
                  <td>{e.poste}</td>
                  <td>
                    {DIRECTION_LABELS[e.department] || e.department || "—"}
                    <div className="rowsub">{e.service || "—"}</div>
                  </td>
                  <td>
                    {POSITION_LABELS[e.positionLevel as PositionLevel] || e.positionLevel || "—"}
                    <div className="rowsub">{e.positionCode || "—"}</div>
                  </td>
                  <td>{e.filiale}</td>
                  <td className="amount">{fmtGNF(e.salaireBase)}</td>
                  <td>{employeStatutBadge(e)}</td>
                  <td>
                    {linkedAccount
                      ? <span className="tag" style={{ color: "var(--green-dark)" }}>Compte créé{linkedAccount.email ? ` · ${linkedAccount.email}` : ""}</span>
                      : !employeDossierPret(e)
                        ? <span className="rowsub">Après validation DG/DGA</span>
                        : canManageAccounts
                          ? <button className="btn gold sm" onClick={() => openCreateEmployeeAccountModal(e, profiles)}>Créer le compte</button>
                          : <span className="rowsub">Aucun compte</span>}
                  </td>
                  <td>
                    {e.statutValidationDG === "attente_dg" && decideurDG() ? (
                      <>
                        <button className="btn gold sm validate-action" onClick={() => void rhValiderEmploye(e.id, true)}>Valider (DG)</button>{" "}
                        <button className="btn danger sm" onClick={() => void rhValiderEmploye(e.id, false)}>Rejeter</button>{" "}
                      </>
                    ) : null}
                    {e.statutValidationDG === "attente_dg" ? (
                      <><BoutonTransmettreDG ref_={e.ref} objet={`Dossier employé ${e.nom}`}
                        details={`${e.poste || "—"} · salaire de base ${fmtGNF(e.salaireBase)} · vérifié par ${e.controleValidePar || "le Contrôle Interne"}`}
                        vue="Dossiers employés à valider" />{" "}</>
                    ) : null}
                    {e.statutValidationDG === "attente_controle_interne" ? <span className="rowsub">En attente du Contrôle Interne ({e.filiale})</span> : null}
                    {e.modificationEnAttente && ["attente_controle_interne", "attente_dg"].includes(e.modificationEnAttente.statut)
                      ? <div className="rowsub">Modification en attente {e.modificationEnAttente.statut === "attente_dg" ? "du DG/DGA" : "du Contrôle Interne"}</div>
                      : null}
                    {" "}
                    <button className="btn ghost sm" onClick={() => ouvrirFicheEmploye(e.ref)}>Fiche</button>{" "}
                    {canManageEmployeeRecords ? (
                      <>
                        <button className="btn ghost sm" disabled={!!e.modificationEnAttente && ["attente_controle_interne", "attente_dg"].includes(e.modificationEnAttente.statut)} onClick={() => openEmployeEditModal(e.id)}>Modifier</button>{" "}
                        <button className="btn danger sm" onClick={() => supprimerSG("employes", e.id, e.ref)}>Supprimer</button>
                      </>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function EmployeEditModal({ id }: { id: string }) {
  const e = findEmploye(id);
  const [nom, setNom] = useState(e?.nom || "");
  const [poste, setPoste] = useState(e?.poste || "");
  const [typeContrat, setTypeContrat] = useState(e?.typeContrat || "CDI");
  const [dateEmbauche, setDateEmbauche] = useState(e?.dateEmbauche || "");
  const [salaire, setSalaire] = useState(e?.salaireBase != null ? String(e.salaireBase) : "");
  const [department, setDepartment] = useState<Department>(e?.department || "achats");
  const [service, setService] = useState(e?.service || "");
  const [positionLevel, setPositionLevel] = useState<PositionLevel>(e?.positionLevel || "employee");
  const [positionCode, setPositionCode] = useState(e?.positionCode || "");
  if (!e) return <Modal title="Dossier introuvable" footer={<button className="btn ghost" onClick={closeModal}>Fermer</button>} />;
  const save = async () => {
    const nomTrim = nom.trim();
    const posteTrim = poste.trim();
    const salaireBase = parseMontant(salaire);
    if (!nomTrim || !posteTrim || !salaireBase) { toast("Le nom, le poste et le salaire de base sont requis."); return; }
    const pending = e.modificationEnAttente;
    if (pending && ["attente_controle_interne", "attente_dg"].includes(pending.statut)) {
      toast("Une modification de ce dossier est déjà en attente de validation.");
      return;
    }
    if (!employeDossierPret(e)) {
      toast("Le dossier employé doit être validé par le DG/DGA avant de soumettre une modification.");
      return;
    }
    const modifications = {
      nom: nomTrim,
      poste: posteTrim,
      department,
      service: service.trim(),
      positionLevel,
      positionCode: positionCode.trim() || null,
      typeContrat,
      dateEmbauche: dateEmbauche || e.dateEmbauche || null,
      salaireBase,
    };
    const actuelles = {
      nom: e.nom,
      poste: e.poste,
      department: e.department,
      service: e.service,
      positionLevel: e.positionLevel,
      positionCode: e.positionCode,
      typeContrat: e.typeContrat,
      dateEmbauche: e.dateEmbauche,
      salaireBase: Number(e.salaireBase),
    };
    if (Object.keys(modifications).every((key) =>
      String(modifications[key as keyof typeof modifications] ?? "") === String(actuelles[key as keyof typeof actuelles] ?? "")
    )) {
      toast("Aucune modification à soumettre.");
      return;
    }
    const { data: demande, error } = await sb.rpc("soumettre_modification_employe", {
      p_employe_id: e.id,
      p_modifications: modifications,
    });
    if (error) {
      console.error(error);
      toast(`La modification du dossier n'a pas été soumise — ${error.message || "vérifiez la connexion."}`);
      return;
    }
    e.modificationEnAttente = demande;
    closeModal();
    commit();
    toast(`${e.ref} — modifications soumises au Contrôle Interne puis au DG/DGA. Les données actuelles restent actives jusqu'à validation.`);
  };
  return (
    <Modal title={`Modifier le dossier — ${e.ref}`} width={560} footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><AsyncButton className="btn gold" onClick={save}>Soumettre pour validation</AsyncButton></>}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Toutes les modifications restent en attente jusqu'à validation par le Contrôle Interne puis le DG/DGA.</div>
      <Grid cols={2} style={{ marginBottom: 12 }}>
        <Field label="Nom complet">
          <input type="text" className="field-input" value={nom} onChange={(ev) => setNom(ev.target.value)} />
        </Field>
        <Field label="Poste">
          <input type="text" className="field-input" value={poste} onChange={(ev) => setPoste(ev.target.value)} />
        </Field>
      </Grid>
      <Grid cols={2} style={{ marginBottom: 12 }}>
        <Field label="Département">
          <select className="field-input" value={department} onChange={(ev) => setDepartment(ev.target.value as Department)}>
            {EMPLOYEE_DEPARTMENTS.map((value) => <option key={value} value={value}>{DIRECTION_LABELS[value] || value}</option>)}
          </select>
        </Field>
        <Field label="Service">
          <input type="text" className="field-input" value={service} onChange={(ev) => setService(ev.target.value)} />
        </Field>
        <Field label="Niveau de poste">
          <select className="field-input" value={positionLevel} onChange={(ev) => setPositionLevel(ev.target.value as PositionLevel)}>
            {EMPLOYEE_POSITION_LEVELS.map((value) => <option key={value} value={value}>{POSITION_LABELS[value]}</option>)}
          </select>
        </Field>
        <Field label="Code de poste">
          <input type="text" className="field-input" value={positionCode} onChange={(ev) => setPositionCode(ev.target.value)} />
        </Field>
        <Field label="Filiale">
          <input type="text" className="field-input" value={FILIALE} readOnly />
        </Field>
        <Field label="Type de contrat">
          <select className="field-input" value={typeContrat} onChange={(ev) => setTypeContrat(ev.target.value)}>
            {TYPES_CONTRAT.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          {typeContrat !== e.typeContrat ? <div className="field-hint">Le changement prendra effet après validation par le Contrôle Interne puis le DG/DGA.</div> : null}
        </Field>
      </Grid>
      <Grid cols={2}>
        <Field label="Date d'embauche">
          <input type="date" className="field-input" value={dateEmbauche} onChange={(ev) => setDateEmbauche(ev.target.value)} />
        </Field>
        <Field label="Salaire de base (GNF)">
          <input type="text" className="field-input" value={salaire} onChange={(ev) => setSalaire(ev.target.value)} />
        </Field>
      </Grid>
    </Modal>
  );
}
export function openEmployeEditModal(id: string) {
  const e = findEmploye(id);
  if (!e) return;
  if (e.modificationEnAttente && ["attente_controle_interne", "attente_dg"].includes(e.modificationEnAttente.statut)) {
    toast("Une modification de ce dossier est déjà en attente de validation.");
    return;
  }
  openModal(<EmployeEditModal id={id} />);
}

function employeModifications(e: any) {
  const changes = e.modificationEnAttente?.modifications;
  if (!changes) return [];
  const values: Record<string, any> = {
    nom: e.nom,
    poste: e.poste,
    department: e.department,
    service: e.service,
    positionLevel: e.positionLevel,
    positionCode: e.positionCode,
    typeContrat: e.typeContrat,
    dateEmbauche: e.dateEmbauche,
    salaireBase: e.salaireBase,
  };
  const fields: { key: string; label: string; format: (value: any) => string }[] = [
    { key: "nom", label: "Nom", format: (value) => String(value || "—") },
    { key: "poste", label: "Poste", format: (value) => String(value || "—") },
    { key: "department", label: "Direction", format: (value) => DIRECTION_LABELS[value] || String(value || "—") },
    { key: "service", label: "Service", format: (value) => String(value || "—") },
    { key: "positionLevel", label: "Niveau", format: (value) => POSITION_LABELS[value as PositionLevel] || String(value || "—") },
    { key: "positionCode", label: "Code de poste", format: (value) => String(value || "—") },
    { key: "typeContrat", label: "Type de contrat", format: (value) => String(value || "—") },
    { key: "dateEmbauche", label: "Date d'embauche", format: (value) => String(value || "—") },
    { key: "salaireBase", label: "Salaire de base", format: (value) => fmtGNF(Number(value) || 0) },
  ];
  return fields.flatMap((field) => {
    const before = values[field.key];
    const after = changes[field.key];
    const same = field.key === "salaireBase"
      ? Number(before) === Number(after)
      : String(before ?? "") === String(after ?? "");
    return same ? [] : [{ label: field.label, before: field.format(before), after: field.format(after) }];
  });
}

function EmployeeChangeSummary({ employee }: { employee: any }) {
  const changes = employeModifications(employee);
  return (
    <div className="rowsub">
      {changes.map((change) => (
        <div key={change.label}><b>{change.label} :</b> {change.before} → {change.after}</div>
      ))}
    </div>
  );
}

async function resoudreModificationEmploye(
  id: string,
  stage: "controle" | "dg",
  decision: "approved" | "rejected",
  motif = "",
) {
  const e = findEmploye(id);
  if (!e?.modificationEnAttente) { toast("Aucune modification de dossier en attente."); return; }
  const { data: result, error } = await sb.rpc("resoudre_modification_employe", {
    p_employe_id: e.id,
    p_stage: stage,
    p_decision: decision,
    p_comment: motif || null,
  });
  if (error) {
    console.error(error);
    toast(`La décision n'a pas été enregistrée — ${error.message || "vérifiez les droits et la connexion."}`);
    return;
  }
  const request = result?.modification_en_attente;
  if (!request) {
    toast("La décision a été enregistrée, mais l'état de la modification n'a pas été retourné. Rechargez la page.");
    return;
  }
  e.modificationEnAttente = request;
  if (stage === "dg" && decision === "approved") Object.assign(e, request.modifications);
  DATA.workflowApprovals = DATA.workflowApprovals || [];
  DATA.workflowApprovals.unshift({
    table: "employes",
    recordId: e.id,
    dossier: e.ref,
    stage: stage === "controle" ? "employee_profile_control" : "employee_profile_change",
    decision,
    motif,
    qui: currentPerson(),
    role: currentRole()?.roleBase || "",
    quand: new Date().toISOString(),
  });
  commit();
  if (decision === "rejected") closeModal();
  toast(stage === "controle"
    ? decision === "approved"
      ? `${e.ref} vérifié — modifications transmises au DG/DGA.`
      : `${e.ref} — modifications refusées par le Contrôle Interne.`
    : decision === "approved"
      ? `${e.ref} — modifications validées et appliquées.`
      : `${e.ref} — modifications refusées par le DG/DGA.`);
}

function RejetModificationEmployeModal({ id, stage }: { id: string; stage: "controle" | "dg" }) {
  const e = findEmploye(id);
  const [motif, setMotif] = useState("");
  if (!e) return <Modal title="Dossier introuvable" footer={<button className="btn ghost" onClick={closeModal}>Fermer</button>} />;
  return (
    <Modal
      title={`Refuser la modification — ${e.ref}`}
      sub={`${e.nom} — ${e.poste}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <AsyncButton className="btn danger" onClick={() => {
          if (!motif.trim()) { toast("Un motif est requis."); return; }
          return resoudreModificationEmploye(id, stage, "rejected", motif.trim());
        }}>Confirmer le refus</AsyncButton>
      </>}
    >
      <EmployeeChangeSummary employee={e} />
      <Field label="Motif du refus" style={{ marginTop: 12 }}>
        <textarea className="field-input" rows={3} placeholder="Précisez le motif..." value={motif} onChange={(ev) => setMotif(ev.target.value)} />
      </Field>
    </Modal>
  );
}

export function openRejetModificationEmployeModal(id: string, stage: "controle" | "dg") {
  if (!findEmploye(id)?.modificationEnAttente) return;
  openModal(<RejetModificationEmployeModal id={id} stage={stage} />);
}

export async function rhValiderEmploye(id: string, valide: boolean) {
  const e = findEmploye(id);
  if (!e) return;
  if (workflowServerActive()) {
    const res = await recordWorkflowApproval({
      table: "employes", recordId: e.id, recordRef: e.ref, stage: "employee",
      decision: valide ? "approved" : "rejected",
      comment: valide ? "Fiche employé validée" : "Fiche employé rejetée",
    });
    if (!res.ok) { toast(res.message); return; }
    e.statutValidationDG = valide ? "valide" : "rejete";
    e.valideParDG = currentPerson();
    e.dateValidationDG = DATA.today;
    if (!valide) e.motifRejet = "Fiche employé rejetée";
    toast(`${e.ref} — ${valide ? "validé" : "rejeté"}.`);
    commit();
    return;
  }
  const prev = { statutValidationDG: e.statutValidationDG, valideParDG: e.valideParDG, dateValidationDG: e.dateValidationDG, motifRejet: e.motifRejet };
  const nextStatut = valide ? "valide" : "rejete";
  const ok = await dbUpdate("employes", e.ref, {
    statut_validation_dg: nextStatut,
    valide_par_dg: currentPerson(),
    date_validation_dg: DATA.today,
    ...(valide ? {} : { motif_rejet: "Fiche employé rejetée" }),
  });
  if (!ok) {
    toast(`Échec — la ${valide ? "validation" : "décision"} de ${e.ref} n'a pas été enregistrée, réessaie.`);
    return;
  }
  e.statutValidationDG = nextStatut;
  e.valideParDG = currentPerson();
  e.dateValidationDG = DATA.today;
  if (!valide) e.motifRejet = "Fiche employé rejetée";
  toast(`${e.ref} — ${valide ? "validé" : "rejeté"}.`);
  commit();
  void prev;
}
export async function controleValiderEmploye(id: string) {
  const e = findEmploye(id);
  if (!e) return;
  if (controleNePeutPasDecider(e.ref, e.creePar, e.nom)) return;
  const prev = { statutValidationDG: e.statutValidationDG, controleValidePar: e.controleValidePar, controleValideLe: e.controleValideLe };
  const ok = await dbUpdate("employes", e.ref, {
    statut_validation_dg: "attente_dg",
    controle_valide_par: currentPerson(),
    controle_valide_le: DATA.today,
  });
  if (!ok) {
    toast(`Échec — la vérification de ${e.ref} n'a pas été enregistrée, réessaie.`);
    return;
  }
  e.statutValidationDG = "attente_dg";
  e.controleValidePar = currentPerson();
  e.controleValideLe = DATA.today;
  logValidation({ dossier: e.ref, action: "Dossier employé conforme — transmis au DG", montant: e.salaireBase });
  toast(`${e.ref} vérifié par le Contrôle Interne — transmis au DG ${e.filiale || ""} pour validation finale.`);
  prevenirDG(`Dossier employé ${e.ref} — ${e.nom || ""} attend votre validation.`);
  commit();
  void prev;
}
export function controleRejeterEmploye(id: string, motif: string) {
  const e = findEmploye(id);
  if (!e) return;
  if (controleNePeutPasDecider(e.ref, e.creePar, e.nom)) return;
  logValidation({ dossier: e.ref, action: "Dossier employé rejeté", motif });
  const prev = { statutValidationDG: e.statutValidationDG, motifRejet: e.motifRejet };
  e.statutValidationDG = "rejete";
  e.motifRejet = motif || null;
  toast(`${e.ref} refusé par le Contrôle Interne.`);
  closeModal();
  commit();
  dbUpdate("employes", e.ref, { statut_validation_dg: e.statutValidationDG, motif_rejet: e.motifRejet }).then((ok) => {
    if (!ok) { Object.assign(e, prev); toast(`Échec — le refus de ${e.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
function RejetEmployeModal({ id }: { id: string }) {
  const e = findEmploye(id);
  const [motif, setMotif] = useState("");
  if (!e) return <Modal title="Dossier introuvable" footer={<button className="btn ghost" onClick={closeModal}>Fermer</button>} />;
  return (
    <Modal
      title={`Refuser le dossier — ${e.ref}`}
      sub={`${e.nom} — ${e.poste}`}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn danger" onClick={() => { if (!motif.trim()) { toast("Un motif est requis."); return; } controleRejeterEmploye(id, motif.trim()); }}>Confirmer</button>
        </>
      }
    >
      <Field label="Motif">
        <textarea className="field-input" rows={3} placeholder="Précisez le motif..." value={motif} onChange={(ev) => setMotif(ev.target.value)} />
      </Field>
    </Modal>
  );
}
export function openRejetEmployeModal(id: string) {
  if (!findEmploye(id)) return;
  openModal(<RejetEmployeModal id={id} />);
}

export function ViewDG_employesAValider() {
  const data = useData();
  const openEmp = (s: string) => s === "attente_dg" || s === "attente_controle_interne";
  const list = scoped(data.employes || []).filter((e: any) => openEmp(e.statutValidationDG));
  const modifications = scoped(data.employes || []).filter((e: any) => openEmp(e.modificationEnAttente?.statut || ""));
  const traites = scoped(data.employes || []).filter((e: any) => ["valide", "rejete"].includes(e.statutValidationDG));
  return (
    <>
      <Panel title="Modifications de dossiers à valider" count={`${modifications.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Toutes les modifications ouvertes (Contrôle ou DG). Les changements ne sont appliqués qu'après validation finale.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Employé</th><th>Modifications demandées</th><th>Vérifié par (Contrôle Interne)</th><th></th></tr></thead>
            <tbody>
              {modifications.length === 0 ? <EmptyRow cols={5}>Aucune modification de dossier en attente.</EmptyRow> : null}
              {modifications.map((e: any) => (
                <tr key={e.id}>
                  <td className="ref">{e.ref}</td>
                  <td className="rowtitle">{e.nom}</td>
                  <td><EmployeeChangeSummary employee={e} /></td>
                  <td className="rowsub">{e.modificationEnAttente.controleValidePar || "—"}</td>
                  <td>
                    <AsyncButton className="btn gold sm validate-action" onClick={() => resoudreModificationEmploye(e.id, "dg", "approved")}>Valider</AsyncButton>{" "}
                    <button className="btn danger sm" onClick={() => openRejetModificationEmployeModal(e.id, "dg")}>Rejeter</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Dossiers employés à valider" count={`${list.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Tous les dossiers ouverts : vous pouvez valider dès le dépôt (ou après le visa Contrôle), avant paie / congés / performance.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Nom</th><th>Poste</th><th>Salaire de base</th><th>Vérifié par (Contrôle Interne)</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={7}>Aucun dossier en attente.</EmptyRow> : null}
              {list.map((e: any) => (
                <tr key={e.id}>
                  <td className="ref">{e.ref}</td>
                  <td className="rowsub">{e.dateCreation || "—"}</td>
                  <td className="rowtitle">{e.nom}</td>
                  <td>{e.poste}</td>
                  <td className="amount">{fmtGNF(e.salaireBase)}</td>
                  <td className="rowsub">{e.controleValidePar || "—"}</td>
                  <td>
                    <button className="btn gold sm validate-action" onClick={() => void rhValiderEmploye(e.id, true)}>Valider</button>{" "}
                    <button className="btn danger sm" onClick={() => void rhValiderEmploye(e.id, false)}>Rejeter</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique" count={traites.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Nom</th><th>Statut</th></tr></thead>
            <tbody>
              {traites.length === 0 ? <EmptyRow cols={4}>Aucun historique.</EmptyRow> : null}
              {traites.map((e: any) => (
                <tr key={e.id}>
                  <td className="ref">{e.ref}</td>
                  <td className="rowsub">{e.dateCreation || "—"}</td>
                  <td className="rowtitle">{e.nom}</td>
                  <td>{employeStatutBadge(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function ViewControle_employesAValider() {
  const data = useData();
  const list = scoped(data.employes || []).filter((e: any) => e.statutValidationDG === "attente_controle_interne");
  const modifications = scoped(data.employes || []).filter((e: any) => e.modificationEnAttente?.statut === "attente_controle_interne");
  return (
    <>
      <Panel title="Modifications de dossiers à vérifier" count={`${modifications.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Les valeurs actuelles restent actives pendant le contrôle. Après vérification, les modifications sont transmises au DG/DGA.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Employé</th><th>Modifications demandées</th><th></th></tr></thead>
            <tbody>
              {modifications.length === 0 ? <EmptyRow cols={4}>Aucune modification de dossier à vérifier.</EmptyRow> : null}
              {modifications.map((e: any) => (
                <tr key={e.id}>
                  <td className="ref">{e.ref}</td>
                  <td className="rowtitle">{e.nom}</td>
                  <td><EmployeeChangeSummary employee={e} /></td>
                  <td>
                    <AsyncButton className="btn gold sm" onClick={() => resoudreModificationEmploye(e.id, "controle", "approved")}>Vérifier</AsyncButton>{" "}
                    <button className="btn danger sm" onClick={() => openRejetModificationEmployeModal(e.id, "controle")}>Rejeter</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Dossiers employés à valider" count={`${list.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Chaque nouveau dossier employé passe par le Contrôle Interne avant validation finale par le DG.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Nom</th><th>Poste</th><th>Filiale</th><th>Salaire de base</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={7}>Aucun dossier en attente.</EmptyRow> : null}
              {list.map((e: any) => (
                <tr key={e.id}>
                  <td className="ref">{e.ref}</td>
                  <td className="rowsub">{e.dateCreation || "—"}<DelaiCI depuis={e.dateCreation} delai="5j" /></td>
                  <td className="rowtitle">{e.nom}</td>
                  <td>{e.poste}</td>
                  <td>{e.filiale}</td>
                  <td className="amount">{fmtGNF(e.salaireBase)}</td>
                  <td>
                    <button className="btn gold sm validate-action" onClick={() => void controleValiderEmploye(e.id)}>Valider</button>{" "}
                    <button className="btn danger sm" onClick={() => openRejetEmployeModal(e.id)}>Rejeter</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        </Panel>
    </>
  );
}

const EMPLOYEE_DEPARTMENTS: Department[] = [
  "achats", "comptabilite", "controle", "commercial", "operations",
  "projets_marches", "secretariat_general", "rh", "transitaire",
];
const EMPLOYEE_POSITION_LEVELS: PositionLevel[] = [
  "administrator", "executive", "director", "employee", "specialist",
];
function nextEmployeeReference() {
  const max = (DATA.employes || []).reduce((value: number, employee: any) => {
    const match = String(employee.ref || "").match(/^EMP-2026-(\d+)$/);
    return match ? Math.max(value, Number(match[1])) : value;
  }, 0);
  return `EMP-2026-${String(max + 1).padStart(4, "0")}`;
}
const emptyEmpDraft = () => ({
  nom: "",
  poste: "",
  department: "achats" as Department,
  service: "",
  positionLevel: "employee" as PositionLevel,
  positionCode: "",
  filiale: FILIALE,
  dateEmbauche: "",
  dateFinEssai: "",
  salaireBase: "",
  typeContrat: "CDI",
  candidatRef: "" as string,
  errors: {} as Record<string, boolean>,
});
const empDraft = createStore(emptyEmpDraft);

export function ViewRH_nouveauDossier() {
  useData();
  const { role } = useSession();
  const d = empDraft.use();
  const err = d.errors || {};
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("dce_rh_prefill_candidat");
      if (!raw) return;
      const p = JSON.parse(raw);
      empDraft.set({
        nom: p.nom || "",
        poste: p.poste || "",
        department: (p.department || "achats") as Department,
        candidatRef: p.candidatRef || "",
      });
      sessionStorage.removeItem("dce_rh_prefill_candidat");
    } catch { /* ignore */ }
  }, []);
  if (!(role?.roleBase === "administrateur" || canPerformAs("rh"))) {
    return (
      <Panel title="Nouveau dossier employé">
        <div className="alert-box danger">
          La création des dossiers employés est réservée aux Ressources humaines (ou DG/DGA agissant pour les RH) et à l'administrateur.
        </div>
      </Panel>
    );
  }
  return (
    <Panel title="Nouveau dossier employé">
      <Grid cols={2} style={{ marginBottom: 12 }}>
        <Field label="Référence employé" hint="Générée à l'enregistrement">
          <input type="text" className="field-input" value={nextEmployeeReference()} readOnly />
        </Field>
        <Field label="Nom complet" required={!!err.nom} error={!!err.nom}>
          <input type="text" className="field-input" value={d.nom} onChange={(e) => empDraft.set({ nom: e.target.value })} />
        </Field>
        <Field label="Poste" required={!!err.poste} error={!!err.poste}>
          <input type="text" className="field-input" value={d.poste} onChange={(e) => empDraft.set({ poste: e.target.value })} />
        </Field>
        <Field label="Département" required={!!err.department} error={!!err.department}>
          <select className="field-input" value={d.department} onChange={(e) => empDraft.set({ department: e.target.value as Department })}>
            {EMPLOYEE_DEPARTMENTS.map((department) => <option key={department} value={department}>{DIRECTION_LABELS[department] || department}</option>)}
          </select>
        </Field>
        <Field label="Service" required={!!err.service} error={!!err.service}>
          <input type="text" className="field-input" value={d.service} onChange={(e) => empDraft.set({ service: e.target.value })} />
        </Field>
        <Field label="Niveau de poste">
          <select className="field-input" value={d.positionLevel} onChange={(e) => empDraft.set({ positionLevel: e.target.value as PositionLevel })}>
            {EMPLOYEE_POSITION_LEVELS.map((level) => <option key={level} value={level}>{POSITION_LABELS[level]}</option>)}
          </select>
        </Field>
        <Field label="Code de poste">
          <input type="text" className="field-input" value={d.positionCode} onChange={(e) => empDraft.set({ positionCode: e.target.value })} />
        </Field>
        <Field label="Filiale">
          <input type="text" className="field-input" value={d.filiale} readOnly />
        </Field>
        <Field label="Type de contrat">
          <select className="field-input" value={d.typeContrat} onChange={(e) => empDraft.set({ typeContrat: e.target.value })}>
            {TYPES_CONTRAT.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Date d'embauche">
          <input type="date" className="field-input" value={d.dateEmbauche || ""} onChange={(e) => empDraft.set({ dateEmbauche: e.target.value })} />
        </Field>
        <Field label="Fin de période d'essai">
          <input type="date" className="field-input" value={d.dateFinEssai || ""} onChange={(e) => empDraft.set({ dateFinEssai: e.target.value })} />
        </Field>
        <Field label="Salaire de base (GNF)" required={!!err.salaireBase} error={!!err.salaireBase}>
          <input type="text" className="field-input" placeholder="Ex : 3500000" value={d.salaireBase} onChange={(e) => empDraft.set({ salaireBase: e.target.value })} />
        </Field>
      </Grid>
      <button className="btn gold" onClick={() => void empSubmit()}>Créer le dossier</button>
    </Panel>
  );
}
export async function empSubmit() {
  const d = empDraft.get();
  const errors: Record<string, boolean> = {};
  if (!d.nom.trim()) errors.nom = true;
  if (!d.poste.trim()) errors.poste = true;
  if (!d.department) errors.department = true;
  if (!d.service.trim()) errors.service = true;
  const salaireBase = parseMontant(d.salaireBase);
  if (!salaireBase) errors.salaireBase = true;
  if (Object.keys(errors).length) { empDraft.set({ errors }); return; }
  const creePar = currentPerson();
  const dateCreation = DATA.today;
  const soldeConges = getAppConfig().congesAnnuelsJours;
  const { ref, data: inserted } = await insertAvecRefUnique("employes", "EMP-2026-", DATA.employes || [], (employeeRef) => ({
    ref: employeeRef,
    nom: d.nom.trim(),
    poste: d.poste.trim(),
    filiale: d.filiale,
    department: d.department,
    service: d.service.trim(),
    position_level: d.positionLevel,
    position_code: d.positionCode.trim() || null,
    date_embauche: d.dateEmbauche || todayISOGuinee(),
    salaire_base: salaireBase,
    type_contrat: d.typeContrat,
    statut_validation_dg: "attente_controle_interne",
    solde_conges: soldeConges,
    date_fin_essai: d.dateFinEssai || null,
    cree_par: creePar,
    date_creation: dateCreation,
  }));
  if (!ref || !inserted) return;
  const newE: any = {
    id: inserted.id,
    ref,
    nom: d.nom.trim(),
    poste: d.poste.trim(),
    filiale: d.filiale,
    department: d.department,
    service: d.service.trim(),
    positionLevel: d.positionLevel,
    positionCode: d.positionCode.trim() || null,
    dateEmbauche: d.dateEmbauche || todayISOGuinee(),
    dateFinEssai: d.dateFinEssai || null,
    dateSortie: null,
    salaireBase,
    typeContrat: d.typeContrat,
    statutValidationDG: "attente_controle_interne",
    valideParDG: null,
    dateValidationDG: null,
    controleValidePar: null,
    controleValideLe: null,
    motifRejet: null,
    soldeConges,
    creePar,
    dateCreation,
  };
  DATA.employes = DATA.employes || [];
  DATA.employes.push(newE);
  const candidatRef = d.candidatRef;
  empDraft.reset();
  if (candidatRef) {
    const cand = (DATA.candidats || []).find((c: any) => c.ref === candidatRef);
    if (cand) {
      cand.employeRef = ref;
      cand.stage = "embauche";
      void dbUpdate("candidats", candidatRef, { employe_ref: ref, stage: "embauche", date_mise_a_jour: todayISOGuinee() });
    }
  }
  toast(`${ref} créé — transmis au Contrôle Interne de ${newE.filiale} pour vérification.`);
  commit();
  go("rh_dossiers");
}

/* ======================================================================== */
/* Contrats de travail                                                       */
/* ======================================================================== */
const emptyCtDraft = () => ({ mode: "nouveau" as "nouveau" | "existant", employeRef: "", typeContrat: "CDI", dateDebut: "", dateFin: "" });
const ctDraft = createStore(emptyCtDraft);

function contratsEmployesEligibles() {
  return employesPourRh();
}

export function ViewRH_contrats() {
  const data = useData();
  const d = ctDraft.use();
  const list = (data.contratsTravail || []).slice().reverse();
  const eligibles = contratsEmployesEligibles();
  const sansContrat = eligibles.filter((e: any) => contratsDeEmploye(e.ref).length === 0);
  const avecContrat = eligibles.filter((e: any) => contratsDeEmploye(e.ref).length > 0);
  const choix = d.mode === "nouveau" ? sansContrat : avecContrat;
  const contratsChoisis = d.employeRef && d.mode === "existant" ? contratsDeEmploye(d.employeRef) : [];
  return (
    <Panel title="Contrats de travail" count={`${list.length} contrat${plural(list.length)}`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>
        Chaque contrat (nouveau ou modifié) passe par le <b>Contrôle Interne (spécialiste)</b> puis le <b>DG ou DGA</b> avant d'être considéré comme validé.
        Employés au dossier prêt (actifs, créés par admin, ou validés DG/DGA). Les dossiers encore en validation RH (CI → DG/DGA) sont exclus, ainsi que l'administrateur, le DG, le DGA et le spécialiste Contrôle interne.
      </div>
      <div style={{ marginBottom: 14, padding: 14, border: "1px solid var(--gray-100)", borderRadius: 8 }}>
        <div className="toolbar-row" style={{ marginBottom: 10 }}>
          <button type="button" className={`btn sm ${d.mode === "nouveau" ? "gold" : "ghost"}`} onClick={() => ctDraft.set({ mode: "nouveau", employeRef: "" })}>
            Nouveau contrat (employé sans contrat)
          </button>
          <button type="button" className={`btn sm ${d.mode === "existant" ? "gold" : "ghost"}`} onClick={() => ctDraft.set({ mode: "existant", employeRef: "" })}>
            Modifier un contrat existant
          </button>
        </div>
        {d.mode === "nouveau" ? (
          <>
            <div className="rowsub" style={{ marginBottom: 8 }}>Employés sans contrat de travail enregistré ({sansContrat.length}).</div>
            <div className="r-grid" style={{ gap: 10 }}>
              <select className="field-input" value={d.employeRef} onChange={(e) => ctDraft.set({ employeRef: e.target.value })}>
                <option value="">Sélectionner un employé...</option>
                {choix.map((e: any) => (
                  <option key={e.ref} value={e.ref}>
                    {e.nom} — {e.poste || "—"}
                  </option>
                ))}
              </select>
              <select className="field-input" value={d.typeContrat} onChange={(e) => ctDraft.set({ typeContrat: e.target.value })}>
                {TYPES_CONTRAT.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <input type="date" className="field-input" value={d.dateDebut} onChange={(e) => ctDraft.set({ dateDebut: e.target.value })} />
              <input type="date" className="field-input" placeholder="Date de fin (si CDD)" value={d.dateFin} onChange={(e) => ctDraft.set({ dateFin: e.target.value })} />
            </div>
            {choix.length === 0 ? <div className="rowsub" style={{ marginTop: 8 }}>Tous les employés éligibles ont déjà un contrat — passez en « Modifier un contrat existant ».</div> : null}
            <div style={{ marginTop: 8 }}>
              <AsyncButton className="btn gold sm" onClick={ctTravailSubmit}>Créer le contrat → Contrôle Interne</AsyncButton>
            </div>
          </>
        ) : (
          <>
            <div className="rowsub" style={{ marginBottom: 8 }}>Employés déjà pourvus d'un contrat ({avecContrat.length}). La modification renvoie le dossier au Contrôle Interne puis au DG/DGA.</div>
            <select className="field-input" value={d.employeRef} onChange={(e) => ctDraft.set({ employeRef: e.target.value })} style={{ marginBottom: 10 }}>
              <option value="">Sélectionner un employé déjà sous contrat...</option>
              {choix.map((e: any) => (
                <option key={e.ref} value={e.ref}>
                  {e.nom} — {e.poste || "—"} ({contratsDeEmploye(e.ref).length} contrat{plural(contratsDeEmploye(e.ref).length)})
                </option>
              ))}
            </select>
            {d.employeRef ? (
              <TableWrap>
                <table>
                  <thead><tr><th>Référence</th><th>Type</th><th>Début</th><th>Statut</th><th></th></tr></thead>
                  <tbody>
                    {contratsChoisis.length === 0 ? <EmptyRow cols={5}>Aucun contrat pour cet employé.</EmptyRow> : null}
                    {contratsChoisis.map((c: any) => (
                      <tr key={c.id}>
                        <td className="ref">{c.ref}</td>
                        <td>{c.typeContrat}</td>
                        <td className="rowsub">{c.dateDebut}</td>
                        <td>{contratTravailValidationBadge(c)}</td>
                        <td>
                          <button type="button" className="btn gold sm" onClick={() => openContratTravailEditModal(c.id)}>Modifier → revalidation</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            ) : null}
          </>
        )}
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Employé</th><th>Type</th><th>Début</th><th>Échéance</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucun contrat de travail enregistré.</EmptyRow> : null}
            {list.map((c: any) => {
              const exp = contratTravailStatutExpiration(c);
              return (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowtitle">{c.employeNom}</td>
                  <td>{c.typeContrat}</td>
                  <td className="rowsub">{c.dateDebut}</td>
                  <td><span style={{ color: exp.color, fontWeight: 600 }}>{exp.l}</span></td>
                  <td>{contratTravailValidationBadge(c)}</td>
                  <td>
                    {(c.statut === "attente_dg" || c.statut === "attente_controle_interne") && decideurDG() ? (
                      <>
                        <button className="btn gold sm validate-action" onClick={() => void dgValiderContratTravail(c.id)}>Valider (DG)</button>{" "}
                        <button className="btn danger sm" onClick={() => openRejetContratTravailModal(c.id, "dg")}>Rejeter</button>{" "}
                      </>
                    ) : null}
                    {(c.statut === "attente_dg" || c.statut === "attente_controle_interne") && !decideurDG() ? (
                      <><BoutonTransmettreDG ref_={c.ref} objet={`Contrat de travail ${c.employeNom}`}
                        details={`${c.typeContrat} · début ${c.dateDebut || "—"}${c.dateFin ? ` · fin ${c.dateFin}` : ""}`}
                        vue="Contrats de travail à valider" />{" "}</>
                    ) : null}
                    <button className="btn ghost sm" onClick={() => openContratTravailEditModal(c.id)}>Modifier</button>{" "}
                    <button className="btn danger sm" onClick={() => supprimerSG("contratsTravail", c.id, c.ref)}>Supprimer</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function ContratTravailEditModal({ id }: { id: string }) {
  const c = contratOf(id);
  const employes = employesPourRh();
  const [employeRef, setEmployeRef] = useState(c?.employeRef || "");
  const [typeContrat, setTypeContrat] = useState(c?.typeContrat || "CDI");
  const [dateDebut, setDateDebut] = useState(c?.dateDebut || "");
  const [dateFin, setDateFin] = useState(c?.dateFin || "");
  if (!c) return <Modal title="Contrat introuvable" footer={<button className="btn ghost" onClick={closeModal}>Fermer</button>} />;

  const save = () => {
    const emp = employes.find((e: any) => e.ref === employeRef);
    if (!emp) { toast("Sélectionne un employé éligible."); return; }
    if (!dateDebut) { toast("La date de début est requise."); return; }

    const previous = {
      employeRef: c.employeRef,
      employeNom: c.employeNom,
      typeContrat: c.typeContrat,
      dateDebut: c.dateDebut,
      dateFin: c.dateFin,
      filiale: c.filiale,
      statut: c.statut,
      controleValidePar: c.controleValidePar,
      controleValideLe: c.controleValideLe,
      valideParDG: c.valideParDG,
      dateValidationDG: c.dateValidationDG,
      motifRejet: c.motifRejet,
    };

    c.employeRef = employeRef;
    c.employeNom = emp.nom;
    c.typeContrat = typeContrat;
    c.dateDebut = dateDebut;
    c.dateFin = dateFin || null;
    c.filiale = emp.filiale || FILIALE;
    c.statut = "attente_controle_interne";
    c.controleValidePar = null;
    c.controleValideLe = null;
    c.valideParDG = null;
    c.dateValidationDG = null;
    c.motifRejet = null;

    commit();
    closeModal();
    toast(`${c.ref} modifié — transmis à nouveau au Contrôle Interne.`);
    dbUpdate("contrats_travail", c.ref, {
      employe_ref: employeRef,
      employe_nom: emp.nom,
      type_contrat: typeContrat,
      date_debut: dateDebut,
      date_fin: dateFin || null,
      filiale: c.filiale,
      statut: "attente_controle_interne",
      controle_valide_par: null,
      controle_valide_le: null,
      valide_par_dg: null,
      date_validation_dg: null,
      motif_rejet: null,
    }).then((ok) => {
      if (!ok) {
        Object.assign(c, previous);
        commit();
        toast(`Échec — la modification de ${c.ref} n'a pas été enregistrée.`);
      }
    });
  };

  return (
    <Modal
      title={`Modifier le contrat — ${c.ref}`}
      width={620}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" onClick={save}>Enregistrer les modifications</button>
      </>}
    >
      <Grid cols={2} style={{ marginBottom: 12 }}>
        <Field label="Employé">
          <select className="field-input" value={employeRef} onChange={(e) => setEmployeRef(e.target.value)}>
            <option value="">Sélectionner un employé...</option>
            {employes.map((e: any) => <option key={e.ref} value={e.ref}>{e.nom} — {e.poste}</option>)}
          </select>
        </Field>
        <Field label="Type de contrat">
          <select className="field-input" value={typeContrat} onChange={(e) => setTypeContrat(e.target.value)}>
            {TYPES_CONTRAT.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Date de début">
          <input type="date" className="field-input" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} />
        </Field>
        <Field label="Date de fin">
          <input type="date" className="field-input" value={dateFin} onChange={(e) => setDateFin(e.target.value)} />
        </Field>
      </Grid>
      <div className="rowsub">Après modification, le contrat repasse obligatoirement par le Contrôle Interne (spécialiste) puis le DG ou DGA.</div>
    </Modal>
  );
}

export function openContratTravailEditModal(id: string) {
  if (!contratOf(id)) return;
  openModal(<ContratTravailEditModal id={id} />);
}

export async function ctTravailSubmit() {
  const d = ctDraft.get();
  const employeRef = d.employeRef;
  const typeContrat = d.typeContrat;
  const dateDebut = d.dateDebut;
  const dateFin = d.dateFin || null;
  if (!employeRef || !dateDebut) { toast("Sélectionne un employé et une date de début."); return; }
  const emp = findEmploye(employeRef);
  if (!emp) { toast("Employé introuvable."); return; }
  if (employeExcluRh(emp)) { toast("Cet employé n'est pas éligible (administrateur, DG, DGA ou spécialiste Contrôle interne)."); return; }
  if (contratsDeEmploye(employeRef).length > 0) {
    toast("Cet employé a déjà un contrat — passez en « Modifier un contrat existant ».");
    return;
  }
  const ref = await nextRefFrais("contrats_travail", "CTR-2026-", DATA.contratsTravail);
  const filialeEmploye = emp.filiale || FILIALE;
  const newC: any = {
    id: uid("ctr"), ref, employeRef, employeNom: emp.nom, typeContrat, dateDebut, dateFin, fichier: null,
    statut: "attente_controle_interne", controleValidePar: null, controleValideLe: null, valideParDG: null, dateValidationDG: null, motifRejet: null,
    creePar: currentPerson(), dateCreation: DATA.today, filiale: filialeEmploye,
  };
  DATA.contratsTravail = DATA.contratsTravail || [];
  DATA.contratsTravail.push(newC);
  ctDraft.reset();
  toast(`${ref} enregistré pour ${emp.nom} — transmis au Contrôle Interne pour vérification, puis DG/DGA.`);
  commit();
  dbInsert("contrats_travail", {
    ref, employe_ref: employeRef, employe_nom: emp.nom, type_contrat: typeContrat, date_debut: dateDebut, date_fin: dateFin,
    statut: "attente_controle_interne", cree_par: newC.creePar, date_creation: newC.dateCreation, filiale: filialeEmploye,
  }).then((inserted) => {
    if (inserted) { newC.id = inserted.id; commit(); }
    else {
      DATA.contratsTravail = (DATA.contratsTravail || []).filter((x: any) => x !== newC);
      toast(`Échec de l'enregistrement de ${ref} — réessaie de soumettre le contrat de travail.`);
      commit();
    }
  });
}

export function controleValiderContratTravail(id: string) {
  const c = contratOf(id);
  if (!c) return;
  if (controleNePeutPasDecider(c.ref, c.creePar, c.employeNom)) return;
  const emp = findEmploye(c.employeRef);
  if (emp && employeExcluRh(emp)) {
    toast(`${c.ref} : ${c.employeNom} n'est pas éligible à un contrat RH (administrateur, DG, DGA ou spécialiste Contrôle interne).`);
    return;
  }
  if (emp && !employeDossierPret(emp)) {
    toast(`${c.ref} : le dossier de ${c.employeNom} n'est pas encore validé par le DG/DGA.`);
    return;
  }
  logValidation({ dossier: c.ref, action: "Contrat de travail conforme — transmis au DG/DGA" });
  const prev = { statut: c.statut, controleValidePar: c.controleValidePar, controleValideLe: c.controleValideLe };
  c.statut = "attente_dg";
  c.controleValidePar = currentPerson();
  c.controleValideLe = DATA.today;
  toast(`${c.ref} vérifié par le Contrôle Interne — transmis au DG/DGA pour validation finale.`);
  prevenirDG(`Contrat de travail ${c.ref} attend votre validation.`);
  commit();
  dbUpdate("contrats_travail", c.ref, { statut: c.statut, controle_valide_par: c.controleValidePar, controle_valide_le: c.controleValideLe }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — la vérification de ${c.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}
export function controleRejeterContratTravail(id: string, motif: string) {
  const c = contratOf(id);
  if (!c) return;
  if (controleNePeutPasDecider(c.ref, c.creePar, c.employeNom)) return;
  logValidation({ dossier: c.ref, action: "Contrat de travail rejeté", motif });
  const prev = { statut: c.statut, motifRejet: c.motifRejet };
  c.statut = "rejete";
  c.motifRejet = motif || null;
  toast(`${c.ref} refusé par le Contrôle Interne.`);
  closeModal();
  commit();
  dbUpdate("contrats_travail", c.ref, { statut: c.statut, motif_rejet: c.motifRejet }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — le refus de ${c.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

async function appliquerTypeContratValide(c: any): Promise<boolean> {
  const emp = findEmploye(c.employeRef);
  if (!emp) return false;
  if (emp.typeContrat === c.typeContrat) return true;
  const previousType = emp.typeContrat;
  emp.typeContrat = c.typeContrat;
  commit();
  const ok = await dbUpdate("employes", emp.ref, { type_contrat: c.typeContrat });
  if (!ok) {
    emp.typeContrat = previousType;
    commit();
  }
  return ok;
}

export async function dgValiderContratTravail(id: string) {
  const c = contratOf(id);
  if (!c) return;
  if (workflowServerActive()) {
    const res = await recordWorkflowApproval({
      table: "contrats_travail", recordId: c.id, recordRef: c.ref, stage: "employment_contract",
      decision: "approved", comment: "Contrat de travail validé",
    });
    if (!res.ok) { toast(res.message); return; }
    c.statut = "valide";
    c.valideParDG = currentPerson();
    c.dateValidationDG = DATA.today;
    commit();
    const typeSynchronise = await appliquerTypeContratValide(c);
    toast(typeSynchronise
      ? `${c.ref} validé — contrat de travail effectif.`
      : `${c.ref} validé, mais le type de contrat de l'employé n'a pas été synchronisé.`);
    return;
  }
  const prev = { statut: c.statut, valideParDG: c.valideParDG, dateValidationDG: c.dateValidationDG };
  c.statut = "valide";
  c.valideParDG = currentPerson();
  c.dateValidationDG = DATA.today;
  commit();
  const ok = await dbUpdate("contrats_travail", c.ref, { statut: c.statut, valide_par_dg: c.valideParDG, date_validation_dg: c.dateValidationDG });
  if (!ok) {
    Object.assign(c, prev);
    toast(`Échec — la validation de ${c.ref} n'a pas été enregistrée, réessaie.`);
    commit();
    return;
  }
  const typeSynchronise = await appliquerTypeContratValide(c);
  toast(typeSynchronise
    ? `${c.ref} validé — contrat de travail effectif.`
    : `${c.ref} validé, mais le type de contrat de l'employé n'a pas été synchronisé.`);
}
export async function dgRejeterContratTravail(id: string, motif: string) {
  const c = contratOf(id);
  if (!c) return;
  if (workflowServerActive()) {
    const res = await recordWorkflowApproval({
      table: "contrats_travail", recordId: c.id, recordRef: c.ref, stage: "employment_contract",
      decision: "rejected", comment: motif,
    });
    if (!res.ok) { toast(res.message); return; }
    c.statut = "rejete";
    c.motifRejet = motif || null;
    toast(`${c.ref} refusé par le DG.`);
    closeModal();
    commit();
    return;
  }
  const prev = { statut: c.statut, motifRejet: c.motifRejet };
  c.statut = "rejete";
  c.motifRejet = motif || null;
  toast(`${c.ref} refusé par le DG.`);
  closeModal();
  commit();
  dbUpdate("contrats_travail", c.ref, { statut: c.statut, motif_rejet: c.motifRejet }).then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — le refus de ${c.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
function RejetContratTravailModal({ id, kind }: { id: string; kind: "controle" | "dg" }) {
  const c = contratOf(id);
  const [motif, setMotif] = useState("");
  if (!c) return <Modal title="Contrat introuvable" footer={<button className="btn ghost" onClick={closeModal}>Fermer</button>} />;
  return (
    <Modal
      title={`Refuser le contrat — ${c.ref}`}
      sub={`${c.employeNom} — ${c.typeContrat}`}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn danger" onClick={() => {
            if (!motif.trim()) { toast("Un motif est requis."); return; }
            if (kind === "controle") controleRejeterContratTravail(id, motif.trim());
            else dgRejeterContratTravail(id, motif.trim());
          }}>Confirmer</button>
        </>
      }
    >
      <Field label="Motif">
        <textarea className="field-input" rows={3} placeholder="Précisez le motif..." value={motif} onChange={(ev) => setMotif(ev.target.value)} />
      </Field>
    </Modal>
  );
}
export function openRejetContratTravailModal(id: string, kind: "controle" | "dg") {
  if (!contratOf(id)) return;
  openModal(<RejetContratTravailModal id={id} kind={kind} />);
}

export function ViewControle_contratsTravailAValider() {
  const data = useData();
  const list = (data.contratsTravail || []).filter((c: any) => {
    if (c.statut !== "attente_controle_interne") return false;
    const emp = findEmploye(c.employeRef);
    const f = currentFiliale();
    return !f || (emp && emp.filiale === f);
  });
  return (
    <Panel title="Contrats de travail à valider" count={`${list.length} en attente`}>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Date</th><th>Employé</th><th>Type</th><th>Début</th><th>Échéance</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucun contrat en attente.</EmptyRow> : null}
            {list.map((c: any) => (
              <tr key={c.id}>
                <td className="ref">{c.ref}</td>
                <td className="rowsub">{c.dateCreation || "—"}<DelaiCI depuis={c.dateCreation} delai="5j" /></td>
                <td className="rowtitle">{c.employeNom}</td>
                <td>{c.typeContrat}</td>
                <td className="rowsub">{c.dateDebut}</td>
                <td className="rowsub">{c.dateFin || "Indéterminé"}</td>
                <td>
                  <button className="btn gold sm validate-action" onClick={() => controleValiderContratTravail(c.id)}>Valider</button>{" "}
                  <button className="btn danger sm" onClick={() => openRejetContratTravailModal(c.id, "controle")}>Rejeter</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function ViewDG_contratsTravailAValider() {
  const data = useData();
  const list = (data.contratsTravail || []).filter((c: any) => {
    if (c.statut !== "attente_dg" && c.statut !== "attente_controle_interne") return false;
    const emp = findEmploye(c.employeRef);
    return filialeVisible(emp ? emp.filiale : null);
  });
  const traites = (data.contratsTravail || []).filter((c: any) => {
    if (!["valide", "rejete"].includes(c.statut)) return false;
    const emp = findEmploye(c.employeRef);
    return filialeVisible(emp ? emp.filiale : null);
  });
  return (
    <>
      <Panel title="Contrats de travail à valider" count={`${list.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Tous les contrats ouverts : validation possible dès le dépôt ou après le visa Contrôle.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Employé</th><th>Type</th><th>Début</th><th>Vérifié par (Contrôle Interne)</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={6}>Aucun contrat en attente.</EmptyRow> : null}
              {list.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowtitle">{c.employeNom}</td>
                  <td>{c.typeContrat}</td>
                  <td className="rowsub">{c.dateDebut}</td>
                  <td className="rowsub">{c.controleValidePar || "—"}</td>
                  <td>
                    <button className="btn gold sm validate-action" onClick={() => dgValiderContratTravail(c.id)}>Valider</button>{" "}
                    <button className="btn danger sm" onClick={() => openRejetContratTravailModal(c.id, "dg")}>Rejeter</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique" count={traites.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Employé</th><th>Statut</th></tr></thead>
            <tbody>
              {traites.length === 0 ? <EmptyRow cols={4}>Aucun historique.</EmptyRow> : null}
              {traites.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowsub">{c.dateCreation || "—"}</td>
                  <td className="rowtitle">{c.employeNom}</td>
                  <td>{contratTravailValidationBadge(c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

/* ======================================================================== */
/* Congés                                                                    */
/* ======================================================================== */
export function ViewRH_conges() {
  const data = useData();
  const [onlyOpen, setOnlyOpen] = useState(true);
  const retardJ = Math.max(1, Number(getAppConfig().rhCongeRetardJours) || 3);
  const ageJ = (v: any) => {
    const t = Date.parse(String(v || "").slice(0, 10));
    if (Number.isNaN(t)) return 0;
    return Math.max(0, Math.floor((Date.now() - t) / 86400000));
  };
  let list = (data.conges || []).slice().reverse();
  if (onlyOpen) list = list.filter((c: any) => c.statut === "attente_dg" || c.statut === "attente_controle_interne");
  list = list.slice().sort((a: any, b: any) => {
    const oa = a.statut === "attente_dg" || a.statut === "attente_controle_interne" ? 0 : 1;
    const ob = b.statut === "attente_dg" || b.statut === "attente_controle_interne" ? 0 : 1;
    return oa - ob || ageJ(b.dateCreation) - ageJ(a.dateCreation);
  });
  return (
    <Panel title="Demandes de congé" count={`${list.length} demande${plural(list.length)}`}>
      <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
        <button type="button" className={`btn sm ${onlyOpen ? "gold" : "ghost"}`} onClick={() => setOnlyOpen(true)}>En attente</button>
        <button type="button" className={`btn sm ${!onlyOpen ? "gold" : "ghost"}`} onClick={() => setOnlyOpen(false)}>Tout</button>
        <span className="rowsub">Retard ≥ {retardJ} j</span>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Employé</th><th>Type</th><th>Période</th><th>Jours</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucune demande de congé.</EmptyRow> : null}
            {list.map((c: any) => {
              const late = (c.statut === "attente_dg" || c.statut === "attente_controle_interne") && ageJ(c.dateCreation) >= retardJ;
              return (
              <tr key={c.id} style={late ? { background: "var(--red-bg)" } : undefined}>
                <td className="ref">{c.ref}{late ? <div className="lateflag">Retard {ageJ(c.dateCreation)} j</div> : null}</td>
                <td className="rowtitle">{c.employeNom}</td>
                <td>{c.type}</td>
                <td className="rowsub">{c.dateDebut} → {c.dateFin}</td>
                <td>{c.jours} j</td>
                <td>{congeStatutBadge(c)}</td>
                <td>
                  {(c.statut === "attente_dg" || c.statut === "attente_controle_interne") && decideurDG() ? (
                    <>
                      <button className="btn gold sm validate-action" onClick={() => void congeValider(c.id, true)}>Valider (DG)</button>{" "}
                      <button className="btn danger sm" onClick={() => void congeValider(c.id, false)}>Rejeter</button>
                    </>
                  ) : null}
                  {(c.statut === "attente_dg" || c.statut === "attente_controle_interne") && !decideurDG() ? (
                    <BoutonTransmettreDG ref_={c.ref} objet={`Congé ${c.employeNom}`}
                      details={`${c.type} · ${c.dateDebut} → ${c.dateFin} · ${c.jours} j${c.motif ? ` · ${c.motif}` : ""}`}
                      vue="Congés à valider" />
                  ) : null}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function ViewControle_congesAValider() {
  const data = useData();
  const list = (data.conges || []).filter((c: any) => c.statut === "attente_controle_interne");
  return (
    <Panel title="Congés à viser (Contrôle Interne)" count={`${list.length} en attente`}>
      <div className="rowsub" style={{ marginBottom: 10 }}>
        Visa CI avant transmission au DG/DGA. Un refus clôture la demande.
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Employé</th><th>Type</th><th>Période</th><th>Jours</th><th>Motif</th><th>Saisi par</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={8}>Aucun congé en attente du Contrôle Interne.</EmptyRow> : null}
            {list.map((c: any) => (
              <tr key={c.id}>
                <td className="ref">{c.ref}<DelaiCI depuis={c.dateCreation} delai="5j" /></td>
                <td className="rowtitle">{c.employeNom}</td>
                <td>{c.type}</td>
                <td className="rowsub">{c.dateDebut} → {c.dateFin}</td>
                <td>{c.jours} j</td>
                <td className="rowsub">{c.motif || "—"}</td>
                <td className="rowsub">{c.creePar || "—"}</td>
                <td>
                  <button className="btn gold sm" onClick={() => void congeValiderControle(c.id, true)}>Viser</button>{" "}
                  <button className="btn danger sm" onClick={() => void congeValiderControle(c.id, false)}>Rejeter</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export async function congeValiderControle(id: string, valide: boolean) {
  const c = congeOf(id);
  if (!c || c.statut !== "attente_controle_interne") { toast("Aucune demande CI en attente."); return; }
  if (controleNePeutPasDecider(c.ref, c.creePar)) return;
  const motif = valide ? "" : (prompt("Motif du rejet") || "").trim();
  if (!valide && !motif) { toast("Un rejet exige un motif."); return; }
  const prev = { statut: c.statut, controleValidePar: c.controleValidePar, controleValideLe: c.controleValideLe, motifRejet: c.motifRejet };
  const next = valide
    ? { statut: "attente_dg", controleValidePar: currentPerson(), controleValideLe: DATA.today, motifRejet: null as string | null }
    : { statut: "rejete", controleValidePar: currentPerson(), controleValideLe: DATA.today, motifRejet: motif };
  const ok = await dbUpdate("conges", c.ref, {
    statut: next.statut,
    controle_valide_par: next.controleValidePar || null,
    controle_valide_le: next.controleValideLe || null,
    motif_rejet: next.motifRejet || null,
  });
  if (!ok) {
    toast(`Échec — la décision sur ${c.ref} n'a pas été enregistrée.`);
    return;
  }
  Object.assign(c, next);
  commit();
  if (valide) {
    logValidation({ dossier: c.ref, action: "Congé visé CI — transmis au DG" });
    toast(`${c.ref} visé — transmis au DG/DGA.`);
    await envoyerAuxRoles(["dg", "dga"],
      `[Congé à valider] ${c.ref} — ${c.employeNom}\n${c.type} · ${c.dateDebut} → ${c.dateFin} · ${c.jours} j\nVisé par le Contrôle Interne (${currentPerson()}).`);
  } else {
    logValidation({ dossier: c.ref, action: "Congé rejeté par le Contrôle Interne", motif });
    toast(`${c.ref} rejeté.`);
    await envoyerAuxRoles(["rh"],
      `[Congé rejeté CI] ${c.ref} — ${c.employeNom}\nMotif : ${motif}`);
  }
  void prev;
}

export function ViewDG_congesAValider() {
  const data = useData();
  const list = (data.conges || []).filter((c: any) => c.statut === "attente_dg" || c.statut === "attente_controle_interne");
  const traites = (data.conges || []).filter((c: any) => ["valide", "rejete"].includes(c.statut)).slice().reverse();
  return (
    <>
      <Panel title="Congés à valider" count={`${list.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Toutes les demandes ouvertes : vous pouvez valider dès le dépôt (ou après le visa Contrôle). La validation déduit les jours du solde.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Employé</th><th>Type</th><th>Période</th><th>Jours</th><th>Étape</th><th>Motif</th><th>Saisi par</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={9}>Aucune demande en attente.</EmptyRow> : null}
              {list.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowtitle">{c.employeNom}</td>
                  <td>{c.type}</td>
                  <td className="rowsub">{c.dateDebut} → {c.dateFin}</td>
                  <td>{c.jours} j</td>
                  <td className="rowsub">{c.statut === "attente_controle_interne" ? "Soumis — Contrôle / DG" : "Visa CI reçu — décision DG"}</td>
                  <td className="rowsub">{c.motif || "—"}</td>
                  <td className="rowsub">{c.creePar || "—"}</td>
                  <td>
                    <button className="btn gold sm validate-action" onClick={() => void congeValider(c.id, true)}>Valider</button>{" "}
                    <button className="btn danger sm" onClick={() => void congeValider(c.id, false)}>Rejeter</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique" count={traites.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Employé</th><th>Période</th><th>Jours</th><th>Statut</th><th>Décidé par</th></tr></thead>
            <tbody>
              {traites.length === 0 ? <EmptyRow cols={6}>Aucun historique.</EmptyRow> : null}
              {traites.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowtitle">{c.employeNom}</td>
                  <td className="rowsub">{c.dateDebut} → {c.dateFin}</td>
                  <td>{c.jours} j</td>
                  <td>{congeStatutBadge(c)}</td>
                  <td className="rowsub">{c.valideParDG || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}
export async function congeValider(id: string, valide: boolean) {
  const c = congeOf(id);
  if (!c) return;
  if (workflowServerActive()) {
    const res = await recordWorkflowApproval({
      table: "conges", recordId: c.id, recordRef: c.ref, stage: "leave",
      decision: valide ? "approved" : "rejected",
      comment: valide ? "Congé validé" : "Congé rejeté",
    });
    if (!res.ok) { toast(res.message); return; }
    c.statut = valide ? "valide" : "rejete";
    c.valideParDG = currentPerson();
    c.dateValidation = DATA.today;
    if (valide) {
      const emp = findEmploye(c.employeRef);
      if (emp) emp.soldeConges = Math.max(0, (emp.soldeConges || getAppConfig().congesAnnuelsJours) - c.jours);
    }
    toast(`${c.ref} — ${valide ? "validé" : "rejeté"}.`);
    commit();
    return;
  }
  const nextStatut = valide ? "valide" : "rejete";
  const ok = await dbUpdate("conges", c.ref, {
    statut: nextStatut,
    valide_par_dg: currentPerson(),
    date_validation: DATA.today,
  });
  if (!ok) {
    toast(`Échec — la décision sur ${c.ref} n'a pas été enregistrée, réessaie.`);
    return;
  }
  c.statut = nextStatut;
  c.valideParDG = currentPerson();
  c.dateValidation = DATA.today;
  if (valide) {
    const emp = findEmploye(c.employeRef);
    if (emp) {
      const prevSolde = emp.soldeConges;
      const nextSolde = Math.max(0, (emp.soldeConges || getAppConfig().congesAnnuelsJours) - c.jours);
      const okSolde = await dbUpdate("employes", emp.ref, { solde_conges: nextSolde });
      if (okSolde) emp.soldeConges = nextSolde;
      else {
        emp.soldeConges = prevSolde;
        toast(`Congé enregistré, mais le solde de ${emp.ref} n'a pas pu être mis à jour.`);
      }
    }
  }
  toast(`${c.ref} — ${valide ? "validé" : "rejeté"}.`);
  commit();
}

const emptyCongeDraft = () => ({ employeRef: "", type: "Congé annuel", dateDebut: "", dateFin: "", motif: "", errors: {} as Record<string, boolean> });
const congeDraft = createStore(emptyCongeDraft);

export function ViewRH_nouveauConge() {
  const data = useData();
  const d = congeDraft.use();
  const err = d.errors || {};
  const valides = employesValides();
  return (
    <Panel title="Nouvelle demande de congé">
      <Field label="Employé" required={!!err.employeRef} error={!!err.employeRef} style={{ marginBottom: 12 }}>
        <select className="field-input" value={d.employeRef} onChange={(e) => congeDraft.set({
          employeRef: e.target.value, errors: { ...d.errors, employeRef: false },
        })}>
          <option value="">Sélectionner...</option>
          {valides.map((e: any) => <option key={e.ref} value={e.ref}>{e.nom} — solde : {e.soldeConges || getAppConfig().congesAnnuelsJours}j</option>)}
        </select>
      </Field>
      <Grid cols={3} style={{ marginBottom: 12 }}>
        <Field label="Type">
          <select className="field-input" value={d.type} onChange={(e) => congeDraft.set({ type: e.target.value })}>
            {TYPES_CONGE.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Du" required={!!err.dateDebut} error={!!err.dateDebut}>
          <input type="date" className="field-input" value={d.dateDebut || ""} onChange={(e) => congeDraft.set({
            dateDebut: e.target.value, errors: { ...d.errors, dateDebut: false },
          })} />
        </Field>
        <Field label="Au" required={!!err.dateFin} error={!!err.dateFin}>
          <input type="date" className="field-input" value={d.dateFin || ""} onChange={(e) => congeDraft.set({
            dateFin: e.target.value, errors: { ...d.errors, dateFin: false },
          })} />
        </Field>
      </Grid>
      <Field label="Motif (optionnel)" style={{ marginBottom: 14 }}>
        <input type="text" className="field-input" value={d.motif} onChange={(e) => congeDraft.set({ motif: e.target.value })} />
      </Field>
      <AsyncButton className="btn gold" onClick={congeSubmit}>Soumettre la demande</AsyncButton>
    </Panel>
  );
}
export async function congeSubmit() {
  const d = congeDraft.get();
  const employeRef = d.employeRef;
  const type = d.type;
  const dateDebut = d.dateDebut;
  const dateFin = d.dateFin;
  const motif = (d.motif || "").trim();
  const errors = {
    employeRef: !employeRef,
    dateDebut: !dateDebut,
    dateFin: !dateFin,
  };
  if (Object.values(errors).some(Boolean)) {
    congeDraft.set({ errors });
    toast("Sélectionnez un employé et indiquez les dates de début et de fin.");
    return;
  }
  if (dateFin < dateDebut) { toast("La date de fin doit être égale ou postérieure à la date de début."); return; }
  const emp = findEmploye(employeRef);
  if (!emp) { toast("Employé introuvable."); return; }
  const jours = Math.max(1, Math.round((new Date(dateFin).getTime() - new Date(dateDebut).getTime()) / 86400000) + 1);
  const ref = await nextRefFrais("conges", "CONGE-2026-", DATA.conges);
  const newC: any = {
    id: uid("cg"), ref, employeRef, employeNom: emp.nom, type, dateDebut, dateFin, jours, motif: motif || null, statut: "attente_controle_interne",
    valideParDG: null, dateValidation: null, controleValidePar: null, controleValideLe: null, motifRejet: null,
    creePar: currentPerson(), dateCreation: DATA.today, filiale: FILIALE,
  };
  const inserted = await dbInsert("conges", {
    ref, employe_ref: employeRef, employe_nom: emp.nom, type, date_debut: dateDebut, date_fin: dateFin,
    jours, motif: newC.motif, statut: newC.statut, cree_par: newC.creePar, date_creation: newC.dateCreation,
    filiale: FILIALE,
  });
  if (!inserted) return;
  newC.id = inserted.id;
  DATA.conges = [...(DATA.conges || []), newC];
  congeDraft.reset();
  toast(`${ref} soumise — en attente du Contrôle Interne.`);
  prevenirDG(`Congé ${ref} — ${emp.nom} (${type}, ${dateDebut} → ${dateFin}) soumis — à traiter.`);
  commit();
  go("rh_conges");
  void envoyerAuxRoles(["controle"],
    `[Congé à viser] ${ref} — ${emp.nom}\n${type} · ${dateDebut} → ${dateFin} · ${jours} j\nSaisi par ${currentPerson()} (RH).`);
}

/* ======================================================================== */
/* Pointage                                                                  */
/* ======================================================================== */
const emptyPtDraft = () => ({ employeRef: "", type: "retard", minutes: "", commentaire: "" });
const ptDraft = createStore(emptyPtDraft);

export function ViewRH_pointage() {
  const data = useData();
  const d = ptDraft.use();
  const [q, setQ] = useState("");
  const [todayOnly, setTodayOnly] = useState(false);
  const employes = employesValides();
  const lastRef = (data.pointages || []).slice().reverse().find((p: any) => p.employeRef)?.employeRef;
  let list = (data.pointages || []).slice().reverse().slice(0, 100);
  if (todayOnly) list = list.filter((p: any) => String(p.date || "").startsWith(String(data.today)));
  if (q.trim()) {
    const needle = q.trim().toLowerCase();
    list = list.filter((p: any) => `${p.employeNom} ${p.type} ${p.commentaire || ""}`.toLowerCase().includes(needle));
  }
  return (
    <Panel title="Pointage" count={`${list.length} signalement${plural(list.length)}`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Signalement uniquement — aucune déduction automatique. La décision de déduire revient au rapport de performance mensuel, poste par poste.</div>
      <div style={{ marginBottom: 14, padding: 14, border: "1px solid var(--gray-100)", borderRadius: 8 }}>
        <div className="r-grid" style={{ gap: 10 }}>
          <select className="field-input" value={d.employeRef} onChange={(e) => ptDraft.set({ employeRef: e.target.value })}>
            <option value="">Employé...</option>
            {employes.map((e: any) => (
              <option key={e.ref} value={e.ref}>{e.nom}{e.poste ? ` — ${e.poste}` : ""}</option>
            ))}
          </select>
          <select className="field-input" value={d.type} onChange={(e) => ptDraft.set({ type: e.target.value })}>
            <option value="retard">Retard</option>
            <option value="absence">Absence</option>
          </select>
          <input type="text" className="field-input" placeholder="Minutes de retard" value={d.minutes} onChange={(e) => ptDraft.set({ minutes: e.target.value })} />
          <input type="text" className="field-input" placeholder="Commentaire (optionnel)" value={d.commentaire} onChange={(e) => ptDraft.set({ commentaire: e.target.value })} />
        </div>
        <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
          <button className="btn gold sm" type="button" onClick={pointageSubmit}>Signaler</button>
          {lastRef ? (
            <button className="btn ghost sm" type="button" onClick={() => ptDraft.set({ employeRef: lastRef })}>
              Reprendre dernier employé
            </button>
          ) : null}
          <button className="btn ghost sm" type="button" onClick={() => go("rh_performance")}>Rapport performance</button>
        </div>
      </div>
      <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
        <input className="field-input" style={{ flex: 1, minWidth: 160 }} placeholder="Filtrer employé / type…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className={`btn sm ${todayOnly ? "gold" : "ghost"}`} onClick={() => setTodayOnly((v) => !v)}>Aujourd'hui</button>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Date</th><th>Employé</th><th>Type</th><th>Détail</th><th>Commentaire</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>Aucun signalement.</EmptyRow> : null}
            {list.map((p: any) => (
              <tr key={p.id}>
                <td className="rowsub">{p.date}</td>
                <td className="rowtitle">{p.employeNom}</td>
                <td><span className={`tag ${p.type === "absence" ? "tag-red" : "tag-neutral"}`}>{p.type === "absence" ? "Absence" : "Retard"}</span></td>
                <td>{p.type === "retard" ? `${p.minutesRetard || 0} min` : "—"}</td>
                <td className="rowsub">{p.commentaire || "—"}</td>
                <td>
                  <button type="button" className="btn ghost sm" onClick={() => ptDraft.set({ employeRef: p.employeRef || "", type: p.type || "retard", minutes: "", commentaire: "" })}>
                    Même employé
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}
export function pointageSubmit() {
  const d = ptDraft.get();
  const employeRef = d.employeRef;
  const type = d.type;
  const minutesRetard = parseMontant(d.minutes);
  const commentaire = (d.commentaire || "").trim();
  if (!employeRef) { toast("Sélectionne un employé."); return; }
  if (type === "retard" && minutesRetard < (getAppConfig().minutesRetardSeuil || 0)) {
    toast(`Un retard est compté à partir de ${getAppConfig().minutesRetardSeuil} minutes.`);
    return;
  }
  const emp = findEmploye(employeRef);
  if (!emp) { toast("Employé introuvable."); return; }
  if (employeExcluRh(emp) || !employeDossierPret(emp)) {
    toast("Sélectionne un employé au dossier prêt (hors validation RH en cours).");
    return;
  }
  const newP: any = { id: uid("pt"), employeRef, employeNom: emp.nom, date: DATA.today, type, minutesRetard, commentaire: commentaire || null, creePar: currentPerson(), filiale: FILIALE };
  DATA.pointages = DATA.pointages || [];
  DATA.pointages.push(newP);
  ptDraft.reset();
  toast(`Signalement enregistré pour ${emp.nom}.`);
  commit();
  dbInsert("pointages", { employe_ref: employeRef, employe_nom: emp.nom, date: DATA.today, type, minutes_retard: minutesRetard, commentaire: newP.commentaire, cree_par: newP.creePar })
    .then((inserted) => {
      if (inserted) { newP.id = inserted.id; commit(); }
      else {
        DATA.pointages = (DATA.pointages || []).filter((x: any) => x !== newP);
        toast(`Échec de l'enregistrement du signalement pour ${emp.nom} — réessaie de le soumettre.`);
        commit();
      }
    });
}

/* ======================================================================== */
/* Rapports de performance                                                   */
/* ======================================================================== */
const emptyPerfDraft = () => ({ employeRef: "", mois: new Date().toISOString().slice(0, 7), joursRetard: "", joursAbsence: "", commentaire: "" });
const perfDraft = createStore(emptyPerfDraft);

export function ViewRH_performance() {
  const data = useData();
  const d = perfDraft.use();
  const list = (data.performances || []).slice().reverse();
  const valides = employesValides();
  const taux = tauxDeductionRH();
  return (
    <Panel title="Rapports de performance" count={`${list.length} rapport${plural(list.length)}`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Taux de déduction actuel : <b>{taux}% du salaire de base par jour de retard</b> (modifiable dans Paramètres RH).</div>
      <div style={{ marginBottom: 14, padding: 14, border: "1px solid var(--gray-100)", borderRadius: 8 }}>
        <div className="r-grid" style={{ gap: 10 }}>
          <select className="field-input" value={d.employeRef} onChange={(e) => perfDraft.set({ employeRef: e.target.value })}>
            <option value="">Employé...</option>
            {valides.map((e: any) => <option key={e.ref} value={e.ref}>{e.nom}</option>)}
          </select>
          <input type="text" className="field-input" placeholder="Mois (ex: 2026-09)" value={d.mois} onChange={(e) => perfDraft.set({ mois: e.target.value })} />
          <input type="text" className="field-input" placeholder="Jours de retard" value={d.joursRetard} onChange={(e) => perfDraft.set({ joursRetard: e.target.value })} />
          <input type="text" className="field-input" placeholder="Jours d'absence" value={d.joursAbsence} onChange={(e) => perfDraft.set({ joursAbsence: e.target.value })} />
        </div>
        <input type="text" className="field-input" placeholder="Commentaire (optionnel)" style={{ marginTop: 8 }} value={d.commentaire} onChange={(e) => perfDraft.set({ commentaire: e.target.value })} />
        <div style={{ marginTop: 8 }}>
          <AsyncButton className="btn gold sm" onClick={performanceSubmit}>Générer le rapport</AsyncButton>
        </div>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Employé</th><th>Mois</th><th>Retard</th><th>Absence</th><th>Déduction</th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>Aucun rapport de performance.</EmptyRow> : null}
            {list.map((p: any) => (
              <tr key={p.id}>
                <td className="ref">{p.ref}</td>
                <td className="rowtitle">{p.employeNom}</td>
                <td>{p.mois}</td>
                <td>{p.joursRetard} j</td>
                <td>{p.joursAbsence} j</td>
                <td className="amount" style={{ color: "var(--red-dark)" }}>{fmtGNF(p.montantDeduction)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}
export async function performanceSubmit() {
  const d = perfDraft.get();
  const employeRef = d.employeRef;
  const mois = (d.mois || "").trim();
  const joursRetard = parseMontant(d.joursRetard);
  const joursAbsence = parseMontant(d.joursAbsence);
  const commentaire = (d.commentaire || "").trim();
  if (!employeRef || !mois) { toast("Sélectionne un employé et un mois."); return; }
  const emp = findEmploye(employeRef);
  if (!emp) { toast("Employé introuvable."); return; }
  const taux = tauxDeductionRH();
  const montantDeduction = Math.round(emp.salaireBase * (taux / 100) * joursRetard);
  const ref = await nextRefFrais("performances", "PERF-2026-", DATA.performances);
  const newP: any = { id: uid("perf"), ref, employeRef, employeNom: emp.nom, mois, joursRetard, joursAbsence, deductionPct: taux, montantDeduction, commentaire: commentaire || null, creePar: currentPerson(), dateCreation: DATA.today, filiale: FILIALE };
  DATA.performances = DATA.performances || [];
  DATA.performances.push(newP);
  perfDraft.reset();
  toast(`${ref} généré — déduction calculée : ${fmtGNF(montantDeduction)}.`);
  commit();
  dbInsert("performances", { ref, employe_ref: employeRef, employe_nom: emp.nom, mois, jours_retard: joursRetard, jours_absence: joursAbsence, deduction_pct: taux, montant_deduction: montantDeduction, commentaire: newP.commentaire, cree_par: newP.creePar, date_creation: newP.dateCreation })
    .then((inserted) => {
      if (inserted) { newP.id = inserted.id; commit(); }
      else {
        DATA.performances = (DATA.performances || []).filter((x: any) => x !== newP);
        toast(`Échec de l'enregistrement de ${ref} — réessaie de générer le rapport.`);
        commit();
      }
    });
}

/* ======================================================================== */
/* Paramètres RH                                                             */
/* ======================================================================== */
const paramDraft = createStore(() => ({ taux: "" as string | number }));

export function ViewRH_parametres() {
  useData();
  const d = paramDraft.use();
  const taux = d.taux !== "" ? d.taux : tauxDeductionRH();
  const [docsOblig, setDocsOblig] = useState(
    ((DATA.parametresRH?.documentsObligatoires as string[]) || ["CNI", "Contrat signé", "RIB"]).join(", "),
  );
  const save = async () => {
    const docs = docsOblig.split(",").map((s) => s.trim()).filter(Boolean);
    DATA.parametresRH = DATA.parametresRH || {};
    DATA.parametresRH.documentsObligatoires = docs;
    parametresRHSubmit();
    await dbUpsert("parametres_rh", [{ cle: "documents_obligatoires", valeur: JSON.stringify(docs) }], "cle");
  };
  return (
    <Panel title="Paramètres paie & documents" sub="Les seuils congés / retard / alertes se règlent dans Paramètres (pack Directeur RH).">
      <Field label="Taux de déduction par jour de retard (% du salaire de base)" style={{ marginBottom: 12, maxWidth: 400 }}>
        <input type="text" className="field-input" value={taux} onChange={(e) => paramDraft.set({ taux: e.target.value })} />
      </Field>
      <Field label="Documents obligatoires (séparés par des virgules)" style={{ marginBottom: 12, maxWidth: 560 }} hint="Utilisés pour détecter les pièces manquantes.">
        <input type="text" className="field-input" value={docsOblig} onChange={(e) => setDocsOblig(e.target.value)} />
      </Field>
      <button className="btn gold" onClick={save}>Enregistrer</button>
    </Panel>
  );
}
export function parametresRHSubmit() {
  const raw = paramDraft.get().taux;
  const taux = parseFloat(String(raw === "" ? tauxDeductionRH() : raw).replace(",", ".")) || 0.2;
  DATA.parametresRH = DATA.parametresRH || {};
  DATA.parametresRH.tauxDeductionRetardPct = taux;
  paramDraft.set({ taux });
  toast(`Taux mis à jour : ${taux}% par jour de retard.`);
  commit();
  dbUpsertParametresRH(taux);
}
export async function dbUpsertParametresRH(taux: number) {
  const ok = await dbUpsert("parametres_rh", [{ cle: "taux_deduction_retard_pct", valeur: String(taux) }], "cle");
  if (!ok) toast("⚠ Échec de l'enregistrement des paramètres RH en base — réessaie.");
}

/* ======================================================================== */
/* Paie                                                                      */
/* ======================================================================== */
const emptyPaieState = () => ({
  employeRef: "", mois: "", primes: "", heuresSup: "", avance: "", moisMasse: "",
  filtres: { mois: "" },
  apercu: null as any,
});
const paieState = createStore(emptyPaieState);

export function ViewRH_paie() {
  const data = useData();
  const st = paieState.use();
  const valides = employesValides();
  const f = st.filtres || { mois: "" };
  const bulletinsTous = data.bulletinsPaie || [];
  const bulletins = bulletinsTous.filter((b: any) => !f.mois || b.mois === f.mois).slice().reverse();
  const totaux = bulletins.reduce((s: any, b: any) => ({
    net: s.net + b.salaireNet, cnssEmploye: s.cnssEmploye + b.cnssEmploye, cnssEmployeur: s.cnssEmployeur + b.cnssEmployeur,
    its: s.its + b.its, prestationsFamiliales: s.prestationsFamiliales + b.prestationsFamiliales,
    versementForfaitaire: s.versementForfaitaire + b.versementForfaitaire, onfpp: s.onfpp + b.onfpp,
  }), { net: 0, cnssEmploye: 0, cnssEmployeur: 0, its: 0, prestationsFamiliales: 0, versementForfaitaire: 0, onfpp: 0 });
  const moisConnus = [...new Set(bulletinsTous.map((b: any) => b.mois))].sort().reverse();
  const a = st.apercu;
  return (
    <Panel title="Paie" count={`${bulletins.length} / ${bulletinsTous.length} bulletin${plural(bulletinsTous.length)}`}>
      <div style={{ marginBottom: 14, padding: 14, border: "1px solid var(--gray-100)", borderRadius: 8 }}>
        <div className="rowsub" style={{ fontWeight: 700, marginBottom: 8 }}>Bulletin individuel</div>
        <div className="r-grid" style={{ gap: 10 }}>
          <select className="field-input" value={st.employeRef} onChange={(e) => paieState.set({ employeRef: e.target.value })}>
            <option value="">Employé...</option>
            {valides.map((e: any) => (
              <option key={e.ref} value={e.ref}>
                {e.nom} — {e.poste || "Poste non renseigné"} — {fmtGNF(e.salaireBase)}
              </option>
            ))}
          </select>
          <input type="text" className="field-input" placeholder="Mois (ex: 2026-09)" value={st.mois} onChange={(e) => paieState.set({ mois: e.target.value })} />
        </div>
        <div className="r-grid" style={{ gap: 10, marginTop: 8 }}>
          <input type="text" className="field-input" placeholder="Primes (GNF, optionnel)" value={st.primes} onChange={(e) => paieState.set({ primes: e.target.value })} />
          <input type="text" className="field-input" placeholder="Heures sup. — montant (optionnel)" value={st.heuresSup} onChange={(e) => paieState.set({ heuresSup: e.target.value })} />
          <input type="text" className="field-input" placeholder="Avance sur salaire (optionnel)" value={st.avance} onChange={(e) => paieState.set({ avance: e.target.value })} />
        </div>
        <button className="btn gold sm" style={{ marginTop: 8 }} onClick={paieGenererApercu}>Calculer le bulletin</button>
      </div>
      {a ? (
        <div style={{ border: "1px solid var(--gray-200)", borderRadius: 8, padding: 16, background: "var(--gray-50)", marginBottom: 14 }}>
          <h4 style={{ margin: "0 0 10px" }}>Aperçu — {a.employeNom}{findEmploye(a.employeRef)?.poste ? ` — ${findEmploye(a.employeRef)?.poste}` : ""} — {a.mois}</h4>
          <StatRow label="Salaire de base" value={fmtGNF(a.salaireBase)} />
          {a.primes > 0 ? <StatRow label="Primes" value={`+${fmtGNF(a.primes)}`} tone="pos" /> : null}
          {a.heuresSupMontant > 0 ? <StatRow label="Heures supplémentaires" value={`+${fmtGNF(a.heuresSupMontant)}`} tone="pos" /> : null}
          <StatRow label="Déduction performance (retards)" value={`-${fmtGNF(a.deductionPerformance)}`} tone="neg" />
          <StatRow label={`CNSS employé (5% base plafonnée ${fmtGNF(a.baseCnss)})`} value={`-${fmtGNF(a.cnssEmploye)}`} tone="neg" />
          <StatRow label="ITS (barème progressif)" value={`-${fmtGNF(a.its)}`} tone="neg" />
          {a.avanceSurSalaire > 0 ? <StatRow label="Avance sur salaire déjà versée" value={`-${fmtGNF(a.avanceSurSalaire)}`} tone="neg" /> : null}
          <div className="stat-row" style={{ fontWeight: 700, borderTop: "1px solid var(--gray-200)", paddingTop: 8, marginTop: 4 }}>
            <span>Salaire net à payer</span><span className="v">{fmtGNF(a.salaireNet)}</span>
          </div>
          <div className="rowsub" style={{ marginTop: 10 }}>Charges employeur (à part) : CNSS {fmtGNF(a.cnssEmployeur)} · Prestations familiales {fmtGNF(a.prestationsFamiliales)} · Versement forfaitaire {fmtGNF(a.versementForfaitaire)} · ONFPP {fmtGNF(a.onfpp)}</div>
          <div style={{ marginTop: 12 }}>
            <AsyncButton className="btn gold" onClick={paieEnregistrerBulletin}>Enregistrer le bulletin</AsyncButton>
          </div>
        </div>
      ) : null}
      <div style={{ marginBottom: 14, padding: 14, border: "1px solid var(--gray-100)", borderRadius: 8 }}>
        <div className="rowsub" style={{ fontWeight: 700, marginBottom: 8 }}>Génération en masse</div>
        <div className="rowsub" style={{ marginBottom: 8 }}>Calcule et enregistre le bulletin de tous les employés au dossier prêt pour le mois choisi. Les employés ayant déjà un bulletin pour ce mois sont ignorés.</div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input type="text" className="field-input" style={{ maxWidth: 200 }} placeholder="Mois (ex: 2026-09)" value={st.moisMasse} onChange={(e) => paieState.set({ moisMasse: e.target.value })} />
          <AsyncButton className="btn gold sm" onClick={paieGenererEnMasse}>Générer pour tous les employés</AsyncButton>
        </div>
      </div>
      <div className="toolbar-row">
        <select className="field-input" style={{ maxWidth: 200 }} value={f.mois} onChange={(e) => paieSetFiltre("mois", e.target.value)}>
          <option value="">Tous les mois</option>
          {moisConnus.map((m: any) => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>
      {bulletins.length > 0 ? (
        <div style={{ background: "var(--gold-light)", borderRadius: 8, padding: "12px 16px", marginBottom: 14 }}>
          <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>Masse salariale (sélection filtrée)</div>
          <StatRow label="Total net à payer" value={fmtGNF(totaux.net)} />
          <div className="rowsub" style={{ marginTop: 6 }}>Charges dues (déclarations) : CNSS employé {fmtGNF(totaux.cnssEmploye)} · CNSS employeur {fmtGNF(totaux.cnssEmployeur)} · ITS {fmtGNF(totaux.its)} · Prestations familiales {fmtGNF(totaux.prestationsFamiliales)} · Versement forfaitaire {fmtGNF(totaux.versementForfaitaire)} · ONFPP {fmtGNF(totaux.onfpp)}</div>
        </div>
      ) : null}
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Date</th><th>Employé</th><th>Mois</th><th>Salaire net</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {bulletins.length === 0 ? <EmptyRow cols={7}>Aucun bulletin pour ces filtres.</EmptyRow> : null}
            {bulletins.map((b: any) => (
              <tr key={b.id}>
                <td className="ref">{b.ref}</td>
                <td className="rowsub">{b.dateCreation || "—"}</td>
                <td className="rowtitle">
                  {b.employeNom}
                  {findEmploye(b.employeRef)?.poste ? <div className="rowsub">{findEmploye(b.employeRef)?.poste}</div> : null}
                </td>
                <td>{b.mois}</td>
                <td className="amount">{fmtGNF(b.salaireNet)}</td>
                <td>
                  <span className="tag" style={b.statut === "transmis" ? { background: "var(--green-bg)", color: "var(--green-dark)" } : { background: "var(--gray-100)", color: "var(--text-2)" }}>
                    {b.statut === "transmis" ? "Transmis à la Comptabilité" : "Brouillon"}
                  </span>
                </td>
                <td>
                  <button className="btn ghost sm" onClick={() => imprimerBulletinPaie(b.id)}>Imprimer</button>{" "}
                  {b.statut !== "transmis" ? <AsyncButton className="btn gold sm" onClick={() => paieTransmettre(b.id)}>Transmettre à la Comptabilité</AsyncButton> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}
export function paieSetFiltre(key: string, val: string) {
  const st = paieState.get();
  paieState.set({ filtres: { ...st.filtres, [key]: val } });
}
export function paieDejaGenere(employeRef: string, mois: string) {
  return (DATA.bulletinsPaie || []).some((b: any) => b.employeRef === employeRef && b.mois === mois);
}
export function paieGenererApercu() {
  const st = paieState.get();
  const employeRef = st.employeRef;
  const mois = (st.mois || "").trim();
  if (!employeRef || !mois) { toast("Sélectionne un employé et un mois."); return; }
  if (paieDejaGenere(employeRef, mois)) { toast("Un bulletin existe déjà pour cet employé sur ce mois."); return; }
  const primes = parseMontant(st.primes);
  const heuresSupMontant = parseMontant(st.heuresSup);
  const avanceSurSalaire = parseMontant(st.avance);
  const emp = findEmploye(employeRef);
  if (!emp) { toast("Employé introuvable."); return; }
  const perf = (DATA.performances || []).find((p: any) => p.employeRef === employeRef && p.mois === mois);
  const deductionPerformance = perf ? perf.montantDeduction : 0;
  const calc = calculerPaie(emp.salaireBase, deductionPerformance, primes, heuresSupMontant, avanceSurSalaire);
  paieState.set({ apercu: { employeRef, employeNom: emp.nom, mois, salaireBase: emp.salaireBase, deductionPerformance, primes, heuresSupMontant, avanceSurSalaire, ...calc } });
}
export async function paieEnregistrerBulletin() {
  const a = paieState.get().apercu;
  if (!a) return;
  const ref = await nextRefFrais("bulletins_paie", "BUL-2026-", DATA.bulletinsPaie);
  const newB: any = {
    id: uid("bul"), ref, employeRef: a.employeRef, employeNom: a.employeNom, mois: a.mois, salaireBase: a.salaireBase, deductionPerformance: a.deductionPerformance,
    primes: a.primes || 0, heuresSupMontant: a.heuresSupMontant || 0, avanceSurSalaire: a.avanceSurSalaire || 0,
    baseCnss: a.baseCnss, cnssEmploye: a.cnssEmploye, cnssEmployeur: a.cnssEmployeur, its: a.its, prestationsFamiliales: a.prestationsFamiliales,
    versementForfaitaire: a.versementForfaitaire, onfpp: a.onfpp, salaireNet: a.salaireNet, statut: "brouillon", creePar: currentPerson(), dateCreation: DATA.today, filiale: FILIALE,
  };
  DATA.bulletinsPaie = DATA.bulletinsPaie || [];
  DATA.bulletinsPaie.push(newB);
  paieState.set({ apercu: null });
  toast(`${ref} enregistré.`);
  commit();
  dbInsert("bulletins_paie", {
    ref, employe_ref: newB.employeRef, employe_nom: newB.employeNom, mois: newB.mois, salaire_base: newB.salaireBase, deduction_performance: newB.deductionPerformance,
    primes: newB.primes, heures_sup_montant: newB.heuresSupMontant, avance_sur_salaire: newB.avanceSurSalaire,
    base_cnss: newB.baseCnss, cnss_employe: newB.cnssEmploye, cnss_employeur: newB.cnssEmployeur, its: newB.its, prestations_familiales: newB.prestationsFamiliales,
    versement_forfaitaire: newB.versementForfaitaire, onfpp: newB.onfpp, salaire_net: newB.salaireNet, statut: "brouillon", cree_par: newB.creePar, date_creation: newB.dateCreation,
  }).then((inserted) => {
    if (inserted) { newB.id = inserted.id; commit(); }
    else {
      DATA.bulletinsPaie = (DATA.bulletinsPaie || []).filter((x: any) => x !== newB);
      toast(`Échec de l'enregistrement du bulletin ${ref} — réessaie de l'enregistrer.`);
      commit();
    }
  });
}
export async function paieGenererEnMasse() {
  const mois = (paieState.get().moisMasse || "").trim();
  if (!mois) { toast("Indique le mois (ex : 2026-09)."); return; }
  const valides = employesValides();
  let nbCrees = 0, nbIgnores = 0;
  // On récupère le prochain numéro RÉELLEMENT disponible une seule fois avant la boucle, puis on
  // incrémente localement pour chaque bulletin généré dans cette même série — pas la peine de
  // reconsulter Supabase à chaque itération puisque c'est cette même série qui avance.
  let nextN: number | null = null;
  for (const emp of valides) {
    if (paieDejaGenere(emp.ref, mois)) { nbIgnores++; continue; }
    if (nextN === null) {
      const startRef = await nextRefFrais("bulletins_paie", "BUL-2026-", DATA.bulletinsPaie);
      nextN = parseInt(startRef.slice("BUL-2026-".length), 10);
    }
    const ref = `BUL-2026-${String(nextN).padStart(4, "0")}`;
    nextN++;
    const perf = (DATA.performances || []).find((p: any) => p.employeRef === emp.ref && p.mois === mois);
    const deductionPerformance = perf ? perf.montantDeduction : 0;
    const calc = calculerPaie(emp.salaireBase, deductionPerformance, 0, 0, 0);
    const newB: any = {
      id: uid("bul"), ref, employeRef: emp.ref, employeNom: emp.nom, mois, salaireBase: emp.salaireBase, deductionPerformance,
      primes: 0, heuresSupMontant: 0, avanceSurSalaire: 0,
      baseCnss: calc.baseCnss, cnssEmploye: calc.cnssEmploye, cnssEmployeur: calc.cnssEmployeur, its: calc.its, prestationsFamiliales: calc.prestationsFamiliales,
      versementForfaitaire: calc.versementForfaitaire, onfpp: calc.onfpp, salaireNet: calc.salaireNet, statut: "brouillon", creePar: currentPerson(), dateCreation: DATA.today, filiale: FILIALE,
    };
    DATA.bulletinsPaie = DATA.bulletinsPaie || [];
    DATA.bulletinsPaie.push(newB);
    nbCrees++;
    dbInsert("bulletins_paie", {
      ref, employe_ref: newB.employeRef, employe_nom: newB.employeNom, mois: newB.mois, salaire_base: newB.salaireBase, deduction_performance: newB.deductionPerformance,
      primes: 0, heures_sup_montant: 0, avance_sur_salaire: 0,
      base_cnss: newB.baseCnss, cnss_employe: newB.cnssEmploye, cnss_employeur: newB.cnssEmployeur, its: newB.its, prestations_familiales: newB.prestationsFamiliales,
      versement_forfaitaire: newB.versementForfaitaire, onfpp: newB.onfpp, salaire_net: newB.salaireNet, statut: "brouillon", cree_par: newB.creePar, date_creation: newB.dateCreation,
    }).then((inserted) => {
      if (inserted) { newB.id = inserted.id; commit(); }
      else {
        DATA.bulletinsPaie = (DATA.bulletinsPaie || []).filter((x: any) => x !== newB);
        toast(`Échec de l'enregistrement du bulletin ${ref} pour ${emp.nom} — réessaie la génération en masse.`);
        commit();
      }
    });
  }
  toast(`${nbCrees} bulletin${plural(nbCrees)} généré${plural(nbCrees)} pour ${mois}${nbIgnores > 0 ? ` — ${nbIgnores} déjà existant(s) ignoré(s)` : ""}.`);
  commit();
}
export function imprimerBulletinPaie(id: string) {
  const b = bulletinOf(id);
  if (!b) return;
  const emp = findEmploye(b.employeRef);
  const html = `
        <html><head><title>Bulletin de paie ${b.ref}</title>
        <style>
          body{font-family:Arial,Helvetica,sans-serif;padding:50px;color:#111;font-size:13px;}
          h1{text-align:center;font-size:19px;text-transform:uppercase;margin-bottom:4px;}
          .sub{text-align:center;color:#555;margin-bottom:26px;}
          table{width:100%;border-collapse:collapse;margin-top:14px;}
          td,th{padding:7px 6px;border-bottom:1px solid #ddd;text-align:left;}
          .total{font-weight:bold;font-size:14px;background:#f7f2e7;}
          .footer{margin-top:50px;display:flex;justify-content:space-between;font-size:12px;}
        </style></head>
        <body>
          <h1>Bulletin de Paie</h1>
          <div class="sub">${b.ref} — ${b.mois}</div>
          <p><b>Employé :</b> ${b.employeNom}${emp ? ` — ${emp.poste} — ${emp.filiale}` : ""}</p>
          <table>
            <tr><th>Élément</th><th style="text-align:right;">Montant (GNF)</th></tr>
            <tr><td>Salaire de base</td><td style="text-align:right;">${fmtGNF(b.salaireBase)}</td></tr>
            ${b.primes > 0 ? `<tr><td>Primes</td><td style="text-align:right;">${fmtGNF(b.primes)}</td></tr>` : ""}
            ${b.heuresSupMontant > 0 ? `<tr><td>Heures supplémentaires</td><td style="text-align:right;">${fmtGNF(b.heuresSupMontant)}</td></tr>` : ""}
            <tr><td>CNSS employé (5%)</td><td style="text-align:right;">-${fmtGNF(b.cnssEmploye)}</td></tr>
            <tr><td>ITS</td><td style="text-align:right;">-${fmtGNF(b.its)}</td></tr>
            ${b.deductionPerformance > 0 ? `<tr><td>Déduction performance (retards)</td><td style="text-align:right;">-${fmtGNF(b.deductionPerformance)}</td></tr>` : ""}
            ${b.avanceSurSalaire > 0 ? `<tr><td>Avance sur salaire</td><td style="text-align:right;">-${fmtGNF(b.avanceSurSalaire)}</td></tr>` : ""}
            <tr class="total"><td>Salaire net à payer</td><td style="text-align:right;">${fmtGNF(b.salaireNet)}</td></tr>
          </table>
          <p style="margin-top:20px;color:#555;">Charges employeur (à part) : CNSS employeur ${fmtGNF(b.cnssEmployeur)} · Prestations familiales ${fmtGNF(b.prestationsFamiliales)} · Versement forfaitaire ${fmtGNF(b.versementForfaitaire)} · ONFPP ${fmtGNF(b.onfpp)}</p>
          <div class="footer">
            <div>Fait à Conakry, le ${DATA.today}</div>
            <div>Signature autorisée : ____________________</div>
          </div>
        </body></html>`;
  printHtml(html, `Bulletin de paie ${b.ref}`);
}
export async function paieTransmettre(id: string) {
  const b = bulletinOf(id);
  if (!b) return;
  const prevStatutBulletin = b.statut;
  b.statut = "transmis";
  const ref = await nextRefFrais("autorisations_paiement", "AP-2026-", DATA.paiements);
  const newPaiement: any = {
    id: uid("p"), ref, dossierRef: b.ref, fournisseur: b.employeNom, filiale: findEmploye(b.employeRef)?.filiale || FILIALE, categorie: "salaire",
    montant: b.salaireNet, statut: "attente_controle_interne", jours: 0, ecart: false, motif: null,
  };
  DATA.paiements = DATA.paiements || [];
  DATA.paiements.push(newPaiement);
  toast(`${b.ref} transmis à la Comptabilité — autorisation de paiement ${ref} créée.`);
  commit();
  dbUpdate("bulletins_paie", b.ref, { statut: "transmis" }).then((ok) => {
    if (!ok) { b.statut = prevStatutBulletin; toast(`Échec — la transmission de ${b.ref} n'a pas été enregistrée, réessaie.`); commit(); }
  });
  dbInsert("autorisations_paiement", {
    ref, dossier_ref: b.ref, fournisseur: newPaiement.fournisseur, filiale: newPaiement.filiale, categorie: "salaire",
    montant: newPaiement.montant, statut: "attente_controle_interne", jours: 0, ecart: false,
  }).then((inserted) => {
    if (inserted) { newPaiement.id = inserted.id; commit(); }
    else {
      DATA.paiements = (DATA.paiements || []).filter((x: any) => x !== newPaiement);
      toast(`Échec de l'enregistrement de l'autorisation ${ref} — réessaie de transmettre le bulletin ${b.ref}.`);
      commit();
    }
  });
}
