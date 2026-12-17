/* DC Energy alerts. Installed home-screen apps receive these when the phone is locked. */
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function show(data) {
  const title = data.title || "DC Energy";
  const icon = new URL("dc-energy-logo.png", self.registration.scope).href;
  const notificationUrl = data.url || "#/dashboard";
  const appUrl = new URL(notificationUrl.replace(/^\/+/, ""), self.registration.scope).href;
  const options = {
    body: data.body || "Nouvelle activité",
    icon,
    badge: icon,
    tag: data.tag || "dce-activity",
    renotify: true,
    silent: false,
    vibrate: [180, 80, 180, 80, 240],
    data: { url: appUrl },
  };
  return self.registration.showNotification(title, options);
}

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : "" }; }
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    open.forEach((client) => client.postMessage({ type: "dce-activity", ...data }));
    // Always a system banner: lock screen, another app, or another monitor.
    await show(data);
  })());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "dce-notify") {
    event.waitUntil(show(event.data));
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "#/dashboard", self.registration.scope).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of open) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(url);
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
