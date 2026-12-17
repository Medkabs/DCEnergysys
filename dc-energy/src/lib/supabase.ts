import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error("Missing Supabase environment variables.");
}

/** Read before createClient: the client strips the recovery tokens from the URL. */
export const OUVERT_PAR_LIEN_RECUPERATION = typeof location !== "undefined" && /type=recovery/.test(location.hash + location.search);

export const supabase = createClient<Database>(supabaseUrl, supabasePublishableKey);
