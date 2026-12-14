/* Private helpers of the projets module (not re-exported from index.ts). */
import { useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { DATA, commit } from "@/store/data";
import { dbDelete } from "@/lib/db";
import { closeAllModals, openModal, toast } from "@/lib/ui";
import { fmtGNF } from "@/lib/format";
import { coutsEngagesProjet } from "./helpers";

/* Form drafts live at module level (original: global marcheDraft / projetDraft …) and survive navigation. */
let draftVersion = 0;
const draftListeners = new Set<() => void>();
const subscribeDraft = (l: () => void) => { draftListeners.add(l); return () => { draftListeners.delete(l); }; };
export function notifyDraft() { draftVersion++; draftListeners.forEach((l) => l()); }
export function useDraft() { useSyncExternalStore(subscribeDraft, () => draftVersion); }

/** The original modals replaced the whole #modal-root content. */
export function showModal(node: ReactNode) {
  closeAllModals();
  openModal(node);
}

/** Original core supprimerDeCollection: waits for the DB before announcing the deletion. */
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

export const MODES_REGLEMENT = ["Chèque", "Virement", "Espèces"];

/** Controlled version of the original modeReglementCheckboxesHtml / captureModeReglement pair. */
export function ModeReglementCheckboxes({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const selected = value || [];
  return (
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
      {MODES_REGLEMENT.map((m) => (
        <label key={m} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={selected.includes(m)}
            onChange={(e) => onChange(MODES_REGLEMENT.filter((x) => (x === m ? e.target.checked : selected.includes(x))))}
            style={{ width: 15, height: 15 }}
          />
          {m}
        </label>
      ))}
    </div>
  );
}

export function StatutTag({ x }: { x: { l: string; bg: string; c: string } }) {
  return <span className="tag" style={{ background: x.bg, color: x.c }}>{x.l}</span>;
}

export function ProgressBar({ pct, style }: { pct: number; style?: CSSProperties }) {
  return (
    <div className="seuilbar" style={{ margin: 0, width: 100, ...style }}>
      <div className="fill" style={{ width: `${pct}%`, background: "var(--gold)" }} />
    </div>
  );
}

export function ModalLabel({ children }: { children: ReactNode }) {
  return <label className="field-label" style={{ fontSize: 12, fontWeight: 600 }}>{children}</label>;
}

/** "Coûts engagés" box shared by the marché and projet detail modals. */
export function CoutsEngagesBox({ refProjet, plafond, titre, depasseLabel, aucunLabel }: { refProjet: string; plafond: number; titre: string; depasseLabel: string; aucunLabel: string }) {
  const couts = coutsEngagesProjet(refProjet);
  const depasse = plafond > 0 && couts.total > plafond;
  return (
    <div style={{ border: `1px solid ${depasse ? "var(--red)" : "var(--gray-100)"}`, borderRadius: 8, padding: "10px 12px", margin: "12px 0", background: depasse ? "var(--red-bg)" : "var(--gray-50)" }}>
      <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>{titre}</div>
      <div className="stat-row"><span>Achats liés ({couts.achats.length})</span><span className="v">{fmtGNF(couts.totalAchats)}</span></div>
      <div className="stat-row"><span>Décaissements liés ({couts.decaissements.length})</span><span className="v">{fmtGNF(couts.totalDecaissements)}</span></div>
      <div className="stat-row"><span><b>Total engagé</b></span><span className="v"><b>{fmtGNF(couts.total)}</b>{depasse ? ` ⚠ ${depasseLabel}` : ""}</span></div>
      {couts.achats.length || couts.decaissements.length ? (
        <div className="rowsub" style={{ marginTop: 8 }}>
          {couts.achats.map((d: any) => (
            <div key={d.id || d.ref} className="stat-row" style={{ fontSize: 11.5 }}><span>📦 {d.ref} — {d.titre}</span><span className="v">{fmtGNF(d.offreRetenue ? d.offreRetenue.montant : d.montant)}</span></div>
          ))}
          {couts.decaissements.map((d: any) => (
            <div key={d.id || d.ref} className="stat-row" style={{ fontSize: 11.5 }}><span>💸 {d.ref} — {d.objet}</span><span className="v">{fmtGNF(d.montant)}</span></div>
          ))}
        </div>
      ) : (
        <div className="rowsub" style={{ marginTop: 6 }}>{aucunLabel}</div>
      )}
    </div>
  );
}
