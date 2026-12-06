// GET /api/subs-count?secret=...
// Debug endpoint: how many push subscriptions are stored in KV, without
// sending anything. Secret-gated with the same PUSH_SECRET as test-push,
// so only Stockton (who knows the secret) can read the count.
// Used to verify a phone actually saved: after tapping "Turn on
// notifications" in the app, this should read 1 (or more).
var lib = require("./_lib");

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
    var subs = await lib.loadSubs();
    return lib.sendJson(res, 200, { ok: true, subscriptions: subs.length });
  } catch (e) {
    return lib.sendJson(res, 500, { ok: false, error: String((e && e.message) || e) });
  }
};
