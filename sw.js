const CACHE_NAME = "edge-shell-v12";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./playbooks.js",
  "./app.js",
  "./time_display.js",
  "./sm2.js",
  "./learn_data.js",
  "./learn_data_orb15.js",
  "./learn_data_mr.js",
  "./learn_ui.js",
  "./replay_engine.js",
  "./replay_ui.js",
  "./shim.js",
  "./manifest.json",
  "./icon.svg",
  "./replay_pack.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.pathname.includes("/api/")) {
    return;
  }
  event.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((resp) => {
        if (
          resp &&
          resp.ok &&
          resp.type === "basic" &&
          url.origin === self.location.origin &&
          url.href.startsWith(self.registration.scope)
        ) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return resp;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        if (req.mode === "navigate") {
          const indexFallback = await caches.match("./index.html");
          if (indexFallback) return indexFallback;
        }
        return new Response("Offline", { status: 503, statusText: "Offline" });
      })
  );
});
