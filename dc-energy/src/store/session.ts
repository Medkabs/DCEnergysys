/*
 * Session: authentication, current role and navigation.
 *
 * Supabase Auth + `profiles` (role, scope). Only DC Energy accounts are accepted.
 */
import { useSyncExternalStore } from "react";
import { GROUP_ROLES_ALLOWED, MULTI_FILIALE_PROFILES, SCOPE_KEY } from "@/lib/config";
import { invokeFunction, sb, setAuditActor } from "@/lib/db";
import { makeInitials } from "@/lib/format";
import { closeAllModals } from "@/lib/ui";
import type { Department, PositionLevel } from "@/types/auth";
import { buildRole, type RoleInfo } from "./roles";
import { loadProfiles, resetData } from "./data";

export interface Profile {
  id: string;
  employee_id?: string | null;
  email: string;
  full_name?: string;
  role: string;
  department?: Department | null;
  position_level?: PositionLevel | null;
  manager_id?: string | null;
  scope: string;
  actif?: boolean;
}

interface SessionState {
  status: "loading" | "anonymous" | "authenticated";
  profile: Profile | null;
  role: RoleInfo | null;
  view: string;
  /** Optional payload passed with navigation (e.g. a record id to highlight). */
  params: any;
}

let state: SessionState = { status: "loading", profile: null, role: null, view: "dashboard", params: null };
const listeners = new Set<() => void>();
function set(patch: Partial<SessionState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

export function useSession(): SessionState {
  return useSyncExternalStore(subscribe, () => state);
}
export function getSession(): SessionState { return state; }

/** Current role (original: ROLES[currentRole]). */
export function currentRole(): RoleInfo {
  return state.role as RoleInfo;
}
/** Logged-in person's name (original: ROLES[currentRole].person). */
export function currentPerson(): string {
  return state.role?.person || "";
}
export function currentDirection(): string {
  return state.role?.direction || "";
}
export function currentProfile(): Profile | null {
  return state.profile;
}

/* ---------------------------------------------------------------------- */
/* Navigation (original: activeView[currentRole] = id; render())            */
/* ---------------------------------------------------------------------- */
export function go(view: string, params: any = null) {
  set({ view, params });
  if (location.hash !== "#/" + view) history.replaceState(null, "", "#/" + view);
  document.querySelector(".main-scroll")?.scrollTo({ top: 0 });
}
export const switchView = go;
export function activeView(): string { return state.view; }

/* ---------------------------------------------------------------------- */
/* Profile -> role                                                          */
/* ---------------------------------------------------------------------- */
function normScope(s: any): string {
  return String(s || "").toLowerCase().replace(/\s+/g, "");
}

/** Returns the DC Energy role for a profile, or an error message when the account isn't DC Energy. */
export function roleForProfile(profile: Profile, loginEmail?: string): { role?: RoleInfo; error?: string } {
  const email = String(profile.email || loginEmail || "").trim().toLowerCase();
  const multi = MULTI_FILIALE_PROFILES[email];
  let roleBase = multi ? multi.role : profile.role;
  const scope = normScope(profile.scope);
  const isDCE = !!multi || scope === SCOPE_KEY;
  const isAllowedGroupRole = GROUP_ROLES_ALLOWED.includes(roleBase);
  if (!isDCE && !isAllowedGroupRole) {
    return { error: "Ce compte n'est pas rattaché à DC Energy. Utilisez un compte DC Energy." };
  }
  if (profile.actif === false) return { error: "Ce compte a été désactivé. Contactez la Direction Générale." };
  if (roleBase === "daf" || roleBase === "comptabilite") roleBase = "comptable";
  const person = profile.full_name || profile.email;
  const validPositions: PositionLevel[] = ["administrator", "executive", "director", "employee", "specialist"];
  const positionLevel = roleBase === "administrateur"
    ? "administrator"
    : roleBase === "dg" || roleBase === "dga"
      ? "executive"
      : profile.position_level && validPositions.includes(profile.position_level)
        ? profile.position_level
        : null;
  const role = buildRole(roleBase, person, makeInitials(person), {
    department: roleBase === "administrateur" || roleBase === "dg" || roleBase === "dga" ? null : profile.department,
    positionLevel,
    managerId: profile.manager_id,
    scope: profile.scope,
  });
  if (!role) return { error: `Rôle « ${roleBase} » non pris en charge dans le système DC Energy.` };
  return { role };
}

function initialView(): string {
  const h = location.hash.replace(/^#\/?/, "");
  return h || "dashboard";
}

function enter(profile: Profile, role: RoleInfo) {
  setAuditActor(role.person);
  set({ status: "authenticated", profile, role, view: initialView(), params: null });
}

/* ---------------------------------------------------------------------- */
/* Login / logout                                                           */
/* ---------------------------------------------------------------------- */
export async function login(email: string, password: string): Promise<string | null> {
  email = email.trim().toLowerCase();
  if (!email || !password) return "Entrez votre email et votre mot de passe.";

  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return "Erreur : " + error.message;
  const { data: profile, error: pErr } = await sb.from("profiles").select("*").eq("id", data.user.id).single();
  if (pErr || !profile) { await sb.auth.signOut(); return "Compte connecté mais profil introuvable : " + (pErr ? pErr.message : "aucune ligne"); }
  const r = roleForProfile({ ...profile, email: profile.email || email }, email);
  if (r.error) { await sb.auth.signOut(); return r.error; }
  enter({ ...profile, email: profile.email || email }, r.role!);
  return null;
}

export async function restoreSession(): Promise<void> {
  try {
    const { data } = await sb.auth.getSession();
    const user = data.session?.user;
    if (user) {
      const { data: profile } = await sb.from("profiles").select("*").eq("id", user.id).single();
      if (profile) {
        const r = roleForProfile({ ...profile, email: profile.email || user.email }, user.email || "");
        if (r.role) { enter({ ...profile, email: profile.email || user.email }, r.role); return; }
      }
      await sb.auth.signOut();
    }
  } catch (e) {
    console.error("Erreur au démarrage :", e);
  }
  set({ status: "anonymous", profile: null, role: null });
}

export async function logout() {
  closeAllModals();
  await sb.auth.signOut();
  history.replaceState(null, "", "#/");
  resetData();
  set({ status: "anonymous", profile: null, role: null, view: "dashboard", params: null });
}

/** Own password change. The server checks the current password for every account except the administrator. */
export async function changeOwnPassword(oldPassword: string, newPassword: string, passwordConfirm: string): Promise<string | null> {
  if (newPassword.length < 6) return "Le nouveau mot de passe doit contenir au moins 6 caractères.";
  if (newPassword !== passwordConfirm) return "Les deux mots de passe ne correspondent pas.";
  const { data, error } = await invokeFunction("admin-manage-user", {
    action: "change_own_password",
    oldPassword,
    password: newPassword,
    passwordConfirm,
  });
  if (error || !data?.ok) return edgeFunctionError(data, error, "La modification du mot de passe a échoué.");
  return null;
}

/** Sends the password-reset email (6-digit code, or a link depending on the Supabase email template). */
export async function envoyerCodeMotDePasse(email: string): Promise<string | null> {
  const em = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return "Adresse e-mail invalide.";
  const { error } = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname });
  return error ? error.message : null;
}

