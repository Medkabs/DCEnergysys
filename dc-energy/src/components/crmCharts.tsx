/* Glass CRM chart widgets — parity with Doum Multi-Services charts.tsx */
import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

const LIME = "#1685c0";
const LIME_SOFT = "#1ea7f2";
const INK = "#1685c0";
/* Theme palette from refonte.css: ink is black in light mode, white in dark mode. */
const CHART_INK = "var(--chart-ink)";
export const KPI_GOOD = "var(--chart-blue)";
export const KPI_POOR = "var(--chart-red)";
export function kpiColor(good: boolean) {
  return good ? KPI_GOOD : KPI_POOR;
}
/** Text figures: ink when on target, red otherwise. */
export function kpiInk(good: boolean) {
  return good ? CHART_INK : KPI_POOR;
}
const MUTED = "#8b93a7";
const TRACK = "var(--chart-mute)";

export function pct(n: number, d: number): number {
  if (!d) return 0;
  return Math.max(0, Math.min(100, (n / d) * 100));
}

export function fmtPct(n: number, digits = 2): string {
  return n.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits }) + "%";
}

/** Horizontal split progress (Processed Items style). */
export function ProgressSplit({
  value,
  leftLabel,
  leftValue,
  rightLabel,
  rightValue,
}: {
  value: number;
  leftLabel: string;
  leftValue: string | number;
  rightLabel: string;
  rightValue: string | number;
}) {
  const w = Math.max(0, Math.min(100, value));
  const color = kpiColor(w >= 60);
  return (
    <div className="crm-progress">
      <div className="crm-progress-track">
        <div className="crm-progress-fill" style={{ width: `${w}%`, background: color }} />
      </div>
      <div className="crm-progress-meta">
        <div>
          <div className="crm-progress-val">{leftValue}</div>
          <div className="crm-progress-lbl">{leftLabel}</div>
        </div>
        <div className="right">
          <div className="crm-progress-val">{rightValue}</div>
          <div className="crm-progress-lbl">{rightLabel}</div>
        </div>
      </div>
    </div>
  );
}

/** Semi-circular gauge (Synced Records style). */
export function SemiGauge({
  value,
  leftLabel,
  leftValue,
  rightLabel,
  rightValue,
}: {
  value: number;
  leftLabel: string;
  leftValue: string | number;
  rightLabel: string;
  rightValue: string | number;
}) {
  const v = Math.max(0, Math.min(100, value));
  const r = 70;
  const c = Math.PI * r;
  const dash = (v / 100) * c;
  const color = kpiColor(v >= 60);
  return (
    <div className="crm-gauge">
      <svg viewBox="0 0 180 110" className="crm-gauge-svg">
        <path d="M 20 95 A 70 70 0 0 1 160 95" fill="none" style={{ stroke: TRACK }} strokeWidth="16" strokeLinecap="round" />
        <path
          d="M 20 95 A 70 70 0 0 1 160 95"
          fill="none"
          style={{ stroke: color }}
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
        />
        <text x="90" y="88" textAnchor="middle" className="crm-gauge-pct" style={{ fill: kpiInk(v >= 60) }}>{fmtPct(v)}</text>
      </svg>
      <div className="crm-progress-meta">
        <div>
          <div className="crm-progress-val">{leftValue}</div>
          <div className="crm-progress-lbl">{leftLabel}</div>
        </div>
        <div className="right">
          <div className="crm-progress-val">{rightValue}</div>
          <div className="crm-progress-lbl">{rightLabel}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * Dense vertical sparkline (Utilization style in Doum Multi-Services).
 * Interpolates to `density` needles; later third uses full accent.
 */
export function SparkBars({
  values,
  labels,
  accent = INK,
  density = 36,
  tall,
  formatValue,
}: {
  values: number[];
  labels?: string[];
  accent?: string;
  density?: number;
  /** @deprecated kept for call-site compat */
  highlight?: number;
  tall?: boolean;
  formatValue?: (n: number) => string;
}) {
  const scrub = useSeriesScrub(values.length);
  if (!values.length) {
    return <p className="crm-chart-empty">Aucune donnée.</p>;
  }
  const dense: number[] = [];
  for (let i = 0; i < density; i++) {
    const t = (i / Math.max(density - 1, 1)) * (values.length - 1);
    const a = Math.floor(t);
    const b = Math.min(a + 1, values.length - 1);
    const f = t - a;
    const base = values[a] * (1 - f) + values[b] * f;
    const wobble = Math.sin(i * 1.7) * 0.08 + Math.cos(i * 0.9) * 0.05;
    dense.push(Math.max(0, base * (1 + wobble)));
  }
  const max = Math.max(...dense, 1);
  const mean = dense.reduce((sum, value) => sum + value, 0) / dense.length;
  const lowest = dense.indexOf(Math.min(...dense));
  const tone = (value: number, index: number) =>
    index === lowest && value < mean ? KPI_POOR : value > mean ? KPI_GOOD : CHART_INK;
  const fmt = formatValue || ((n: number) => n.toLocaleString("fr-FR"));
  const names = labels && labels.length === values.length ? labels : values.map((_, i) => `Point ${i + 1}`);
  return (
    <div className={`crm-sparkbars-wrap ${tall ? "tall" : ""}`}>
      <div
        className="crm-scrub-host"
        role="slider"
        aria-label="Lire la série par date"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, values.length - 1)}
        aria-valuenow={scrub.sel ? scrub.sel.b : 0}
        aria-valuetext={scrub.sel ? names[scrub.sel.b] : "Glissez pour lire une date"}
        title="Glissez pour lire une date"
        ref={scrub.ref}
        onPointerDown={scrub.down}
        onPointerMove={scrub.move}
        onPointerUp={scrub.up}
        onPointerCancel={scrub.up}
        onPointerLeave={scrub.leave}
      >
        <div className="crm-sparkbars dense">
          {dense.map((value, index) => (
            <div
              key={index}
              className="crm-sparkbar"
              style={{
                height: `${Math.max((value / max) * 100, 4)}%`,
                background: tone(value, index),
              }}
            />
          ))}
        </div>
        {scrub.sel ? <SeriesReadout values={values} labels={names} sel={scrub.sel} formatValue={fmt} /> : null}
      </div>
      {labels && labels.length > 1 ? (
        <div className="crm-sparklabels ends">
          <span>{labels[0]}</span>
          <span>{labels[labels.length - 1]}</span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Lime area + line trend (Timely Closures style in Doum Multi-Services).
 */
export function AreaTrend({
  values,
  labels,
  accent = LIME_SOFT,
  formatValue,
}: {
  values: number[];
  labels?: string[];
  accent?: string;
  formatValue?: (n: number) => string;
}) {
  const gradId = "crm-area-" + Math.abs(hash(accent)).toString(36);
  const { points, area, W, H } = useMemo(() => {
    const W = 320;
    const H = 96;
    if (!values.length) return { points: "", area: "", W, H };
    const max = Math.max(...values, 1);
    const step = values.length > 1 ? W / (values.length - 1) : W;
    const pts = values.map((value, index) => `${index * step},${H - (value / max) * (H - 8) - 4}`).join(" ");
    const area = `0,${H} ${pts} ${(values.length - 1) * step},${H}`;
    return { points: pts, area, W, H };
  }, [values]);

  const scrub = useSeriesScrub(values.length);
  const fmt = formatValue || ((n: number) => n.toLocaleString("fr-FR"));
  const names = labels && labels.length === values.length ? labels : values.map((_, i) => `Point ${i + 1}`);
  if (!values.length) return <p className="crm-chart-empty">Aucune donnée.</p>;

  return (
    <div className="crm-areatrend">
      <div
        className="crm-scrub-host"
        role="slider"
        aria-label="Lire la série par date"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, values.length - 1)}
        aria-valuenow={scrub.sel ? scrub.sel.b : 0}
        aria-valuetext={scrub.sel ? names[scrub.sel.b] : "Glissez pour lire une date"}
        title="Glissez pour lire une date"
        ref={scrub.ref}
        onPointerDown={scrub.down}
        onPointerMove={scrub.move}
        onPointerUp={scrub.up}
        onPointerCancel={scrub.up}
        onPointerLeave={scrub.leave}
      >
      <svg viewBox={`0 0 ${W} ${H}`} className="crm-sparkarea" preserveAspectRatio="none" role="img">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: KPI_GOOD, stopOpacity: 0.32 }} />
            <stop offset="100%" style={{ stopColor: KPI_GOOD, stopOpacity: 0.02 }} />
          </linearGradient>
        </defs>
        <polygon points={area} fill={`url(#${gradId})`} />
        <polyline points={points} fill="none" style={{ stroke: accent === KPI_POOR ? KPI_POOR : CHART_INK }} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      {scrub.sel ? <SeriesReadout values={values} labels={names} sel={scrub.sel} formatValue={fmt} /> : null}
      </div>
      {labels && labels.length > 1 ? (
        <div className="crm-sparklabels ends">
          <span>{labels[0]}</span>
          <span>{labels[labels.length - 1]}</span>
        </div>
      ) : null}
    </div>
  );
}

