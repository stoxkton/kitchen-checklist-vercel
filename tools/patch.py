#!/usr/bin/env python3
"""Patch the exported Kitchen Checklist page into the Vercel-deployable
index.html: real manifest + icon links, an "Alert notifications"
section in Settings, service-worker registration, and tidy-state
reporting so the daily 3:50 PM push only fires when the tidy isn't done.

Usage:
  python3 tools/patch.py --in <exported kitchen-checklist.html> \
      --out index.html [--vapid-public-key <key>]

Without --vapid-public-key the page ships with the placeholder
__VAPID_PUBLIC_KEY__ and the in-app button explains setup isn't done.
Refuses to patch a file twice.
"""
import argparse
import re
import sys

MARKER = "<!-- KC-PUSH-V1 -->"

PUSH_CSS = """<style id="kc-push-css">
.push-box{border:1px solid var(--line, rgba(0,0,0,.18));border-radius:14px;padding:14px;margin:18px 0}
.push-status{font-weight:600}
.push-btn{display:block;width:100%;padding:12px;border:0;border-radius:12px;background:#164636;color:#fff;font-weight:700;font-size:16px;margin:8px 0;cursor:pointer}
.push-btn-secondary{background:transparent;color:inherit;border:1px solid currentColor}
</style>
"""

PUSH_SECTION = """<section class="push-box" id="pushSection" aria-label="Alert notifications">
  <h2 style="margin-top:0">ALERT NOTIFICATIONS</h2>
  <p class="settings-note">Get one short lock-screen alert at <strong>3:50 PM</strong> if today's kitchen tidy isn't done yet. If it is done, nothing is sent.</p>
  <p class="push-status" id="pushStatus">Checking notification status&hellip;</p>
  <button type="button" class="push-btn" id="pushEnableBtn">Turn on notifications</button>
  <button type="button" class="push-btn push-btn-secondary" id="pushTestBtn" style="display:none">Send a test notification</button>
  <p class="settings-note">iPhone needs iOS 16.4 or later, and you must open this app from the home-screen icon (not a Safari tab) to turn notifications on.</p>
</section>
"""

