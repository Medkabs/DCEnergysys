import { sb } from "@/lib/db";
import type { Database } from "@/lib/database.types";

export type AppelLog = Database["public"]["Tables"]["appel_logs"]["Row"];
export type AppelLogStatus = "ringing" | "missed" | "declined" | "answered" | "completed";
export const APPEL_LOG_UPDATED_EVENT = "dce:appel-log-updated";

export async function compterNotificationsAppels(profileId: string): Promise<number> {
  const [appelsManques, appelsRefuses] = await Promise.all([
    sb
      .from("appel_logs")
      .select("id", { count: "exact", head: true })
      .eq("callee_profile_id", profileId)
      .in("status", ["missed", "declined"])
      .is("callee_read_at", null),
    sb
      .from("appel_logs")
      .select("id", { count: "exact", head: true })
      .eq("caller_profile_id", profileId)
      .in("status", ["missed", "declined"])
      .is("caller_read_at", null),
  ]);
  if (appelsManques.error) throw new Error(appelsManques.error.message);
  if (appelsRefuses.error) throw new Error(appelsRefuses.error.message);
  return (appelsManques.count || 0) + (appelsRefuses.count || 0);
}

export async function marquerNotificationsAppelsLues(profileId: string): Promise<void> {
  const { error } = await sb.rpc("marquer_appels_manques_lus");
  if (error) throw new Error(error.message);
  const remaining = await compterNotificationsAppels(profileId);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(APPEL_LOG_UPDATED_EVENT, {
      detail: { callNotificationsCount: remaining },
    }));
  }
  if (remaining > 0) {
    throw new Error(`${remaining} notification${remaining > 1 ? "s restent" : " reste"} non lue${remaining > 1 ? "s" : ""} après la mise à jour.`);
  }
}

export async function chargerJournalAppels(): Promise<AppelLog[]> {
  const { data, error } = await sb
    .from("appel_logs")
    .select("*")
    .order("started_at", { ascending: false })
    .limit(200);
  if (error) {
    const message = error.code === "PGRST205"
      ? "L'historique synchronisé n'est pas encore activé sur la base de données."
      : error.message;
    throw new Error(message);
  }
  return data || [];
}

export async function creerJournauxAppel(input: {
  roomId: string;
  caller: { id: string; nom: string };
  callees: { id: string; nom: string }[];
  kind: "audio" | "video";
  startedAt: string;
}): Promise<void> {
  const rows: Database["public"]["Tables"]["appel_logs"]["Insert"][] = input.callees.map((callee) => ({
    room_id: input.roomId,
    caller_profile_id: input.caller.id,
    caller_name: input.caller.nom,
    callee_profile_id: callee.id,
    callee_name: callee.nom,
    kind: input.kind,
    status: "ringing",
    started_at: input.startedAt,
  }));
  const { error } = await sb.from("appel_logs").insert(rows);
  if (error) throw new Error(error.message);
}

export async function mettreAJourJournalAppel(input: {
  roomId: string;
  callerId: string;
  calleeIds: string[];
  status: AppelLogStatus;
  endedAt?: string | null;
  durationSeconds?: number;
  onlyIfStatus?: AppelLogStatus;
  requireMatch?: boolean;
}): Promise<void> {
  if (!input.calleeIds.length) return;
  let query = sb
    .from("appel_logs")
    .update({
      status: input.status,
      ended_at: input.endedAt,
      duration_seconds: input.durationSeconds,
    })
    .eq("room_id", input.roomId)
    .eq("caller_profile_id", input.callerId)
    .in("callee_profile_id", input.calleeIds);
  if (input.onlyIfStatus) query = query.eq("status", input.onlyIfStatus);
  const { data, error } = await query.select("id");
  if (error) throw new Error(error.message);
  if (input.requireMatch && !data?.length) {
    throw new Error("Aucune ligne d'historique d'appel correspondante n'a été mise à jour.");
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(APPEL_LOG_UPDATED_EVENT));
}

export async function marquerAppelRecu(input: {
  roomId: string;
  calleeId: string;
  status: "missed" | "declined";
}): Promise<void> {
  const { error } = await sb
    .from("appel_logs")
    .update({ status: input.status, ended_at: new Date().toISOString(), duration_seconds: 0 })
    .eq("room_id", input.roomId)
    .eq("callee_profile_id", input.calleeId)
    .eq("status", "ringing");
  if (error) throw new Error(error.message);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(APPEL_LOG_UPDATED_EVENT));
}
