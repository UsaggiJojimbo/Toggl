
const CACHE = "toggl-v11-auth";

const FICHIERS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];

function estAuthentifie(response) {
  return response &&
    response.ok &&
    response.headers.get("X-TOGGL-Authenticated") === "yes";
}

// Installation et mise en cache des fichiers autorisés.
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);

    try {
      for (const fichier of FICHIERS) {
        const url = new URL(fichier, self.registration.scope);

        const response = await fetch(url.href, {
          credentials: "same-origin",
          cache: "no-store"
        });

        if (!estAuthentifie(response)) {
          throw new Error("Fichier non autorisé : " + url.href);
        }

        await cache.put(url.href, response);
      }

      await self.skipWaiting();
    } catch (error) {
      await caches.delete(CACHE);
      throw error;
    }
  })());
});

// Nettoyage des anciens caches.
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith("toggl-") && key !== CACHE)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Réseau prioritaire, cache en secours hors connexion.
self.addEventListener("fetch", event => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (
    url.pathname === "/__login" ||
    url.pathname === "/__logout"
  ) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);

      if (estAuthentifie(response)) {
        const cache = await caches.open(CACHE);
        await cache.put(request, response.clone());
      }

      return response;

    } catch (error) {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);

      if (cached) return cached;

      if (request.mode === "navigate") {
        const pageUrl = new URL(
          "./index.html",
          self.registration.scope
        );

        const page = await cache.match(pageUrl.href);

        if (page) return page;
      }

      return new Response(
        "TOGGL est indisponible hors connexion.",
        {
          status: 503,
          headers: {
            "Content-Type": "text/plain; charset=UTF-8"
          }
        }
      );
    }
  })());
});
