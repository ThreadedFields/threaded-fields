// Threaded Fields: makes DRAFT listings in Nicola's own Etsy shop (28 Dec 2026)
// Function name: etsy. "Verify JWT" must be OFF: Etsy sends people back here, and the code checks the owner itself.
// Secrets needed: ETSY_KEY and ETSY_SECRET. It never publishes anything: every listing stays a draft.
const SB = Deno.env.get("SUPABASE_URL") || "", SK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const OWNER = "cadlenic@gmail.com", SITE = "https://threadedfields.com";
const API = "https://api.etsy.com/v3/application", TOKEN = "https://api.etsy.com/v3/public/oauth/token";
const BACK = SB + "/functions/v1/etsy", SCOPE = "listings_r listings_w shops_r transactions_r";
// a keystring is always 24 letters and numbers, so it still works if the two were saved the wrong way round or joined with a colon
const RAW = [Deno.env.get("ETSY_KEY") || "", Deno.env.get("ETSY_SECRET") || ""].join(":").split(/[:\s]+/).filter((x, i, L) => x && L.indexOf(x) === i);
const is24 = (x: string) => /^[a-z0-9]{24}$/i.test(x);
const KEY = (is24(RAW[0] || "") ? RAW[0] : RAW.find(is24)) || RAW[0] || "", SECRET = RAW.find((x) => x !== KEY) || "";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, GET, OPTIONS" };
class Oops extends Error { code: string; constructor(m: string, code = "") { super(m); this.code = code; } }
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

