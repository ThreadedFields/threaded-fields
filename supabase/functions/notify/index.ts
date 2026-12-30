// Threaded Fields: alerts on Nicola's phone (30 Dec 2026)
// Function name: notify. "Verify JWT" is OFF: the database wakes it up to send what's waiting, and the code checks the owner itself for everything else.
// It needs no secrets: it makes its own pair of push keys once and keeps them in a table only it can read.
const SB = Deno.env.get("SUPABASE_URL") || "", SK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const OWNER = "cadlenic@gmail.com", SITE = "https://threadedfields.com", KINDS = ["sale", "plus", "signup", "message", "review"];
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, GET, OPTIONS" };
class Oops extends Error { code: string; constructor(m: string, code = "") { super(m); this.code = code; } }
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
async function db(path: string, method = "GET", body?: unknown, prefer = "return=representation") {
  const r = await fetch(SB + "/rest/v1/" + path, { method, headers: { apikey: SK, Authorization: "Bearer " + SK, "Content-Type": "application/json", Prefer: prefer }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) { console.error("db", method, path.split("?")[0], r.status, t.slice(0, 300)); throw new Oops("The alerts database step hasn't been run yet, or it needs another look.", "db"); }
  return t ? JSON.parse(t) : null;
}
const b64 = (u: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(u as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const un64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const txt = (s: string) => new TextEncoder().encode(s);
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

async function keys() {
  const get = async () => ((await db("push_keys?id=eq.1&select=pub,priv")) || [])[0];
  let k = await get();
  if (!k) {
    const p = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
    await db("push_keys?on_conflict=id", "POST", { id: 1, pub: b64(await crypto.subtle.exportKey("raw", p.publicKey)), priv: await crypto.subtle.exportKey("jwk", p.privateKey) }, "resolution=ignore-duplicates,return=minimal");
    k = await get();
  }
  return k as { pub: string; priv: JsonWebKey };
}
// the message is locked so that only her phone can open it (RFC 8291, aes128gcm)
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, len * 8));
}
async function lock(text: string, p256dh: string, auth: string) {
  const ua = un64(p256dh), me = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const mine = new Uint8Array(await crypto.subtle.exportKey("raw", me.publicKey)), salt = crypto.getRandomValues(new Uint8Array(16));
  const their = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: their }, me.privateKey, 256));
  const ikm = await hkdf(un64(auth), shared, cat(txt("WebPush: info\0"), ua, mine), 32);
  const cek = await hkdf(salt, ikm, txt("Content-Encoding: aes128gcm\0"), 16), nonce = await hkdf(salt, ikm, txt("Content-Encoding: nonce\0"), 12);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, cat(txt(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, 65]), mine, body);
}
async function vapid(endpoint: string, k: { pub: string; priv: JsonWebKey }) {
  const s = await crypto.subtle.importKey("jwk", k.priv, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const t = b64(txt(JSON.stringify({ typ: "JWT", alg: "ES256" }))) + "." + b64(txt(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "mailto:hello@threadedfields.com" })));
  return `vapid t=${t}.${b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, s, txt(t)))}, k=${k.pub}`;
}
const okHost = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(x.hostname); } catch { return false; } };
type Msg = { title: string; body: string; tag: string };
async function push(m: Msg) {
  const subs = (await db("push_subs?select=*")) || [], k = await keys(); let sent = 0, again = 0, why = "";
  for (const s of subs) {
    try {
      const r = await fetch(s.endpoint, { method: "POST", headers: { Authorization: await vapid(s.endpoint, k), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high" }, body: await lock(JSON.stringify({ ...m, url: "/#dashboard" }), s.p256dh, s.auth) });
      if (r.ok) { sent++; await db("push_subs?endpoint=eq." + encodeURIComponent(s.endpoint), "PATCH", { last_ok: new Date().toISOString() }, "return=minimal"); }
      else { const t = (await r.text()).slice(0, 200); console.error("push", r.status, t); why = r.status + " " + t; if (r.status === 404 || r.status === 410) await db("push_subs?endpoint=eq." + encodeURIComponent(s.endpoint), "DELETE", undefined, "return=minimal"); else if (r.status === 429 || r.status >= 500) again++; }
    } catch (e) { console.error("push", e); again++; why = "couldn't reach the push service"; }
  }
  return { devices: subs.length, sent, again, why };
}
async function sendWaiting() {
  const now = Date.now(), iso = (ms: number) => encodeURIComponent(new Date(now - ms).toISOString());
  // each alert is claimed first, so two calls at once can't send it twice; one that got stuck is tried again after 5 minutes, for up to a day
  const Q = (await db(`owner_alerts?sent_at=is.null&made_at=gt.${iso(864e5)}&or=(claimed_at.is.null,claimed_at.lt.${iso(3e5)})`, "PATCH", { claimed_at: new Date(now).toISOString() })) || [];
  if (!Q.length) return 0;
  const P = ((await db("push_prefs?id=eq.1&select=*")) || [])[0] || {}; let n = 0;
  for (const a of Q.sort((x: any, y: any) => x.id - y.id)) {
    if (P[a.kind] !== false) { const r = await push({ title: a.title, body: a.body, tag: "tf-" + a.id }); n += r.sent; if (!r.sent && r.again) continue; }
    await db("owner_alerts?id=eq." + a.id, "PATCH", { sent_at: new Date().toISOString() }, "return=minimal");
  }
  return n;
}
async function owner(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (t.length < 20) throw new Oops("Please log in again first.", "login");
  const r = await fetch(SB + "/auth/v1/user", { headers: { apikey: req.headers.get("apikey") || SK, Authorization: "Bearer " + t } });
  const u = r.ok ? await r.json() : null;
  if (!u || String(u.email || "").toLowerCase() !== OWNER || !u.email_confirmed_at) throw new Oops("Only the owner can do this.", "owner");
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return new Response("Threaded Fields alerts are running.", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === "send") { await sendWaiting(); return json({ ok: true }); } // open to anyone, because it only sends what the database has already queued
    await owner(req);
    const status = async () => ({ ok: true, key: (await keys()).pub, prefs: ((await db("push_prefs?id=eq.1&select=sale,plus,signup,message,review")) || [])[0], devices: ((await db("push_subs?select=endpoint,device,made_at&order=made_at")) || []) });
    if (b.action === "status") return json(await status());
    if (b.action === "on") {
      const s = b.sub || {}, k = s.keys || {};
      if (!okHost(String(s.endpoint || "")) || un64(String(k.p256dh || "")).length !== 65 || un64(String(k.auth || "")).length !== 16) throw new Oops("This device can't receive alerts from here.", "sub");
      await db("push_subs?on_conflict=endpoint", "POST", { endpoint: s.endpoint, p256dh: k.p256dh, auth: k.auth, device: String(b.device || "").slice(0, 40) }, "resolution=merge-duplicates,return=minimal");
      return json(await status());
    }
    if (b.action === "off") { await db("push_subs?endpoint=eq." + encodeURIComponent(String(b.endpoint || "")), "DELETE", undefined, "return=minimal"); return json(await status()); }
    if (b.action === "prefs") { const v: Record<string, boolean> = {}; for (const k of KINDS) if (typeof (b.prefs || {})[k] === "boolean") v[k] = b.prefs[k]; if (Object.keys(v).length) await db("push_prefs?id=eq.1", "PATCH", v, "return=minimal"); return json(await status()); }
    if (b.action === "test") { const r = await push({ title: "🧵 Alerts are working!", body: "This is a test from your dashboard.", tag: "tf-test-" + Date.now() }); if (!r.sent) throw new Oops(r.devices ? "The test didn't get through: " + r.why : "No phone is switched on for alerts yet.", "push"); return json({ ok: true, sent: r.sent }); }
    throw new Oops("Unknown request.");
  } catch (e) {
    if (!(e instanceof Oops)) console.error(e);
    return json({ ok: false, code: (e as Oops).code || "", error: e instanceof Oops ? e.message : "Something went wrong. Please try again." }, (e as Oops).code === "owner" || (e as Oops).code === "login" ? 403 : 400);
  }
});
