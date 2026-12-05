import { supabase } from "@/lib/supabase";

/** Purchase requests (demandes d'achat) for DC Energy. */
export async function listPurchaseRequests() {
  const { data, error } = await supabase
    .from("demandes_achat")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function getPurchaseRequest(id: string) {
  const { data, error } = await supabase
    .from("demandes_achat")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}
