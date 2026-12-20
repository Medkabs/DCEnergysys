/* Formatting, dates (Guinea time, GMT+0) and small helpers shared by every module. */

export const FUSEAU_GUINEE = "Africa/Conakry";

export const MOIS_FR: Record<string, number> = {
  janvier: 1, février: 2, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7,
  août: 8, aout: 8, septembre: 9, octobre: 10, novembre: 11, décembre: 12, decembre: 12,
};

export function uid(prefix: string): string {
  return prefix + "-" + Math.random().toString(36).slice(2, 7);
}

export function makeInitials(name?: string | null): string {
  if (!name) return "?";
  return name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
}

/** Sequential reference based on the highest number already used locally for this prefix. */
export function nextRef(prefix: string, arr: any[]): string {
  const re = new RegExp("^" + prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\d+)$");
  const nums = (arr || []).map((x) => {
    const m = (x.ref || "").match(re);
    return m ? parseInt(m[1], 10) : 0;
  });
  const n = (nums.length ? Math.max(...nums) : 0) + 1;
  return prefix + String(n).padStart(4, "0");
}

export function fmtGNF(n: number | null | undefined): string {
  return n == null ? "À déterminer" : Math.round(n).toLocaleString("fr-FR") + " GNF";
}
export function fmtGNF2(n: number | null | undefined): string {
  return n == null ? "—" : Math.round(n).toLocaleString("fr-FR") + " GNF/L";
}
export function fmtM(n: number): string {
  return (n / 1000000).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + "M";
}
export function fmtLitres(n: number): string {
  return Math.round(n || 0).toLocaleString("fr-FR") + " L";
}
export function parseLitres(str: any): number {
  const m = String(str || "").match(/[\d\s]+/);
  return m ? parseInt(m[0].replace(/\s/g, ""), 10) || 0 : 0;
}
/** Parses an amount typed with spaces/dots ("12 500 000") into an integer. */
export function parseMontant(v: any): number {
  return parseInt(String(v ?? "").replace(/\D/g, ""), 10) || 0;
}

export function normalizeMoneyInputValue(value: unknown): string {
  let input = String(value ?? "").replace(/[\s\u00a0\u202f]/g, "");
  const sign = input.startsWith("-") ? "-" : "";
  input = input.replace(/-/g, "").replace(/[^\d.,]/g, "");
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(input)) return sign + input.replace(/\D/g, "");

  const separator = Math.max(input.lastIndexOf("."), input.lastIndexOf(","));
  if (separator < 0) return sign + input.replace(/\D/g, "");
  const integer = input.slice(0, separator).replace(/\D/g, "");
  const fraction = input.slice(separator + 1).replace(/\D/g, "");
  return sign + integer + (fraction || separator === input.length - 1 ? `.${fraction}` : "");
}

export function formatMoneyInputValue(value: unknown): string {
  const normalized = normalizeMoneyInputValue(value);
  const sign = normalized.startsWith("-") ? "-" : "";
  const unsigned = sign ? normalized.slice(1) : normalized;
  const separator = unsigned.indexOf(".");
  const integer = separator < 0 ? unsigned : unsigned.slice(0, separator);
  const fraction = separator < 0 ? "" : unsigned.slice(separator + 1);
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
  return sign + grouped + (separator < 0 ? "" : `,${fraction}`);
}

