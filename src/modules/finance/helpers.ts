import { DATA, commit } from "@/store/data";
import { dbDelete } from "@/lib/db";
import { toast } from "@/lib/ui";

export { openErrorBanner } from "@/lib/ui";

export const FINANCE_MODES_REGLEMENT = ["Chèque", "Virement", "Espèces"];

export function nomTransporteur(t: any): string {
  return `${t.nom}${t.prenom ? " " + t.prenom : ""}`;
}

/** Local equivalent of the original core supprimerDeCollection (optimistic delete + rollback). */
export async function financeSupprimerDeCollection(collection: string, id: any, opts: { label?: string; dbTable?: string; dbRefField?: string; dbRefCol?: string } = {}) {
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