async function db(path: string, method = "GET", body?: unknown, prefer = "return=representation") {
  const r = await fetch(SB + "/rest/v1/" + path, { method, headers: { apikey: SK, Authorization: "Bearer " + SK, "Content-Type": "application/json", Prefer: prefer }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) { console.error("db", method, path.split("?")[0], r.status, t.slice(0, 300)); throw new Oops("The Etsy database step hasn't been run yet, or it needs another look.", "db"); }
  return t ? JSON.parse(t) : null;
}
const auth = async () => ((await db("etsy_auth?id=eq.1&select=*")) || [])[0] || {};
const saveAuth = (v: Record<string, unknown>) => db("etsy_auth?on_conflict=id", "POST", { id: 1, updated_at: new Date().toISOString(), ...v }, "resolution=merge-duplicates,return=minimal");

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rnd = (n: number) => b64(crypto.getRandomValues(new Uint8Array(n)));

async function token(form: Record<string, string>) {
  const r = await fetch(TOKEN, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: KEY, ...form }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) { console.error("etsy token", r.status, d.error, d.error_description); throw new Oops("Etsy didn't accept the connection. Connect your shop again.", "reconnect"); }
  return { access: d.access_token as string, refresh: d.refresh_token as string, expires_at: new Date(Date.now() + ((+d.expires_in || 3600) - 120) * 1000).toISOString() };
}
async function live() {
  const a = await auth();
  if (!a.refresh || !a.shop_id) throw new Oops("Your Etsy shop isn't connected yet.", "reconnect");
  if (a.access && Date.parse(a.expires_at) > Date.now()) return a;
  const t = await token({ grant_type: "refresh_token", refresh_token: a.refresh });
  await saveAuth(t); return { ...a, ...t };
}
async function etsy(access: string, path: string, method = "GET", body?: BodyInit) {
  const r = await fetch(API + path, { method, headers: { "x-api-key": KEY + ":" + SECRET, Authorization: "Bearer " + access }, body });
  const t = await r.text(); let d: any = {}; try { d = t ? JSON.parse(t) : {}; } catch { /* not json */ }
  if (!r.ok) {
    console.error("etsy", method, path, r.status, t.slice(0, 500));
    const why = String(d.error_description || d.error || "").slice(0, 300);
    if (r.status === 401) throw new Oops("Etsy needs you to connect your shop again." + (why ? " Etsy said: " + why : ""), "reconnect");
    if (r.status === 429) throw new Oops("Etsy says that's a lot at once. Wait a minute, then try again.", "busy");
    throw new Oops("Etsy said: " + (why || "error " + r.status), r.status === 403 ? "denied" : "etsy");
  }
  return d;
}
async function owner(req: Request) {
  const h = req.headers.get("authorization") || ""; if (!/^Bearer .{20,}/.test(h)) return false;
  const r = await fetch(SB + "/auth/v1/user", { headers: { apikey: req.headers.get("apikey") || SK, Authorization: h } });
  if (!r.ok) return false; const u = await r.json().catch(() => null);
  return !!u && !!u.id && !!u.email_confirmed_at && String(u.email || "").toLowerCase() === OWNER;
}
async function listings(a: any, state: string, pages = 3) {
  const out: any[] = [];
  for (let i = 0; i < pages; i++) { const d = await etsy(a.access, `/shops/${a.shop_id}/listings?state=${state}&limit=100&offset=${i * 100}`); out.push(...(d.results || [])); if ((d.results || []).length < 100) break; }
  return out;
}
const money = (p: any) => p && p.divisor ? p.amount / p.divisor : null;
// the category: the same as her newest digital listing, or Etsy's own category for patterns
async function category(a: any) {
  const L = (await listings(a, "active", 1)).filter((x) => x.taxonomy_id && (x.is_digital || x.listing_type === "download"));
  const p = L.find((x) => /cross.?stitch/i.test(x.title)) || L[0]; if (p) return p.taxonomy_id;
  const d = await etsy(a.access, "/seller-taxonomy/nodes"); let best = 0, bs = 0;
  const walk = (n: any, path: string, depth = 0) => { const f = (path + " > " + n.name).toLowerCase(); let s = 0;
    if (/pattern/.test(n.name.toLowerCase())) s += 5; if (/craft supplies/.test(f)) s += 3; if (/how to|blueprint/.test(f)) s += 3; if (/cross.?stitch/.test(f)) s += 6; s += s > 0 ? depth * 0.1 : 0; if (/fabric|paper|scrapbook|stencil/.test(f)) s -= 6;
    if (s > bs) { bs = s; best = n.id; } (n.children || []).forEach((c: any) => walk(c, f, depth + 1)); };
  (d.results || []).forEach((n: any) => walk(n, ""));
  if (!best) throw new Oops("I couldn't find Etsy's category for patterns.", "etsy"); return best;
}
// "Craft type" must be filled in or Etsy won't publish: choose Cross stitch
async function craft(a: any, id: string, taxonomy: number) {
  const props = (await etsy(a.access, `/seller-taxonomy/nodes/${taxonomy}/properties`)).results || [];
  const p = props.find((x: any) => /craft.?type/i.test((x.display_name || "") + " " + (x.name || ""))); if (!p) return true; // this category doesn't ask
  const V = p.possible_values || [], v = V.find((x: any) => /^cross[ -]?stitch$/i.test(x.name || "")) || V.find((x: any) => /cross[ -]?stitch/i.test(x.name || "")); if (!v) return false;
  const path = `/shops/${a.shop_id}/listings/${id}/properties/${p.property_id}`;
  try { await etsy(a.access, path, "PUT", new URLSearchParams({ value_ids: String(v.value_id), values: v.name })); }
  catch { await etsy(a.access, path, "PUT", new URLSearchParams([["value_ids[]", String(v.value_id)], ["values[]", v.name]])); }
  return true;
}
const own = async (id: string) => { if (!/^\d{3,20}$/.test(id)) throw new Oops("That draft wasn't found."); const r = await db(`etsy_drafts?listing_id=eq.${id}&select=*`); if (!r || !r[0]) throw new Oops("That draft wasn't found."); return r[0]; };

