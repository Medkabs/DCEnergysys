import { DATA } from "@/store/data";
import { currentProfile } from "@/store/session";

/** Resolve the logged-in user's linked employee dossier (profiles.employee_id → employes). */
export function currentEmployee(): any | null {
  const profile = currentProfile();
  const id = profile?.employee_id;
  if (!id) return null;
  return (DATA.employes || []).find((e: any) => e.id === id) || null;
}

export function profileForEmploye(employe: any): any | null {
  if (!employe?.id) return null;
  return (DATA.profilesComptes || []).find(
    (p: any) => p.employee_id === employe.id && p.actif !== false,
  ) || null;
}

export function joursRestants(dateIso: string | null | undefined): number | null {
  if (!dateIso) return null;
  const t = new Date(dateIso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.round((t - Date.now()) / 86400000);
}
