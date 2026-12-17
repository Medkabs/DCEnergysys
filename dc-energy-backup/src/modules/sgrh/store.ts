import { useSyncExternalStore } from "react";
import { DATA, commit } from "@/store/data";
import { dbDelete } from "@/lib/db";
import { toast } from "@/lib/ui";

/** Module-level state that survives navigation (original: global drafts / window.__xxx filters). */
export function createStore<T extends object>(init: () => T) {
  let value = init();
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
  const notify = () => listeners.forEach((l) => l());
  return {
    get: (): T => value,
    set(patch: Partial<T>) { value = { ...value, ...patch }; notify(); },
    replace(next: T) { value = next; notify(); },
    reset() { value = init(); notify(); },
    use(): T { return useSyncExternalStore(subscribe, () => value); },
  };
}

/** Private equivalent of the original core supprimerDeCollection(). */
export async function supprimerDeCollectionSGRH(collection: string, id: any, opts: { label?: string; dbTable?: string; dbRefField?: string; dbRefCol?: string } = {}) {
  const arr = DATA[collection];
  if (!Array.isArray(arr)) return;
  const idx = arr.findIndex((x: any) => x.id === id || x.ref === id);
  if (idx === -1) return;
  const item = arr[idx];
  arr.splice(idx, 1);
  commit();
  if (opts.dbTable) {
    const ok = await dbDelete(opts.dbTable, item[opts.dbRefField || "ref"], opts.dbRefCol || "ref");
    if (!ok) {
      arr.splice(idx, 0, item);
      commit();
      return;
    }
  }
  toast(`${opts.label || item.ref || item.nom || "Élément"} supprimé.`);
}
