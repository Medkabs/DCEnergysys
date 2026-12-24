import { useEffect, useState } from "react";
import { DATA, commit, loadAll, useData } from "@/store/data";
import { sb } from "@/lib/db";
import {
  adminCreateEmployeeAccount as sessionCreateEmployeeAccount,
  adminCreateEmployeeAndAccount as sessionCreateEmployeeAndAccount,
  adminLoadAccounts as sessionLoadAccounts,
  adminLinkExistingAccountToEmployee as sessionLinkExistingAccountToEmployee,
  adminResetPassword as sessionResetPassword,
  adminUpdateEmail as sessionUpdateEmail,
  adminUpdateProfile as sessionUpdateProfile,
  adminToggleActif as sessionToggleActif,
  useSession,
} from "@/store/session";
import { buildRole, DIRECTION_LABELS, menuGroupKey, ROLES_DISPONIBLES } from "@/store/roles";
import type { Department, PositionLevel } from "@/types/auth";
import { toast, openModal, closeModal, Modal, promptDialog, confirmDialog } from "@/lib/ui";
import { TableWrap, EmptyRow, AsyncButton, Kpi, KpiGrid, MoneyInput, Panel, CountBadge } from "@/components/kit";
import { ViewPilotage } from "./pilotage";
import { ViewAdminBoard } from "@/modules/roleDashboards";

const DEPARTMENTS: { value: Department; label: string }[] = [
  { value: "achats", label: "Achats" },
  { value: "comptabilite", label: "Comptabilité" },
  { value: "controle", label: "Contrôle interne" },
  { value: "commercial", label: "Commercial" },
  { value: "operations", label: "Opérations" },
  { value: "projets_marches", label: "Projets & marchés" },
  { value: "secretariat_general", label: "Secrétariat général" },
  { value: "rh", label: "Ressources humaines" },
];
const POSITIONS: { value: PositionLevel; label: string }[] = [
  { value: "administrator", label: "Administrateur" },
  { value: "executive", label: "Exécutif" },
  { value: "director", label: "Directeur" },
  { value: "employee", label: "Employé" },
  { value: "specialist", label: "Spécialiste" },
];
/** Hierarchy levels an Admin may assign when creating an employee + account. */
const EMPLOYEE_CREATE_LEVELS: { value: PositionLevel; label: string }[] = [
  { value: "director", label: "Directeur" },
  { value: "employee", label: "Employé" },
  { value: "specialist", label: "Spécialiste" },
];
const DIRECTOR_POSITION_BY_DEPARTMENT: Partial<Record<Department, { value: string; label: string }>> = {
  achats: { value: "directeur_achats", label: "Directeur Achats" },
  comptabilite: { value: "directeur_comptabilite", label: "Directeur Comptabilité" },
  controle: { value: "responsable_controle_interne", label: "Responsable Contrôle interne" },
  commercial: { value: "directeur_commercial", label: "Directeur Commercial" },
  operations: { value: "directeur_operations", label: "Directeur Opérations" },
  projets_marches: { value: "directeur_projets_marches", label: "Directeur Projets & marchés" },
  secretariat_general: { value: "secretaire_general", label: "Secrétaire général" },
  rh: { value: "responsable_rh", label: "Responsable RH" },
};
function positionCodesFor(level: PositionLevel, department: Department | null) {
  if (level === "employee") return [{ value: "employee", label: "Employé" }];
  if (level === "specialist") return [{ value: "specialist", label: "Spécialiste" }];
  if (level === "director" && department) {
    const code = DIRECTOR_POSITION_BY_DEPARTMENT[department];
    return code ? [code] : [];
  }
  return [];
}
const ROLE_DEPARTMENT: Record<string, Department> = {
  achats: "achats", comptable: "comptabilite", comptabilite: "comptabilite",
  controle: "controle", commercial: "commercial", operations: "operations",
  projets_marches: "projets_marches", secretariat_general: "secretariat_general",
  rh: "rh", transitaire: "operations",
};
function defaultsForRole(role: string) {
  if (role === "administrateur") return { department: null, positionLevel: "administrator" as PositionLevel };
  if (role === "dg" || role === "dga") return { department: null, positionLevel: "executive" as PositionLevel };
  return { department: ROLE_DEPARTMENT[role] || "achats", positionLevel: "employee" as PositionLevel };
}
function departmentLabel(value: string | null | undefined) {
  return DEPARTMENTS.find((item) => item.value === value)?.label || value || "Sans direction";
}
function positionLabel(value: string | null | undefined) {
  return POSITIONS.find((item) => item.value === value)?.label || value || "Non défini";
}

/* ---------------------------------------------------------------------- */
/* Administration des comptes (Administrateur DC Energy)                    */
/* ---------------------------------------------------------------------- */
export function ViewAdmin_dashboard() {
  return (
    <>
      <ViewPilotage />
      <ViewAdminBoard />
    </>
  );
}

