// Shared helpers for the Kitchen Checklist push API.
// Storage: Vercel KV (Upstash). Dad creates the KV store in the Vercel
// dashboard (Storage -> Create Database -> KV) and links it to this
// project; Vercel then injects KV_REST_API_URL / KV_REST_API_TOKEN.
// No subscription data ever lives in git or in the page.

var crypto = require("crypto");
var webpush = require("web-push");
var kvModule = require("@vercel/kv");

var kv = kvModule.kv;
var SUBS_KEY = "kc:subs"; // KV hash: endpointHash -> JSON record

function hashEndpoint(endpoint) {
  return crypto.createHash("sha256").update(endpoint || "").digest("hex").slice(0, 16);
}

function readJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string" && req.body) {
    try {
      return JSON.parse(req.body);
    } catch (e) {
      return {};
    }
  }
  return {};
}

function sendJson(res, status, obj) {
  res.status(status).setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(obj));
}

function methodNotAllowed(res) {
  return sendJson(res, 405, { ok: false, error: "Method not allowed" });
}

// Today's date in America/Denver, YYYY-MM-DD. The tidy is judged
// against Stockton's day, not the server's UTC day.
function denverToday() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Denver" });
}

var vapidConfigured = null;
function getVapid() {
  if (vapidConfigured) return vapidConfigured;
  var pub = process.env.VAPID_PUBLIC_KEY;
  var priv = process.env.VAPID_PRIVATE_KEY;
  var subject = process.env.VAPID_SUBJECT || "";
  if (!pub || !priv || !subject) {
    throw new Error(
      "VAPID keys not configured: set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT in the Vercel project env vars."
    );
  }
  webpush.setVapidDetails(subject, pub, priv);
  vapidConfigured = true;
  return true;
}

async function loadSubs() {
  var all = (await kv.hgetall(SUBS_KEY)) || {};
  return Object.keys(all).map(function (id) {
    var v = all[id];
    // BUG FIX (Dec 6): @vercel/kv / @upstash/redis AUTO-DESERIALIZES hash
    // values on read — a value stored as a JSON string comes back from
    // hgetall() as an OBJECT, not a string. The old code did
    // JSON.parse(all[id]) on every value; JSON.parse(object) coerces it
    // to "[object Object]", throws, and the catch below turned it into
    // null — so EVERY stored subscription was silently dropped on EVERY
    // read (subscribe returned ok:true with subscriptions:0 in the same
    // call that had just saved it). Handle both shapes: object as-is,
    // string via JSON.parse.
    if (v && typeof v === "object") return v;
    if (typeof v === "string") {
      try {
        return JSON.parse(v);
      } catch (e) {
        return null;
      }
    }
    return null;
  }).filter(function (r) {
    return r && r.subscription && r.subscription.endpoint;
  });
}

async function saveSub(record) {
  var id = hashEndpoint(record.subscription.endpoint);
  record.id = id;
  record.updatedAt = Date.now();
  await kv.hset(SUBS_KEY, { [id]: JSON.stringify(record) });
  return record;
}

async function deleteSub(id) {
  await kv.hdel(SUBS_KEY, id);
}

async function sendPush(record, payload) {
  getVapid();
  return webpush.sendNotification(record.subscription, JSON.stringify(payload));
}

module.exports = {
  kv: kv,
  hashEndpoint: hashEndpoint,
  readJsonBody: readJsonBody,
  sendJson: sendJson,
  methodNotAllowed: methodNotAllowed,
  denverToday: denverToday,
  getVapid: getVapid,
  loadSubs: loadSubs,
  saveSub: saveSub,
  deleteSub: deleteSub,
  sendPush: sendPush,
};