PUSH_SCRIPT_TEMPLATE = """<script>
/* KC-PUSH-V1: lock-screen web push (VAPID, same pattern as Path to Field).
   Subscribes this phone via /api/subscribe, reports tidy state via
   /api/tidy whenever a daily box changes, and offers a test push. */
(function () {
  var VAPID_PUBLIC_KEY = "__VAPID_PUBLIC_KEY__";
  var statusEl = null, enableBtn = null, testBtn = null;

  function $(id) { return document.getElementById(id); }
  function isStandalone() {
    return (window.navigator && window.navigator.standalone) ||
      window.matchMedia("(display-mode: standalone)").matches;
  }
  function denverDate() {
    try { return new Date().toLocaleDateString("en-CA", { timeZone: "America/Denver" }); }
    catch (e) {
      var d = new Date();
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
  }
  function dailyDone() {
    var ul = document.getElementById("dailyList");
    if (!ul) return false;
    var boxes = ul.querySelectorAll('input[type="checkbox"]');
    if (!boxes.length) return false;
    for (var i = 0; i < boxes.length; i++) { if (!boxes[i].checked) return false; }
    return true;
  }
  function urlBase64ToUint8Array(base64String) {
    var padding = "=".repeat((4 - base64String.length % 4) % 4);
    var base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    var rawData = window.atob(base64);
    var outputArray = new Uint8Array(rawData.length);
    for (var i = 0; i < rawData.length; ++i) { outputArray[i] = rawData.charCodeAt(i); }
    return outputArray;
  }
  function setStatus(text) { if (statusEl) statusEl.textContent = text; }
  function showTest(show) { if (testBtn) testBtn.style.display = show ? "block" : "none"; }

  function currentSubscription() {
    if (!("serviceWorker" in navigator)) return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration().then(function (reg) {
      if (!reg) return null;
      return reg.pushManager.getSubscription();
    }).catch(function () { return null; });
  }

  function reportTidy() {
    return currentSubscription().then(function (sub) {
      if (!sub) return;
      return fetch("/api/tidy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint, done: dailyDone(), date: denverDate() })
      }).catch(function () {});
    }).catch(function () {});
  }

  function refreshUI() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setStatus("This browser cannot do push notifications.");
      return Promise.resolve();
    }
    if (VAPID_PUBLIC_KEY.indexOf("__VAPID") === 0) {
      setStatus("Notifications are not set up yet — the app still needs its push key (Dad finishes the Vercel setup).");
      return Promise.resolve();
    }
    return currentSubscription().then(function (sub) {
      if (sub) {
        setStatus("Notifications are ON for this phone. You will get one short alert at 3:50 PM if today's tidy isn't done.");
        showTest(true);
        if (enableBtn) enableBtn.textContent = "Notifications are on";
      } else if (Notification.permission === "denied") {
        setStatus("Notifications are off — allow them in iOS Settings > Notifications > Kitchen Checklist, then come back.");
      } else {
        setStatus("Notifications are off. Tap below to turn them on.");
        showTest(false);
      }
    });
  }

  function enablePush() {
    if (VAPID_PUBLIC_KEY.indexOf("__VAPID") === 0) {
      setStatus("Notifications are not set up yet — the app still needs its push key (Dad finishes the Vercel setup).");
      return;
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setStatus("This browser cannot do push notifications.");
      return;
    }
    if (!isStandalone()) {
      setStatus("Open this app from the home-screen icon first, then tap here again — iPhone only allows notifications from the installed app.");
    }
    navigator.serviceWorker.register("/sw.js").then(function (reg) {
      return Notification.requestPermission().then(function (perm) {
        if (perm !== "granted") {
          setStatus("Notifications are off — allow them in iOS Settings > Notifications > Kitchen Checklist, then come back.");
          return null;
        }
        return reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        });
      });
    }).then(function (sub) {
      if (!sub) return;
      return fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON(), tidyDone: dailyDone(), tidyDate: denverDate() })
      }).then(function (res) {
        if (!res.ok) throw new Error("the server did not save the subscription");
        setStatus("Notifications are ON for this phone. You will get one short alert at 3:50 PM if today's tidy isn't done.");
        showTest(true);
        if (enableBtn) enableBtn.textContent = "Notifications are on";
      });
    }).catch(function (e) {
      setStatus("Could not turn notifications on: " + (e && e.message ? e.message : e));
    });
  }

  function testPush() {
    var secret = window.prompt("Test secret (Dad set this in Vercel):");
    if (!secret) return;
    setStatus("Sending a test notification…");
    fetch("/api/test-push?secret=" + encodeURIComponent(secret))
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data && data.ok) setStatus("Test sent to " + data.sent + " phone(s). Check your lock screen.");
        else setStatus("Test failed: " + (data && data.error ? data.error : "unknown error"));
      })
      .catch(function (e) { setStatus("Test failed: " + (e && e.message ? e.message : e)); });
  }

  document.addEventListener("change", function (e) {
    if (e.target && e.target.matches && e.target.matches('input[type="checkbox"].cb')) {
      setTimeout(reportTidy, 400);
    }
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) reportTidy();
  });
  window.addEventListener("load", function () {
    statusEl = $("pushStatus");
    enableBtn = $("pushEnableBtn");
    testBtn = $("pushTestBtn");
    if (enableBtn) enableBtn.addEventListener("click", enablePush);
    if (testBtn) testBtn.addEventListener("click", testPush);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(function () {});
    }
    refreshUI();
    reportTidy();
  });
})();
</script>
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", required=True)
    ap.add_argument("--out", dest="out", required=True)
    ap.add_argument("--vapid-public-key", dest="vapid", default="__VAPID_PUBLIC_KEY__")
    args = ap.parse_args()

    html = open(args.inp, encoding="utf-8").read()
    if MARKER in html:
        print("already patched — refusing to patch twice", file=sys.stderr)
        return 1

    # 1) Real manifest link (replaces the data: manifest).
    new_html, n = re.subn(
        r'<link rel="manifest" href="data:[^"]*"[^>]*/?>',
        '<link rel="manifest" href="/manifest.json" />',
        html,
        count=1,
    )
    assert n == 1, "manifest link anchor not found"
    html = new_html

    # 2) Real apple-touch-icon (replaces the data: icon).
    new_html, n = re.subn(
        r'<link rel="apple-touch-icon" href="data:image/png;base64,[^"]*"[^>]*/?>',
        '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />',
        html,
        count=1,
    )
    assert n == 1, "apple-touch-icon anchor not found"
    html = new_html

    # 3) Push CSS before </head>.
    assert "</head>" in html, "</head> anchor not found"
    html = html.replace("</head>", PUSH_CSS + "</head>", 1)

    # 4) Alert notifications section at the top of the Settings drawer.
    anchor = '<div class="drawer-body">'
    idx = html.find('id="settingsDrawer"')
    assert idx >= 0, "settingsDrawer anchor not found"
    body_idx = html.find(anchor, idx)
    assert body_idx >= 0, "settings drawer-body anchor not found"
    insert_at = body_idx + len(anchor)
    html = html[:insert_at] + "\n    " + PUSH_SECTION + html[insert_at:]

    # 5) Push script + marker before </body>.
    assert "</body>" in html, "</body> anchor not found"
    script = PUSH_SCRIPT_TEMPLATE.replace("__VAPID_PUBLIC_KEY__", args.vapid)
    html = html.replace("</body>", MARKER + "\n" + script + "\n</body>", 1)

    open(args.out, "w", encoding="utf-8").write(html)
    print(f"patched {args.inp} -> {args.out} (vapid key: {'provided' if args.vapid != '__VAPID_PUBLIC_KEY__' else 'PLACEHOLDER'})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
