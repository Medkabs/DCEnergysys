export type AppRole =
  | "administrateur"
  | "dg"
  | "dga"
  | "achats"
  | "comptable"
  | "comptabilite"
  | "controle"
  | "commercial"
  | "operations"
  | "directeur_operations"
  | "projets_marches"
  | "secretariat_general"
  | "rh"
  | "transitaire";

export type Department =
  | "achats"
  | "comptabilite"
  | "controle"
  | "commercial"
  | "operations"
  | "projets_marches"
  | "secretariat_general"
  | "rh"
  | "transitaire";

export type PositionLevel = "administrator" | "executive" | "director" | "employee" | "specialist";

export interface UserProfile {
  id: string;
  employee_id?: string | null;
  email: string | null;
  full_name: string | null;
  role: AppRole;
  department: Department | null;
  position_level: PositionLevel | null;
  manager_id: string | null;
  scope: string | null;
  actif: boolean;
}

export interface AuthContextType {
  user: import("@supabase/supabase-js").User | null;
  profile: UserProfile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}
