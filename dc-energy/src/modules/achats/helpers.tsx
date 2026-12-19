import type { ReactNode } from "react";
import { DATA, commit } from "@/store/data";
import { dbDelete } from "@/lib/db";
import { toast } from "@/lib/ui";
import { fmtGNF } from "@/lib/format";
import { CATEGORIES, CAT_COLOR, CatTag } from "@/lib/statuts";
import { EmptyRow, Panel, TableWrap } from "@/components/kit";

/** Private equivalent of the original core supprimerDeCollection(). */
export async function supprimerDeCollectionAchats(collection: string, id: any, opts: { label?: string; dbTable?: string; dbRefField?: string; dbRefCol?: string } = {}) {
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

/** Private equivalent of the original core repartitionCategorie(). */
export function repartitionCategorieAchats(list: any[]): { label: string; pct: number; color: string }[] {
  const totals: Record<string, number> = { immobilisations: 0, consommations: 0, fournitures: 0, marchandises: 0, transport: 0 };
  list.forEach((r) => (totals[r.categorie] = (totals[r.categorie] || 0) + (r.montant || 0)));
  const total = Object.values(totals).reduce((a, b) => a + b, 0) || 1;
  return Object.keys(totals).filter((k) => CATEGORIES[k]).map((k) => ({ label: CATEGORIES[k].label, pct: Math.round((totals[k] / total) * 100), color: CAT_COLOR[k] }));
}

export function montantDemandeAchat(d: any): ReactNode {
  const montantGNF = Number(d.montant ?? 0);

  if (d.typeAchat !== "international") {
    return fmtGNF(montantGNF);
  }

  const devise = String(d.devise || "").trim();
  const montantDevise = Number(d.montantDevise ?? d.montant_devise);
  const taux = Number(d.tauxChange ?? d.taux_change);

  const fmtNombre = (n: number) =>
    new Intl.NumberFormat("fr-FR", {
      maximumFractionDigits: 2,
    }).format(n);

  return (
    <div>
      <div className="amount">
        {Number.isFinite(montantDevise) && devise
          ? `${fmtNombre(montantDevise)} ${devise}`
          : "Montant en devise non renseigné"}
      </div>
      <div className="rowsub">
        Équivalent : {fmtGNF(montantGNF)}
      </div>
      {devise && Number.isFinite(taux) && taux > 0 ? (
        <div className="rowsub">
          1 {devise} = {fmtNombre(taux)} GNF
        </div>
      ) : null}
    </div>
  );
}

export interface SimpleRow { key: string; ref: string; titre: ReactNode; sub: ReactNode; montant: ReactNode; cat?: string; date?: string; action?: ReactNode }

/** Private equivalent of the shared simpleTablePanel(title, rows). */
export function SimpleTablePanelAchats({ title, rows }: { title: ReactNode; rows: SimpleRow[] }) {
  const hasDate = rows.some((r) => r.date);
  const hasCat = rows.some((r) => r.cat);
  return (
    <Panel title={title} count={`${rows.length} dossiers`}>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Dossier</th>{hasCat ? <th>Catégorie</th> : null}{hasDate ? <th>Date d'émission</th> : null}<th>Montant</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 ? <EmptyRow cols={6}>Aucun dossier ici pour l'instant.</EmptyRow> : null}
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="ref">{r.ref}</td>
                <td><div className="rowtitle">{r.titre}</div><div className="rowsub">{r.sub}</div></td>
                {hasCat ? <td>{r.cat ? <CatTag cat={r.cat} /> : null}</td> : null}
                {hasDate ? <td className="rowsub">{r.date || "—"}</td> : null}
                <td>{r.montant}</td>
                <td>{r.action || null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export const RED_TAG = { background: "var(--red-bg,#fde3e3)", color: "var(--red-dark,#b42318)" };
