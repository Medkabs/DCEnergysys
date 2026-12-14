import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const mode = (import.meta.env.VITE_DATA_MODE as string | undefined) ?? (url && key ? "supabase" : "local");

export const DATA_MODE: "supabase" | "local" = mode === "supabase" && url && key ? "supabase" : "local";

export const supabase: SupabaseClient | null = DATA_MODE === "supabase" ? createClient(url!, key!) : null;