/** Verifies the emailed code with Supabase, then sets the new password. Leaves the user signed in. */
export async function changerMotDePasseAvecCode(email: string, code: string, newPassword: string, passwordConfirm: string): Promise<string | null> {
  if (!/^\d{6,10}$/.test(code.trim())) return "Saisissez le code reçu par e-mail.";
  if (newPassword.length < 6) return "Le nouveau mot de passe doit contenir au moins 6 caractères.";
  if (newPassword !== passwordConfirm) return "Les deux mots de passe ne correspondent pas.";
  const { error } = await sb.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: "recovery" });
  if (error) return "Code invalide ou expiré.";
  const { error: upErr } = await sb.auth.updateUser({ password: newPassword });
  return upErr ? upErr.message : null;
}

/** Used after a recovery link: Supabase has already verified the email, the session is a recovery session. */
export async function definirMotDePasseApresLien(newPassword: string, passwordConfirm: string): Promise<string | null> {
  if (newPassword.length < 6) return "Le nouveau mot de passe doit contenir au moins 6 caractères.";
  if (newPassword !== passwordConfirm) return "Les deux mots de passe ne correspondent pas.";
  const { error } = await sb.auth.updateUser({ password: newPassword });
  return error ? error.message : null;
}

/* ---------------------------------------------------------------------- */
/* Account administration (DG)                                              */
/* ---------------------------------------------------------------------- */
const ACCOUNT_MANAGEMENT_ROLES = new Set([
  "administrateur",
  "dg",
  "dga",
  "rh",
]);

function canManageAccounts(): boolean {
  return ACCOUNT_MANAGEMENT_ROLES.has(state.role?.roleBase || "");
}

export async function adminCreateAccount(input: {
  person: string;
  email: string;
  password: string;
  role: string;
  department: Department | null;
  positionLevel: PositionLevel;
  managerId: string | null;
  scope: string;
}): Promise<string | null> {
  if (!canManageAccounts()) {
    return "Vous n'avez pas les autorisations nécessaires pour gérer les comptes.";
  }
  const email = input.email.trim().toLowerCase();
  const { data, error } = await invokeFunction("admin-manage-user", {
    action: "create",
    email,
    password: input.password,
    person: input.person,
    role: input.role,
    department: input.department,
    positionLevel: input.positionLevel,
    managerId: input.managerId,
    scope: input.scope,
  });
  if (error || !data || !data.ok) return (data && data.error) || error?.message || "Vérifiez que la fonction admin-manage-user est déployée.";
  await loadProfiles();
  return null;
}

