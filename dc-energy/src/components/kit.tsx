/* Reusable building blocks. They render the shared CSS classes (panel, kpi, field-input, …). */
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type InputHTMLAttributes, type ReactNode } from "react";
import { Inbox, LayoutGrid, List, Loader2, Upload } from "lucide-react";
import { uploadAttachment, PJ, ACCEPT_DOCUMENTS } from "@/lib/documents";
import { formatMoneyInputValue, normalizeMoneyInputValue } from "@/lib/format";

function numericCount(value: ReactNode): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const text = value.trim();
    if (/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(text)) return null;
    const match = text.match(/^(-?\d+(?:[.,]\d+)?)(?=\s|$|[·/])/);
    return match ? Number(match[1].replace(",", ".")) : null;
  }
  if (Array.isArray(value)) {
    for (const child of value) {
      const count = numericCount(child);
      if (count != null) return count;
    }
  }
  return null;
}

export function CountBadge({ children }: { children: ReactNode }) {
  const count = numericCount(children);
  const tone = count == null ? "count-static" : count === 0 ? "count-zero" : "count-positive";
  return <span className={`count ${tone}`}>{children}</span>;
}

export function Panel(props: { title?: ReactNode; count?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; style?: CSSProperties; sub?: ReactNode }) {
  return (
    <section className={`panel ${props.className || ""}`} style={props.style}>
      {(props.title || props.actions || props.count != null) && (
        <div className="panel-head">
          <div className="panel-title">
            {props.title ? <h3>{props.title}</h3> : null}
            {props.count != null ? <CountBadge>{props.count}</CountBadge> : null}
          </div>
          {props.actions ? <div className="panel-actions">{props.actions}</div> : null}
        </div>
      )}
      {props.sub ? <div className="rowsub" style={{ marginBottom: 12 }}>{props.sub}</div> : null}
      {props.children}
    </section>
  );
}

export function KpiGrid({ children, cols, scroll }: { children: ReactNode; cols?: number; scroll?: boolean }) {
  return (
    <div
      className={`kpi-grid${cols ? ` kpi-cols-${cols}` : ""}${scroll ? " kpi-grid-scroll" : ""}`}
      style={cols ? ({ ["--kpi-cols" as string]: String(cols) } as CSSProperties) : undefined}
    >
      {children}
    </div>
  );
}

export function Kpi(props: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: "danger" | "success" | "gold" | "blue"; icon?: ReactNode; onClick?: () => void }) {
  return (
    <div className={`kpi ${props.tone ? "kpi-" + props.tone : ""} ${props.onClick ? "clickable" : ""}`} onClick={props.onClick}>
      <div className="kpi-top">
        <div className="lbl">{props.label}</div>
        {props.icon ? <div className="kpi-ic">{props.icon}</div> : null}
      </div>
      <div className={`val ${props.tone === "danger" ? "danger" : ""}`}>{props.value}</div>
      {props.sub ? <div className="sub">{props.sub}</div> : null}
    </div>
  );
}

type MoneyInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "type" | "value"> & {
  value?: string | number | null;
  onValueChange: (value: string) => void;
};

function moneyInputCaret(formatted: string, valueBeforeCaret: string): number {
  const sign = valueBeforeCaret.startsWith("-") ? 1 : 0;
  const separator = valueBeforeCaret.indexOf(".");
  const integer = separator < 0 ? valueBeforeCaret : valueBeforeCaret.slice(0, separator);
  const integerDigits = integer.replace(/\D/g, "").length;
  let position = sign;
  let seen = 0;
  while (position < formatted.length && seen < integerDigits) {
    if (/\d/.test(formatted[position])) seen++;
    position++;
  }
  if (separator >= 0) {
    const decimalPosition = formatted.indexOf(",");
    if (decimalPosition >= 0) {
      position = decimalPosition + 1;
      const fractionDigits = valueBeforeCaret.slice(separator + 1).replace(/\D/g, "").length;
      seen = 0;
      while (position < formatted.length && seen < fractionDigits) {
        if (/\d/.test(formatted[position])) seen++;
        position++;
      }
    }
  }
  return position;
}

export function MoneyInput({ value, onValueChange, inputMode = "numeric", ...props }: MoneyInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const [editVersion, setEditVersion] = useState(0);
  const displayValue = formatMoneyInputValue(value);

  useLayoutEffect(() => {
    const position = pendingCaret.current;
    if (position == null) return;
    inputRef.current?.setSelectionRange(position, position);
    pendingCaret.current = null;
  }, [displayValue, editVersion]);

  return (
    <input
      {...props}
      ref={inputRef}
      type="text"
      inputMode={inputMode}
      value={displayValue}
      onChange={(event) => {
        const input = event.currentTarget;
        const value = normalizeMoneyInputValue(input.value);
        const valueBeforeCaret = normalizeMoneyInputValue(input.value.slice(0, input.selectionStart ?? input.value.length));
        pendingCaret.current = moneyInputCaret(formatMoneyInputValue(value), valueBeforeCaret);
        setEditVersion((version) => version + 1);
        onValueChange(value);
      }}
    />
  );
}

