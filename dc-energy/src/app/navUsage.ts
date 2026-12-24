export type NavUsage = Record<string, number>;

function storageKey(profileId: string, roleKey: string) {
  return `dc-energy-nav-usage:${encodeURIComponent(profileId || "anon")}:${encodeURIComponent(roleKey || "unknown")}`;
}

export function loadNavUsage(profileId: string, roleKey: string): NavUsage {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(profileId, roleKey)) || "{}");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    const usage: NavUsage = {};
    for (const [viewId, count] of Object.entries(saved)) {
      if (typeof count === "number" && Number.isFinite(count) && count > 0) {
        usage[viewId] = Math.floor(count);
      }
    }
    return usage;
  } catch {
    return {};
  }
}

export function recordNavUsage(profileId: string, roleKey: string, viewId: string): NavUsage {
  if (!viewId) return loadNavUsage(profileId, roleKey);
  const usage = loadNavUsage(profileId, roleKey);
  usage[viewId] = (usage[viewId] || 0) + 1;
  try {
    localStorage.setItem(storageKey(profileId, roleKey), JSON.stringify(usage));
  } catch {
    // Navigation remains usable if browser storage is unavailable.
  }
  return usage;
}
