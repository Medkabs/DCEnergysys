import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ROLES = new Set([
  "administrateur", "dg", "dga", "achats", "comptable", "comptabilite", "daf", "controle",
  "commercial", "operations", "directeur_operations", "projets_marches", "secretariat_general",
  "rh", "transitaire",
]);
const DEPARTMENTS = new Set([
  "achats", "comptabilite", "controle", "commercial", "operations", "projets_marches",
  "secretariat_general", "rh", "transitaire",
]);
const POSITIONS = new Set(["administrator", "executive", "director", "employee", "specialist"]);
const ACCOUNT_MANAGEMENT_ROLES = new Set([
  "administrateur",
  "dg",
  "dga",
  "rh",
]);
const DEPARTMENT_FOR_ROLE: Record<string, string> = {
  achats: "achats",
  comptable: "comptabilite",
  comptabilite: "comptabilite",
  daf: "comptabilite",
  controle: "controle",
  commercial: "commercial",
  operations: "operations",
  directeur_operations: "operations",
  projets_marches: "projets_marches",
  secretariat_general: "secretariat_general",
  rh: "rh",
  transitaire: "transitaire",
};
const ROLE_FOR_DEPARTMENT: Record<string, string> = {
  achats: "achats",
  comptabilite: "comptable",
  controle: "controle",
  commercial: "commercial",
  operations: "operations",
  projets_marches: "projets_marches",
  secretariat_general: "secretariat_general",
  rh: "rh",
  transitaire: "transitaire",
};
const DIRECTOR_CODE_FOR_DEPARTMENT: Record<string, string> = {
  achats: "directeur_achats",
  comptabilite: "directeur_comptabilite",
  controle: "responsable_controle_interne",
  commercial: "directeur_commercial",
  operations: "directeur_operations",
  projets_marches: "directeur_projets_marches",
  secretariat_general: "secretaire_general",
  rh: "responsable_rh",
};

type DerivedAccount = {
  role: string;
  department: string | null;
  positionLevel: string;
  positionCode: string | null;
  scope: string;
};

function deriveAccountFromEmployee(employee: {
  poste?: string | null;
  department?: string | null;
  service?: string | null;
  position_level?: string | null;
  position_code?: string | null;
}): { account?: DerivedAccount; error?: string } {
  const department = DEPARTMENTS.has(String(employee.department || ""))
    ? String(employee.department)
    : DEPARTMENTS.has(String(employee.service || ""))
      ? String(employee.service)
      : null;
  const code = employee.position_code ? String(employee.position_code) : "";
  let positionLevel = String(employee.position_level || "");
  if (!POSITIONS.has(positionLevel)) {
    if (code === "executive") positionLevel = "executive";
    else if (code === "specialist") positionLevel = "specialist";
    else if (Object.values(DIRECTOR_CODE_FOR_DEPARTMENT).includes(code)) positionLevel = "director";
    else positionLevel = "employee";
  }
  if (positionLevel === "executive") {
    const poste = String(employee.poste || "").toLowerCase();
    return {
      account: {
        role: poste.includes("adjoint") ? "dga" : "dg",
        department: null,
        positionLevel: "executive",
        positionCode: "executive",
        scope: "dcenergy",
      },
    };
  }
  if (positionLevel === "administrator") {
    return {
      account: {
        role: "administrateur",
        department: null,
        positionLevel: "administrator",
        positionCode: null,
        scope: "dcenergy",
      },
    };
  }
  if (!department || !ROLE_FOR_DEPARTMENT[department]) {
    return { error: "La direction de l'employé ne permet pas de déterminer le rôle du compte." };
  }
  if (positionLevel === "director") {
    const expected = DIRECTOR_CODE_FOR_DEPARTMENT[department];
    if (!expected || code !== expected) {
      return { error: "Le code de poste du directeur ne correspond pas à sa direction." };
    }
  } else if (positionLevel === "employee") {
    if (code && code !== "employee") {
      return { error: "Un employé doit utiliser le code de poste employee." };
    }
  } else if (positionLevel === "specialist") {
    if (code && code !== "specialist") {
      return { error: "Un spécialiste doit utiliser le code de poste specialist." };
    }
  } else {
    return { error: "Niveau de poste de l'employé non reconnu." };
  }
  return {
    account: {
      role: ROLE_FOR_DEPARTMENT[department],
      department,
      positionLevel,
      positionCode: positionLevel === "employee"
        ? "employee"
        : positionLevel === "specialist"
          ? "specialist"
          : code,
      scope: "dcenergy",
    },
  };
}

