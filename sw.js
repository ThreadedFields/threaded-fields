/* Threaded Fields: shows alerts (30 Dec 2026). It keeps no copies of the website, so updates always come straight from the internet. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.title || "Threaded Fields", { body: d.body || "", icon: "/icon-192.png", badge: "/icon-192.png", tag: d.tag || undefined, data: { url: d.url || "/" } }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const u = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin);
  if (u.origin !== self.location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async L => {
    const c = L.find(x => new URL(x.url).pathname === "/") || L[0];
    if (!c) return self.clients.openWindow(u.href);
    c.postMessage({ tfOpen: u.hash || "" });
    return c.focus();
  }));
});
