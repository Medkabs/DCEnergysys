/*
 * Data access layer.
 *
 * Two interchangeable backends behind one API:
 * Every read and write goes to Supabase.
 *
 * Business code only uses the helpers at the bottom of this file (dbInsert, dbUpdate, dbDelete,
 * insertAvecRefUnique, nextRefFrais, dbSelect, dbUpsert, uploadFile), exactly like the original.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { toast } from "./ui";
import { parseFrenchDateSort } from "./format";
import { formatVisaLockError } from "./visaErrors";

export type Row = Record<string, any>;
export interface DbResult<T = any> { data: T | null; error: { message: string; code?: string } | null }

const NUMERIC_FIELDS: Record<string, string[]> = {
  commandes_clients: ["quantite", "montant"],
};

function invalidNumericField(table: string, row: Row): string | null {
  for (const field of NUMERIC_FIELDS[table] ?? []) {
    const value = row[field];
    if (value !== null && value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) {
      return field;
    }
  }
  return null;
}

export interface SelectOptions {
  eq?: Record<string, any>;
  ilike?: [string, string];
  order?: string;
  ascending?: boolean;
  limit?: number;
}

export const sb: SupabaseClient = supabase;

/** DATA.today is a French display date ("Vendredi 4 décembre 2026"); date columns need ISO. */
const DATE_FR = /^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+\d{1,2}(er)?\s+[a-zà-ÿ]+\s+\d{4}$/i;
function versBase(row: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === "string" && DATE_FR.test(v.trim())) {
      const n = parseFrenchDateSort(v.replace(/(\d)er\b/, "$1"));
      out[k] = n ? `${Math.floor(n / 10000)}-${String(Math.floor(n / 100) % 100).padStart(2, "0")}-${String(n % 100).padStart(2, "0")}` : v;
    } else out[k] = v;
  }
  return out;
}

/** Observer notified after every successful business write (used for « Ordre DG » attribution). */
export type WriteEvent = { table: string; op: "insert" | "update" | "delete"; ref: any; patch?: Row };
let writeObserver: ((e: WriteEvent) => void) | null = null;
export function setWriteObserver(fn: ((e: WriteEvent) => void) | null) { writeObserver = fn; }
export function notifyWrite(e: WriteEvent) { try { writeObserver?.(e); } catch (err) { console.warn("[writeObserver]", err); } }

/** Kept so existing callers can record who is signed in. The audit rows themselves are written by the database. */
export function setAuditActor(_name: string) {}

/* ---------------------------------------------------------------------- */
/* PUBLIC API                                                               */
/* ---------------------------------------------------------------------- */
export async function dbSelect(table: string, opts?: SelectOptions): Promise<DbResult<Row[]>> {
  let q: any = sb.from(table).select("*");
  if (opts?.eq) for (const [k, v] of Object.entries(opts.eq)) q = q.eq(k, v);
  if (opts?.ilike) q = q.ilike(opts.ilike[0], opts.ilike[1]);
  if (opts?.order) q = q.order(opts.order, { ascending: opts.ascending !== false });
  if (opts?.limit) q = q.limit(opts.limit);
  const { data, error } = await q;
  return { data, error };
}

export async function dbUpdate(
  table: string,
  ref: any,
  patch: Row,
  refCol?: string
): Promise<boolean> {
  const invalidField = invalidNumericField(table, patch);

  if (invalidField) {
    toast(`Mise à jour bloquée : ${invalidField} doit être un nombre.`);
    return false;
  }

  const col = refCol || (
    table === "fournisseurs_transport" ? "id" : "ref"
  );

  const { data, error } = await sb
    .from(table)
    .update(versBase(patch))
    .eq(col, ref)
    .select();

  if (error) {
    console.error(`[dbUpdate:${table}]`, error);
    toast(`Sauvegarde impossible (${table}) — ${formatVisaLockError(error)}.`);
    return false;
  }

  if (!data || data.length === 0) {
    console.error(`[dbUpdate:${table}] No row returned`, {
      ref,
      column: col,
      patch,
    });
    toast(
      `Sauvegarde impossible (${table}) — aucun enregistrement trouvé pour ${col}=${ref}.`
    );
    return false;
  }

  notifyWrite({ table, op: "update", ref, patch });
  return true;
}

