/**
 * Import Excel/CSV (Sage, extrait bancaire, autre logiciel comptable…)
 * et rapprochement avec les mouvements financiers de l'app
 * (chèques, virements, paiements, créances, caisse).
 */
import * as XLSX from "xlsx";
import { DATA } from "@/store/data";
import { FILIALE } from "@/lib/config";
import { parseFrenchDateObj, parseMontant } from "@/lib/format";

export type SageLigne = {
  id: string;
  date: string | null;
  libelle: string;
  piece: string;
  compte: string;
  tiers: string;
  debit: number;
  credit: number;
  montant: number; // signed: credit - debit (encaissement positif)
  sens: "debit" | "credit" | "neutre";
  raw: Record<string, any>;
};

export type AppMouvement = {
  id: string;
  kind: string;
  ref: string;
  date: string | null;
  tiers: string;
  montant: number;
  sens: "debit" | "credit";
  label: string;
  collection?: string;
};

export type MatchPair = {
  sage: SageLigne;
  app: AppMouvement | null;
  score: number;
  statut: "matched" | "orphan_sage" | "orphan_app" | "ecart_montant";
  note?: string;
};

export type SageResume = {
  totalSage: number;
  totalApp: number;
  matched: number;
  orphanSage: number;
  orphanApp: number;
  ecarts: number;
  sommeSage: number;
  sommeApp: number;
  sommeMatched: number;
};

const HEADER_ALIASES: Record<string, string[]> = {
  date: ["date", "date ecriture", "date écriture", "dateoperation", "date opération", "datedoc", "jour"],
  libelle: ["libelle", "libellé", "intitule", "intitulé", "designation", "désignation", "memo", "description"],
  piece: ["piece", "pièce", "n piece", "n° piece", "n° pièce", "numero", "numéro", "ref", "référence", "reference", "n° écriture", "ecriture"],
  compte: ["compte", "n compte", "n° compte", "compte general", "compte général", "cg"],
  tiers: ["tiers", "client", "fournisseur", "nom", "raison sociale", "partenaire"],
  debit: ["debit", "débit", "montant debit", "montant débit", "md"],
  credit: ["credit", "crédit", "montant credit", "montant crédit", "mc"],
  montant: ["montant", "montant ttc", "amount", "solde", "mouvement"],
};

function normHeader(h: any): string {
  return String(h || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function mapHeaders(headers: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  const norms = headers.map(normHeader);
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const idx = norms.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));
    if (idx >= 0) map[field] = idx;
  }
  return map;
}

function cell(row: any[], idx: number | undefined): any {
  if (idx == null || idx < 0) return "";
  return row[idx] ?? "";
}

function parseDateCell(v: any): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const y = v.getFullYear(), m = String(v.getMonth() + 1).padStart(2, "0"), d = String(v.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof v === "number" && Number.isFinite(v)) {
    // Excel serial date
    const epoch = new Date(Date.UTC(1899, 11, 30));
    const dt = new Date(epoch.getTime() + v * 86400000);
    if (!Number.isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear(), m = String(dt.getUTCMonth() + 1).padStart(2, "0"), d = String(dt.getUTCDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }
  }
  const s = String(v).trim();
  const fr = parseFrenchDateObj(s);
  if (fr) {
    const y = fr.getFullYear(), m = String(fr.getMonth() + 1).padStart(2, "0"), d = String(fr.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const slash = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})$/);
  if (slash) {
    const yy = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    return `${yy}-${slash[2].padStart(2, "0")}-${slash[1].padStart(2, "0")}`;
  }
  return s.slice(0, 10) || null;
}

function money(v: any): number {
  if (v == null || v === "") return 0;
  if (typeof v === "number" && Number.isFinite(v)) return Math.round(v);
  return Math.round(parseMontant(String(v)) || 0);
}