export function Empty({ children, icon }: { children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-ic">{icon || <Inbox size={22} />}</div>
      <div>{children || "Aucun élément pour l'instant."}</div>
    </div>
  );
}

/** Table row spanning all columns with an empty state. */
export function EmptyRow({ cols, children }: { cols: number; children?: ReactNode }) {
  return <tr className="empty-row"><td colSpan={cols}><Empty>{children}</Empty></td></tr>;
}

export function Field(props: { label: ReactNode; children: ReactNode; error?: boolean | string; hint?: ReactNode; className?: string; style?: CSSProperties; required?: boolean }) {
  return (
    <div className={`field ${props.error ? "has-error" : ""} ${props.className || ""}`} style={props.style}>
      <label className="field-label">{props.label}{props.required ? <span className="req"> *</span> : null}</label>
      {props.children}
      {typeof props.error === "string" && props.error ? <div className="field-error">{props.error}</div> : null}
      {props.hint ? <div className="field-hint">{props.hint}</div> : null}
    </div>
  );
}

export function Grid({ cols = 2, gap = 12, children, style }: { cols?: number; gap?: number; children: ReactNode; style?: CSSProperties }) {
  return <div className={`form-grid form-cols-${cols}`} style={{ gap, ...style }}>{children}</div>;
}

/**
 * File picker that uploads immediately and returns the stored attachment string.
 * `value` is the current stored attachment (shown as a chip).
 */