/** @deprecated alias — prefer AreaTrend */
export const SparkArea = AreaTrend;

function useSeriesScrub(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const anchor = useRef<number | null>(null);
  const [sel, setSel] = useState<{ a: number; b: number } | null>(null);
  const at = (clientX: number) => {
    const el = ref.current;
    if (!el || count < 1) return 0;
    const box = el.getBoundingClientRect();
    const t = Math.min(0.9999, Math.max(0, (clientX - box.left) / Math.max(1, box.width)));
    return Math.min(count - 1, Math.floor(t * count));
  };
  return {
    ref,
    sel,
    down(e: ReactPointerEvent<HTMLDivElement>) {
      const i = at(e.clientX);
      anchor.current = i;
      setSel({ a: i, b: i });
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    },
    move(e: ReactPointerEvent<HTMLDivElement>) {
      const i = at(e.clientX);
      if (anchor.current == null) {
        setSel({ a: i, b: i });
        return;
      }
      setSel({ a: anchor.current, b: i });
    },
    up() {
      anchor.current = null;
    },
    leave() {
      if (anchor.current == null) setSel(null);
    },
  };
}

function SeriesReadout({
  values,
  labels,
  sel,
  formatValue,
}: {
  values: number[];
  labels: string[];
  sel: { a: number; b: number };
  formatValue: (n: number) => string;
}) {
  const a = Math.min(sel.a, sel.b);
  const b = Math.max(sel.a, sel.b);
  const slice = values.slice(a, b + 1);
  const sum = slice.reduce((s, n) => s + n, 0);
  const span = b - a;
  const mid = ((a + b) / 2 + 0.5) / Math.max(values.length, 1);
  const left = Math.min(86, Math.max(14, mid * 100));
  return (
    <>
      <div
        className="crm-scrub-band"
        style={{
          left: `${(a / values.length) * 100}%`,
          width: `${((span + 1) / values.length) * 100}%`,
        }}
      />
      <div className="crm-scrub-tip" style={{ left: `${left}%` }}>
        <b>{a === b ? labels[a] : `${labels[a]} → ${labels[b]}`}</b>
        <span>{a === b ? formatValue(values[a]) : `Cumul ${formatValue(sum)}`}</span>
      </div>
    </>
  );
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

export { LIME, LIME_SOFT, INK, MUTED };
