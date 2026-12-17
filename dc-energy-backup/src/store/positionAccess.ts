/**
 * Directeur vs employé — accès et périmètre des dossiers
 * pour Achats, Commercial, Opérations, Comptabilité, Transitaire,
 * RH, Projets & Marchés et Secrétariat général.
 */
import { DATA } from "@/store/data";
import { canPerformAs, currentPerson, currentProfile, currentRole, getSession } from "@/store/session";
import type { PositionLevel } from "@/types/auth";
import { toast } from "@/lib/ui";

const DOMAIN_DIRS = new Set([
  "achats", "commercial", "operations", "comptable",
  "rh", "projets_marches", "secretariat_general",
]);

export function isDirectorPosition(level?: PositionLevel | null): boolean {
  return level === "director" || level === "executive" || level === "administrator";
}

export function isEmployeePosition(level?: PositionLevel | null): boolean {
  return level === "employee" || level === "specialist";
}

export function currentIsDirector(): boolean {
  return isDirectorPosition(currentRole()?.positionLevel);
}

export function currentIsDomainEmployee(): boolean {
  const role = currentRole();
  if (!role || !DOMAIN_DIRS.has(role.direction)) return false;
  return isEmployeePosition(role.positionLevel);
}

/** Directeurs (et admin/DG agissant pour) peuvent modifier les paramètres métier de leur direction. */
export function canEditDomainSettings(roleKey?: string): boolean {
  const role = currentRole();
  if (!role) return false;
  const key = roleKey || role.key || "";
  if (role.key === "administrateur") return true;
  if (role.key === "dg" || role.key === "dga") {
    if (!roleKey || roleKey === "dg" || roleKey === "dga") return true;
    return canPerformAs(key === "comptable" ? "comptable" : key);
  }
  if (key === "controle") return role.key === "controle" || canPerformAs("controle");
  if (role.key !== key && role.direction !== key) return false;
  if (DOMAIN_DIRS.has(role.direction)) return currentIsDirector();
  return true;
}

const LEVEL_LABELS: Record<string, string> = {
  administrator: "Administrateur",
  executive: "Direction Générale",
  director: "Directeur",
  employee: "Employé",
  specialist: "Spécialiste",
};

/** Libellé métier : Chef Comptable = directeur de la Comptabilité. */
export function positionMetierLabel(level?: PositionLevel | null, department?: string | null): string {
  if (department === "comptabilite" && level === "director") return "Chef Comptable";
  if (department === "comptabilite" && (level === "employee" || level === "specialist")) return "Comptable";
  if (department === "transitaire") return level === "director" ? "Responsable Transit" : "Transitaire";
  if (department === "rh" && level === "director") return "Directeur RH";
  if (department === "projets_marches" && level === "director") return "Directeur Projets & Marchés";
  if (department === "secretariat_general" && level === "director") return "Secrétaire Général";
  return (level && LEVEL_LABELS[level]) || "—";
}

/** Ids des collaborateurs du même département (pour le directeur). */
export function departmentMemberIds(includeSelf = true): string[] {
  const role = currentRole();
  const me = currentProfile();
  if (!role?.department || !me) return includeSelf && me?.id ? [me.id] : [];
  const members = (DATA.profilesComptes || []).filter((a: any) =>
    a.actif !== false && a.department === role.department);
  const ids = members.map((a: any) => a.id).filter(Boolean);
  if (includeSelf && me.id && !ids.includes(me.id)) ids.push(me.id);
  return ids;
}

export function directReportIds(): string[] {
  const me = currentProfile();
  if (!me?.id) return [];
  return (DATA.profilesComptes || [])
    .filter((a: any) => a.actif !== false && a.manager_id === me.id)
    .map((a: any) => a.id);
}

export function profileNamesById(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const a of DATA.profilesComptes || []) {
    if (a.id) map[a.id] = a.full_name || a.person || a.email || a.id;
  }
  return map;
}

function creatorMatches(row: any, ids: string[], names: string[]): boolean {
  const cid = row.creeParId || row.createdById || row.ownerId || row.commercialId || row.acheteurId || row.assigneAId;
  if (cid && ids.includes(cid)) return true;
  const cname = String(row.creePar || row.demandeur || row.commercial || row.acheteur || row.emisPar || row.assigneA || "").trim().toLowerCase();
  // Match exact name or « Nom (DG agissant pour …) » stamps.
  if (cname && names.some((n) => n && (cname === n || cname.startsWith(n + " (")))) return true;
  return false;
}

