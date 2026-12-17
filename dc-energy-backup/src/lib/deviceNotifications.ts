import { useEffect, useRef } from "react";
import { sb } from "@/lib/db";
import { publicAssetUrl } from "@/lib/config";

/** Public half of the push key. The private half stays on the server. */
export const VAPID_PUBLIC_KEY = "BLoXd9sVLjpJ0Z6nnaivGpFXYUv67V9kk6MzMrtcrqpK5SyPE1JXHmuHQsaoaEq2PQMmVvyNPnV1x68PuuJjiEI";

type AlertPayload = { title: string; body: string; url?: string; tag?: string };

let audio: AudioContext | null = null;
const DEFAULT_NOTIFICATION_URL = `${import.meta.env.BASE_URL}#/dashboard`;
const LOGO_URL = publicAssetUrl("dc-energy-logo.png");

function iosDevice() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent);
}

export function installedOnHomeScreen() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
}

export function notificationsSupported() {
  return "Notification" in window && "serviceWorker" in navigator;
}

export async function registerAlertWorker() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register(publicAssetUrl("sw.js"), { scope: import.meta.env.BASE_URL });
  } catch {
    return null;
  }
}

function keyBytes(value: string) {
  const pad = "=".repeat((4 - (value.length % 4)) % 4);
  const b64 = (value + pad).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** A short two-tone ring. The browser allows it after the person taps the bell. */
export function ring() {
  try {
    audio = audio || new AudioContext();
    const ctx = audio;
    if (ctx.state === "suspended") void ctx.resume();
    const now = ctx.currentTime;
    [880, 1175].forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = now + index * 0.18;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.18);
    });
  } catch { /* this device blocked the tone */ }
}

export async function showDeviceAlert(payload: AlertPayload) {
  const reg = await registerAlertWorker();
  const data = { ...payload, url: payload.url || DEFAULT_NOTIFICATION_URL, tag: payload.tag || "dce-activity" };
  if (reg) {
    await reg.showNotification(data.title, {
      body: data.body,
      icon: LOGO_URL,
      badge: LOGO_URL,
      tag: data.tag,
      silent: false,
      data: { url: data.url },
      vibrate: [180, 80, 180, 80, 240],
    } as NotificationOptions & { vibrate?: number[] });
    return;
  }
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification(data.title, { body: data.body, icon: LOGO_URL, tag: data.tag });
  }
}

const BANNER_KEY = "dce_device_banners";

export function bannerPreference(): "on" | "off" {
  try { return localStorage.getItem(BANNER_KEY) === "on" ? "on" : "off"; } catch { return "off"; }
}

function setBannerPreference(value: "on" | "off") {
  localStorage.setItem(BANNER_KEY, value);
}

async function saveSubscription(profileId: string, role: string) {
  const reg = await navigator.serviceWorker.ready;
  if (!reg.pushManager) throw new Error("push");
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(VAPID_PUBLIC_KEY),
    });
  }
  const json = sub.toJSON();
  const { error } = await sb.from("push_subscriptions").upsert({
    profile_id: profileId,
    role,
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh || "",
    auth: json.keys?.auth || "",
  }, { onConflict: "endpoint" });
  if (error) throw error;
}

/** Whether this device can already show a banner after DC Energy is closed. */
export async function deviceBannerState(): Promise<"on" | "off" | "denied" | "unsupported" | "ios-install"> {
  if (iosDevice() && !installedOnHomeScreen()) return "ios-install";
  if (!notificationsSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted" || bannerPreference() !== "on") return "off";
  try {
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration>((_, reject) => window.setTimeout(() => reject(new Error("timeout")), 2500)),
    ]);
    const sub = await reg.pushManager.getSubscription();
    return sub ? "on" : "off";
  } catch {
    return "off";
  }
}

/** Bell tap. Returns why the device cannot receive alerts yet. */
export async function enableDeviceAlerts(profileId: string, role: string): Promise<"ok" | "ios-install" | "denied" | "unsupported" | "not-saved"> {
  if (iosDevice() && !installedOnHomeScreen()) return "ios-install";
  if (!notificationsSupported()) return "unsupported";
  ring();
  let permission = Notification.permission;
  if (permission === "default") permission = await Notification.requestPermission();
  if (permission !== "granted") return "denied";
  try {
    await saveSubscription(profileId, role);
  } catch {
    setBannerPreference("off");
    return "not-saved";
  }
  setBannerPreference("on");
  return "ok";
}

/** Stops banners on this device until the switch is turned on again. */
export async function disableDeviceAlerts() {
  setBannerPreference("off");
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    await sub.unsubscribe();
    await sb.from("push_subscriptions").delete().eq("endpoint", endpoint);
  } catch { /* the switch stays off even if the browser keeps an old registration */ }
}

export function useDeviceAlerts(opts: {
  profileId?: string | null;
  role?: string | null;
  alerts: number;
  unread: number;
}) {
  const armed = useRef(false);
  const alerts = useRef(opts.alerts);
  const unread = useRef(opts.unread);
  const latest = useRef(opts);
  latest.current = opts;

  useEffect(() => {
    void registerAlertWorker();
    if (opts.profileId && opts.role && bannerPreference() === "on" && notificationsSupported() && Notification.permission === "granted" && (!iosDevice() || installedOnHomeScreen())) {
      void saveSubscription(opts.profileId, opts.role);
    }
    const onPush = (event: MessageEvent) => {
      if (event.data?.type !== "dce-activity") return;
      ring();
    };
    navigator.serviceWorker?.addEventListener("message", onPush);
    const arm = window.setTimeout(() => {
      alerts.current = latest.current.alerts;
      unread.current = latest.current.unread;
      armed.current = true;
    }, 2500);
    return () => {
      window.clearTimeout(arm);
      navigator.serviceWorker?.removeEventListener("message", onPush);
    };
    // Arm once per signed-in person. Later count changes are watched below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.profileId]);

  useEffect(() => {
    if (!armed.current || !opts.profileId) {
      alerts.current = opts.alerts;
      unread.current = opts.unread;
      return;
    }
    const newAlerts = opts.alerts > alerts.current;
    const newMessages = opts.unread > unread.current;
    alerts.current = opts.alerts;
    unread.current = opts.unread;
    if (!newAlerts && !newMessages) return;
    if (bannerPreference() !== "on" || Notification.permission !== "granted") return;
    ring();
    const payload = newMessages && !newAlerts
      ? { title: "Nouveau message", body: "Vous avez un message dans DC Energy.", url: DEFAULT_NOTIFICATION_URL, tag: "dce-message" }
      : { title: "DC Energy", body: opts.alerts > 1 ? `${opts.alerts} activités attendent votre action.` : "Une activité attend votre action.", url: `${import.meta.env.BASE_URL}#/attente`, tag: "dce-activity" };
    void showDeviceAlert(payload);
  }, [opts.alerts, opts.unread, opts.profileId]);
}