/** Parse first sheet of an Excel/CSV File into Sage lines. */
export async function parseSageExcel(file: File): Promise<{ lignes: SageLigne[]; headers: string[]; mapped: Record<string, number>; sheet: string }> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const aoa: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true });
  if (!aoa.length) return { lignes: [], headers: [], mapped: {}, sheet: sheetName };

  // Find header row (first non-empty with ≥2 known aliases)
  let headerRow = 0;
  let mapped: Record<string, number> = {};
  for (let i = 0; i < Math.min(15, aoa.length); i++) {
    const headers = (aoa[i] || []).map((h) => String(h ?? ""));
    const m = mapHeaders(headers);
    const score = Object.keys(m).length;
    if (score >= 2 && (m.date != null || m.montant != null || m.debit != null || m.credit != null)) {
      headerRow = i;
      mapped = m;
      break;
    }
  }
  const headers = (aoa[headerRow] || []).map((h) => String(h ?? ""));
  const lignes: SageLigne[] = [];
  for (let r = headerRow + 1; r < aoa.length; r++) {
    const row = aoa[r] || [];
    if (!row.some((c) => c !== "" && c != null)) continue;
    const debit = money(cell(row, mapped.debit));
    const credit = money(cell(row, mapped.credit));
    let montant = money(cell(row, mapped.montant));
    if (!montant && (debit || credit)) montant = credit - debit;
    if (!montant && !debit && !credit) {
      // skip empty money rows unless they have a libelle with ref-looking text — still skip
      continue;
    }
    const sens: SageLigne["sens"] = credit > 0 && debit <= 0 ? "credit" : debit > 0 && credit <= 0 ? "debit" : montant > 0 ? "credit" : montant < 0 ? "debit" : "neutre";
    const abs = Math.abs(montant || credit || debit);
    if (!abs) continue;
    const raw: Record<string, any> = {};
    headers.forEach((h, i) => { if (h) raw[h] = row[i]; });
    lignes.push({
      id: `sage-${r}`,
      date: parseDateCell(cell(row, mapped.date)),
      libelle: String(cell(row, mapped.libelle) || "").trim(),
      piece: String(cell(row, mapped.piece) || "").trim(),
      compte: String(cell(row, mapped.compte) || "").trim(),
      tiers: String(cell(row, mapped.tiers) || "").trim(),
      debit,
      credit,
      montant: sens === "debit" ? -abs : abs,
      sens,
      raw,
    });
  }
  return { lignes, headers, mapped, sheet: sheetName };
}

function daysBetween(a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const da = Date.parse(a.slice(0, 10));
  const db = Date.parse(b.slice(0, 10));
  if (Number.isNaN(da) || Number.isNaN(db)) return null;
  return Math.round((da - db) / 86400000);
}

