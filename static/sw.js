// Lets the app open without a connection. It keeps only the files listed here: never
// an /api answer, never anything from the account, never another site.
const CACHE = "frostjar-1";
const SHELL = ["/", "/style.css", "/app.js", "/account.js", "/art.js", "/cloud.js", "/data.js", "/store.js", "/ui.js", "/words.js",
  "/icon.svg", "/icon-192.png", "/manifest.webmanifest", "/help.html", "/privacy.html", "/terms.html", "/why.html", "/why.js"];

// While the free server wakes up, its host answers with a page of its own. Do not keep that one.
const isOurs = (response) => response.ok && response.headers.get("X-App") === "frost-jar";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(SHELL.map(async (path) => {
    const response = await fetch(path, { cache: "no-cache" });
    if (!isOurs(response)) throw new Error(`not ready: ${path}`); // the browser tries again next time
    await cache.put(path, response);
  }))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const { pathname, origin } = new URL(event.request.url);
  if (event.request.method !== "GET" || origin !== location.origin || !SHELL.includes(pathname)) return;
  event.respondWith(fetch(event.request).then((response) => {
    if (isOurs(response)) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(pathname, copy)));
    }
    return response;
  }).catch(async () => (await caches.match(pathname)) || Response.error()));
});
