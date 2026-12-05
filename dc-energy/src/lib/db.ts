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

export type Row = Record<string, any>;
export interface DbResult<T = any> { data: T | null; error: { message: string; code?: string } | null }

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

export async function dbUpdate(table: string, ref: any, patch: Row, refCol?: string): Promise<boolean> {
  const col = refCol || "ref";
  const { data, error } = await sb.from(table).update(versBase(patch)).eq(col, ref).select();
  if (error) {
    console.error(error);
    toast(`Sauvegarde impossible (${table}) — ${error.message || "vérifiez la connexion à la base"}.`);
    return false;
  }
  if (!data || data.length === 0) {
    toast(`Sauvegarde impossible (${table}) — dossier introuvable en base (${ref}). Il n'a probablement jamais été enregistré correctement.`);
    return false;
  }
  return true;
}

export async function dbInsert(table: string, row: Row): Promise<Row | null> {
  const { data, error } = await sb.from(table).insert(versBase(row)).select().single();
  if (error) {
    console.error(error);
    toast(`Enregistrement impossible (${table}) — ${error.message || "vérifiez la connexion à la base"}.`);
    return null;
  }
  return data;
}

export async function dbDelete(table: string, ref: any, refCol?: string): Promise<boolean> {
  const col = refCol || "ref";
  const { error } = await sb.from(table).delete().eq(col, ref);
  if (error) {
    console.error(error);
    toast(`Suppression impossible (${table}) — ${error.message || "vérifiez la connexion à la base"}.`);
    return false;
  }
  return true;
}

export async function dbUpsert(table: string, rows: Row[], onConflict: string): Promise<boolean> {
  const { error } = await sb.from(table).upsert(rows.map(versBase), { onConflict });
  if (error) { console.error(error); return false; }
  return true;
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
    if (!error) return { ref, data, error: null };
    lastError = error;
    if (error.code !== "23505") break;
  }
  console.error(lastError);
  toast(`Enregistrement impossible (${table}) — ${(lastError && lastError.message) || "vérifiez la connexion à la base"}.`);
  return { ref: null, data: null, error: lastError };
}

/** Uploads a file to the documents bucket and returns its public URL. */
export async function uploadFile(file: File, folder: string): Promise<string | null> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${folder}/${Date.now()}_${safeName}`;
  const { error } = await sb.storage.from("documents").upload(path, file, { upsert: false });
  if (error) {
    console.error("Upload storage error:", error);
    toast('⚠ Échec de l\'envoi du fichier — vérifiez que le bucket "documents" existe dans Supabase Storage.');
    return null;
  }
  const { data } = sb.storage.from("documents").getPublicUrl(path);
  return data ? data.publicUrl : null;
}

/** Calls a Supabase Edge Function (e.g. admin-manage-user, send-email). */
export async function invokeFunction(name: string, body: any): Promise<{ data: any; error: any }> {
  return sb.functions.invoke(name, { body });
}