export function FileDrop(props: {
  folder: string;
  value?: string | null;
  onChange: (stored: string, file: File) => void;
  label?: ReactNode;
  accept?: string;
  disabled?: boolean;
  onClear?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadLock = useRef(false);
  const [busy, setBusy] = useState(false);

  return (
    <div className="file-drop-wrap">
      <label
        className={`file-drop ${busy ? "busy" : ""}`}
        onClick={(e) => {
          if (busy || uploadLock.current || props.disabled) {
            e.preventDefault();
          }
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept={props.accept || ACCEPT_DOCUMENTS}
          disabled={props.disabled || busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f || uploadLock.current) return;

            uploadLock.current = true;
            setBusy(true);
            try {
              const stored = await uploadAttachment(f, props.folder);
              if (stored) props.onChange(stored, f);
            } finally {
              uploadLock.current = false;
              setBusy(false);
              if (inputRef.current) inputRef.current.value = "";
            }
          }}
        />
        {busy ? (
          <Loader2 size={16} className="spin" />
        ) : (
          <Upload size={16} />
        )}

        <span>
          {busy
            ? "Envoi en cours…"
            : props.label || "Joindre un fichier (PDF, Word, Excel, CSV, photo…)"}
        </span>
      </label>
      {props.value ? (
        <div className="file-drop-current">
          <PJ value={props.value} />
          {props.onClear ? (
            <button
              type="button"
              className="btn ghost xs"
              onClick={props.onClear}
            >
              Retirer
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function StatRow({ label, value, tone }: { label: ReactNode; value: ReactNode; tone?: "pos" | "neg" }) {
  return <div className="stat-row"><span>{label}</span><span className={`v ${tone || ""}`}>{value}</span></div>;
}

export function SeuilBar({ pct, color, labels }: { pct: number; color?: string; labels?: [ReactNode, ReactNode] }) {
  const p = Math.max(0, Math.min(100, pct || 0));
  return (
    <>
      <div className="seuilbar"><div className="fill" style={{ width: `${p}%`, background: color || (p >= 100 ? "var(--red)" : p >= 80 ? "var(--gold)" : "var(--green)") }} /></div>
      {labels ? <div className="seuilbar-labels"><span>{labels[0]}</span><span>{labels[1]}</span></div> : null}
    </>
  );
}

export function Distrib({ items }: { items: { label: string; pct: number; color: string }[] }) {
  return (
    <>
      <div className="distrib">{items.map((it) => <div key={it.label} style={{ width: `${it.pct}%`, background: it.color }} />)}</div>
      <div className="legend">{items.map((it) => <span key={it.label} style={{ color: it.color }}><b style={{ color: "var(--text-2)", fontWeight: 500 }}>{it.label} {it.pct}%</b></span>)}</div>
    </>
  );
}

export function Greet({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="greet">
      <div><h1>{title}</h1>{sub ? <p>{sub}</p> : null}</div>
      {right ? <div>{right}</div> : null}
    </div>
  );
}

/** Horizontal process stepper (original: procStepperHtml). */
export function Stepper({ steps }: { steps: { label: string; count?: number }[] }) {
  return (
    <div className="proc-stepper">
      {steps.map((s, i) => (
        <div key={i} style={{ display: "contents" }}>
          <div className={`proc-step ${s.count ? "has-count" : ""}`}>
            <div className="circ">{s.count ?? i + 1}</div>
            <div className="lbl">{s.label}</div>
          </div>
          {i < steps.length - 1 ? <div className="proc-connector" /> : null}
        </div>
      ))}
    </div>
  );
}

/** Pill-style filter tabs. */
export function Pills<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: ReactNode; count?: number }[]; onChange: (v: T) => void }) {
  return (
    <div className="pills">
      {options.map((o) => (
        <button key={o.id} type="button" className={`pill ${value === o.id ? "active" : ""}`} onClick={() => onChange(o.id)}>
          {o.label}{o.count != null ? <span className="pill-count">{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/* Card or list display of every table, shared across pages and kept between visits. */
type VueListe = "cartes" | "liste";
const CLE_VUE = "dc-energy-vue-liste";
let vueListe: VueListe = (() => { try { return localStorage.getItem(CLE_VUE) === "liste" ? "liste" : "cartes"; } catch { return "cartes"; } })();
const abonnesVue = new Set<() => void>();
function setVueListe(v: VueListe) {
  vueListe = v;
  try { localStorage.setItem(CLE_VUE, v); } catch { /* private mode */ }
  abonnesVue.forEach((l) => l());
}
function useVueListe() {
  return useSyncExternalStore((l) => { abonnesVue.add(l); return () => { abonnesVue.delete(l); }; }, () => vueListe);
}

/** Copies each column heading onto its cells so a row can be laid out as a card. */
function etiqueterColonnes(table: HTMLTableElement): boolean {
  const entete = table.tHead?.rows[table.tHead.rows.length - 1];
  if (!entete || entete.cells.length < 2) return false;
  const titres: string[] = [];
  Array.from(entete.cells).forEach((th) => {
    for (let i = 0; i < th.colSpan; i++) titres.push((th.textContent || "").trim());
  });
  Array.from(table.tBodies).forEach((tbody) => Array.from(tbody.rows).forEach((tr) => {
    let col = 0;
    Array.from(tr.cells).forEach((td) => {
      const titre = td.colSpan > 1 ? "" : titres[col] || "";
      if (td.getAttribute("data-label") !== titre) td.setAttribute("data-label", titre);
      col += td.colSpan;
    });
    const plein = tr.cells.length === 1 && tr.cells[0].colSpan > 1;
    if (plein !== tr.hasAttribute("data-plein")) tr.toggleAttribute("data-plein", plein);
  }));
  return true;
}

/** Scrollable table container, shown as a grid of cards or as a list. */
export function TableWrap({ children }: { children: ReactNode }) {
  const vue = useVueListe();
  const ref = useRef<HTMLDivElement>(null);
  const [enCartes, setEnCartes] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const maj = () => {
      const table = el.querySelector("table");
      setEnCartes(!!table && etiqueterColonnes(table));
    };
    maj();
    const obs = new MutationObserver(maj);
    obs.observe(el, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);

  const cartes = enCartes && vue === "cartes";
  return (
    <>
      {enCartes && (
        <div className="vue-toggle" role="group" aria-label="Affichage">
          <button type="button" className={vue === "cartes" ? "on" : ""} aria-pressed={vue === "cartes"} onClick={() => setVueListe("cartes")}>
            <LayoutGrid size={14} /> Cartes
          </button>
          <button type="button" className={vue === "liste" ? "on" : ""} aria-pressed={vue === "liste"} onClick={() => setVueListe("liste")}>
            <List size={14} /> Liste
          </button>
        </div>
      )}
      <div ref={ref} className={`table-wrap${cartes ? " as-cards" : ""}`}>{children}</div>
    </>
  );
}

/** Async button that disables itself while its handler runs. */
export function AsyncButton(props: { onClick: () => Promise<any> | any; children: ReactNode; className?: string; disabled?: boolean; title?: string; busyLabel?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={props.className || "btn gold"}
      disabled={busy || props.disabled}
      title={props.title}
      onClick={async () => { setBusy(true); try { await props.onClick(); } finally { setBusy(false); } }}
    >
      {busy ? <><Loader2 size={14} className="spin" /> {props.busyLabel || "En cours…"}</> : props.children}
    </button>
  );
}
