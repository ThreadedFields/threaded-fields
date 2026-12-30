// Threaded Fields: thank-you voucher emails (30 Dec 2026)
// One email when a voucher is earned (only if they didn't say no), and one reminder a week before it ends.
// Function name: vouchers. "Verify JWT" is OFF: the database wakes it up. It only ever sends what the database says is due. Uses RESEND_API_KEY.
const RESEND = Deno.env.get("RESEND_API_KEY") ?? "";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = (() => { try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"); if (k.default) return k.default as string; const f = Object.values(k)[0]; if (f) return f as string; } catch (_) { /* fall through */ } return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""; })();
const SITE = "https://threadedfields.com", FN = `${SB_URL}/functions/v1/vouchers`, FROM = "Nicola at Threaded Fields <hello@threadedfields.com>", OWNER = "cadlenic@gmail.com", MAX = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
async function db(path: string, method = "GET", body?: unknown, prefer = "return=representation") {
  const h: Record<string, string> = { apikey: SB_KEY, "Content-Type": "application/json", Prefer: prefer }; if (!SB_KEY.startsWith("sb_")) h.Authorization = `Bearer ${SB_KEY}`;
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), t = await r.text();
  if (!r.ok) throw new Error(`database ${r.status}: ${t.slice(0, 300)}`); return t ? JSON.parse(t) : null;
}
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const gbp = (p: number) => "£" + (p / 100).toFixed(2), off = (p: number, pct: number) => Math.max(50, Math.round(p * (100 - pct) / 100));
const day = (d: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long" }).format(new Date(d));
type Pat = { id: string; slug: string; title: string; level?: string; price?: number; free?: boolean };
type V = { id: string; user_id: string; email: string; pct: number; ends_at: string; from_session: string };
const AR = "font-family:Arial,Helvetica,sans-serif;", GE = "font-family:Georgia,'Times New Roman',serif;";

function email(v: V, pats: Pat[], remind: boolean) {
  const src = remind ? "email-voucher-reminder" : "email-voucher", go = `${SITE}/?v=${v.id}&src=${src}`, stop = `${SITE}/?unsub=${v.id}&w=voucher`, end = day(v.ends_at);
  const subject = remind ? `Your ${v.pct}% off ends on ${end} 🎟️` : `Thank you! Here's ${v.pct}% off your next pattern 🎟️`;
  const heading = remind ? "Your voucher ends soon" : "Thank you for your order";
  const intro = remind ? `Just a friendly reminder that you still have ${v.pct}% off one more pattern. It ends on ${end}.` : `It means a lot that you chose one of our patterns. When you're ready for your next one, here's a little thank you.`;
  const cells = pats.slice(0, 3).map((p) => `<td width="33%" valign="top" align="center" style="padding:0 5px;"><a href="${esc(`${SITE}/?v=${v.id}&shop=${encodeURIComponent(p.id)}&src=${src}`)}" style="text-decoration:none;color:#3f4830;"><img src="${esc(`${SITE}/pins/${encodeURIComponent(p.slug || p.id)}.jpg`)}" alt="${esc(p.title)}" width="130" style="display:block;width:100%;max-width:130px;height:auto;border-radius:10px;border:1px solid #ddd2bb;">
<div style="${AR}font-size:13px;line-height:1.3;padding-top:6px;">${esc(p.title)}</div>${p.price ? `<div style="${AR}font-size:13px;color:#6f6e5d;"><s>${gbp(p.price)}</s> <b style="color:#3f6b4a;">${gbp(off(p.price, v.pct))}</b></div>` : ""}</a></td>`).join("");
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head><body style="margin:0;padding:0;background:#f7f2e7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f7f2e7;"><tr><td align="center" style="padding:28px 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#fbf8f1;border:1px solid #ddd2bb;border-radius:18px;">
<tr><td align="center" style="padding:30px 12px 6px 12px;"><div style="${GE}font-size:30px;line-height:1.1;color:#55603f;font-style:italic;">Threaded Fields</div><div style="${GE}font-size:10px;letter-spacing:2px;color:#a97f43;padding-top:6px;white-space:nowrap;">CROSS-STITCH PATTERN MAKER</div><div style="font-size:16px;line-height:16px;color:#c4867c;padding-top:12px;">&#10005;&nbsp;&#10005;&nbsp;&#10005;</div></td></tr>
<tr><td style="padding:14px 32px 0 32px;${AR}color:#34362a;"><h1 style="${GE}font-weight:normal;font-size:26px;line-height:1.2;color:#3f4830;margin:0 0 12px 0;text-align:center;">${esc(heading)}</h1><p style="font-size:16px;line-height:1.55;margin:0 0 18px 0;text-align:center;">${esc(intro)}</p></td></tr>
<tr><td style="padding:0 32px 20px 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fffdf8;border:2px dashed #c49a52;border-radius:14px;"><tr><td align="center" style="padding:20px 16px;"><div style="${GE}font-size:40px;line-height:1.1;color:#3f6b4a;">${v.pct}% off</div><div style="${AR}font-size:15px;line-height:1.5;color:#34362a;padding-top:6px;">any one pattern in the Pattern Shop<br><b>Use it by ${esc(end)}</b></div></td></tr></table></td></tr>
<tr><td style="padding:0 32px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td align="center" bgcolor="#55603f" style="border-radius:999px;"><a href="${esc(go)}" style="display:inline-block;padding:14px 30px;${AR}font-size:17px;font-weight:bold;color:#fbf7ee;text-decoration:none;border-radius:999px;">Choose my next pattern</a></td></tr></table></td></tr>
<tr><td style="padding:14px 32px 0 32px;${AR}font-size:14px;line-height:1.55;color:#6f6e5d;text-align:center;">No code to type. Open the Shop from this email, or log in, and the lower price is already there.</td></tr>
${cells ? `<tr><td style="padding:22px 24px 0 24px;"><div style="${GE}font-size:19px;color:#3f4830;text-align:center;padding-bottom:12px;">You might like</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table></td></tr>` : ""}
<tr><td style="padding:24px 32px 26px 32px;"><div style="border-top:1px dashed #c49a52;padding-top:16px;${AR}font-size:12px;line-height:1.6;color:#6f6e5d;text-align:center;">Happy stitching!<br>Nicola at Threaded Fields<br><a href="${SITE}/?src=email" style="color:#55603f;font-weight:bold;">threadedfields.com</a> &middot; <a href="mailto:hello@threadedfields.com" style="color:#55603f;">hello@threadedfields.com</a><br><br>You're getting this because you bought a pattern from our website.${remind ? "" : " We'll send one reminder before the voucher ends."} It can be used once, on a pattern at its normal price. <a href="${esc(stop)}" style="color:#6f6e5d;">Stop voucher emails</a></div></td></tr></table></td></tr></table></body></html>`;
  const text = `${subject}\n\n${intro}\n\n${v.pct}% off any one pattern in the Pattern Shop. Use it by ${end}.\n\nChoose my next pattern: ${go}\n\nNo code to type: the lower price is already there when you open the Shop from this email or log in.\n\nHappy stitching!\nNicola at Threaded Fields\n${SITE}\n\nStop voucher emails: ${stop}`;
  return { subject, html, text };
}
async function send(to: string, m: { subject: string; html: string; text: string }, id: string) {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: FROM, to: [to], ...m, reply_to: "hello@threadedfields.com", headers: { "List-Unsubscribe": `<${FN}?a=unsub&t=${id}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }) });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
}
// three patterns they don't have yet, the same level as the one they bought first
async function ideas(v: V): Promise<Pat[]> {
  try {
    const [list, buys] = await Promise.all([db("rpc/shop_list", "POST", {}), db(`gallery_buys?user_id=eq.${v.user_id}&select=pattern_id,session_id`)]);
    const have = new Set(buys.map((b: any) => b.pattern_id)), last = buys.find((b: any) => b.session_id === v.from_session)?.pattern_id, lv = (list || []).find((p: Pat) => p.id === last)?.level;
    return ((list || []) as Pat[]).filter((p) => !p.free && !have.has(p.id)).sort((a, b) => Number(b.level === lv) - Number(a.level === lv)).slice(0, 3);
  } catch (e) { console.error("ideas", e); return []; }
}
const T = (ms = 0) => encodeURIComponent(new Date(Date.now() + ms).toISOString());
const LIVE = () => `mail=is.true&used_at=is.null&cancelled_at=is.null&ends_at=gt.${T()}`;
async function run(remind: boolean) {
  // each one is claimed first, so two calls at once can't send it twice; if sending fails it is tried again an hour later
  const due = remind ? `mailed_at=lt.${T(-3 * 864e5)}&reminded_at=is.null&ends_at=lt.${T(7 * 864e5)}` : "mailed_at=is.null";
  const ids = (await db(`vouchers?${LIVE()}&${due}&select=id&order=ends_at&limit=${MAX}`)) || []; let n = 0;
  for (const { id } of ids) {
    const v = (await db(`vouchers?id=eq.${id}&${LIVE()}&${due}&or=(claimed_at.is.null,claimed_at.lt.${T(-36e5)})`, "PATCH", { claimed_at: new Date().toISOString() }))?.[0] as V | undefined;
    if (!v?.email) continue;
    if ((await db(`voucher_off?email=eq.${encodeURIComponent(v.email)}&select=email`))?.length) { await db(`vouchers?id=eq.${id}`, "PATCH", { mail: false }); continue; }
    try { await send(v.email, email(v, await ideas(v), remind), v.id); await db(`vouchers?id=eq.${id}`, "PATCH", { [remind ? "reminded_at" : "mailed_at"]: new Date().toISOString(), claimed_at: null }); n++; } catch (e) { console.error("voucher email", e); }
  }
  return n;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const u = new URL(req.url), t = u.searchParams.get("t") || "";
  try {
    if (u.searchParams.get("a") === "unsub") {
      if (req.method === "GET") return new Response(null, { status: 302, headers: { Location: `${SITE}/?unsub=${encodeURIComponent(t)}&w=voucher` } }); // the website asks "are you sure?" first
      if (!UUID.test(t)) return out({ ok: false, error: "That link didn't work." }, 400);
      const v = (await db(`vouchers?id=eq.${t}&select=email`))?.[0]; if (!v) return out({ ok: false, error: "That link didn't work." }, 400);
      await db("voucher_off?on_conflict=email", "POST", { email: v.email }, "resolution=ignore-duplicates,return=minimal"); await db(`vouchers?email=eq.${encodeURIComponent(v.email)}`, "PATCH", { mail: false });
      return out({ ok: true });
    }
    if (req.method !== "POST") return out({ ok: true, info: "Threaded Fields vouchers are running." });
    const b = await req.json().catch(() => ({}));
    if (b.action === "send") { await run(false); return out({ ok: true }); }
    if (b.action === "daily") { await run(false); await run(true); return out({ ok: true }); }
    if (b.action === "test") {
      const ur = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: req.headers.get("Authorization") || "" } }), me = ur.ok ? await ur.json() : null;
      if (!me || String(me.email || "").toLowerCase() !== OWNER) return out({ ok: false, error: "Only the owner can do this." }, 403);
      const v: V = { id: "00000000-0000-4000-8000-000000000000", user_id: me.id, email: OWNER, pct: 20, ends_at: new Date(Date.now() + 60 * 864e5).toISOString(), from_session: "" }, p = await ideas(v);
      for (const r of [false, true]) { const m = email({ ...v, ends_at: r ? new Date(Date.now() + 7 * 864e5).toISOString() : v.ends_at }, p, r); await send(OWNER, { ...m, subject: "[Test] " + m.subject }, v.id); await new Promise((x) => setTimeout(x, 600)); }
      return out({ ok: true, sent: 2 });
    }
    return out({ ok: false, error: "Unknown request." }, 400);
  } catch (e) { console.error(e); return out({ ok: false, error: "Something went wrong. Please try again." }, 500); }
});
