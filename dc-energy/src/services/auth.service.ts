import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import type { AppRole, UserProfile } from "@/types/auth";

const PROFILE_COLUMNS = "id, employee_id, email, full_name, role, department, position_level, manager_id, scope, actif";
const LEGACY_PROFILE_COLUMNS = "id, email, full_name, role, scope, actif";

function asProfile(row: {
  id: string;
  employee_id?: string | null;
  email?: string | null;
  full_name: string | null;
  role: string;
  department?: string | null;
  position_level?: string | null;
  manager_id?: string | null;
  scope: string | null;
  actif: boolean | null;
}): UserProfile {
  return {
    id: row.id,
    employee_id: row.employee_id || null,
    email: row.email || null,
    full_name: row.full_name,
    role: row.role as AppRole,
    department: (row.department || null) as UserProfile["department"],
    position_level: (row.position_level || null) as UserProfile["position_level"],
    manager_id: row.manager_id || null,
    scope: row.scope,
    actif: row.actif !== false,
  };
}

export async function signInWithPassword(email: string, password: string): Promise<User> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
  if (!data.user) throw new Error("Connexion réussie, mais aucun utilisateur n'a été renvoyé.");
  return data.user;
}

export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/** Loads the DC Energy profile for the signed-in Auth user. One query, shared by the context. */
export async function fetchProfile(userId: string): Promise<UserProfile | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", userId)
    .maybeSingle();
  if (error && /department|employee_id|position_level|manager_id|schema cache/i.test(error.message)) {
    const legacy = await supabase
      .from("profiles")
      .select(LEGACY_PROFILE_COLUMNS)
      .eq("id", userId)
      .maybeSingle();
    if (legacy.error) throw legacy.error;
    return legacy.data ? asProfile(legacy.data) : null;
  }
  if (error) throw error;
  return data ? asProfile(data) : null;
}
