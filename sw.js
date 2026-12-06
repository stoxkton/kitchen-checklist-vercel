/* Kitchen Checklist — offline shell cache + push.
   Pattern copied from Path to Field (dad's Vercel app): pages are
   NETWORK-FIRST (online always means the current version; the saved
   copy answers only when the fetch itself fails). API calls (/api/*)
   are NEVER cached — subscriptions and tidy state always hit the
   network. The document is stored under ONE canonical key. */

var CACHE = "kc-shell-v1";

var SHELL = [
  "/",
  "/index.html",
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];

function docKey(pathname) {
  if (pathname === "/" || pathname === "/index.html") return "/index.html";
  return null;
}

function offlineResponse() {
  return new Response("You appear to be offline.", {
    status: 503,
    headers: { "Content-Type": "text/plain" },
  });
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(function (cache) {
        return cache.addAll(SHELL);
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys.map(function (k) {
            return k === CACHE ? null : caches.delete(k);
          })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  // Push/subscription traffic: straight to the network, untouched.
  if (url.pathname.indexOf("/api/") === 0) return;

  if (url.origin === self.location.origin) {
    var key = docKey(url.pathname);

    // Pages: strict network-first.
    if (req.mode === "navigate" || key) {
      event.respondWith(
        fetch(req)
          .then(function (res) {
            if (res && res.ok && key) {
              var copy = res.clone();
              caches.open(CACHE).then(function (cache) {
                cache.put(key, copy);
              });
            }
            return res;
          })
          .catch(function () {
            if (key) {
              return caches.match(key).then(function (hit) {
                return hit || offlineResponse();
              });
            }
            return offlineResponse();
          })
      );
      return;
    }

    // Other same-origin files (icons, manifest): network first with the
    // cached copy as a quick fallback on slow networks.
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then(function (hit) {
        var network = fetch(req)
          .then(function (res) {
            if (res && res.ok) {
              var copy = res.clone();
              caches.open(CACHE).then(function (cache) {
                cache.put(req, copy);
              });
            }
            return res;
          })
          .catch(function () {
            return null;
          });

        var timeout = new Promise(function (res) {
          setTimeout(function () {
            res(null);
          }, 2500);
        });

        return Promise.race([network, timeout]).then(function (first) {
          if (first) return first;
          if (hit) return hit;
          return network.then(function (n) {
            return n || offlineResponse();
          });
        });
      })
    );
  }
});

/* Push notifications: the daily check sends a generic alert (never a
   task list). Tapping it opens the app. */
self.addEventListener("push", function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {}
  event.waitUntil(
    self.registration.showNotification(data.title || "Kitchen Checklist", {
      body: data.body || "Kitchen tidy isn't done yet — time for the kitchen tidy.",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: data.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].url.indexOf(self.location.origin) === 0 && "focus" in list[i]) {
          return list[i].focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })
  );
});