export async function dbInsert(table: string, row: Row): Promise<Row | null> {
  const invalidField = invalidNumericField(table, row);
  if (invalidField) {
    toast(`Enregistrement bloqué : ${invalidField} doit être un nombre.`);
    return null;
  }
  const { data, error } = await sb.from(table).insert(versBase(row)).select().single();
  if (error) {
    console.error(error);
    toast(`Enregistrement impossible (${table}) — ${error.message || "vérifiez la connexion à la base"}.`);
    return null;
  }
  notifyWrite({
    table,
    op: "insert",
    ref: (data as any)?.ref ?? (data as any)?.reference ?? (row as any)?.ref ?? (row as any)?.reference,
    patch: row,
  });
  return data;
}

export async function dbDelete(table: string, ref: any, refCol?: string): Promise<boolean> {
  const col = refCol || "ref";
  const { count, error } = await sb.from(table).delete({ count: "exact" }).eq(col, ref);
  if (error) {
    console.error(error);
    toast(`Suppression impossible (${table}) — ${error.message || "vérifiez la connexion à la base"}.`);
    return false;
  }
  if (count === 0) {
    toast(`Suppression impossible (${table}) — aucun dossier trouvé pour ${ref}.`);
    return false;
  }
  notifyWrite({ table, op: "delete", ref });
  return true;
}

export async function dbUpsert(table: string, rows: Row[], onConflict: string): Promise<boolean> {
  try {
    const { error } = await sb.from(table).upsert(rows.map(versBase), { onConflict });
    if (error) {
      console.error(error);
      toast(`Sauvegarde impossible (${table}) — ${error.message || "vérifiez la connexion à la base"}.`);
      return false;
    }
    return true;
  } catch (error) {
    console.error(error);
    const message = error instanceof Error ? error.message : "vérifiez la connexion à la base";
    toast(`Sauvegarde impossible (${table}) — ${message}.`);
    return false;
  }
}

/**
 * Next sequential reference for a prefix, read from the database rather than only from what this
 * browser has loaded — two people submitting minutes apart would otherwise compute the same ref.
 */
export async function nextRefFrais(table: string, prefix: string, localArr?: any[]): Promise<string> {
  const re = new RegExp("^" + prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\d+)$");
  let max = 0;
  const take = (ref: any) => { const m = String(ref || "").match(re); if (m) max = Math.max(max, parseInt(m[1], 10)); };
  (localArr || []).forEach((x) => take(x.ref));
  try {
    const { data, error } = await sb.rpc("refs_avec_prefixe", { p_table: table, p_prefix: prefix });
    if (!error && data) (data as any[]).forEach(take);
    else {
      const like = prefix.replace(/[%_]/g, "\\$&") + "%";
      const { data: d2 } = await sb.from(table).select("ref").ilike("ref", like);
      (d2 || []).forEach((x: any) => take(x.ref));
    }
  } catch (e) { console.error(e); }
  return prefix + String(max + 1).padStart(4, "0");
}

/** Insert with a guaranteed-unique reference: on a duplicate-ref collision, regenerate and retry. */
export async function insertAvecRefUnique(
  table: string, prefix: string, localArr: any[], buildDbRow: (ref: string) => Row, maxAttempts = 6,
): Promise<{ ref: string | null; data: Row | null; error: any }> {
  let lastError: any = null;
  for (let i = 0; i < maxAttempts; i++) {
    const ref = await nextRefFrais(table, prefix, localArr);
    const { data, error } = await sb.from(table).insert(versBase(buildDbRow(ref))).select().single();
    if (!error) { notifyWrite({ table, op: "insert", ref, patch: data || undefined }); return { ref, data, error: null }; }
    lastError = error;
    if (error.code !== "23505") break;
  }
  console.error(lastError);
  toast(`Enregistrement impossible (${table}) — ${(lastError && lastError.message) || "vérifiez la connexion à la base"}.`);
  return { ref: null, data: null, error: lastError };
}

/** Calls a Supabase Edge Function (e.g. admin-manage-user, send-email). */
export async function invokeFunction(name: string, body: any): Promise<{ data: any; error: any }> {
  return sb.functions.invoke(name, { body });
}

/** Uploads a file to the private documents bucket and returns its storage URL. */
export async function uploadFile(file: File, folder: string): Promise<string | null> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${folder}/${Date.now()}_${safeName}`;

  const { data, error } = await sb.storage
    .from("documents")
    .upload(path, file, { upsert: false });

  if (error) {
    console.error("Upload storage error:", {
      message: error.message,
      name: error.name,
      statusCode: error.statusCode,
      error,
      path,
    });

    toast(`Échec de l'envoi — ${error.message}`);
    return null;
  }

  // Keep the private storage path; signed URLs are generated when opening the file.
  return data.path;
}