/**
 * Filtre une liste selon le poste :
 * - Directeur : tout le département (ou filiale si pas de créateur)
 * - Employé : ses dossiers + non assignés / transmis
 */
export function scopeByPosition<T extends Record<string, any>>(
  rows: T[],
  opts?: { includeUnassigned?: boolean },
): T[] {
  const role = currentRole();
  const me = currentProfile();
  if (!role || !DOMAIN_DIRS.has(role.direction)) return rows;
  if (currentIsDirector()) {
    const ids = departmentMemberIds(true);
    const nameSet = (DATA.profilesComptes || [])
      .filter((a: any) => a.department === role.department && a.actif !== false)
      .map((a: any) => String(a.full_name || a.person || "").trim().toLowerCase())
      .filter(Boolean);
    const meName = currentPerson().trim().toLowerCase();
    if (meName) nameSet.push(meName);
    return rows.filter((r) => {
      if (!r.creePar && !r.creeParId && !r.demandeur && !r.commercial && !r.assigneA && !r.assigneAId) return true;
      return creatorMatches(r, ids, nameSet);
    });
  }
  // Employee
  const myId = me?.id || "";
  const myName = currentPerson().trim().toLowerCase();
  const includeUnassigned = opts?.includeUnassigned !== false;
  return rows.filter((r) => {
    if (creatorMatches(r, myId ? [myId] : [], myName ? [myName] : [])) return true;
    if (includeUnassigned) {
      const assignee = r.assigneAId || r.assigneA;
      if (!assignee) return true;
      if (myId && assignee === myId) return true;
      if (myName && String(assignee).trim().toLowerCase() === myName) return true;
    }
    return false;
  });
}

/** Bloque une action réservée au directeur de direction. */
export function requireDirector(actionLabel = "cette action"): boolean {
  if (currentIsDirector() || currentRole()?.key === "administrateur") return true;
  toast(`Réservé au directeur de direction — ${actionLabel}.`);
  return false;
}

/** Direction Générale (DG / DGA) — accès à toutes les directions, avec les mêmes droits qu'un directeur. */
export function isDGActor(): boolean {
  const role = currentRole();
  return !!role && (role.key === "dg" || role.key === "dga");
}

/** Directeur métier d'une direction (ex. Projets & Marchés). DG / DGA / admin ont tous les droits. */
export function isDomainDirector(direction: string): boolean {
  const role = currentRole();
  if (!role) return false;
  if (role.key === "administrateur" || role.key === "dg" || role.key === "dga") return true;
  return role.direction === direction && currentIsDirector();
}

export function requireDomainDirector(direction: string, actionLabel = "cette action"): boolean {
  if (isDomainDirector(direction)) return true;
  toast(`Réservé au directeur de la direction — ${actionLabel}.`);
  return false;
}

/**
 * Historique : la DG était en « consultation seule » sur Projets & Marchés / Transit.
 * Désormais la DG / DGA peuvent tout faire (leurs actions sont marquées « Ordre DG »),
 * donc plus aucun écran n'est verrouillé en lecture seule pour eux.
 */
export function isExecutiveConsult(): boolean {
  return false;
}

/** Items de menu réservés aux directeurs (Achats / Commercial / Ops). */
export const DIRECTOR_ONLY_MENU_IDS: Record<string, string[]> = {
  achats: ["da_supprimees", "export"],
  commercial: ["campagnes", "contenus", "export"],
  operations: ["export"],
  /** Chef Comptable only — pilotage / structure / exports sensibles. */
  comptable: ["export", "structure_prix", "reporting_financier", "restes_a_payer", "garanties_carburant", "decaissements_supprimes"],
  rh: ["rh_parametres", "rh_paie", "rh_rapports"],
  /** Directeur PM : structure / rentabilité / création projet & marché. */
  projets_marches: ["pm_rentabilite", "pm_nouveau_projet", "pm_nouveau_marche"],
  secretariat_general: ["sg_notes", "sg_nouvelle_note"],
};

export function filterMenuForPosition(menu: any[], positionLevel: PositionLevel, direction: string): any[] {
  const only = DIRECTOR_ONLY_MENU_IDS[direction];
  if (!only || isDirectorPosition(positionLevel)) return menu;
  return menu
    .map((g) => ({
      ...g,
      items: (g.items || []).filter((it: any) => !only.includes(it.id)),
    }))
    .filter((g) => (g.items || []).length > 0);
}

export function sessionDirection(): string {
  const s = getSession();
  return s.actingAs?.direction || s.role?.direction || "";
}
