/* Lightweight SVG charts — no extra dependency, styled for the DC Energy design system. */
import { useState, type ReactNode } from "react";

export interface ChartItem {
  label: string;
  value: number;
  color?: string;
  hint?: string;
}

export interface ChartSeries {
  name: string;
  color: string;
  data: ChartItem[];
  unit?: string;
}

const PALETTE = ["#1ea7f2", "#e3262d", "#f0a12b", "#17a35b", "#7a5cd6", "#d98c1a", "#0b5e94"];

function fmtTick(n: number): string {
  const a = Math.abs(n);
  if (a >= 1_000_000_000) return (n / 1_000_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " Md";
  if (a >= 1_000_000) return (n / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " M";
  if (a >= 1_000) return (n / 1_000).toLocaleString("fr-FR", { maximumFractionDigits: 0 }) + " k";
  return n.toLocaleString("fr-FR");
}

function niceMax(n: number): number {
  if (n <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(n)));
  const m = n / p;
  const nice = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10;
  return nice * p;
}

export function ChartLegend({ items }: { items: { color: string; label: ReactNode }[] }) {
  return (
    <div className="chart-legend">
      {items.map((it, i) => (
        <span key={i} className="chart-leg-item">
          <i style={{ background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}

/** Vertical bars. */
export function BarChart({ items, height = 220, format }: { items: ChartItem[]; height?: number; format?: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...items.map((x) => x.value)));
  const show = format || fmtTick;
  if (!items.length) return <div className="chart-empty">Aucune donnée</div>;
  return (
    <div className="chart" style={{ height }}>
      <svg viewBox={`0 0 ${Math.max(items.length * 56, 280)} ${height}`} preserveAspectRatio="none" className="chart-svg">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = 16 + (height - 48) * (1 - t);
          return <line key={t} x1="8" x2="100%" y1={y} y2={y} className="chart-gridline" />;
        })}
      </svg>
      <div className="bar-row" style={{ height: height - 36 }}>
        {items.map((it, i) => {
          const h = max ? (it.value / max) * 100 : 0;
          const color = it.color || PALETTE[i % PALETTE.length];
          return (
            <div
              key={it.label}
              className="bar-col"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              {hover === i && <div className="chart-tip">{it.hint || `${it.label} — ${show(it.value)}`}</div>}
              <div className="bar-fill" style={{ height: `${h}%`, background: color }} />
              <div className="bar-lbl">{it.label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Horizontal bars with values. */
export function HBarChart({ items, format }: { items: ChartItem[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...items.map((x) => x.value));
  const show = format || fmtTick;
  if (!items.length) return <div className="chart-empty">Aucune donnée</div>;
  return (
    <div className="hbar-list">
      {items.map((it, i) => (
        <div key={it.label} className="hbar-row">
          <div className="hbar-meta">
            <span className="hbar-lbl">{it.label}</span>
            <span className="hbar-val">{it.hint || show(it.value)}</span>
          </div>
          <div className="hbar-track">
            <div className="hbar-fill" style={{ width: `${(it.value / max) * 100}%`, background: it.color || PALETTE[i % PALETTE.length] }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Donut with a center label. */
export function DonutChart({ items, center, size = 196 }: { items: ChartItem[]; center?: { title: string; sub?: string }; size?: number }) {
  const total = items.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
  const r = 62;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const cx = 90, cy = 90;
  return (
    <div className="donut-wrap">
      <svg width={size} height={size} viewBox="0 0 180 180" className="donut-svg">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#eef1f6" strokeWidth="22" />
        {items.map((it, i) => {
          const frac = Math.max(0, it.value) / total;
          const dash = frac * c;
          const el = (
            <circle
              key={it.label}
              cx={cx} cy={cy} r={r} fill="none"
              stroke={it.color || PALETTE[i % PALETTE.length]}
              strokeWidth="22"
              strokeDasharray={`${dash} ${c - dash}`}
              strokeDashoffset={-offset}
              strokeLinecap="butt"
              transform={`rotate(-90 ${cx} ${cy})`}
            />
          );
          offset += dash;
          return el;
        })}
        {center && (
          <g>
            <text x={cx} y={cy - 4} textAnchor="middle" className="donut-center-val">{center.title}</text>
            {center.sub ? <text x={cx} y={cy + 16} textAnchor="middle" className="donut-center-sub">{center.sub}</text> : null}
          </g>
        )}
      </svg>
      <div className="donut-legend">
        {items.map((it, i) => (
          <div key={it.label} className="donut-leg-row">
            <i style={{ background: it.color || PALETTE[i % PALETTE.length] }} />
            <div>
              <div className="rowtitle">{it.label}</div>
              <div className="rowsub">{it.hint || fmtTick(it.value)} · {Math.round((it.value / total) * 100)}%</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Multi-series line chart with optional dual axis (2nd series uses the right scale). */
export function LineChart({ series, height = 240, dual = false }: { series: ChartSeries[]; height?: number; dual?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const labels = series[0]?.data.map((d) => d.label) || [];
  const W = 640, H = height, padL = 48, padR = dual ? 48 : 16, padT = 18, padB = 32;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const n = Math.max(1, labels.length - 1);
  const maxL = niceMax(Math.max(0, ...(series[0]?.data.map((d) => d.value) || [0])));
  const maxR = niceMax(Math.max(0, ...(series[1]?.data.map((d) => d.value) || [0])));

  const xAt = (i: number) => padL + (labels.length <= 1 ? innerW / 2 : (i / n) * innerW);
  const yAt = (v: number, right?: boolean) => {
    const max = right ? maxR : maxL;
    return padT + innerH * (1 - (max ? v / max : 0));
  };
  const pathFor = (s: ChartSeries, right?: boolean) =>
    s.data.map((d, i) => `${i === 0 ? "M" : "L"} ${xAt(i).toFixed(1)} ${yAt(d.value, right).toFixed(1)}`).join(" ");
  const areaFor = (s: ChartSeries, right?: boolean) => {
    if (!s.data.length) return "";
    const line = s.data.map((d, i) => `${i === 0 ? "M" : "L"} ${xAt(i).toFixed(1)} ${yAt(d.value, right).toFixed(1)}`).join(" ");
    return `${line} L ${xAt(s.data.length - 1).toFixed(1)} ${padT + innerH} L ${xAt(0).toFixed(1)} ${padT + innerH} Z`;
  };

  if (!labels.length) return <div className="chart-empty">Aucune donnée</div>;

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + innerH * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} className="chart-gridline" />
              <text x={padL - 8} y={y + 4} textAnchor="end" className="chart-tick">{fmtTick(maxL * t)}</text>
              {dual && series[1] ? <text x={W - padR + 8} y={y + 4} textAnchor="start" className="chart-tick">{fmtTick(maxR * t)}</text> : null}
            </g>
          );
        })}
        {series.map((s, si) => {
          const right = dual && si > 0;
          return (
            <g key={s.name}>
              {si === 0 && <path d={areaFor(s, false)} fill={s.color} opacity="0.12" />}
              <path d={pathFor(s, right)} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
              {s.data.map((d, i) => (
                <circle
                  key={i}
                  cx={xAt(i)} cy={yAt(d.value, right)} r={hover === i ? 5.5 : 3.5}
                  fill="#fff" stroke={s.color} strokeWidth="2"
                />
              ))}
            </g>
          );
        })}
        {labels.map((lb, i) => (
          <text key={lb} x={xAt(i)} y={H - 10} textAnchor="middle" className="chart-tick">{lb}</text>
        ))}
        {hover != null && (
          <line x1={xAt(hover)} x2={xAt(hover)} y1={padT} y2={padT + innerH} stroke="rgba(17,26,44,.18)" strokeDasharray="3 3" />
        )}
        {/* Invisible hover targets */}
        {labels.map((_, i) => (
          <rect
            key={i}
            x={xAt(i) - innerW / (labels.length * 2)}
            y={padT}
            width={innerW / labels.length}
            height={innerH}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
      </svg>
      {hover != null && (
        <div className="chart-tip chart-tip-float">
          <b>{labels[hover]}</b>
          {series.map((s) => (
            <div key={s.name} style={{ color: s.color }}>
              {s.name} — {fmtTick(s.data[hover]?.value || 0)}{s.unit ? ` ${s.unit}` : ""}
            </div>
          ))}
        </div>
      )}
      <ChartLegend items={series.map((s) => ({ color: s.color, label: s.name }))} />
    </div>
  );
}
