// POST /api/tidy
// Body: { endpoint: string, done: bool, date: "YYYY-MM-DD" }
// The app calls this whenever a daily-tidy checkbox changes (and on
// load when subscribed), so the server knows whether today's tidy is
// done without ever seeing the checklist itself.
var lib = require("./_lib");

module.exports = async function (req, res) {
  if (req.method !== "POST") return lib.methodNotAllowed(res);
  try {
    var body = lib.readJsonBody(req);
    if (!body.endpoint) {
      return lib.sendJson(res, 400, { ok: false, error: "Missing endpoint" });
    }
    var subs = await lib.loadSubs();
    var id = lib.hashEndpoint(body.endpoint);
    var found = null;
    for (var i = 0; i < subs.length; i++) {
      if (subs[i].id === id) found = subs[i];
    }
    if (!found) {
      return lib.sendJson(res, 404, { ok: false, error: "Subscription not found — turn notifications on again in the app" });
    }
    found.tidyDone = !!body.done;
    found.tidyDate = typeof body.date === "string" ? body.date : null;
    await lib.saveSub(found);
    return lib.sendJson(res, 200, { ok: true });
  } catch (e) {
    return lib.sendJson(res, 500, { ok: false, error: String((e && e.message) || e) });
  }
};
