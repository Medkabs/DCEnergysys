import { useState, type ReactNode } from "react";
import { Loader2, Paperclip } from "lucide-react";
import { DATA, commit } from "@/store/data";
import { dbDelete } from "@/lib/db";
import { toast } from "@/lib/ui";
import { PJ, ACCEPT_DOCUMENTS } from "@/lib/documents";
import { fmtGNF } from "@/lib/format";
import { CATEGORIES, CAT_COLOR, CatTag } from "@/lib/statuts";
import { CountBadge, EmptyRow, TableWrap } from "@/components/kit";

/** Removes an item from a DATA collection and from the database, restoring it on failure. */
export async function supprimerDeCollection(collection: string, id: any, opts: { label?: string; dbTable?: string; dbRefField?: string; dbRefCol?: string } = {}) {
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

export function repartitionCategorie(list: any[]) {
  const totals: Record<string, number> = { immobilisations: 0, consommations: 0, fournitures: 0, marchandises: 0, transport: 0 };
  list.forEach((r) => (totals[r.categorie] = (totals[r.categorie] || 0) + r.montant));
  const total = Object.values(totals).reduce((a, b) => a + b, 0) || 1;
  return Object.keys(totals).filter((k) => CATEGORIES[k]).map((k) => ({ label: CATEGORIES[k].label, pct: Math.round((totals[k] / total) * 100), color: CAT_COLOR[k] }));
}

export interface SimpleRow { ref: string; titre: ReactNode; sub: ReactNode; montant: number; jours?: number; cat?: string; date?: string; action?: ReactNode; key?: string }

export function SimpleTablePanel({ title, rows }: { title: ReactNode; rows: SimpleRow[] }) {
  const hasDate = rows.some((r) => r.date);
  const hasCat = rows.some((r) => r.cat);
  return (
    <div className="panel">
      <div className="panel-head"><h3>{title}</h3><CountBadge>{rows.length} dossiers</CountBadge></div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Dossier</th>{hasCat ? <th>Catégorie</th> : null}{hasDate ? <th>Date d'émission</th> : null}<th>Montant</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 ? <EmptyRow cols={6}>Aucun dossier ici pour l'instant.</EmptyRow> : null}
            {rows.map((r) => (
              <tr key={r.key || r.ref}>
                <td className="ref">{r.ref}</td>
                <td><div className="rowtitle">{r.titre}</div><div className="rowsub">{r.sub}</div></td>
                {hasCat ? <td>{r.cat ? <CatTag cat={r.cat} /> : null}</td> : null}
                {hasDate ? <td className="rowsub">{r.date || "—"}</td> : null}
                <td className="amount">{fmtGNF(r.montant)}</td>
                <td>{r.action || null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

/** `<label class="file-drop">` picker whose upload is delegated to `onFile` (returns the stored attachment). */
export function PickFile(props: { label: ReactNode; value?: string | null; accept?: string; onFile: (file: File) => Promise<any>; style?: any; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className={props.className || "file-drop"} style={{ cursor: "pointer", ...(props.style || {}) }}>
      {busy ? <Loader2 size={14} className="spin" /> : <Paperclip size={14} />}
      <span>{busy ? "Chargement..." : props.value ? <PJ value={props.value} /> : props.label}</span>
      <input
        type="file"
        accept={props.accept || ACCEPT_DOCUMENTS}
        style={{ display: "none" }}
        disabled={busy}
        onChange={async (e) => {
          const f = e.target.files && e.target.files[0];
          const input = e.target;
          if (!f) return;
          setBusy(true);
          try { await props.onFile(f); } finally { setBusy(false); input.value = ""; }
        }}
      />
    </label>
  );
}

export function PiecesList({ titre, pieces, style }: { titre: ReactNode; pieces: any[]; style?: any }) {
  return (
    <div style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 12, ...(style || {}) }}>
      <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>{titre}</div>
      {pieces.map((pj, i) => (
        <div className="stat-row" key={i}><span>{pj.nom}</span><span className="v"><PJ value={pj.fichier} /></span></div>
      ))}
    </div>
  );
}
