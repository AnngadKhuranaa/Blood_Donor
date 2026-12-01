/*
 * Pulse push service worker. Registered by src/lib/push.ts at scope "/".
 *
 * Deliberately has no Firebase code: FCM delivers through the browser's standard Push API, so
 * the payload arrives here as JSON ({ notification: { title, body }, data: { type, requestId } })
 * and we show and route it ourselves. That keeps Firebase config out of a static file and the
 * click target inside our own routes (works on http://localhost too).
 */

self.addEventListener("install", () => self.skipWaiting());
// Take control of open tabs right away, so notificationclick can navigate them.
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    return;
  }
  const data = payload.data || {};
  const notification = payload.notification || {};

  event.waitUntil(
    (async () => {
      // A visible Pulse tab already shows the full-screen alert via Socket.io: don't double up.
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (windows.some((w) => w.visibilityState === "visible")) return;

      await self.registration.showNotification(notification.title || "Urgent blood request", {
        body: notification.body || "A hospital near you needs your blood group.",
        // One notification per request: a retry or re-send replaces it instead of stacking.
        tag: data.requestId ? `request-${data.requestId}` : "pulse",
        renotify: true,
        requireInteraction: true,
        data: { requestId: data.requestId || null },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { requestId } = event.notification.data || {};
  const url = new URL(requestId ? `/donor/requests/${requestId}` : "/donor", self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const tab = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (tab) {
        try {
          await tab.focus();
          await tab.navigate(url);
          return;
        } catch {
          // Not controlled by this worker (yet): fall through to a new window.
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