async function callback(u: URL) {
  const go = (q: string) => new Response(null, { status: 302, headers: { Location: SITE + "/?etsy=" + q } });
  try {
    if (u.searchParams.get("error")) return go("no");
    const a = await auth(), st = u.searchParams.get("state") || "", code = u.searchParams.get("code") || "";
    if (!code || !st || !a.state || st !== a.state || Date.now() - Date.parse(a.state_at) > 30 * 60e3) {
      // phones sometimes open this page twice: if the first time has just worked, say so
      for (let i = 0; code && st && i < 3; i++) { const b = i ? await auth() : a; if (b.refresh && b.shop_id && !b.state && Date.now() - Date.parse(b.updated_at) < 5 * 60e3) return go("ok&es=" + encodeURIComponent(b.shop_name || "")); await new Promise((z) => setTimeout(z, 1500)); }
      return go("old");
    }
    await saveAuth({ state: null, verifier: null });
    const t = await token({ grant_type: "authorization_code", redirect_uri: BACK, code, code_verifier: a.verifier });
    const me = await etsy(t.access, "/users/me"); if (!me.shop_id) return go("noshop");
    const s = await etsy(t.access, "/shops/" + me.shop_id);
    await saveAuth({ ...t, user_id: me.user_id, shop_id: me.shop_id, shop_name: s.shop_name || "" });
    return go("ok&es=" + encodeURIComponent(s.shop_name || ""));
  } catch (e) { console.error("callback", e); return go("bad"); }
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method === "GET") return callback(u);
  try {
    if (!(await owner(req))) return json({ ok: false, error: "Only the owner can use this." }, 403);
    const up = u.searchParams.get("up");
    if (up) { // one picture or one PDF, sent on its own so big patterns don't time out
      const row = await own(u.searchParams.get("l") || ""), a = await live(), blob = await req.blob(), base = `/shops/${a.shop_id}/listings/${row.listing_id}`;
      if (!blob.size) throw new Oops("That file was empty.");
      const f = new FormData(), rank = String(Math.max(1, Math.min(10, +(u.searchParams.get("rank") || 1) || 1)));
      if (up === "image") {
        if (blob.size > 10e6) throw new Oops("That picture is too big for Etsy.");
        f.append("image", new File([blob], "picture-" + rank + ".jpg", { type: "image/jpeg" })); f.append("rank", rank); f.append("overwrite", "true"); f.append("alt_text", (u.searchParams.get("alt") || "").slice(0, 250));
        await etsy(a.access, base + "/images", "POST", f);
      } else if (up === "file") {
        if (blob.size > 20e6) throw new Oops("This PDF is over 20 MB, which is the most Etsy allows.");
        const name = (u.searchParams.get("name") || "pattern").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) + ".pdf";
        const have = await etsy(a.access, base + "/files").catch(() => ({ results: [] }));
        if (!(have.results || []).some((x: any) => x.filename === name)) { f.append("file", new File([blob], name, { type: "application/pdf" })); f.append("name", name); f.append("rank", rank); await etsy(a.access, base + "/files", "POST", f); }
      } else throw new Oops("Unknown upload.");
      return json({ ok: true });
    }
    const b = await req.json().catch(() => ({}));
    if (b.action === "status") {
      const a = await auth(), drafts = await db("etsy_drafts?select=*&order=made_at.desc&limit=500");
      const out: any = { ok: true, keys: !!KEY && !!SECRET, connected: !!(a.refresh && a.shop_id), shop: a.shop_name || "", drafts, onEtsy: [] };
      if (out.connected && out.keys) try { const l = await live(); for (const s of ["active", "draft"]) out.onEtsy.push(...(await listings(l, s)).map((x) => ({ id: x.listing_id, title: x.title, state: s, price: money(x.price), url: x.url }))); }
      catch (e) { if ((e as Oops).code === "reconnect") out.connected = false; out.note = (e as Error).message; }
      return json(out);
    }
    if (b.action === "sales") { // what sold, when and for how much. Nothing about who bought it is kept or sent on.
      const a = await live(), mine = new Set(((await db("etsy_drafts?select=listing_id&limit=2000")) || []).map((x: any) => String(x.listing_id))), items: any[] = []; let more = false;
      for (let i = 0; i < 20; i++) {
        const d = await etsy(a.access, `/shops/${a.shop_id}/receipts?limit=100&offset=${i * 100}&was_paid=true`), R = d.results || [];
        for (const r of R) {
          if (/cancel|fully refunded/i.test(String(r.status || ""))) continue;
          const T = r.transactions || [], full = T.reduce((n: number, t: any) => n + (money(t.price) || 0) * (t.quantity || 1), 0);
          const got = Math.max(0, (money(r.subtotal) ?? full) - (r.refunds || []).reduce((n: number, x: any) => n + (money(x.amount) || 0), 0)); // after any coupon and part refund, before Etsy's fees
          for (const t of T) { const g = (money(t.price) || 0) * (t.quantity || 1); items.push({ at: r.created_timestamp || r.create_timestamp || t.paid_timestamp, title: String(t.title || "").slice(0, 200), n: t.quantity || 1, p: Math.round((full ? got * g / full : 0) * 100), cur: (r.subtotal || t.price || {}).currency_code || "GBP", here: mine.has(String(t.listing_id)) }); }
        }
        if (R.length < 100) break; if (i === 19) more = true;
      }
      return json({ ok: true, shop: a.shop_name || "", items, more });
    }
    if (b.action === "connect") {
      if (!KEY || !SECRET) throw new Oops("The two Etsy keys aren't saved in Supabase yet.");
      const ping = await fetch(API + "/openapi-ping", { headers: { "x-api-key": KEY + ":" + SECRET } }).catch(() => null);
      if (ping && (ping.status === 401 || ping.status === 403)) { console.error("ping", ping.status, (await ping.text()).slice(0, 200)); throw new Oops("Etsy doesn't recognise the two keys saved in Supabase. One of them may have a piece missing."); }
      const state = rnd(24), verifier = rnd(48), ch = b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
      await saveAuth({ state, verifier, state_at: new Date().toISOString() });
      return json({ ok: true, url: "https://www.etsy.com/oauth/connect?response_type=code&redirect_uri=" + encodeURIComponent(BACK) + "&scope=" + encodeURIComponent(SCOPE) + "&client_id=" + KEY + "&state=" + state + "&code_challenge=" + ch + "&code_challenge_method=S256" });
    }
    if (b.action === "draft") {
      const title = String(b.title || "").replace(/\s+/g, " ").trim().slice(0, 140), description = String(b.description || "").trim().slice(0, 12000), price = Math.round(+b.price * 100) / 100;
      if (!title || !description || !b.pid) throw new Oops("The title and description can't be empty."); if (!(price >= 0.2 && price <= 500)) throw new Oops("Please check the price.");
      const tags = (Array.isArray(b.tags) ? b.tags : []).map((t: unknown) => String(t).replace(/[^\p{L}\p{N} '\-]/gu, "").replace(/\s+/g, " ").trim()).filter((t: string, i: number, L: string[]) => t && t.length <= 20 && L.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i).slice(0, 13);
      const a = await live(), f = new URLSearchParams({ quantity: "999", title, description, price: String(price), who_made: "i_did", when_made: "2020_" + new Date().getUTCFullYear(), is_supply: "false", taxonomy_id: String(await category(a)), type: "download", should_auto_renew: "false" });
      if (tags.length) f.append("tags", tags.join(","));
      let d: any;
      try { d = await etsy(a.access, `/shops/${a.shop_id}/listings`, "POST", f); }
      catch (e) { if (!/when_made|2020_/i.test((e as Error).message)) throw e; f.set("when_made", "2020_" + (new Date().getUTCFullYear() - 1)); d = await etsy(a.access, `/shops/${a.shop_id}/listings`, "POST", f); } // early January: Etsy's year list may be a little behind
      if (!d.listing_id) throw new Oops("Etsy didn't make the draft. Please try again.");
      await db("etsy_drafts", "POST", { listing_id: d.listing_id, pid: String(b.pid).slice(0, 80), title }, "return=minimal");
      return json({ ok: true, listing_id: d.listing_id });
    }
    if (b.action === "finish") {
      const row = await own(String(b.listing_id)), a = await live(), d = await etsy(a.access, `/shops/${a.shop_id}/listings/${row.listing_id}`, "PATCH", new URLSearchParams({ type: "download" }));
      await db(`etsy_drafts?listing_id=eq.${row.listing_id}`, "PATCH", { done: true }, "return=minimal");
      let ok = false; try { ok = await craft(a, String(row.listing_id), d.taxonomy_id || await category(a)); } catch (e) { console.error("craft type", e); }
      if (!ok) throw new Oops("Your draft is in Etsy with everything in it, except one thing: open it on the Etsy website and choose Cross stitch under “Craft type”, or it won't publish. You can close this page.", "craft");
      return json({ ok: true, state: d.state || "draft" });
    }
    if (b.action === "forget") { await own(String(b.listing_id)); await db(`etsy_drafts?listing_id=eq.${b.listing_id}`, "DELETE", undefined, "return=minimal"); return json({ ok: true }); }
    if (b.action === "disconnect") { await saveAuth({ access: null, refresh: null, expires_at: null, shop_id: null, shop_name: null, user_id: null }); return json({ ok: true }); }
    return json({ ok: false, error: "Unknown request." }, 400);
  } catch (e) {
    const o = e instanceof Oops; if (!o) console.error(e);
    return json({ ok: false, error: o ? (e as Error).message : "Something went wrong. Please try again.", code: o ? (e as Oops).code : "" }, 400);
  }
});
