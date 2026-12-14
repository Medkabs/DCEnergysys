const FUSEAU_GUINEE = "Africa/Conakry";

/** Convertit une valeur numérique potentiellement renvoyée en chaîne par la base. */
export function num(v: unknown, fallback = 0): number {
  if (v === null || v === undefined || v === "") return fallback;
  const n = typeof v === "number" ? v : Number(String(v).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
}

/** Extrait les chiffres d'une saisie libre ("1 200 000 GNF" -> 1200000). */
export function parseMontant(v: unknown): number {
  if (typeof v === "number") return v;
  const digits = String(v ?? "").replace(/\D/g, "");
  return digits ? parseInt(digits, 10) : 0;
}

export function fmtGNF(n: unknown): string {
  if (n === null || n === undefined || n === "") return "À déterminer";
  return Math.round(num(n)).toLocaleString("fr-FR") + " GNF";
}

export function fmtNumber(n: unknown, digits = 0): string {
  return num(n).toLocaleString("fr-FR", { maximumFractionDigits: digits });
}

/** Montant en millions : 1 250 000 -> "1,3M". */
export function fmtM(n: unknown): string {
  return (num(n) / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + "M";
}

export function fmtPct(n: unknown, digits = 0): string {
  return num(n).toLocaleString("fr-FR", { maximumFractionDigits: digits }) + " %";
}

/** "Lundi 26 octobre 2026" — format utilisé pour les champs date_creation du système. */
export function todayFR(): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: FUSEAU_GUINEE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  })
    .format(new Date())
    .replace(/^\w/, (c) => c.toUpperCase());
}

export function nowTimeFR(): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU_GUINEE, hour: "2-digit", minute: "2-digit" }).format(new Date());
}

/** AAAA-MM-JJ, heure de Guinée. */
export function todayISO(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSEAU_GUINEE }).format(new Date());
}

export function currentYear(): number {
  return Number(todayISO().slice(0, 4));
}

/** Formate une date ISO (AAAA-MM-JJ ou timestamp) en "26 oct. 2026". Laisse les dates déjà en texte inchangées. */
export function fmtDate(v: unknown, opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", year: "numeric" }): string {
  if (!v) return "—";
  const s = String(v);
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s;
  const d = new Date(s.length === 10 ? s + "T00:00:00Z" : s);
  if (Number.isNaN(d.getTime())) return s;
  return new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU_GUINEE, ...opts }).format(d);
}

export function fmtDateTime(v: unknown): string {
  return fmtDate(v, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

const MOIS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** Tente de lire une date au format ISO ou français ("05 juillet 2025", "Lundi 26 octobre 2026"). */
export function parseDateLoose(v: unknown): Date | null {
  if (!v) return null;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s.length === 10 ? s + "T00:00:00Z" : s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const m = s.toLowerCase().match(/(\d{1,2})\s+([a-zéû]+)\s+(\d{4})/);
  if (m) {
    const mi = MOIS_FR.indexOf(m[2]);
    if (mi >= 0) return new Date(Date.UTC(Number(m[3]), mi, Number(m[1])));
  }
  const fr = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (fr) return new Date(Date.UTC(Number(fr[3]), Number(fr[2]) - 1, Number(fr[1])));
  return null;
}

export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

export function uid(prefix = "id"): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Les colonnes jsonb peuvent revenir sous forme de chaîne JSON brute. */
export function asArray<T = any>(v: unknown): T[] {
  if (Array.isArray(v)) return v as T[];
  if (typeof v === "string" && v.trim()) {
    try {
      const p = JSON.parse(v);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function asObject<T = Record<string, any>>(v: unknown): T | null {
  if (v && typeof v === "object") return v as T;
  if (typeof v === "string" && v.trim()) {
    try {
      const p = JSON.parse(v);
      return p && typeof p === "object" ? (p as T) : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function numberToFrenchWords(input: number): string {
  let n = Math.round(input);
  if (n === 0) return "zéro";
  const unites = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
  const dizaines = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante-dix", "quatre-vingt", "quatre-vingt-dix"];
  function troisChiffres(x: number): string {
    let s = "";
    const c = Math.floor(x / 100);
    const r = x % 100;
    if (c > 0) s += (c > 1 ? unites[c] + " cent" : "cent") + (c > 1 && r === 0 ? "s" : "") + (r > 0 ? " " : "");
    if (r > 0) {
      if (r < 20) s += unites[r];
      else {
        const d = Math.floor(r / 10);
        const u = r % 10;
        if (d === 7 || d === 9) s += dizaines[d - 1] + (u === 1 && d === 7 ? " et " : "-") + unites[10 + u];
        else if (u === 1 && d !== 8) s += dizaines[d] + " et un";
        else s += dizaines[d] + (u > 0 ? "-" + unites[u] : "") + (d === 8 && u === 0 ? "s" : "");
      }
    }
    return s.trim();
  }
  const tranches = [
    { v: 1_000_000_000, s: "milliard", p: "milliards" },
    { v: 1_000_000, s: "million", p: "millions" },
    { v: 1000, s: "mille", p: "mille" },
  ];
  const parts: string[] = [];
  for (const t of tranches) {
    const q = Math.floor(n / t.v);
    if (q > 0) {
      parts.push((q > 1 ? troisChiffres(q) + " " : t.s === "mille" ? "" : "un ") + (q > 1 ? t.p : t.s));
      n = n % t.v;
    }
  }
  if (n > 0 || parts.length === 0) parts.push(troisChiffres(n));
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function montantEnLettres(n: number): string {
  return numberToFrenchWords(n).replace(/^./, (c) => c.toUpperCase()) + " francs guinéens";
}

export function plural(n: number, singular: string, pluralForm?: string): string {
  return `${n} ${n > 1 ? pluralForm ?? singular + "s" : singular}`;
}

export function escapeHtml(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
