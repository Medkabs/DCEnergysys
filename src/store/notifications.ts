import { SCOPE_KEY } from "@/lib/config";
import { sb } from "@/lib/db";
import type { Database } from "@/lib/database.types";

export type PersistentNotification = Database["public"]["Tables"]["notifications"]["Row"];
export type OrdreDGNotification = PersistentNotification;

export const ordreDGNotificationKey = (orderId: string) => `ordre-dg:${orderId}`;

export async function loadPersistentNotifications(profileId: string, isAdmin: boolean) {
  const rows: PersistentNotification[] = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const query = sb
      .from("notifications")
      .select("*")
      .eq("scope", SCOPE_KEY);
    const result = isAdmin
      ? await query.order("created_at", { ascending: false }).range(from, from + pageSize - 1)
      : await query.eq("profile_id", profileId).order("created_at", { ascending: false }).range(from, from + pageSize - 1);
    if (result.error) return { data: null, error: result.error };
    rows.push(...(result.data || []));
    if ((result.data || []).length < pageSize) break;
  }
  return { data: rows, error: null };
}

export async function marquerNotificationLue(notification: PersistentNotification): Promise<string | null> {
  if (notification.read_at) return notification.read_at;
  const patch = { read_at: new Date().toISOString() };
  const query = sb
    .from("notifications")
    .update(patch)
    .eq("id", notification.id)
    .eq("scope", SCOPE_KEY);
  const result = await query
    .eq("profile_id", notification.profile_id)
    .select("read_at")
    .maybeSingle();
  if (result.error) throw new Error(result.error.message);
  return result.data?.read_at || notification.read_at;
}

export async function creerNotificationsOrdreDG(orderId: string, roles: string[], view: string): Promise<number> {
  if (!roles.length) return 0;
  const { data, error } = await sb.rpc("creer_notifications_ordre_dg", {
    p_order_id: orderId,
    p_roles: roles,
    p_view: view,
  });
  if (error) throw new Error(error.message);
  return typeof data === "number" ? data : 0;
}

export async function traiterNotificationOrdreDG(notificationId: string): Promise<string> {
  const { data, error } = await sb.rpc("traiter_notification_ordre_dg", {
    p_notification_id: notificationId,
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== "object" || Array.isArray(data) || data.success !== true ||
      typeof data.processed_at !== "string") {
    throw new Error("La base n'a pas confirmé le traitement de la notification.");
  }
  return data.processed_at;
}

export async function traiterNotificationPersistante(
  notification: Pick<PersistentNotification, "id" | "type">,
): Promise<string> {
  if (notification.type === "ordre_dg") {
    return traiterNotificationOrdreDG(notification.id);
  }

  if (notification.type !== "workflow") {
    throw new Error(
      `Le traitement n'est pas autorisé pour le type de notification "${notification.type}".`,
    );
  }

  const { data, error } = await sb.rpc("traiter_notification_persistante", {
    p_notification_id: notification.id,
  });

  if (error) throw new Error(error.message);

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data.success !== true ||
    typeof data.processed_at !== "string"
  ) {
    throw new Error("La base n'a pas confirmé le traitement de la notification.");
  }

  return data.processed_at;
}
