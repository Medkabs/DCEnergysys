/* Tracks which pending-activity counts the user has already opened (per account). */
import type { MenuGroup } from "@/store/roles";
import { badgeCount } from "./badges";

type SeenMap = Record<string, number>;

const listeners = new Set<() => void>();
let cacheKey = "";
let cache: SeenMap = {};
let version = 0;

function storageKey(profileId: string) {
  return `dc-energy-nav-seen:${profileId || "anon"}`;
}

function load(profileId: string): SeenMap {
  const key = storageKey(profileId);
  if (cacheKey === key) return cache;
  cacheKey = key;
  try {
    cache = JSON.parse(localStorage.getItem(key) || "{}") || {};
  } catch {
    cache = {};
  }
  return cache;
}

function save(profileId: string, map: SeenMap) {
  cacheKey = storageKey(profileId);
  cache = map;
  version += 1;
  try { localStorage.setItem(cacheKey, JSON.stringify(map)); } catch { /* ignore */ }
  listeners.forEach((l) => l());
}

export function subscribeNavSeen(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function getNavSeenVersion() {
  return version;
}

export function getSeenCount(profileId: string, viewId: string): number {
  return load(profileId)[viewId] || 0;
}

/** Mark the current pending count as viewed for this screen. */
export function markViewSeen(profileId: string, viewId: string, currentCount: number) {
  const map = { ...load(profileId), [viewId]: Math.max(0, currentCount) };
  save(profileId, map);
}

/** Pending items not yet acknowledged on this screen. */
export function unviewedCount(profileId: string, viewId: string, currentCount: number): number {
  return Math.max(0, currentCount - getSeenCount(profileId, viewId));
}

/** Sum of unviewed badge counts across a menu group. */
export function groupUnviewedCount(profileId: string, group: MenuGroup, direction: string): number {
  return group.items.reduce((sum, it) => {
    if (!it.badge) return sum;
    const current = badgeCount(it.badge, direction);
    return sum + unviewedCount(profileId, it.id, current);
  }, 0);
}