export function numberToFrenchWords(n: number): string {
  n = Math.round(n);
  if (n === 0) return "zéro";
  const unites = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix",
    "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
  const dizaines = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante-dix", "quatre-vingt", "quatre-vingt-dix"];
  function troisChiffres(n: number) {
    let s = "";
    const c = Math.floor(n / 100), r = n % 100;
    if (c > 0) s += (c > 1 ? unites[c] + " cent" : "cent") + (c > 1 && r === 0 ? "s" : "") + (r > 0 ? " " : "");
    if (r > 0) {
      if (r < 20) s += unites[r];
      else {
        const d = Math.floor(r / 10), u = r % 10;
        if (d === 7 || d === 9) s += dizaines[d - 1] + (u === 1 && d === 7 ? " et " : "-") + unites[10 + u];
        else if (u === 1 && d !== 8) s += dizaines[d] + " et un";
        else s += dizaines[d] + (u > 0 ? "-" + unites[u] : "") + (d === 8 && u === 0 ? "s" : "");
      }
    }
    return s.trim();
  }
  const tranches = [
    { v: 1000000000, s: "milliard", p: "milliards" },
    { v: 1000000, s: "million", p: "millions" },
    { v: 1000, s: "mille", p: "mille" },
  ];
  let reste = n;
  const parts: string[] = [];
  tranches.forEach((t) => {
    const q = Math.floor(reste / t.v);
    if (q > 0) {
      const mot = q > 1 ? t.p : t.s;
      parts.push((q > 1 ? troisChiffres(q) + " " : t.s === "mille" ? "" : "un ") + mot);
      reste = reste % t.v;
    }
  });
  if (reste > 0 || parts.length === 0) parts.push(troisChiffres(reste));
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function montantEnLettres(n: number): string {
  return numberToFrenchWords(n).replace(/^./, (c) => c.toUpperCase()) + " francs guinéens";
}

export function nombreEnLettresGNF(n: number): string {
  const unites = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
  const dizaines = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante-dix", "quatre-vingt", "quatre-vingt-dix"];
  function troisChiffres(n: number, estFinal: boolean) {
    let s = "";
    const c = Math.floor(n / 100), r = n % 100;
    if (c > 0) s += (c > 1 ? unites[c] + " cent" : "cent") + (r === 0 && c > 1 && estFinal ? "s" : "") + (r > 0 ? " " : "");
    if (r > 0) {
      if (r < 20) s += unites[r];
      else {
        const d = Math.floor(r / 10), u = r % 10;
        if (d === 7 || d === 9) s += dizaines[d - 1] + "-" + unites[10 + u];
        else s += dizaines[d] + (u > 0 ? (u === 1 && d !== 8 ? " et un" : "-" + unites[u]) : d === 8 && estFinal ? "s" : "");
      }
    }
    return s;
  }
  if (n === 0) return "zéro";
  let reste = Math.round(n);
  const parts: string[] = [];
  const milliards = Math.floor(reste / 1e9); reste %= 1e9;
  const millions = Math.floor(reste / 1e6); reste %= 1e6;
  const milliers = Math.floor(reste / 1e3); reste %= 1e3;
  if (milliards > 0) parts.push(milliards > 1 ? troisChiffres(milliards, false) + " milliards" : "un milliard");
  if (millions > 0) parts.push(millions > 1 ? troisChiffres(millions, false) + " millions" : "un million");
  if (milliers > 0) parts.push(milliers > 1 ? troisChiffres(milliers, false) + " mille" : "mille");
  if (reste > 0) parts.push(troisChiffres(reste, true));
  return parts.join(" ") || "zéro";
}

/* ---------------------------------------------------------------------- */
/* Dates — Guinea (GMT+0, no DST)                                           */
/* ---------------------------------------------------------------------- */
export function maintenantGuinee(): Date {
  return new Date(new Date().toLocaleString("en-US", { timeZone: FUSEAU_GUINEE }));
}
/** "Lundi 26 octobre 2026" — the format stored in every `date_creation`-like column. */
export function dateDuJourFR(): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: FUSEAU_GUINEE, weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(new Date()).replace(/^\w/, (c) => c.toUpperCase());
}
export function heureActuelleFR(): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU_GUINEE, hour: "2-digit", minute: "2-digit" }).format(new Date());
}
export function dateHeureCompleteFR(): string {
  return `${dateDuJourFR()} — ${heureActuelleFR()} (GMT, heure de Guinée)`;
}
/** Today's date as YYYY-MM-DD, Guinea time. */
export function todayISOGuinee(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSEAU_GUINEE }).format(new Date());
}
export function parseFrenchDateSort(str: any): number {
  const m = String(str || "").match(/(\d{1,2})\s+([a-zà-ÿ]+)\s+(\d{4})/i);
  if (!m) return 0;
  const day = parseInt(m[1], 10), mois = MOIS_FR[m[2].toLowerCase()] || 1, year = parseInt(m[3], 10);
  return year * 10000 + mois * 100 + day;
}
export function parseFrenchDateObj(str: any): Date | null {
  const m = String(str || "").match(/(\d{1,2})\s+([a-zà-ÿ]+)\s+(\d{4})/i);
  if (!m) return null;
  const day = parseInt(m[1], 10), mois = (MOIS_FR[m[2].toLowerCase()] || 1) - 1, year = parseInt(m[3], 10);
  const d = new Date(year, mois, day);
  return isNaN(d.getTime()) ? null : d;
}
/** "2026-10-26" -> "26/10/2026" */
export function isoToFr(iso?: string | null): string {
  if (!iso) return "—";
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso);
}

/* ---------------------------------------------------------------------- */
/* JSON columns can come back as raw strings when the column isn't jsonb.   */
/* ---------------------------------------------------------------------- */
export function parseJsonArray(v: any): any[] {
  if (Array.isArray(v)) return v;
  if (typeof v === "string" && v.trim()) {
    try { const p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch { return []; }
  }
  return v || [];
}
export function parseJsonObject(v: any): any {
  if (v && typeof v === "object") return v;
  if (typeof v === "string" && v.trim()) {
    try { const p = JSON.parse(v); return p && typeof p === "object" ? p : null; } catch { return null; }
  }
  return v || null;
}

export function sumBy(arr: any[], statut: string, field = "montant"): number {
  return arr.filter((x) => x.statut === statut).reduce((s, x) => s + (Number(x[field]) || 0), 0);
}
export function countBy(arr: any[], statut: string): number {
  return arr.filter((x) => x.statut === statut).length;
}

export function escapeHtml(s: unknown): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
