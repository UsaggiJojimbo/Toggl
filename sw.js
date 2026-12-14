
// Service Worker TOGGL
// Cache hors connexion avec vérification de l'authentification Cloudflare.

// IMPORTANT : incrémenter cette version à chaque mise à jour.
const CACHE = "toggl-v10-auth";

const FICHIERS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];

// Vérifie que le Worker Cloudflare a autorisé la réponse.
function estAuthentifie(response) {
  return response &&
    response.ok &&
    response.headers.get("X-TOGGL-Authenticated") === "yes";
}

// Installation : mise en cache uniquement après authentification.
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);

    try {
      for (const fichier of FICHIERS) {
        const response = await fetch(fichier, {
          credentials: "same-origin",
          cache: "no-store"
        });

        if (!estAuthentifie(response)) {
          throw new Error(
            "Authentification nécessaire pour mettre en cache : " + fichier
          );
        }

        const url = new URL(fichier, self.registration.scope);
        await cache.put(url.href, response);
      }

      await self.skipWaiting();
    } catch (error) {
      await caches.delete(CACHE);
      throw error;
    }
  })());
});

// Activation : nettoyage des anciennes versions de TOGGL.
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

// Réseau prioritaire :
// - en ligne, Cloudflare vérifie la session ;
// - hors ligne, les fichiers déjà autorisés sont utilisés.
self.addEventListener("fetch", event => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Ne jamais intercepter les opérations de connexion et déconnexion.
  if (
    url.pathname === "/__login" ||
    url.pathname === "/__logout"
  ) {
    return;
  }

  event.respondWith((async () => {
    try {
      const response = await fetch(request);

      // Ne conserver en cache que les réponses authentifiées.
      if (estAuthentifie(response)) {
        const cache = await caches.open(CACHE);
        await cache.put(request, response.clone());
      }

      // Une page de connexion n'est jamais mise en cache.
      return response;

    } catch (error) {
      // Pas de réseau : utiliser les fichiers précédemment autorisés.
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);

      if (cached) return cached;

      // Pour une navigation, tenter d'afficher l'application.
      if (request.mode === "navigate") {
        const page = await cache.match(
          new URL("./index.html", self.registration.scope).href
        );

        if (page) return page;
      }

      return new Response(
        "TOGGL est indisponible hors connexion. Connecte-toi une première fois avec Internet.",
        {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=UTF-8" }
        }
      );
    }
  })());
});
