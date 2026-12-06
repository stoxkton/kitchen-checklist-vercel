// GET /api/kv-diag?secret=...[&action=clear]
// Secret-gated diagnostic for the Vercel KV store behind push
// subscriptions. Same PUSH_SECRET as test-push / subs-count, so only
// Stockton (who knows the secret) can call it.
//
// Default (no action): runs a KV round-trip in ONE invocation and
// reports the results. It NEVER outputs secret values, VAPID keys,
// subscription endpoints, or subscription contents — only booleans,
// counts, and a random marker it generated itself.
//
//   ?action=clear  — deletes the whole "kc:subs" hash (all stored push
//   subscriptions). Use once after the Dec 6 loadSubs fix, to wipe the
//   stale test subscription left in KV by an earlier curl probe, then
//   have Stockton re-open the app (it re-saves his phone on open) so
//   the count is exactly 1 real phone. Returns { cleared: 0|1 }.
var lib = require("./_lib");
var crypto = require("crypto");

module.exports = async function (req, res) {
  try {
    var secret = process.env.PUSH_SECRET || "";
    if (!secret) {
      return lib.sendJson(res, 503, { ok: false, error: "PUSH_SECRET is not configured in the Vercel project env vars" });
    }
    var given = (req.query && req.query.secret) || "";
    if (given !== secret) {
      return lib.sendJson(res, 401, { ok: false, error: "Wrong secret" });
    }

    var action = (req.query && req.query.action) || "diag";
    if (action === "clear") {
      var cleared = 0;
      try { cleared = await lib.kv.del("kc:subs"); } catch (e) { cleared = -1; }
      return lib.sendJson(res, 200, { ok: true, action: "clear", cleared: cleared });
    }

    var out = { ok: true, action: "diag" };

    // 1. Env presence only — never values.
    out.env = {
      KV_REST_API_URL: !!process.env.KV_REST_API_URL,
      KV_REST_API_TOKEN: !!process.env.KV_REST_API_TOKEN,
      PUSH_SECRET: !!process.env.PUSH_SECRET,
      VAPID_PUBLIC_KEY: !!process.env.VAPID_PUBLIC_KEY,
      VAPID_PRIVATE_KEY: !!process.env.VAPID_PRIVATE_KEY,
      VAPID_SUBJECT: !!process.env.VAPID_SUBJECT
    };

    // 2. What did a previous diag run leave behind? (proves persistence
    // across invocations — a marker written by an earlier call.)
    var prev = null;
    try { prev = await lib.kv.hgetall("kc:diag"); } catch (e) { prev = { _error: String(e && e.message || e) }; }
    out.previousDiagMarkerPresent = !!(prev && prev.marker);
    out.previousDiagMarkerType = prev && prev.marker ? typeof prev.marker : null;

    // 3. Write a fresh random marker, then read it back in THIS invocation.
    var marker = "diag-" + crypto.randomBytes(6).toString("hex");
    await lib.kv.hset("kc:diag", { marker: marker, at: new Date().toISOString() });
    var back = await lib.kv.hgetall("kc:diag");
    out.markerWritten = marker;
    out.markerReadBack = back && back.marker ? back.marker : null;
    out.markerReadBackType = back && back.marker ? typeof back.marker : null;
    out.markerRoundTripOk = !!(back && back.marker === marker);

    // 4. JSON-string round trip — the exact shape saveSub() stores.
    // hgetall auto-deserializes, so the value should come back as an
    // OBJECT already; JSON.parse on it would throw. This step proves it.
    var probe = { probe: 1, marker: marker };
    await lib.kv.hset("kc:diag", { record: JSON.stringify(probe) });
    var back2 = await lib.kv.hgetall("kc:diag");
    var recVal = back2 ? back2.record : undefined;
    out.jsonRecordValueType = typeof recVal;
    out.jsonRecordAlreadyObject = !!(recVal && typeof recVal === "object");
    var parseThrows = null;
    if (typeof recVal === "string") {
      try { JSON.parse(recVal); parseThrows = false; } catch (e) { parseThrows = true; }
    } else if (recVal && typeof recVal === "object") {
      try { JSON.parse(recVal); parseThrows = false; } catch (e) { parseThrows = true; }
    }
    out.jsonParseOnReadValueThrows = parseThrows;
    out.jsonRecordMatchesProbe = !!(recVal && recVal.probe === 1 && recVal.marker === marker);

    // 5. The real subscription store, via the fixed loader — count only.
    var subs = [];
    try { subs = await lib.loadSubs(); } catch (e) { subs = []; out.loadSubsError = String(e && e.message || e); }
    out.subscriptionsViaLoadSubs = subs.length;
    var raw = null;
    try { raw = await lib.kv.hgetall("kc:subs"); } catch (e) { raw = null; }
    out.subscriptionsRawFieldCount = raw ? Object.keys(raw).length : 0;

    return lib.sendJson(res, 200, out);
  } catch (e) {
    return lib.sendJson(res, 500, { ok: false, error: String((e && e.message) || e) });
  }
};
