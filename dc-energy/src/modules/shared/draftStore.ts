import { useSyncExternalStore } from "react";

/** Module-level form draft that survives navigation (original: global `ebDraft` / `dcDraft`). */
export function createDraftStore() {
  let version = 0;
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
  return {
    notify() { version++; listeners.forEach((l) => l()); },
    use() { useSyncExternalStore(subscribe, () => version); },
  };
}