export function ViewAdministration_comptes() {
  const data = useData();
  const { profile, role } = useSession();
  const canLinkEmployeeAccounts = ["administrateur", "rh"].includes(role?.roleBase || "");
  const [accountDetailsState, setAccountDetailsState] = useState<"loading" | "ready" | "error" | "not_applicable">(
    canLinkEmployeeAccounts ? "loading" : "not_applicable",
  );
  useEffect(() => {
    if (!canLinkEmployeeAccounts) {
      setAccountDetailsState("not_applicable");
      return;
    }
    let active = true;
    setAccountDetailsState("loading");
    void sessionLoadAccounts().then((error) => {
      if (!active) return;
      setAccountDetailsState(error ? "error" : "ready");
      if (error) toast(`Les détails des comptes n'ont pas pu être chargés — ${error}`);
    });
    return () => { active = false; };
  }, [canLinkEmployeeAccounts]);
  const comptes: any[] = data.profilesComptes || [];
  const canManageAccounts = [
    "administrateur",
    "dg",
    "dga",
    "rh",
  ].includes(role?.roleBase || "");
  if (!canManageAccounts) {
    return (
      <div className="panel">
        <div className="alert-box danger">
          Vous n'avez pas les autorisations nécessaires pour gérer les comptes.
        </div>
      </div>
    );
  }
  return (
    <>
    {role?.roleBase === "administrateur" ? <ViewDemandesMotDePasse compact /> : null}
    <div className="panel">
      <div className="panel-head">
        <h3>Comptes & accès</h3>
        <CountBadge>{comptes.length} compte{comptes.length > 1 ? "s" : ""}</CountBadge>
        <button className="btn gold sm" onClick={() => openCreateAccountModal(comptes)}>
          ➕ Créer un compte
        </button>

        {role?.roleBase === "administrateur" && (
          <button
            className="btn ghost sm"
            onClick={() => openAdminCreateEmployeeModal(comptes)}
          >
            ➕ Créer un employé + compte
          </button>
        )}
      </div>
      <div className="rowsub" style={{ marginBottom: 10 }}>
        {comptes.length === 0 ? "⚠ Aucun compte chargé — vérifiez que la table profiles existe et que le script de sécurité a été exécuté." : ""}
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Nom</th><th>Dossier employé</th><th>Rôle</th><th>Direction</th><th>Poste</th><th>Responsable</th><th>Périmètre</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {comptes.length === 0 ? <EmptyRow cols={9}>Aucun compte pour l'instant.</EmptyRow> : null}
            {comptes.map((c) => {
              const linkedEmployee = (data.employes || []).find((employee: any) => employee.id === c.employee_id);
              return (
                <tr key={c.id}>
                  <td className="rowtitle">{c.full_name || c.person || c.email || "—"}</td>
                  <td>{accountDetailsState === "not_applicable"
                    ? "—"
                    : accountDetailsState === "loading"
                      ? "Chargement…"
                      : accountDetailsState === "error"
                        ? "Non vérifié"
                        : linkedEmployee
                          ? `${linkedEmployee.nom} · ${linkedEmployee.ref || "sans référence"}`
                          : c.employee_id
                            ? "Dossier lié non chargé"
                            : "Non lié"}</td>
                  <td>{DIRECTION_LABELS[c.role] || c.role}</td>
                  <td>{departmentLabel(c.department)}</td>
                  <td>{positionLabel(c.position_level)}</td>
                  <td>{comptes.find((manager) => manager.id === c.manager_id)?.full_name || "—"}</td>
                  <td>{c.scope}</td>
                  <td>
                    {c.actif === false
                      ? <span className="tag" style={{ color: "var(--red-dark)" }}>Désactivé</span>
                      : <span className="tag" style={{ color: "var(--green-dark)" }}>Actif</span>}
                  </td>
                  <td style={{ display: "flex", gap: 6 }}>
                    {canLinkEmployeeAccounts && accountDetailsState === "ready" && !c.employee_id ? (
                      <button className="btn ghost sm" onClick={() => openLinkExistingAccountModal(c, comptes)}>Rattacher un dossier</button>
                    ) : null}
                    <button className="btn ghost sm" disabled={c.id === profile?.id} onClick={() => openAssignRoleModal(c, comptes)}>Rôle & hiérarchie</button>
                    {role?.roleBase === "administrateur" && c.id !== profile?.id ? (
                      <button className="btn ghost sm" onClick={() => openResetPasswordModal(c)}>Définir le mot de passe</button>
                    ) : null}
                    {role?.roleBase === "administrateur" ? (
                      <button className="btn ghost sm" onClick={() => openChangeEmailModal(c)}>Modifier l'adresse e-mail</button>
                    ) : null}
                    <AsyncButton className={`btn ${c.actif === false ? "gold" : "danger"} sm`} disabled={c.id === profile?.id} onClick={() => adminToggleActif(c.id, c.actif === false)}>
                      {c.actif === false ? "Réactiver" : "Désactiver"}
                    </AsyncButton>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </div>
    </>
  );
}

const STATUT_DEMANDE_MDP: Record<string, string> = {
  en_attente_rh: "En attente des RH",
  transmis_admin: "Transmise à l'administrateur",
  rejete: "Rejetée",
  traite: "Traitée",
};

/** RH verifies identity and forwards; only the Administrateur sets the password. */
export function ViewDemandesMotDePasse({ compact = false }: { compact?: boolean }) {
  const data = useData();
  const { role, profile } = useSession();
  const isAdmin = role?.roleBase === "administrateur";
  const isRH = role?.roleBase === "rh";
  const [demandes, setDemandes] = useState<any[] | null>(null);
  const charger = async () => {
    const { data: rows, error } = await sb.from("password_reset_requests").select("*").order("created_at", { ascending: false }).limit(100);
    if (error) toast(`⚠ Demandes de mot de passe indisponibles — ${error.message}`);
    setDemandes(rows || []);
  };
  useEffect(() => { void charger(); }, []);

  if (!isAdmin && !isRH) {
    return <div className="panel"><div className="alert-box danger">Réservé aux RH et à l'administrateur.</div></div>;
  }
  const lignes = (demandes || []).filter((d) => !compact || d.statut === "transmis_admin");
  if (compact && lignes.length === 0) return null;

  const mettreAJour = async (d: any, champs: Record<string, any>, msg: string) => {
    const { error } = await sb.from("password_reset_requests").update(champs).eq("id", d.id);
    if (error) { toast(`⚠ Échec — ${error.message}`); return; }
    toast(msg);
    await charger();
  };
  const transmettre = (d: any) => mettreAJour(d,
    { statut: "transmis_admin", rh_par: profile?.full_name || profile?.email, rh_le: new Date().toISOString() },
    `Demande de ${d.nom} transmise à l'administrateur.`);
  const rejeter = async (d: any) => {
    const motif = await promptDialog({ title: `Rejeter la demande de ${d.nom}`, label: "Motif", placeholder: "Identité non confirmée, demande non sollicitée…", required: true, confirmLabel: "Rejeter", danger: true });
    if (!motif || !motif.trim()) return;
    await mettreAJour(d,
      { statut: "rejete", rh_motif: motif.trim(), rh_par: profile?.full_name || profile?.email, rh_le: new Date().toISOString() },
      `Demande de ${d.nom} rejetée.`);
  };
  const definir = (d: any) => {
    const compte = (data.profilesComptes || []).find((c: any) => c.id === d.profile_id) || { id: d.profile_id, full_name: d.nom, email: d.email };
    openModal(<ResetPasswordModal compte={compte} onDone={() => mettreAJour(d,
      { statut: "traite", admin_par: profile?.full_name || profile?.email, admin_le: new Date().toISOString() },
      `Demande de ${d.nom} clôturée.`)} />);
  };

  return (
    <Panel title="Demandes de mot de passe" count={`${lignes.length}`}
      sub={isRH
        ? "Vérifiez l'identité de la personne (appel, présence, pièce) avant de transmettre. Seul l'administrateur définit le nouveau mot de passe."
        : "Demandes vérifiées par les RH. Définissez le mot de passe puis communiquez-le à la personne ; elle pourra le changer avec l'option « Mot de passe actuel »."}>
      <TableWrap>
        <table>
          <thead><tr><th>Date</th><th>Compte</th><th>Message</th><th>Statut</th><th>RH</th><th></th></tr></thead>
          <tbody>
            {demandes === null ? <EmptyRow cols={6}>Chargement…</EmptyRow> : null}
            {demandes !== null && lignes.length === 0 ? <EmptyRow cols={6}>Aucune demande.</EmptyRow> : null}
            {lignes.map((d) => (
              <tr key={d.id}>
                <td className="rowsub">{new Date(d.created_at).toLocaleString("fr-FR")}</td>
                <td><div className="rowtitle">{d.nom}</div><div className="rowsub">{d.email}</div></td>
                <td className="rowsub">{d.message || "—"}</td>
                <td>{STATUT_DEMANDE_MDP[d.statut] || d.statut}{d.rh_motif ? <div className="rowsub">{d.rh_motif}</div> : null}</td>
                <td className="rowsub">{d.rh_par ? `${d.rh_par}${d.rh_le ? ` · ${new Date(d.rh_le).toLocaleDateString("fr-FR")}` : ""}` : "—"}</td>
                <td style={{ display: "flex", gap: 6 }}>
                  {isRH && d.statut === "en_attente_rh" ? (
                    <>
                      <AsyncButton className="btn gold sm" onClick={() => transmettre(d)}>Identité vérifiée — transmettre</AsyncButton>
                      <AsyncButton className="btn danger sm" onClick={() => rejeter(d)}>Rejeter</AsyncButton>
                    </>
                  ) : null}
                  {isAdmin && d.statut === "transmis_admin" ? (
                    <button className="btn gold sm" onClick={() => definir(d)}>Définir le mot de passe</button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function RoleAccessPreview({ role }: { role: string }) {
  const info = buildRole(role, "Aperçu");
  if (!info) return null;
  return (
    <div className="rowsub role-access-preview" style={{ marginTop: 8 }}>
      <b>Accès accordé — {info.label}</b>
      <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
        {info.menu.map((g, index) => (
          <li key={menuGroupKey(g, index)}><b>{g.group}</b> — {g.items.map((i) => i.label).join(", ")}</li>
        ))}
      </ul>
    </div>
  );
}

function isDcEnergyEmployee(employee: any) {
  return String(employee?.filiale || "").toLowerCase().replace(/[^a-z0-9]/g, "") === "dcenergy";
}

function employeeReadyForAccount(employee: any) {
  if (!employee) return false;
  if (employee.approvalExempt) return true;
  return employee.statutValidationDG === "valide";
}

/** Compte déjà créé pour cet employé (lien id, nom ou email) — évite les doublons DG/RH. */
export function compteExistantPourEmploye(employee: any, comptes: any[] = DATA.profilesComptes || []): any | null {
  if (!employee) return null;
  const id = employee.id != null ? String(employee.id) : "";
  if (id) {
    const byId = (comptes || []).find((c) => c?.employee_id != null && String(c.employee_id) === id);
    if (byId) return byId;
  }
  const nom = String(employee.nom || "").trim().toLowerCase();
  if (nom) {
    const byName = (comptes || []).find((c) => String(c?.full_name || "").trim().toLowerCase() === nom);
    if (byName) return byName;
  }
  const email = String(employee.email || "").trim().toLowerCase();
  if (email) {
    const byEmail = (comptes || []).find((c) => String(c?.email || "").trim().toLowerCase() === email);
    if (byEmail) return byEmail;
  }
  return null;
}

function eligibleAccountEmployees(employes: any[], comptes: any[]) {
  return (employes || []).filter((employee) =>
    employeeReadyForAccount(employee)
    && isDcEnergyEmployee(employee)
    && !compteExistantPourEmploye(employee, comptes)
  );
}

function EmployeeAccountSummary({ employee }: { employee: any }) {
  return (
    <div className="alert-box" style={{ marginBottom: 12 }}>
      <div className="rowtitle">{employee.nom || "—"}</div>
      <div className="rowsub">Référence {employee.ref || "—"}</div>
      <div>Poste : {employee.poste || "—"}</div>
      <div>Direction : {departmentLabel(employee.department || employee.service)}</div>
      <div>
        Niveau : {positionLabel(employee.positionLevel)}
        {employee.positionCode ? ` · ${employee.positionCode}` : ""}
      </div>
    </div>
  );
}

function CreateAccountModal({ comptes }: { comptes: any[] }) {
  const data = useData();
  const [query, setQuery] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const eligible = eligibleAccountEmployees(data.employes || [], comptes);
  const needle = query.trim().toLowerCase();
  const shown = eligible.filter((employee: any) => {
    if (!needle) return true;
    return `${employee.nom || ""} ${employee.ref || ""} ${employee.poste || ""} ${employee.department || ""}`
      .toLowerCase()
      .includes(needle);
  });
  const selected = eligible.find((employee: any) => employee.id === employeeId) || null;
  return (
    <Modal
      title="Créer un compte"
      sub="Choisissez un employé validé par le DG/DGA, ou créé par l'administrateur"
      width={560}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <AsyncButton className="btn gold" busyLabel="Création…" onClick={() => {
            if (!selected) { toast("Sélectionnez un employé validé."); return; }
            return adminCreateAccount({ employeeId: selected.id, person: selected.nom, email, password });
          }}>Créer le compte</AsyncButton>
        </>
      }
    >
      <label className="field-label">Rechercher un employé</label>
      <input
        type="search"
        className="field-input"
        placeholder="Nom, référence ou poste"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div style={{ maxHeight: 220, overflow: "auto", margin: "8px 0 12px" }}>
        {shown.length === 0 ? (
          <div className="rowsub">Aucun employé DC Energy validé sans compte.</div>
        ) : shown.map((employee: any) => (
          <button
            key={employee.id}
            type="button"
            className={`btn sm ${selected?.id === employee.id ? "gold" : "ghost"}`}
            style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 6 }}
            onClick={() => setEmployeeId(employee.id)}
          >
            {employee.nom} · {employee.ref || "sans référence"} · {employee.poste || "poste non renseigné"}
          </button>
        ))}
      </div>
      {selected ? <EmployeeAccountSummary employee={selected} /> : null}
      <label className="field-label">Email de connexion</label>
      <input type="email" className="field-input" autoComplete="email" placeholder="prenom.nom@dcenergy.gn" value={email} onChange={(e) => setEmail(e.target.value)} />
      <label className="field-label">Mot de passe temporaire</label>
      <input type="password" className="field-input" autoComplete="new-password" placeholder="À communiquer à l'utilisateur, à changer ensuite" value={password} onChange={(e) => setPassword(e.target.value)} />
    </Modal>
  );
}

function CreateEmployeeAccountModal({ employee }: { employee: any }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return (
    <Modal
      title={`Créer le compte — ${employee.ref || employee.nom}`}
      sub="Le rôle, la direction et le responsable sont repris du dossier validé."
      width={560}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <AsyncButton className="btn gold" busyLabel="Création…" onClick={() => adminCreateAccount({
            employeeId: employee.id,
            person: employee.nom,
            email,
            password,
          })}>Créer le compte</AsyncButton>
        </>
      }
    >
      <EmployeeAccountSummary employee={employee} />
      <label className="field-label">Email de connexion</label>
      <input type="email" className="field-input" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <label className="field-label">Mot de passe temporaire</label>
      <input type="password" className="field-input" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
    </Modal>
  );
}

function openLinkExistingAccountModal(compte: any, comptes: any[]) {
  openModal(<LinkExistingAccountModal compte={compte} comptes={comptes} />);
}

function LinkExistingAccountModal({ compte, comptes }: { compte: any; comptes: any[] }) {
  const data = useData();
  const [query, setQuery] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const linkedEmployeeIds = new Set((comptes || []).map((account) => account.employee_id).filter(Boolean).map(String));
  const eligible = (data.employes || []).filter((employee: any) =>
    employeeReadyForAccount(employee)
    && isDcEnergyEmployee(employee)
    && !linkedEmployeeIds.has(String(employee.id)),
  );
  const needle = query.trim().toLowerCase();
  const shown = eligible.filter((employee: any) =>
    !needle || `${employee.nom || ""} ${employee.ref || ""} ${employee.poste || ""}`
      .toLowerCase()
      .includes(needle),
  );
  const selected = eligible.find((employee: any) => String(employee.id) === employeeId) || null;

  const linkAccount = async () => {
    if (!selected) {
      toast("Sélectionnez le dossier employé correspondant au compte.");
      return;
    }
    const result = await sessionLinkExistingAccountToEmployee({
      profileId: compte.id,
      employeeId: selected.id,
    });
    if (result.error) {
      toast(`Rattachement refusé — ${result.error}`);
      return;
    }
    closeModal();
    commit();
    toast(result.refreshed
      ? `${compte.full_name || compte.email} est maintenant rattaché à ${selected.nom}.`
      : `Rattachement enregistré pour ${selected.nom}, mais la liste des comptes n'a pas pu être rechargée. ${result.refreshError || "Actualisez la page."}`);
  };

  return (
    <Modal
      title={`Rattacher un dossier — ${compte.full_name || compte.email}`}
      sub="Aucun compte ne sera créé. Le rôle et les accès actuels du compte ne seront pas modifiés."
      width={600}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <AsyncButton className="btn gold" busyLabel="Rattachement..." disabled={!selected} onClick={linkAccount}>Confirmer le rattachement</AsyncButton>
      </>}
    >
      <div className="alert-box" style={{ marginBottom: 12 }}>
        <div><b>Compte existant</b> : {compte.full_name || "Nom non renseigné"}</div>
        <div className="rowsub">{compte.email || "E-mail non renseigné"}</div>
      </div>
      <label className="field-label">Rechercher le dossier employé</label>
      <input
        type="search"
        className="field-input"
        placeholder="Nom, référence ou poste"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div style={{ maxHeight: 260, overflow: "auto", margin: "8px 0 12px" }}>
        {shown.length === 0 ? (
          <div className="rowsub">Aucun dossier DC Energy validé et non rattaché n'est disponible.</div>
        ) : shown.map((employee: any) => (
          <button
            key={employee.id}
            type="button"
            className={`btn sm ${selected?.id === employee.id ? "gold" : "ghost"}`}
            style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 6 }}
            onClick={() => setEmployeeId(String(employee.id))}
          >
            {employee.nom} · {employee.ref || "sans référence"} · {employee.poste || "poste non renseigné"}
          </button>
        ))}
      </div>
      {selected ? <EmployeeAccountSummary employee={selected} /> : null}
    </Modal>
  );
}

function AdminCreateEmployeeModal({ comptes }: { comptes: any[] }) {
  const [draft, setDraft] = useState({
    person: "",
    poste: "",
    email: "",
    password: "",
    role: "comptable",
    department: "comptabilite" as Department,
    positionLevel: "director" as PositionLevel,
    positionCode: "directeur_comptabilite",
    managerId: "",
    scope: "dcenergy",
    dateEmbauche: "",
    salaireBase: "",
    typeContrat: "",
    service: "comptabilite",
    reason: "",
  });

  const set = (key: string, value: string) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const employeeRoles = ROLES_DISPONIBLES.filter(
    (item) => Boolean(ROLE_DEPARTMENT[item])
  );
  const levelOptions = EMPLOYEE_CREATE_LEVELS.filter((item) => {
    if (item.value !== "director") return true;
    return Boolean(DIRECTOR_POSITION_BY_DEPARTMENT[draft.department]);
  });
  const positionCodes = positionCodesFor(draft.positionLevel, draft.department);
  const managers = comptes.filter((c) => {
    if (c.actif === false) return false;
    if (draft.positionLevel === "director") return c.position_level === "executive";
    return ["director", "executive"].includes(c.position_level);
  });

  const applyLevelAndDepartment = (
    current: typeof draft,
    next: Partial<typeof draft>,
  ) => {
    const department = (next.department ?? current.department) as Department;
    let positionLevel = (next.positionLevel ?? current.positionLevel) as PositionLevel;
    if (positionLevel === "director" && !DIRECTOR_POSITION_BY_DEPARTMENT[department]) {
      positionLevel = "employee";
    }
    const codes = positionCodesFor(positionLevel, department);
    const keepCode = codes.some((item) => item.value === (next.positionCode ?? current.positionCode));
    return {
      ...current,
      ...next,
      department,
      positionLevel,
      positionCode: keepCode
        ? (next.positionCode ?? current.positionCode)
        : (codes[0]?.value || ""),
      service: next.service ?? next.department ?? current.service,
    };
  };

  return (
    <Modal
      title="Créer un employé et son compte"
      sub="Création immédiate par l'administrateur — exemption d'approbation DG"
      width={620}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>
            Annuler
          </button>
          <AsyncButton
            className="btn gold"
            busyLabel="Création en cours…"
            onClick={async () => {
              if (
                !draft.person.trim() ||
                !draft.poste.trim() ||
                !draft.email.trim() ||
                !draft.password ||
                !draft.department ||
                !draft.positionLevel ||
                !draft.positionCode ||
                !draft.reason.trim()
              ) {
                toast("Merci de compléter les champs obligatoires.");
                return;
              }
              if (!positionCodes.some((item) => item.value === draft.positionCode)) {
                toast("Le code de poste doit correspondre au niveau sélectionné.");
                return;
              }

              const error = await sessionCreateEmployeeAndAccount({
                person: draft.person,
                poste: draft.poste,
                email: draft.email,
                password: draft.password,
                role: draft.role,
                department: draft.department,
                positionLevel: draft.positionLevel,
                positionCode: draft.positionCode,
                managerId: draft.managerId || null,
                scope: draft.scope,
                dateEmbauche: draft.dateEmbauche,
                salaireBase: draft.salaireBase === ""
                  ? null
                  : Number(draft.salaireBase),
                typeContrat: draft.typeContrat,
                service: draft.service,
                reason: draft.reason,
              });

              if (error) {
                toast(`⚠ Échec de la création — ${error}`);
                return;
              }

              toast(`Employé et compte créés pour ${draft.person}.`);
              closeModal();
              commit();
            }}
          >
            Créer l'employé et le compte
          </AsyncButton>
        </>
      }
    >
      <label className="field-label">Nom complet *</label>
      <input
        className="field-input"
        value={draft.person}
        onChange={(e) => set("person", e.target.value)}
        placeholder="Nom et prénom"
      />

      <label className="field-label">Intitulé du poste *</label>
      <input
        className="field-input"
        value={draft.poste}
        onChange={(e) => set("poste", e.target.value)}
        placeholder="Ex : Directeur Comptabilité"
      />

      <label className="field-label">Direction *</label>
      <select
        className="field-input"
        value={draft.department}
        onChange={(e) => {
          const department = e.target.value as Department;
          const role = Object.entries(ROLE_DEPARTMENT).find(([, value]) => value === department)?.[0]
            || draft.role;
          setDraft((current) => applyLevelAndDepartment(current, {
            department,
            role,
            service: department,
          }));
        }}
      >
        {DEPARTMENTS.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>

      <label className="field-label">Rôle fonctionnel *</label>
      <select
        className="field-input"
        value={draft.role}
        onChange={(e) => {
          const role = e.target.value;
          const department = ROLE_DEPARTMENT[role];
          setDraft((current) => applyLevelAndDepartment(current, {
            role,
            department,
            service: department,
          }));
        }}
      >
        {employeeRoles.map((item) => (
          <option key={item} value={item}>
            {DIRECTION_LABELS[item] || item}
          </option>
        ))}
      </select>

      <label className="field-label">Niveau hiérarchique *</label>
      <select
        className="field-input"
        value={draft.positionLevel}
        onChange={(e) => {
          const positionLevel = e.target.value as PositionLevel;
          setDraft((current) => applyLevelAndDepartment(current, { positionLevel }));
        }}
      >
        {levelOptions.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
      <div className="rowsub" style={{ marginBottom: 8 }}>
        Directeur, employé, ou spécialiste lorsque la direction le prévoit.
      </div>

      <label className="field-label">Code de poste *</label>
      <select
        className="field-input"
        value={draft.positionCode}
        onChange={(e) => set("positionCode", e.target.value)}
        disabled={positionCodes.length === 0}
      >
        {positionCodes.length === 0 ? (
          <option value="">Aucun code pour ce niveau</option>
        ) : null}
        {positionCodes.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>

      <label className="field-label">Responsable hiérarchique</label>
      <select
        className="field-input"
        value={draft.managerId}
        onChange={(e) => set("managerId", e.target.value)}
      >
        <option value="">Aucun responsable assigné</option>
        {managers.map((manager) => (
          <option key={manager.id} value={manager.id}>
            {manager.full_name || manager.email} — {positionLabel(manager.position_level)}
          </option>
        ))}
      </select>

      <label className="field-label">Périmètre</label>
      <select
        className="field-input"
        value={draft.scope}
        onChange={(e) => set("scope", e.target.value)}
      >
        <option value="dcenergy">DC Energy</option>
        <option value="groupe" disabled={!["secretariat_general", "rh"].includes(draft.role)}>
          Groupe — fonctions Secrétariat général / RH
        </option>
      </select>

      <label className="field-label">Date d'embauche</label>
      <input
        type="date"
        className="field-input"
        value={draft.dateEmbauche}
        onChange={(e) => set("dateEmbauche", e.target.value)}
      />

      <label className="field-label">Salaire de base</label>
      <MoneyInput
        className="field-input"
        value={draft.salaireBase}
        onValueChange={(value) => set("salaireBase", value)}
      />

      <label className="field-label">Type de contrat</label>
      <input
        className="field-input"
        value={draft.typeContrat}
        onChange={(e) => set("typeContrat", e.target.value)}
        placeholder="Ex : CDI, CDD..."
      />

      <label className="field-label">Service</label>
      <input
        className="field-input"
        value={draft.service}
        onChange={(e) => set("service", e.target.value)}
      />

      <div className="divider" />

      <label className="field-label">Email de connexion *</label>
      <input
        type="email"
        className="field-input"
        autoComplete="email"
        value={draft.email}
        onChange={(e) => set("email", e.target.value)}
        placeholder="prenom.nom@dcenergy.gn"
      />

      <label className="field-label">Mot de passe temporaire *</label>
      <input
        type="password"
        className="field-input"
        autoComplete="new-password"
        value={draft.password}
        onChange={(e) => set("password", e.target.value)}
      />

      <label className="field-label">Motif de l'exemption d'approbation DG *</label>
      <textarea
        className="field-input"
        rows={3}
        value={draft.reason}
        onChange={(e) => set("reason", e.target.value)}
        placeholder="Expliquez pourquoi cet employé est créé directement par l'administrateur."
      />

      <div className="alert-box">
        Ce processus crée le dossier RH et le compte de connexion actif.
        Il enregistre une exemption administrative explicite et ne prétend
        pas qu'une validation du DG a été effectuée.
      </div>
    </Modal>
  );
}

function AccountHierarchyFields({ draft, set, comptes, profileId }: {
  draft: { role: string; department: Department | null; positionLevel: PositionLevel; managerId: string; scope: string };
  set: (key: string, value: string) => void;
  comptes: any[];
  profileId?: string;
}) {
  const isExecOrAdmin = draft.positionLevel === "administrator" || draft.positionLevel === "executive";
  const managerDisabled = draft.role === "administrateur" || draft.role === "dg";
  const managers = comptes.filter((c) => {
    if (c.id === profileId || c.actif === false) return false;
    if (draft.role === "dga") return c.role === "dg";
    if (draft.positionLevel === "director") return c.position_level === "executive";
    return ["director", "executive"].includes(c.position_level);
  });
  return (
    <>
      <label className="field-label">Direction</label>
      <select className="field-input" value={draft.department || ""} disabled={isExecOrAdmin} onChange={(e) => set("department", e.target.value)}>
        <option value="">Sans direction</option>
        {DEPARTMENTS.map((department) => <option key={department.value} value={department.value}>{department.label}</option>)}
      </select>
      <label className="field-label">Niveau de poste</label>
      <select className="field-input" value={draft.positionLevel} onChange={(e) => set("positionLevel", e.target.value)}>
        {POSITIONS.map((position) => <option key={position.value} value={position.value}>{position.label}</option>)}
      </select>
      <label className="field-label">Responsable hiérarchique</label>
      <select className="field-input" value={draft.managerId} disabled={managerDisabled} onChange={(e) => set("managerId", e.target.value)}>
        <option value="">Aucun responsable assigné</option>
        {managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.full_name || manager.email} — {positionLabel(manager.position_level)}</option>)}
      </select>
      <label className="field-label">Périmètre</label>
      <select className="field-input" value={draft.scope} onChange={(e) => set("scope", e.target.value)}>
        <option value="dcenergy">DC Energy</option>
        <option value="groupe" disabled={!["secretariat_general", "rh"].includes(draft.role)}>Groupe — fonctions Secrétariat général / RH</option>
      </select>
    </>
  );
}

function AssignRoleModal({ compte, comptes }: { compte: any; comptes: any[] }) {
  const [draft, setDraft] = useState({
    role: compte.role || ROLES_DISPONIBLES[0],
    department: (compte.department as Department | null) || null,
    positionLevel: (compte.position_level || defaultsForRole(compte.role).positionLevel) as PositionLevel,
    managerId: compte.manager_id || "",
    scope: compte.scope || "dcenergy",
  });
  const set = (k: string, v: string) => setDraft((d) => ({ ...d, [k]: k === "department" ? (v || null) : v }));
  return (
    <Modal
      title={`Rôle & accès — ${compte.full_name || compte.email}`}
      width={560}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <AsyncButton className="btn gold" busyLabel="Enregistrement…" onClick={async () => {
            const err = await sessionUpdateProfile({
              profileId: compte.id,
              role: draft.role,
              department: draft.department,
              positionLevel: draft.positionLevel,
              managerId: draft.managerId || null,
              scope: draft.scope,
            });
            if (err) { toast(`⚠ ${err}`); return; }
            toast("Rôle et hiérarchie mis à jour. Les accès s'appliquent à la prochaine connexion.");
            closeModal();
            commit();
          }}>Enregistrer</AsyncButton>
        </>
      }
    >
      <label className="field-label">Rôle</label>
      <select className="field-input" value={draft.role} onChange={(e) => {
        const role = e.target.value;
        setDraft((current) => ({
          ...current, role, ...defaultsForRole(role), managerId: "",
          scope: current.scope === "groupe" && !["secretariat_general", "rh"].includes(role) ? "dcenergy" : current.scope,
        }));
      }}>
        {ROLES_DISPONIBLES.map((r) => <option key={r} value={r}>{DIRECTION_LABELS[r] || r}</option>)}
      </select>
      <AccountHierarchyFields draft={draft} set={set} comptes={comptes} profileId={compte.id} />
      <RoleAccessPreview role={draft.role} />
    </Modal>
  );
}
function openAssignRoleModal(compte: any, comptes: any[]) {
  openModal(<AssignRoleModal compte={compte} comptes={comptes} />);
}
export function openCreateAccountModal(comptes: any[] = []) {
  openModal(<CreateAccountModal comptes={comptes} />);
}

function openAdminCreateEmployeeModal(comptes: any[] = DATA.profilesComptes || []) {
  openModal(<AdminCreateEmployeeModal comptes={comptes} />);
}

export function openCreateEmployeeAccountModal(employee: any, comptes: any[] = DATA.profilesComptes || []) {
  if (!employeeReadyForAccount(employee) || !isDcEnergyEmployee(employee)) {
    toast("Un compte ne peut être créé que pour un employé DC Energy validé par le DG/DGA, ou créé par l'administrateur.");
    return;
  }
  const existing = compteExistantPourEmploye(employee, comptes);
  if (existing) {
    toast(`Un compte existe déjà pour cet employé (${existing.email || existing.full_name || "compte trouvé"}).`);
    return;
  }
  openModal(<CreateEmployeeAccountModal employee={employee} />);
}

export async function adminCreateAccount(input: {
  employeeId: string; person: string; email: string; password: string;
}) {
  const person = (input.person || "").trim();
  const email = (input.email || "").trim();
  const password = input.password || "";
  if (!input.employeeId || !email || !password) { toast("Sélectionnez l'employé, puis indiquez l'email et le mot de passe."); return; }
  try {
    const err = await sessionCreateEmployeeAccount({
      employeeId: input.employeeId, email, password,
    });
    if (err) { toast(`⚠ Échec de la création — ${err}`); return; }
    toast(`Compte créé pour ${person || "cet employé"}.`);
    closeModal();
    commit();
  } catch (e) {
    console.error(e);
    toast("⚠ Fonction admin-manage-user indisponible — voir les instructions de déploiement.");
  }
}

function ResetPasswordModal({ compte, onDone }: { compte: any; onDone?: () => void }) {
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const label = compte.full_name || compte.email || "ce compte";
  return (
    <Modal
      title="Réinitialiser le mot de passe"
      sub={label}
      width={480}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <AsyncButton
            className="btn gold"
            busyLabel="Réinitialisation…"
            onClick={async () => {
              if (password.length < 6) {
                toast("Le mot de passe doit contenir au moins 6 caractères.");
                return;
              }
              if (password !== passwordConfirm) {
                toast("La confirmation ne correspond pas au nouveau mot de passe.");
                return;
              }
              const err = await sessionResetPassword(compte.id, password, passwordConfirm);
              if (err) {
                toast(`⚠ Échec — ${err}`);
                return;
              }
              toast(`Mot de passe défini pour ${label}.`);
              closeModal();
              onDone?.();
            }}
          >
            Réinitialiser le mot de passe
          </AsyncButton>
        </>
      }
    >
      <label className="field-label">Nouveau mot de passe</label>
      <input
        type="password"
        className="field-input"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <label className="field-label">Confirmer le mot de passe</label>
      <input
        type="password"
        className="field-input"
        autoComplete="new-password"
        value={passwordConfirm}
        onChange={(e) => setPasswordConfirm(e.target.value)}
      />
    </Modal>
  );
}

function openResetPasswordModal(compte: any) {
  openModal(<ResetPasswordModal compte={compte} />);
}

function ChangeEmailModal({ compte }: { compte: any }) {
  const [email, setEmail] = useState(compte.email || "");
  const label = compte.full_name || compte.email || "ce compte";
  return (
    <Modal
      title="Modifier l'adresse e-mail"
      sub={label}
      width={480}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <AsyncButton
            className="btn gold"
            busyLabel="Mise à jour…"
            onClick={async () => {
              const next = email.trim().toLowerCase();
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) {
                toast("Adresse e-mail invalide.");
                return;
              }
              const err = await sessionUpdateEmail(compte.id, next);
              if (err) {
                toast(`⚠ ${err}`);
                return;
              }
              if (compte) compte.email = next;
              toast(`Adresse e-mail mise à jour pour ${label}.`);
              closeModal();
              commit();
            }}
          >
            Modifier l'adresse e-mail
          </AsyncButton>
        </>
      }
    >
      <label className="field-label">Adresse actuelle</label>
      <input className="field-input" value={compte.email || ""} readOnly />
      <label className="field-label">Nouvelle adresse e-mail</label>
      <input
        type="email"
        className="field-input"
        autoComplete="off"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
    </Modal>
  );
}

function openChangeEmailModal(compte: any) {
  openModal(<ChangeEmailModal compte={compte} />);
}

export async function adminToggleActif(profileId: string, setActif: boolean) {
  const err = await sessionToggleActif(profileId, setActif);
  if (err) { toast(`⚠ ${err}`); return; }
  const c = (DATA.profilesComptes || []).find((x: any) => x.id === profileId);
  if (c) c.actif = setActif;
  toast(setActif ? "Compte réactivé." : "Compte désactivé.");
  commit();
}

/* ---------------------------------------------------------------------- */
/* Réinitialisation des données opérationnelles (post-tests)               */
/* ---------------------------------------------------------------------- */
const RESET_CONFIRM_WORD = "REINITIALISER";

export function ViewAdmin_resetDonnees() {
  const { role } = useSession();
  const [lastResult, setLastResult] = useState<any>(null);

  if (role?.roleBase !== "administrateur") {
    return (
      <div className="panel">
        <div className="alert-box danger">
          Seul l'administrateur peut réinitialiser les données opérationnelles.
        </div>
      </div>
    );
  }

  const runReset = async () => {
    const ok = await confirmDialog({
      title: "Réinitialiser toutes les données métier ?",
      message: (
        <div style={{ display: "grid", gap: 8 }}>
          <p>
            Cette action efface les dossiers créés pendant les tests (achats, paiements, commandes,
            caisse, stock mouvementé, SG, anomalies, journaux, etc.).
          </p>
          <p>
            <strong>Conservés :</strong> comptes utilisateurs, dossiers employés, paramètres de
            configuration (<code>dce_app_config</code>).
          </p>
          <p style={{ color: "var(--danger, #b91c1c)" }}>Irréversible. Préparez une sauvegarde si besoin.</p>
        </div>
      ),
      confirmLabel: "Continuer",
      cancelLabel: "Annuler",
      danger: true,
    });
    if (!ok) return;

    const typed = await promptDialog({
      title: "Confirmation finale",
      label: `Tapez ${RESET_CONFIRM_WORD} pour confirmer la purge.`,
      placeholder: RESET_CONFIRM_WORD,
      confirmLabel: "Purger les données",
      required: true,
      danger: true,
    });
    if (typed == null) return;
    if (String(typed).trim().toUpperCase() !== RESET_CONFIRM_WORD) {
      toast("Confirmation incorrecte — aucune donnée n'a été modifiée.");
      return;
    }

    setLastResult(null);
    const { data, error } = await sb.rpc("admin_reset_donnees_operationnelles");
    if (error) {
      toast(`Échec de la réinitialisation — ${error.message}`);
      return;
    }
    const reloaded = await loadAll();
    setLastResult(data);
    toast(reloaded
      ? "Données opérationnelles réinitialisées. Les comptes sont intacts."
      : "Purge effectuée, mais le rechargement local a échoué — actualisez la page.");
    commit();
  };

  const details = lastResult?.details && typeof lastResult.details === "object"
    ? Object.entries(lastResult.details as Record<string, unknown>)
    : [];

  return (
    <Panel
      title="Réinitialiser les données"
      sub="Après la phase de test — purge métier sans toucher aux comptes."
    >
      <div className="alert-box" style={{ marginBottom: 14 }}>
        <strong>Conservé :</strong> comptes (<code>profiles</code>), dossiers employés, configuration
        applicative. Les employés ou comptes inutiles se gèrent dans « Comptes » / RH.
      </div>
      <div className="alert-box danger" style={{ marginBottom: 14 }}>
        <strong>Effacé :</strong> demandes d'achat, paiements, décaissements, commandes, clients,
        fournisseurs, caisse &amp; restes, stock mouvementé, projets/AO, SG, congés &amp; pointages,
        anomalies, journaux, marketing, achats internationaux, ordres DG, etc.
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        <AsyncButton className="btn danger" busyLabel="Purge en cours…" onClick={runReset}>
          Réinitialiser les données métier
        </AsyncButton>
      </div>
      {details.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Table / clé</th>
                <th>Résultat</th>
              </tr>
            </thead>
            <tbody>
              {details.map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{String(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </Panel>
  );
}
