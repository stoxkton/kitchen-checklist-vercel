// POST /api/subscribe
// Body: { subscription: { endpoint, keys: { p256dh, auth } },
//         tidyDone: bool, tidyDate: "YYYY-MM-DD" }
// Stores one push subscription (this phone) in Vercel KV so the daily
// cron can push to it. Called from the app after the user taps
// "Turn on notifications" and allows the iOS prompt.
var lib = require("./_lib");

module.exports = async function (req, res) {
  if (req.method !== "POST") return lib.methodNotAllowed(res);
  try {
    var body = lib.readJsonBody(req);
    var sub = body.subscription;
    if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
      return lib.sendJson(res, 400, { ok: false, error: "Missing or invalid subscription" });
    }
    var record = {
      subscription: sub,
      tidyDone: !!body.tidyDone,
      tidyDate: typeof body.tidyDate === "string" ? body.tidyDate : null,
    };
    await lib.saveSub(record);
    var subs = await lib.loadSubs();
    return lib.sendJson(res, 200, { ok: true, subscriptions: subs.length });
  } catch (e) {
    return lib.sendJson(res, 500, { ok: false, error: String((e && e.message) || e) });
  }
};