export async function adminCreateEmployeeAccount(input: {
  employeeId: string;
  email: string;
  password: string;
}): Promise<string | null> {
  if (!canManageAccounts()) {
    return "Vous n'avez pas les autorisations nécessaires pour gérer les comptes.";
  }
  const { data, error } = await invokeFunction("admin-manage-user", {
    action: "create_from_employee",
    employeeId: input.employeeId,
    email: input.email.trim().toLowerCase(),
    password: input.password,
  });
  if (error || !data || !data.ok) {
    return (data && data.error) || error?.message || "Vérifiez que la fonction admin-manage-user est déployée.";
  }
  await loadProfiles();
  return null;
}

export async function adminCreateEmployeeAndAccount(input: {
  person: string;
  poste: string;
  email: string;
  password: string;
  role: string;
  department: Department;
  positionLevel: PositionLevel;
  positionCode: string;
  managerId: string | null;
  scope: string;
  dateEmbauche: string;
  salaireBase: number | null;
  typeContrat: string;
  service: string;
  reason: string;
}): Promise<string | null> {
  if (!canManageAccounts()) {
    return "Vous n'avez pas les autorisations nécessaires pour gérer les comptes.";
  }

  const { data, error } = await invokeFunction("admin-manage-user", {
    action: "admin_create_employee_account",
    person: input.person.trim(),
    poste: input.poste.trim(),
    email: input.email.trim().toLowerCase(),
    password: input.password,
    role: input.role,
    department: input.department,
    positionLevel: input.positionLevel,
    positionCode: input.positionCode,
    managerId: input.managerId,
    scope: input.scope,
    dateEmbauche: input.dateEmbauche,
    salaireBase: input.salaireBase,
    typeContrat: input.typeContrat,
    service: input.service,
    reason: input.reason.trim(),
  });

  if (error || !data || !data.ok) {
    return (
      (data && data.error) ||
      error?.message ||
      "La création de l'employé et de son compte a échoué."
    );
  }

  await loadProfiles();
  return null;
}

async function edgeFunctionError(data: any, error: any, fallback: string): Promise<string> {
  if (data?.error) return String(data.error);
  const response = error?.context;
  if (response && typeof response.clone === "function") {
    try {
      const body = await response.clone().json();
      if (body?.error) return String(body.error);
    } catch {
      /* The function returned a non-JSON error page. */
    }
  }
  return error?.message || fallback;
}

export async function adminResetPassword(profileId: string, newPassword: string, passwordConfirm: string): Promise<string | null> {
  if (state.role?.roleBase !== "administrateur") {
    return "Seul l'administrateur peut définir le mot de passe d'un autre compte.";
  }
  if (state.profile?.id === profileId) return "Utilisez « Changer mon mot de passe » pour votre propre compte.";
  if (newPassword !== passwordConfirm) return "La confirmation ne correspond pas au nouveau mot de passe.";
  const { data, error } = await invokeFunction("admin-manage-user", {
    action: "reset_password",
    profileId,
    password: newPassword,
    passwordConfirm,
  });
  if (error || !data?.ok) {
    return edgeFunctionError(data, error, "Vérifiez le déploiement de la fonction.");
  }
  return null;
}

export async function adminUpdateEmail(profileId: string, email: string): Promise<string | null> {
  if (state.role?.roleBase !== "administrateur") {
    return "Seul l'administrateur peut modifier une adresse e-mail.";
  }
  const { data, error } = await invokeFunction("admin-manage-user", {
    action: "update_email",
    profileId,
    email: email.trim().toLowerCase(),
  });
  if (error || !data?.ok) {
    return edgeFunctionError(data, error, "La modification de l'adresse e-mail a échoué.");
  }
  await loadProfiles();
  return null;
}

export async function adminUpdateProfile(input: {
  profileId: string;
  role: string;
  department: Department | null;
  positionLevel: PositionLevel;
  managerId: string | null;
  scope: string;
}): Promise<string | null> {
  if (!canManageAccounts()) {
    return "Vous n'avez pas les autorisations nécessaires pour gérer les comptes.";
  }
  if (state.profile?.id === input.profileId) return "Vous ne pouvez pas modifier vos propres accès.";
  const { data, error } = await invokeFunction("admin-manage-user", {
    action: "update_profile",
    profileId: input.profileId,
    role: input.role,
    department: input.department,
    positionLevel: input.positionLevel,
    managerId: input.managerId,
    scope: input.scope,
  });
  if (error || !data?.ok) return data?.error || error?.message || "Échec de la mise à jour du profil.";
  await loadProfiles();
  return null;
}

export async function adminToggleActif(profileId: string, setActif: boolean): Promise<string | null> {
  if (!canManageAccounts()) {
    return "Vous n'avez pas les autorisations nécessaires pour gérer les comptes.";
  }
  if (state.profile?.id === profileId) return "Vous ne pouvez pas désactiver votre propre compte.";
  const { data, error } = await invokeFunction("admin-manage-user", {
    action: "set_active",
    profileId,
    actif: setActif,
  });
  if (error || !data?.ok) return data?.error || error?.message || "Échec du changement de statut.";
  await loadProfiles();
  return null;
}