function normText(s: string): string {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function scoreMatch(sage: SageLigne, app: AppMouvement): number {
  const sageAbs = Math.abs(sage.montant);
  const appAbs = Math.abs(app.montant);
  if (Math.abs(sageAbs - appAbs) > 1) return 0;
  let score = 50; // amount match
  // sens coherence (debit app ↔ debit sage)
  if (sage.sens !== "neutre" && sage.sens === app.sens) score += 10;
  const d = daysBetween(sage.date, app.date);
  if (d === 0) score += 25;
  else if (d != null && Math.abs(d) <= 3) score += 15;
  else if (d != null && Math.abs(d) <= 7) score += 5;
  const hay = normText(`${sage.libelle} ${sage.piece} ${sage.tiers}`);
  const ref = normText(app.ref);
  if (ref && hay.includes(ref.replace(/\s/g, ""))) score += 30;
  else if (ref && hay.includes(ref)) score += 25;
  const tiers = normText(app.tiers);
  if (tiers && tiers.length > 2 && (hay.includes(tiers) || normText(sage.tiers).includes(tiers))) score += 15;
  return score;
}

/** Build financial movements from app DATA for reconcile. */
export function collectAppMouvements(): AppMouvement[] {
  const out: AppMouvement[] = [];
  const push = (m: AppMouvement) => {
    if (!m.montant) return;
    out.push(m);
  };

  for (const c of DATA.chequesFournisseurs || []) {
    if (c.filiale && c.filiale !== FILIALE) continue;
    if (c.statut !== "decaisse") continue;
    push({
      id: `chf-${c.id || c.ref}`, kind: "chèque fournisseur", ref: c.ref, date: c.dateDecaissement || c.dateEmission || null,
      tiers: c.fournisseur || "", montant: Number(c.montant) || 0, sens: "debit",
      label: `Chèque fourn. ${c.ref}`, collection: "chequesFournisseurs",
    });
  }
  for (const c of DATA.ordresVirement || []) {
    if (c.filiale && c.filiale !== FILIALE) continue;
    if (c.statut !== "decaisse") continue;
    push({
      id: `ov-${c.id || c.ref}`, kind: "ordre de virement", ref: c.ref, date: c.dateDecaissement || c.dateEmission || null,
      tiers: c.fournisseur || "", montant: Number(c.montant) || 0, sens: "debit",
      label: `Virement ${c.ref}`, collection: "ordresVirement",
    });
  }
  for (const c of DATA.chequesClients || []) {
    if (c.filiale && c.filiale !== FILIALE) continue;
    if (c.statut !== "encaisse") continue;
    push({
      id: `chc-${c.id || c.ref}`, kind: "chèque client", ref: c.ref, date: c.dateEncaissement || c.dateEmission || null,
      tiers: c.client || "", montant: Number(c.montant) || 0, sens: "credit",
      label: `Chèque client ${c.ref}`, collection: "chequesClients",
    });
  }
  for (const p of DATA.paiements || []) {
    if (p.filiale && p.filiale !== FILIALE) continue;
    if (String(p.statut) !== "payee") continue;
    push({
      id: `pay-${p.id || p.ref}`, kind: "paiement", ref: p.ref, date: p.datePaiement || p.dateExecution || p.dateValidation || null,
      tiers: p.fournisseur || p.beneficiaire || "", montant: Number(p.montant) || 0, sens: "debit",
      label: `Paiement ${p.ref}`, collection: "paiements",
    });
  }
  for (const cr of DATA.creances || []) {
    if (cr.filiale && cr.filiale !== FILIALE) continue;
    const hist = cr.historiqueEncaissements || [];
    if (Array.isArray(hist) && hist.length) {
      hist.forEach((h: any, i: number) => {
        push({
          id: `cre-${cr.id || cr.ref}-${i}`, kind: "encaissement créance", ref: cr.ref,
          date: h.date || h.dateEncaissement || null, tiers: cr.client || "",
          montant: Number(h.montant) || 0, sens: "credit",
          label: `Encaissement ${cr.ref}`, collection: "creances",
        });
      });
    } else if ((Number(cr.montantEncaisse) || 0) > 0) {
      push({
        id: `cre-${cr.id || cr.ref}`, kind: "créance encaissée", ref: cr.ref,
        date: cr.dateFacturation || null, tiers: cr.client || "",
        montant: Number(cr.montantEncaisse) || 0, sens: "credit",
        label: `Créance ${cr.ref}`, collection: "creances",
      });
    }
  }
  const caisseMvts = DATA.caisse?.mouvements || [];
  for (const m of caisseMvts) {
    push({
      id: `caisse-${m.id || m.ref || m.date}-${m.montant}`, kind: "caisse",
      ref: m.ref || m.reference || "CAISSE", date: m.date || null,
      tiers: m.libelle || m.motif || "", montant: Math.abs(Number(m.montant) || 0),
      sens: Number(m.montant) < 0 || m.type === "sortie" ? "debit" : "credit",
      label: `Caisse ${m.libelle || m.ref || ""}`, collection: "caisse",
    });
  }
  return out;
}

/** Greedy best-match Sage lines ↔ app movements. */
export function reconcileSageWithApp(lignes: SageLigne[], apps = collectAppMouvements()): { pairs: MatchPair[]; orphansApp: MatchPair[]; resume: SageResume } {
  const usedApp = new Set<string>();
  const pairs: MatchPair[] = [];

  const sorted = lignes.slice().sort((a, b) => Math.abs(b.montant) - Math.abs(a.montant));
  for (const sage of sorted) {
    let best: { app: AppMouvement; score: number } | null = null;
    for (const app of apps) {
      if (usedApp.has(app.id)) continue;
      const score = scoreMatch(sage, app);
      if (score < 60) continue;
      if (!best || score > best.score) best = { app, score };
    }
    if (best) {
      usedApp.add(best.app.id);
      const note = best.score >= 90 ? "Correspondance forte" : best.score >= 75 ? "Correspondance probable" : "Correspondance faible";
      pairs.push({ sage, app: best.app, score: best.score, statut: "matched", note });
    } else {
      pairs.push({ sage, app: null, score: 0, statut: "orphan_sage", note: "Présent dans Sage, absent / non trouvé dans l'app" });
    }
  }

  const orphansApp: MatchPair[] = apps
    .filter((a) => !usedApp.has(a.id))
    .map((app) => ({
      sage: {
        id: `missing-${app.id}`, date: app.date, libelle: "", piece: "", compte: "", tiers: "",
        debit: app.sens === "debit" ? app.montant : 0, credit: app.sens === "credit" ? app.montant : 0,
        montant: app.sens === "debit" ? -app.montant : app.montant, sens: app.sens, raw: {},
      },
      app,
      score: 0,
      statut: "orphan_app" as const,
      note: "Présent dans l'app, absent du fichier Sage",
    }));

  const matched = pairs.filter((p) => p.statut === "matched");
  const orphanSage = pairs.filter((p) => p.statut === "orphan_sage");
  const resume: SageResume = {
    totalSage: lignes.length,
    totalApp: apps.length,
    matched: matched.length,
    orphanSage: orphanSage.length,
    orphanApp: orphansApp.length,
    ecarts: orphanSage.length + orphansApp.length,
    sommeSage: lignes.reduce((s, l) => s + Math.abs(l.montant), 0),
    sommeApp: apps.reduce((s, a) => s + Math.abs(a.montant), 0),
    sommeMatched: matched.reduce((s, p) => s + Math.abs(p.sage.montant), 0),
  };
  return { pairs, orphansApp, resume };
}

/** Download a blank Excel template for Comptabilité (any source). */
export function downloadSageTemplate() {
  const headers = ["Date", "Libellé", "N° pièce", "Compte", "Tiers", "Débit", "Crédit"];
  const sample = [
    ["2026-12-01", "Règlement fournisseur SONAP", "CHQ-2026-0042", "521000", "SONAP", 15000000, ""],
    ["2026-12-02", "Encaissement client Total", "ENC-2026-0010", "411000", "Total Guinée", "", 8500000],
  ];
  const ws = XLSX.utils.aoa_to_sheet([headers, ...sample]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Import");
  XLSX.writeFile(wb, `modele_import_comptable_dc_energy.xlsx`);
}

export function exportReconcileExcel(pairs: MatchPair[], orphansApp: MatchPair[], filename = "rapprochement_comptable") {
  const headers = ["Statut", "Date Sage", "Libellé Sage", "Pièce", "Montant Sage", "Sens", "Réf. app", "Type app", "Tiers app", "Montant app", "Score", "Note"];
  const rows = [
    ...pairs.map((p) => [
      p.statut, p.sage.date || "", p.sage.libelle, p.sage.piece, Math.abs(p.sage.montant), p.sage.sens,
      p.app?.ref || "", p.app?.kind || "", p.app?.tiers || "", p.app ? Math.abs(p.app.montant) : "", p.score || "", p.note || "",
    ]),
    ...orphansApp.map((p) => [
      p.statut, "", "", "", "", "",
      p.app?.ref || "", p.app?.kind || "", p.app?.tiers || "", p.app ? Math.abs(p.app.montant) : "", "", p.note || "",
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Rapprochement");
  XLSX.writeFile(wb, `${filename}_${String(DATA.today).replace(/\//g, "-")}.xlsx`);
}
