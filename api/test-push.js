// GET or POST /api/test-push?secret=...
// Sends one test notification to every stored subscription. The secret
// is env var PUSH_SECRET — dad sets it in Vercel, tells Stockton the
// value, and the app's "Send a test notification" button calls this
// endpoint with it. Without the secret (or if it isn't configured)
// nothing is sent, so strangers can't spam Stockton's phone.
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
    var sent = 0;
    var failed = 0;
    var failedDetails = [];
    for (var i = 0; i < subs.length; i++) {
      try {
        await lib.sendPush(subs[i], {
          title: "Kitchen Checklist",
          body: "Test notification — this is what the 3:50 PM tidy alert will look like.",
          url: "/",
        });
        sent++;
      } catch (e) {
        failed++;
        failedDetails.push({ statusCode: (e && e.statusCode) || null });
        // Delete ONLY on 410/404: that is Apple's "this subscription is
        // gone" answer. Any other failure (bad VAPID, network blip,
        // Apple 5xx) must NOT delete the phone — deleting on a transient
        // error is how a working phone silently stops getting pushes.
        if (e && (e.statusCode === 410 || e.statusCode === 404)) {
          await lib.deleteSub(subs[i].id);
        }
      }
    }
    return lib.sendJson(res, 200, { ok: true, sent: sent, failed: failed, failedDetails: failedDetails, subscriptions: subs.length });
  } catch (e) {
    return lib.sendJson(res, 500, { ok: false, error: String((e && e.message) || e) });
  }
};