function normalizeScope(scope: unknown) {
  return String(scope || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

Deno.serve(async (req) => {
  // Handle browser CORS preflight requests.
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      status: 200,
      headers: corsHeaders,
    });
  }

  if (req.method !== "POST") {
    return json({ ok: false, error: "Méthode refusée." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const authHeader = req.headers.get("Authorization") || "";
  if (!supabaseUrl || !anonKey || !serviceKey || !authHeader) {
    return json({ ok: false, error: "Configuration du serveur incomplète." }, 500);
  }

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) return json({ ok: false, error: "Session invalide." }, 401);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerProfile, error: callerProfileError } = await admin
    .from("profiles")
    .select("role, actif")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (callerProfileError) return json({ ok: false, error: callerProfileError.message }, 500);
  if (!callerProfile || callerProfile.actif !== true) {
    return json({ ok: false, error: "Compte inactif ou introuvable." }, 403);
  }
  const isAdmin = callerProfile.role === "administrateur";
  const canLinkEmployeeAccounts = isAdmin || callerProfile.role === "rh";

  let parsedBody: unknown;
  try {
    parsedBody = await req.json();
  } catch {
    return json({ ok: false, error: "Corps de requête JSON invalide." }, 400);
  }
  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return json({ ok: false, error: "Corps de requête invalide." }, 400);
  }
  const body = parsedBody as Record<string, unknown>;
  const action = String(body.action || "");

  if (action === "list_accounts") {
    if (!canLinkEmployeeAccounts) {
      return json({ ok: false, error: "Seuls l'administrateur et les RH peuvent consulter les comptes pour les rattacher aux dossiers employés." }, 403);
    }
    const { data: accounts, error: accountsError } = await admin
      .from("profiles")
      .select("id, employee_id, email, full_name, role, department, position_level, manager_id, scope, actif, created_at")
      .order("created_at", { ascending: true });
    if (accountsError) return json({ ok: false, error: accountsError.message }, 500);
    return json({ ok: true, accounts: accounts || [] });
  }

  // Any active account may change its own password; only the administrator skips the current password.
  if (action === "change_own_password") {
    const password = String(body.password || "");
    const passwordConfirm = String(body.passwordConfirm || "");
    const oldPassword = String(body.oldPassword || "");
    if (password.length < 6) {
      return json({ ok: false, error: "Le nouveau mot de passe doit contenir au moins 6 caractères." }, 400);
    }
    if (password !== passwordConfirm) {
      return json({ ok: false, error: "La confirmation ne correspond pas au nouveau mot de passe." }, 400);
    }
    if (!isAdmin) {
      if (!oldPassword) return json({ ok: false, error: "Saisissez votre mot de passe actuel." }, 400);
      if (oldPassword === password) {
        return json({ ok: false, error: "Le nouveau mot de passe doit être différent de l'actuel." }, 400);
      }
      const checker = createClient(supabaseUrl, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error: checkError } = await checker.auth.signInWithPassword({
        email: userData.user.email || "",
        password: oldPassword,
      });
      if (checkError) return json({ ok: false, error: "Mot de passe actuel incorrect." }, 400);
      await checker.auth.signOut();
    }
    const { error: updateError } = await admin.auth.admin.updateUserById(userData.user.id, { password });
    if (updateError) return json({ ok: false, error: updateError.message }, 400);
    return json({ ok: true });
  }

  if (!ACCOUNT_MANAGEMENT_ROLES.has(callerProfile.role)) {
    return json({
      ok: false,
      error: "Vous n'avez pas les autorisations nécessaires pour gérer les comptes.",
    }, 403);
  }

  function getTarget(profileId: string) {
    return admin
      .from("profiles")
      .select("id, role, department, position_level, manager_id, scope, actif, employee_id")
      .eq("id", profileId)
      .maybeSingle();
  }

  async function validateAssignment(input: {
    role: string;
    department: string | null;
    positionLevel: string;
    managerId: string | null;
    scope: string;
    profileId?: string;
  }): Promise<string | null> {
    if (!ALLOWED_ROLES.has(input.role) || !POSITIONS.has(input.positionLevel)) {
      return "Rôle ou niveau de poste non valide.";
    }
    if (input.department !== null && !DEPARTMENTS.has(input.department)) {
      return "Direction non valide.";
    }
    if (!["dcenergy", "groupe"].includes(normalizeScope(input.scope))) {
      return "Périmètre non valide.";
    }
    if (normalizeScope(input.scope) === "groupe" && !["secretariat_general", "rh"].includes(input.role)) {
      return "Le périmètre Groupe est réservé au Secrétariat général et aux Ressources humaines.";
    }
    if (input.role === "administrateur" && (input.positionLevel !== "administrator" || input.department !== null || input.managerId)) {
      return "Un administrateur doit être sans direction ni responsable.";
    }
    if ((input.role === "dg" || input.role === "dga") && (input.positionLevel !== "executive" || input.department !== null)) {
      return "La Direction Générale doit être au niveau exécutif et sans direction.";
    }
    if (input.role !== "administrateur" && input.role !== "dg" && input.role !== "dga" && !input.department) {
      return "La direction est obligatoire pour ce compte.";
    }
    if (DEPARTMENT_FOR_ROLE[input.role] && input.department !== DEPARTMENT_FOR_ROLE[input.role]) {
      return "La direction doit correspondre au rôle fonctionnel.";
    }
    if (input.managerId) {
      if (input.managerId === input.profileId) return "Un compte ne peut pas être son propre responsable.";
      const { data: manager, error } = await admin
        .from("profiles")
        .select("id, role, department, position_level, scope, actif")
        .eq("id", input.managerId)
        .maybeSingle();
      if (error) return `Impossible de vérifier le responsable : ${error.message}`;
      if (!manager || manager.actif === false || !["director", "executive"].includes(manager.position_level)) {
        return "Le responsable doit être un compte actif de niveau directeur ou exécutif.";
      }
      if (input.role === "dga" && manager.role !== "dg") return "Le DGA doit être rattaché au DG.";
      if (input.positionLevel === "director" && manager.position_level !== "executive") {
        return "Un directeur de département doit être rattaché à un compte exécutif.";
      }
      if (normalizeScope(manager.scope) !== normalizeScope(input.scope)) return "Le responsable doit avoir le même périmètre.";
      if (manager.position_level === "director" && manager.department !== input.department) {
        return "Le responsable doit appartenir à la même direction.";
      }
    }
    return null;
  }

  function employeeApprovalError(
    employee: {
      statut_validation_dg?: string | null;
      controle_valide_par?: string | null;
      controle_valide_le?: string | null;
      valide_par_dg?: string | null;
      date_validation_dg?: string | null;
      approval_exempt?: boolean | null;
      approval_exempt_by?: string | null;
      approval_exempt_at?: string | null;
      approval_exempt_reason?: string | null;
    },
    allowAdminExemption: boolean,
  ): { message: string; status: number } | null {
    if (employee.approval_exempt === true) {
      if (!allowAdminExemption) {
        return {
          message: "Seul l'administrateur peut utiliser un dossier exempté du circuit de validation.",
          status: 403,
        };
      }
      if (
        !employee.approval_exempt_by?.trim() ||
        !employee.approval_exempt_at?.trim() ||
        !employee.approval_exempt_reason?.trim()
      ) {
        return {
          message: "La justification et la traçabilité de l'exemption administrateur sont incomplètes.",
          status: 400,
        };
      }
      return null;
    }

    if (employee.statut_validation_dg !== "valide") {
      return {
        message: "Le compte ne peut être créé ou activé qu'après validation par le DG/DGA.",
        status: 400,
      };
    }
    if (
      !employee.controle_valide_par?.trim() ||
      !employee.controle_valide_le?.trim()
    ) {
      return {
        message: "La vérification du Contrôle Interne n'est pas enregistrée.",
        status: 400,
      };
    }
    if (
      !employee.valide_par_dg?.trim() ||
      !employee.date_validation_dg?.trim()
    ) {
      return {
        message: "La validation du DG/DGA n'est pas enregistrée.",
        status: 400,
      };
    }
    return null;
  }

  async function hasOtherActiveAdministrator(profileId: string): Promise<boolean> {
    const { count, error } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "administrateur")
      .eq("actif", true)
      .neq("id", profileId);
    if (error) throw error;
    return (count || 0) > 0;
  }

  if (action === "admin_create_employee_account") {
    if (!isAdmin) {
      return json({
        ok: false,
        error: "Seul l'administrateur peut créer un employé avec exemption d'approbation.",
      }, 403);
    }

    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const person = String(body.person || "").trim();
    const poste = String(body.poste || "").trim();
    const role = String(body.role || "");
    const department = typeof body.department === "string"
      ? body.department
      : null;
    const positionLevel = String(body.positionLevel || "");
    const positionCode = String(body.positionCode || "");
    const managerId = typeof body.managerId === "string" && body.managerId
      ? body.managerId
      : null;
    const scope = String(body.scope || "dcenergy");
    const dateEmbauche = String(body.dateEmbauche || "");
    const typeContrat = String(body.typeContrat || "");
    const service = String(body.service || department || "");
    const reason = String(body.reason || "").trim();

    const salaireBase =
      body.salaireBase === null || body.salaireBase === undefined || body.salaireBase === ""
        ? null
        : Number(body.salaireBase);

    const allowedPositionCodes = new Set([
      "employee",
      "directeur_achats",
      "directeur_comptabilite",
      "responsable_controle_interne",
      "directeur_commercial",
      "directeur_operations",
      "directeur_projets_marches",
      "secretaire_general",
      "responsable_rh",
      "specialist",
    ]);

    const expectedPositionByDepartment: Record<string, string> = {
      achats: "directeur_achats",
      comptabilite: "directeur_comptabilite",
      controle: "responsable_controle_interne",
      commercial: "directeur_commercial",
      operations: "directeur_operations",
      projets_marches: "directeur_projets_marches",
      secretariat_general: "secretaire_general",
      rh: "responsable_rh",
    };

    if (
      !email ||
      !person ||
      !poste ||
      password.length < 6 ||
      !department ||
      !positionCode ||
      !reason
    ) {
      return json({
        ok: false,
        error: "Nom, poste, email, mot de passe, direction, code de poste et motif d'exception sont requis.",
      }, 400);
    }

    if (role === "administrateur") {
      return json({
        ok: false,
        error: "Utilisez la création de compte administrateur pour les comptes système. Un compte administrateur ne peut pas être créé comme employé.",
      }, 400);
    }

    if (!allowedPositionCodes.has(positionCode)) {
      return json({ ok: false, error: "Code de poste non valide." }, 400);
    }

    if (
      positionLevel === "director" &&
      expectedPositionByDepartment[department] !== positionCode
    ) {
      return json({
        ok: false,
        error: "Le code de poste ne correspond pas à la direction sélectionnée.",
      }, 400);
    }

    if (
      positionLevel === "employee" && positionCode !== "employee"
    ) {
      return json({
        ok: false,
        error: "Un employé doit utiliser le code de poste employee.",
      }, 400);
    }

    if (
      positionLevel === "specialist" && positionCode !== "specialist"
    ) {
      return json({
        ok: false,
        error: "Un spécialiste doit utiliser le code de poste specialist.",
      }, 400);
    }

    if (
      dateEmbauche &&
      !/^\d{4}-\d{2}-\d{2}$/.test(dateEmbauche)
    ) {
      return json({ ok: false, error: "Date d'embauche non valide." }, 400);
    }

    if (
      salaireBase !== null &&
      (!Number.isFinite(salaireBase) || salaireBase < 0)
    ) {
      return json({ ok: false, error: "Salaire de base non valide." }, 400);
    }

    const assignmentError = await validateAssignment({
      role,
      department,
      positionLevel,
      managerId,
      scope,
    });

    if (assignmentError) {
      return json({ ok: false, error: assignmentError }, 400);
    }

    // Read the shared DC Energy configuration.
    // This keeps the annual leave balance consistent with the HR workflow.
    const { data: configSetting, error: configError } = await admin
      .from("parametres_groupe")
      .select("valeur")
      .eq("cle", "dce_app_config")
      .maybeSingle();

    if (configError) {
      return json({
        ok: false,
        error: `Impossible de lire la configuration de l'application : ${configError.message}`,
      }, 400);
    }

    let soldeConges = 26;

    if (configSetting?.valeur) {
      try {
        const appConfig = JSON.parse(configSetting.valeur);
        const configuredDays = Number(appConfig.congesAnnuelsJours);

        if (Number.isFinite(configuredDays) && configuredDays >= 0) {
          soldeConges = configuredDays;
        }
      } catch {
        // Keep the application default of 26 days.
      }
    }

    // 1. Generate a unique employee reference, matching the HR workflow.
    const prefix = "EMP-2026-";
    const refPattern = /^EMP-2026-(\d+)$/;
    let maxRefNumber = 0;

    const { data: existingRefs, error: refsError } = await admin
      .from("employes")
      .select("ref")
      .ilike("ref", `${prefix}%`);

    if (refsError) {
      return json({
        ok: false,
        error: `Impossible de générer la référence employé : ${refsError.message}`,
      }, 400);
    }

    (existingRefs || []).forEach((row: { ref: string | null }) => {
      const match = String(row.ref || "").match(refPattern);
      if (match) {
        maxRefNumber = Math.max(maxRefNumber, Number(match[1]));
      }
    });

    // 2. Insert the employee record, retrying reference collisions up to six times.
    let employee: { id: string; ref: string } | null = null;
    let employeeError: { message: string; code?: string } | null = null;

    for (let attempt = 0; attempt < 6; attempt++) {
      const employeeRef =
        prefix + String(maxRefNumber + 1).padStart(4, "0");

      const { data, error } = await admin
        .from("employes")
        .insert({
          ref: employeeRef,
          nom: person,
          poste,
          filiale: "DC Energy",
          date_embauche: dateEmbauche || new Date().toISOString().slice(0, 10),
          salaire_base: salaireBase,
          solde_conges: soldeConges,
          type_contrat: typeContrat || null,
          service: service || null,
          department,
          position_level: positionLevel,
          position_code: positionCode,

          // This is an Admin exception, NOT DG approval.
          statut_validation_dg: null,
          valide_par_dg: null,
          date_validation_dg: null,
          controle_valide_par: null,
          controle_valide_le: null,

          approval_exempt: true,
          approval_exempt_by: userData.user.id,
          approval_exempt_at: new Date().toISOString(),
          approval_exempt_reason: reason,

          // Record the administrator's profile as the application-record owner.
          created_by_profile_id: userData.user.id,
          last_action_by_profile_id: userData.user.id,

          cree_par: userData.user.email || userData.user.id,
          date_creation: new Date().toISOString(),
        })
        .select("id, ref")
        .single();

      if (!error && data) {
        employee = data;
        employeeError = null;
        break;
      }

      employeeError = error;

      if (error?.code !== "23505") break;

      maxRefNumber++;
    }

    if (!employee || employeeError) {
      return json({
        ok: false,
        error: `Création du dossier employé impossible : ${
          employeeError?.message || "Aucun dossier créé après six tentatives."
        }`,
      }, 400);
    }

    const { data: created, error: authError } =
      await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });

    if (authError || !created.user) {
      const { error: cleanupError } = await admin
        .from("employes")
        .delete()
        .eq("id", employee.id);

      return json({
        ok: false,
        error:
          `Création du compte Auth impossible : ${authError?.message || "Utilisateur non créé."}` +
          (cleanupError
            ? ` Le dossier employé doit être supprimé manuellement : ${cleanupError.message}`
            : ""),
      }, 400);
    }

    const { error: profileError } = await admin
      .from("profiles")
      .insert({
        id: created.user.id,
        employee_id: employee.id,
        email,
        full_name: person,
        role,
        department,
        position_level: positionLevel,
        position_code: positionCode,
        manager_id: managerId,
        scope,
        actif: true,
      });

    if (profileError) {
      const { error: authCleanupError } =
        await admin.auth.admin.deleteUser(created.user.id);

      const { error: employeeCleanupError } = await admin
        .from("employes")
        .delete()
        .eq("id", employee.id);

      let cleanupMessage = "";

      if (authCleanupError) {
        cleanupMessage +=
          ` Suppression manuelle du compte Auth nécessaire : ${authCleanupError.message}.`;
      }

      if (employeeCleanupError) {
        cleanupMessage +=
          ` Suppression manuelle du dossier employé nécessaire : ${employeeCleanupError.message}.`;
      }

      return json({
        ok: false,
        error: `Création du profil impossible : ${profileError.message}.${cleanupMessage}`,
      }, 400);
    }

    return json({
      ok: true,
      employeeId: employee.id,
      profileId: created.user.id,
      approvalExempt: true,
    });
  }

  if (action === "create_from_employee") {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const employeeId = String(body.employeeId || "");
    if (!employeeId) return json({ ok: false, error: "Dossier employé requis." }, 400);
    if (!email || password.length < 6) {
      return json({ ok: false, error: "Email et mot de passe (6 caractères minimum) sont requis." }, 400);
    }
    const { data: employeeRecord, error: employeeError } = await admin
      .from("employes")
      .select("id, nom, poste, filiale, department, service, position_level, position_code, statut_validation_dg, controle_valide_par, controle_valide_le, valide_par_dg, date_validation_dg, approval_exempt, approval_exempt_by, approval_exempt_at, approval_exempt_reason")
      .eq("id", employeeId)
      .maybeSingle();
    if (employeeError) return json({ ok: false, error: employeeError.message }, 500);
    if (!employeeRecord) return json({ ok: false, error: "Dossier employé introuvable." }, 404);
    if (normalizeScope(employeeRecord.filiale) !== "dcenergy") {
      return json({ ok: false, error: "Ce dossier n'appartient pas à DC Energy." }, 403);
    }
    const approvalError = employeeApprovalError(employeeRecord, isAdmin);
    if (approvalError) return json({ ok: false, error: approvalError.message }, approvalError.status);
    const person = String(employeeRecord.nom || "").trim();
    if (!person) return json({ ok: false, error: "Le dossier employé n'a pas de nom." }, 400);
    const { data: linkedProfile, error: linkedProfileError } = await admin
      .from("profiles")
      .select("id")
      .eq("employee_id", employeeRecord.id)
      .maybeSingle();
    if (linkedProfileError) return json({ ok: false, error: linkedProfileError.message }, 500);
    if (linkedProfile) return json({ ok: false, error: "Un compte est déjà lié à cet employé." }, 409);
    const { data: emailTaken, error: emailTakenError } = await admin
      .from("profiles")
      .select("id")
      .eq("email", email)
      .maybeSingle();
    if (emailTakenError) return json({ ok: false, error: emailTakenError.message }, 500);
    if (emailTaken) return json({ ok: false, error: "Un compte utilise déjà cet email." }, 409);

    const derived = deriveAccountFromEmployee(employeeRecord);
    if (!derived.account) return json({ ok: false, error: derived.error || "Dossier employé incomplet." }, 400);
    if (derived.account.role === "administrateur" && !isAdmin) {
      return json({ ok: false, error: "Seul l'administrateur peut créer un autre compte administrateur." }, 403);
    }
    let managerId: string | null = null;
    if (derived.account.role === "dga" || derived.account.positionLevel === "director") {
      const { data: dg, error: dgError } = await admin
        .from("profiles")
        .select("id")
        .eq("role", "dg")
        .eq("actif", true)
        .limit(1)
        .maybeSingle();
      if (dgError) return json({ ok: false, error: dgError.message }, 500);
      if (!dg) return json({ ok: false, error: "Aucun DG actif pour rattacher ce compte." }, 400);
      managerId = dg.id;
    } else if (derived.account.positionLevel === "employee" || derived.account.positionLevel === "specialist") {
      const { data: director, error: directorError } = await admin
        .from("profiles")
        .select("id")
        .eq("department", derived.account.department)
        .eq("position_level", "director")
        .eq("actif", true)
        .limit(1)
        .maybeSingle();
      if (directorError) return json({ ok: false, error: directorError.message }, 500);
      managerId = director?.id || null;
      if (!managerId) {
        const { data: dg, error: dgError } = await admin
          .from("profiles")
          .select("id")
          .eq("role", "dg")
          .eq("actif", true)
          .limit(1)
          .maybeSingle();
        if (dgError) return json({ ok: false, error: dgError.message }, 500);
        managerId = dg?.id || null;
      }
    }
    const assignmentError = await validateAssignment({
      role: derived.account.role,
      department: derived.account.department,
      positionLevel: derived.account.positionLevel,
      managerId,
      scope: derived.account.scope,
    });
    if (assignmentError) return json({ ok: false, error: assignmentError }, 400);

    const { data: created, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error || !created.user) return json({ ok: false, error: error?.message || "Création du compte impossible." }, 400);
    const { error: profileError } = await admin.from("profiles").upsert({
      id: created.user.id,
      email,
      full_name: person,
      role: derived.account.role,
      department: derived.account.department,
      position_level: derived.account.positionLevel,
      position_code: derived.account.positionCode,
      manager_id: managerId,
      scope: derived.account.scope,
      actif: true,
      employee_id: employeeRecord.id,
    });
    if (profileError) {
      const { error: cleanupError } = await admin.auth.admin.deleteUser(created.user.id);
      const duplicateEmployee = profileError.code === "23505";
      const message = duplicateEmployee
        ? "Un compte est déjà lié à cet employé."
        : `Création du profil impossible : ${profileError.message}`;
      const cleanupMessage = cleanupError
        ? ` Le compte Auth doit être supprimé manuellement : ${cleanupError.message}`
        : "";
      return json({ ok: false, error: `${message}${cleanupMessage}` }, duplicateEmployee ? 409 : 400);
    }
    return json({ ok: true, employeeId: employeeRecord.id, profileId: created.user.id });
  }

  if (action === "link_existing_employee") {
    if (!canLinkEmployeeAccounts) {
      return json({ ok: false, error: "Seuls l'administrateur et les RH peuvent rattacher un compte à un dossier employé." }, 403);
    }

    const profileId = String(body.profileId || "");
    const employeeId = String(body.employeeId || "");
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(profileId) || !uuidPattern.test(employeeId)) {
      return json({ ok: false, error: "Identifiant de compte ou de dossier employé invalide." }, 400);
    }

    const { data: targetProfile, error: targetProfileError } = await admin
      .from("profiles")
      .select("id, employee_id, email, full_name")
      .eq("id", profileId)
      .maybeSingle();
    if (targetProfileError) return json({ ok: false, error: targetProfileError.message }, 500);
    if (!targetProfile) return json({ ok: false, error: "Compte introuvable." }, 404);
    if (targetProfile.employee_id) {
      return json({ ok: false, error: "Ce compte est déjà rattaché à un dossier employé." }, 409);
    }

    const { data: employeeRecord, error: employeeError } = await admin
      .from("employes")
      .select("id, filiale, statut_validation_dg, controle_valide_par, controle_valide_le, valide_par_dg, date_validation_dg, approval_exempt, approval_exempt_by, approval_exempt_at, approval_exempt_reason")
      .eq("id", employeeId)
      .maybeSingle();
    if (employeeError) return json({ ok: false, error: employeeError.message }, 500);
    if (!employeeRecord) return json({ ok: false, error: "Dossier employé introuvable." }, 404);
    if (normalizeScope(employeeRecord.filiale) !== "dcenergy") {
      return json({ ok: false, error: "Ce dossier n'appartient pas à DC Energy." }, 403);
    }
    const approvalError = employeeApprovalError(employeeRecord, isAdmin);
    if (approvalError) return json({ ok: false, error: approvalError.message }, approvalError.status);

    const { data: linkedProfile, error: linkedProfileError } = await admin
      .from("profiles")
      .select("id")
      .eq("employee_id", employeeId)
      .maybeSingle();
    if (linkedProfileError) return json({ ok: false, error: linkedProfileError.message }, 500);
    if (linkedProfile) {
      return json({ ok: false, error: "Ce dossier employé est déjà rattaché à un autre compte." }, 409);
    }

    const { data: updatedProfile, error: updateError } = await admin
      .from("profiles")
      .update({ employee_id: employeeId })
      .eq("id", profileId)
      .is("employee_id", null)
      .select("id")
      .maybeSingle();
    if (updateError) {
      if (updateError.code === "23505") {
        return json({ ok: false, error: "Ce dossier employé est déjà rattaché à un autre compte." }, 409);
      }
      return json({ ok: false, error: updateError.message }, 500);
    }
    if (!updatedProfile) {
      return json({ ok: false, error: "Le compte a été modifié entre-temps. Actualisez la page puis réessayez." }, 409);
    }

    return json({ ok: true, profileId, employeeId });
  }

  if (action === "create") {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const role = String(body.role || "");
    const person = String(body.person || "").trim();
    if (!isAdmin || role !== "administrateur") {
      return json({
        ok: false,
        error: "La création directe est réservée à un compte administrateur système. Les autres comptes nécessitent un dossier employé validé ou la création conjointe réservée à l'administrateur.",
      }, 403);
    }
    const department = typeof body.department === "string" ? body.department : null;
    const positionLevel = String(body.positionLevel || "");
    const managerId = typeof body.managerId === "string" && body.managerId ? body.managerId : null;
    const scope = String(body.scope || "dcenergy");
    if (!email || !person || password.length < 6) {
      return json({ ok: false, error: "Nom, email et mot de passe (6 caractères minimum) sont requis." }, 400);
    }
    const assignmentError = await validateAssignment({ role, department, positionLevel, managerId, scope });
    if (assignmentError) return json({ ok: false, error: assignmentError }, 400);

    const { data: created, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error || !created.user) return json({ ok: false, error: error?.message || "Création du compte impossible." }, 400);
    const { error: profileError } = await admin.from("profiles").upsert({
      id: created.user.id,
      email,
      full_name: person,
      role,
      department,
      position_level: positionLevel,
      manager_id: managerId,
      scope,
      actif: true,
    });
    if (profileError) {
      const { error: cleanupError } = await admin.auth.admin.deleteUser(created.user.id);
      const cleanupMessage = cleanupError
        ? ` Le compte Auth doit être supprimé manuellement : ${cleanupError.message}`
        : "";
      return json({
        ok: false,
        error: `Création du profil impossible : ${profileError.message}.${cleanupMessage}`,
      }, 400);
    }
    return json({ ok: true });
  }

  if (action === "update_email") {
    if (!isAdmin) {
      return json({ ok: false, error: "Seul l'administrateur peut modifier une adresse e-mail." }, 403);
    }
    const profileId = String(body.profileId || "");
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profileId)) {
      return json({ ok: false, error: "Identifiant de compte invalide." }, 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ ok: false, error: "Adresse e-mail invalide." }, 400);
    }
    const { data: target, error: targetError } = await admin
      .from("profiles")
      .select("id, email")
      .eq("id", profileId)
      .maybeSingle();
    if (targetError) return json({ ok: false, error: targetError.message }, 500);
    if (!target) return json({ ok: false, error: "Compte introuvable." }, 404);
    const previousEmail = String(target.email || "").trim().toLowerCase();
    if (previousEmail === email) {
      return json({ ok: false, error: "Cette adresse est déjà celle de ce compte." }, 400);
    }
    const { data: taken, error: takenError } = await admin
      .from("profiles")
      .select("id")
      .eq("email", email)
      .neq("id", profileId)
      .maybeSingle();
    if (takenError) return json({ ok: false, error: takenError.message }, 500);
    if (taken) {
      return json({ ok: false, error: "Cette adresse e-mail est déjà utilisée par un autre compte." }, 409);
    }

    const { data: updated, error: authError } = await admin.auth.admin.updateUserById(profileId, {
      email,
      email_confirm: true,
    });
    if (authError || !updated?.user || String(updated.user.email || "").toLowerCase() !== email) {
      const message = /already|registered|exists|duplicate/i.test(authError?.message || "")
        ? "Cette adresse e-mail est déjà utilisée par un autre compte."
        : authError?.message || "La mise à jour de l'adresse e-mail a été refusée.";
      return json({ ok: false, error: message }, authError ? 400 : 500);
    }
    if (!updated.user.email_confirmed_at) {
      if (previousEmail) {
        await admin.auth.admin.updateUserById(profileId, { email: previousEmail, email_confirm: true });
      }
      return json({ ok: false, error: "L'adresse n'a pas pu être confirmée." }, 400);
    }

    const { error: profileError } = await admin.from("profiles").update({ email }).eq("id", profileId);
    if (profileError) {
      if (previousEmail) {
        await admin.auth.admin.updateUserById(profileId, { email: previousEmail, email_confirm: true });
      }
      return json({ ok: false, error: `Mise à jour du profil impossible : ${profileError.message}` }, 400);
    }
    return json({ ok: true, email });
  }

  if (action === "reset_password" || action === "update_profile" || action === "set_active") {
    const profileId = String(body.profileId || "");
    if (!profileId) return json({ ok: false, error: "Identifiant de compte requis." }, 400);
    if (profileId === userData.user.id) {
      return json({ ok: false, error: "Vous ne pouvez pas modifier votre propre compte ici." }, 400);
    }

    const { data: target, error: targetError } = await getTarget(profileId);
    if (targetError) return json({ ok: false, error: targetError.message }, 500);
    if (!target) return json({ ok: false, error: "Compte introuvable." }, 404);
    if (target.role === "administrateur" && !isAdmin) {
      return json({
        ok: false,
        error: "Seul l'administrateur peut modifier un compte administrateur.",
      }, 403);
    }

    if (action === "reset_password") {
      if (!isAdmin) {
        return json({ ok: false, error: "Seul l'administrateur peut définir le mot de passe d'un autre compte." }, 403);
      }
      const password = String(body.password || "");
      const passwordConfirm = String(body.passwordConfirm || "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profileId)) {
        return json({ ok: false, error: "Identifiant de compte invalide." }, 400);
      }
      if (password.length < 6) {
        return json({
          ok: false,
          error: "Le mot de passe doit contenir au moins 6 caractères.",
        }, 400);
      }
      if (password !== passwordConfirm) {
        return json({ ok: false, error: "La confirmation ne correspond pas au nouveau mot de passe." }, 400);
      }

      const { data: updated, error } = await admin.auth.admin.updateUserById(profileId, { password });
      if (error || !updated?.user) {
        return json({
          ok: false,
          error: error?.message || "La mise à jour du mot de passe a été refusée par Supabase Auth.",
        }, 400);
      }
      return json({ ok: true });
    }

    if (action === "set_active") {
      if (typeof body.actif !== "boolean") {
        return json({ ok: false, error: "Le statut actif/inactif doit être indiqué." }, 400);
      }
      const actif = body.actif === true;
      if (actif) {
        if (!target.employee_id) {
          if (!isAdmin || target.role !== "administrateur") {
            return json({
              ok: false,
              error: "Un compte sans dossier employé ne peut pas être activé sans l'intervention de l'administrateur.",
            }, 403);
          }
        } else {
          const { data: employeeRecord, error: employeeError } = await admin
            .from("employes")
            .select("statut_validation_dg, controle_valide_par, controle_valide_le, valide_par_dg, date_validation_dg, approval_exempt, approval_exempt_by, approval_exempt_at, approval_exempt_reason")
            .eq("id", target.employee_id)
            .maybeSingle();
          if (employeeError) return json({ ok: false, error: employeeError.message }, 500);
          if (!employeeRecord) return json({ ok: false, error: "Dossier employé introuvable." }, 404);
          const approvalError = employeeApprovalError(employeeRecord, isAdmin);
          if (approvalError) return json({ ok: false, error: approvalError.message }, approvalError.status);
        }
      }
      if (!actif && target.role === "administrateur") {
        try {
          if (!(await hasOtherActiveAdministrator(profileId))) {
            return json({ ok: false, error: "Impossible de désactiver le dernier administrateur actif." }, 400);
          }
        } catch (error) {
          return json({ ok: false, error: `Vérification des administrateurs impossible : ${String(error)}` }, 500);
        }
      }
      const { error } = await admin.from("profiles").update({ actif }).eq("id", profileId);
      if (error) return json({ ok: false, error: error.message }, 400);
      return json({ ok: true });
    }

    const role = typeof body.role === "string" ? body.role : target.role;
    if (role === "administrateur" && !isAdmin) {
      return json({
        ok: false,
        error: "Seul l'administrateur peut attribuer le rôle administrateur.",
      }, 403);
    }
    const department = Object.hasOwn(body, "department")
      ? (typeof body.department === "string" ? body.department : null)
      : target.department;
    const positionLevel = typeof body.positionLevel === "string" ? body.positionLevel : target.position_level;
    const managerId = Object.hasOwn(body, "managerId")
      ? (typeof body.managerId === "string" && body.managerId ? body.managerId : null)
      : target.manager_id;
    const scope = typeof body.scope === "string" ? body.scope : target.scope || "dcenergy";
    const assignmentError = await validateAssignment({
      role,
      department,
      positionLevel,
      managerId,
      scope,
      profileId,
    });
    if (assignmentError) return json({ ok: false, error: assignmentError }, 400);
    if (target.role === "administrateur" && role !== "administrateur") {
      try {
        if (!(await hasOtherActiveAdministrator(profileId))) {
          return json({ ok: false, error: "Impossible de retirer le dernier administrateur actif." }, 400);
        }
      } catch (error) {
        return json({ ok: false, error: `Vérification des administrateurs impossible : ${String(error)}` }, 500);
      }
    }
    const { error } = await admin.from("profiles").update({
      role,
      department,
      position_level: positionLevel,
      manager_id: managerId,
      scope,
    }).eq("id", profileId);
    if (error) return json({ ok: false, error: error.message }, 400);
    return json({ ok: true });
  }

  return json({ ok: false, error: "Action inconnue." }, 400);
});
