// [PRUEBAS] Usa su propia caché y no toca la de la web buena.
// Permite instalar La Quiniela en el móvil y abrirla aunque falle la conexión.
// Siempre intenta bajar la versión nueva primero; si no hay red, usa la guardada.
const PREFIJO = "porrazo-pruebas-";
const CACHE = PREFIJO + "v6";
const BASE = ["./", "./index.html", "./app.js", "./config.js", "./supabase.js", "./manifest.webmanifest", "./icons/icon-192.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIJO) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    // no-cache: pregunta siempre a GitHub si hay versión nueva (si no la hay, no baja nada)
    fetch(e.request, { cache: "no-cache" })
      .then(r => {
        if (r.ok){ const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); }
        return r;
      })
      // Sin red: lo guardado. La página principal solo sustituye a páginas, nunca a un .js
      // (si no, la app se cree sin configurar y muestra un mensaje que no toca)
      .catch(() => caches.match(e.request).then(r => r ||
        (e.request.mode === "navigate" ? caches.match("./index.html") : Response.error())))
  );
});

// Avisos al móvil: los manda el robot (scripts/avisos.py) 2 h antes de cada jornada
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "El Porrazo", {
    body: d.body || "",
    tag: d.tag || "porrazo",
    renotify: true,
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    data: { url: d.url || "./" }
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(ws => {
    const w = ws.find(c => c.url.startsWith(self.registration.scope));
    return w ? w.focus() : clients.openWindow(url);
  }));
});
