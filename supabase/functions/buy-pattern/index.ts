// Threaded Fields: buy one pattern from the Pattern Shop (22 Dec 2026; thank-you vouchers added 30 Dec 2026)
// The app calls this with the member's login. It looks up the pattern's real price in the database
// (so nobody can change the price on their phone), then opens a Stripe checkout for it.
// After they pay, the stripe-webhook function records the purchase and the pattern is theirs for good.
// 22 Dec: people can also buy without an account; their account is made from the checkout email.
// 30 Dec: a 20% thank-you voucher is taken off here, on the server. "Verify JWT" must be OFF: guests have no login.

const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = (() => {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys.default) return keys.default as string;
    const first = Object.values(keys)[0];
    if (first) return first as string;
  } catch (_) { /* fall through */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
})();
const SITE = "https://threadedfields.com";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function svcHeaders(extra: Record<string, string> = {}) {
  const h: Record<string, string> = { apikey: SB_KEY, "Content-Type": "application/json", ...extra };
  if (!SB_KEY.startsWith("sb_")) h.Authorization = `Bearer ${SB_KEY}`;
  return h;
}
async function db(path: string, method = "GET", body?: unknown) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { method, headers: svcHeaders(method === "GET" ? {} : { Prefer: "return=representation" }), body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`database ${r.status}: ${await r.text()}`);
  return await r.json();
}
async function stripe(path: string, form?: URLSearchParams) {
  const r = await fetch(`https://api.stripe.com/v1/${path}`, { method: form ? "POST" : "GET", headers: { Authorization: `Bearer ${STRIPE_KEY}`, "Stripe-Version": "2026-04-22.dahlia", ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) }, body: form });
  return { ok: r.ok, d: await r.json().catch(() => ({})) as any };
}

// ---- buying without an account: make (or find) their account from the checkout email (22 Dec 2026) ----
async function accountFor(email: string, name: string | null): Promise<{ id: string; isNew: boolean }> {
  const r = await fetch(`${SB_URL}/auth/v1/admin/users`, {
    method: "POST", headers: svcHeaders(),
    body: JSON.stringify({ email, email_confirm: true, user_metadata: name ? { full_name: name } : {} }),
  });
  if (r.ok) { const u = await r.json(); if (u?.id) return { id: u.id, isNew: true }; }
  const f = await fetch(`${SB_URL}/rest/v1/rpc/tf_uid_by_email`, { method: "POST", headers: svcHeaders(), body: JSON.stringify({ e: email }) });
  const id = f.ok ? await f.json() : null;
  if (typeof id === "string" && id) return { id, isNew: false };
  throw new Error(`account for ${email}: ${r.status} ${await r.text().catch(() => "")}`);
}
async function sendLoginEmail(email: string, pid: string) {
  const to = encodeURIComponent(`https://threadedfields.com/?bought=${encodeURIComponent(pid)}`);
  const r = await fetch(`${SB_URL}/auth/v1/otp?redirect_to=${to}`, { method: "POST", headers: svcHeaders(), body: JSON.stringify({ email, create_user: false }) });
  if (!r.ok) console.log("login email not sent", r.status, await r.text().catch(() => ""));
}
// Records a paid guest checkout once (safe to call again); emails them a login link the first time.
async function fulfilGuest(s: any) {
  const m = s.metadata ?? {};
  const email = String(s.customer_details?.email ?? s.customer_email ?? "").trim().toLowerCase();
  if (!email || !m.pid) { console.log("guest pattern checkout without email or pattern", s.id); return; }
  const acc = await accountFor(email, s.customer_details?.name ?? null);
  const r = await fetch(`${SB_URL}/rest/v1/gallery_buys?on_conflict=session_id`, {
    method: "POST", headers: svcHeaders({ Prefer: "resolution=ignore-duplicates,return=representation" }),
    body: JSON.stringify({ session_id: s.id, user_id: acc.id, pattern_id: String(m.pid), amount_p: s.amount_total ?? null, currency: s.currency ?? null, email, new_account: acc.isNew }),
  });
  if (!r.ok) throw new Error(`database ${r.status}: ${await r.text()}`);
  const ins = await r.json().catch(() => []);
  if (Array.isArray(ins) && ins.length) await sendLoginEmail(email, String(m.pid));
}

// ---- thank-you vouchers (30 Dec 2026) ----
// Finds the voucher this person can use now: their own (logged in), or the one from the link in their email.
async function voucherFor(uid: string | null, token: string) {
  const live = `used_at=is.null&cancelled_at=is.null&ends_at=gt.${encodeURIComponent(new Date().toISOString())}&select=id,pct,from_session,open_session&order=ends_at&limit=5`;
  let list = uid ? await db(`vouchers?user_id=eq.${uid}&${live}`) : [];
  if (!list.length && UUID.test(token)) list = await db(`vouchers?id=eq.${token}&${live}`);
  for (const v of list) {
    // if the purchase that earned it was refunded, the voucher goes too
    const a = await stripe(`checkout/sessions/${v.from_session}?expand[]=payment_intent.latest_charge`), ch = a.ok ? a.d?.payment_intent?.latest_charge : null;
    if (ch && (ch.refunded || (ch.amount_refunded ?? 0) >= (ch.amount ?? 1))) { await db(`vouchers?id=eq.${v.id}`, "PATCH", { cancelled_at: new Date().toISOString() }); continue; }
    // only one checkout at a time can use it: an older one that was left open is closed first
    if (v.open_session) {
      const o = await stripe(`checkout/sessions/${v.open_session}`);
      if (o.ok && o.d.status === "complete") continue; // paid a moment ago, and about to be marked as used
      if (o.ok && o.d.status === "open") { const x = await stripe(`checkout/sessions/${v.open_session}/expire`, new URLSearchParams()); if (!x.ok) continue; }
    }
    return v as { id: string; pct: number; open_session: string | null };
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return out({ ok: true, info: "Threaded Fields buy-pattern is running.", vouchers: true });
  try {
    const body = await req.json().catch(() => ({}));

    // A) back from a checkout without an account: log them straight in (new accounts only) or email a login link
    if (body?.claim) {
      const sid = String(body.claim).replace(/[^A-Za-z0-9_]/g, "").slice(0, 200);
      const { ok, d: s } = await stripe(`checkout/sessions/${sid}`);
      if (!ok || s?.metadata?.tf_kind !== "pattern" || s?.metadata?.guest !== "1") return out({ error: "We couldn't find that purchase." }, 404);
      if (s.payment_status !== "paid") return out({ wait: true });
      const look = () => db(`gallery_buys?session_id=eq.${encodeURIComponent(s.id)}&select=user_id,pattern_id,email,new_account,claimed_at,bought_at`);
      let rows = await look();
      if (!rows.length) { await fulfilGuest(s); rows = await look(); }
      const b0 = rows[0];
      if (!b0) return out({ wait: true });
      const masked = String(b0.email ?? "").replace(/^(.)(.*)(@.*)$/, (_: string, a: string, m: string, d: string) => a + "•".repeat(Math.min(6, m.length)) + d);
      const fresh = Date.now() - Date.parse(b0.bought_at) < 2 * 3600e3;
      if (b0.new_account && !b0.claimed_at && fresh) {
        const lr = await fetch(`${SB_URL}/auth/v1/admin/generate_link`, { method: "POST", headers: svcHeaders(),
          body: JSON.stringify({ type: "magiclink", email: b0.email, redirect_to: `${SITE}/?bought=${encodeURIComponent(b0.pattern_id)}` }) });
        const l = await lr.json().catch(() => ({}));
        const url = l?.action_link ?? l?.properties?.action_link;
        if (lr.ok && url) {
          await fetch(`${SB_URL}/rest/v1/gallery_buys?session_id=eq.${encodeURIComponent(s.id)}`, { method: "PATCH", headers: svcHeaders(), body: JSON.stringify({ claimed_at: new Date().toISOString() }) });
          return out({ url, pid: b0.pattern_id });
        }
        console.log("login link not made", lr.status);
      }
      return out({ email: masked, pid: b0.pattern_id });
    }

    // 1) who is buying (their login token), or nobody yet (buying without an account)
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    let user: any = null;
    if (token && !token.startsWith("sb_")) {
      const ur = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${token}` } });
      if (ur.ok) user = await ur.json();
    }
    if (!user?.id && !body?.guest) return out({ error: "Please log in again." }, 401);

    // 2) which pattern, and its price from the database
    const id = String(body?.id ?? "").slice(0, 100);
    if (!id) return out({ error: "No pattern chosen." }, 400);
    const g = (await db(`gallery?id=eq.${encodeURIComponent(id)}&select=id,title,level,price_p,published,slug`))[0];
    if (!g || !g.published) return out({ error: "Sorry, that pattern isn't in the Shop any more." }, 404);
    if (user?.id) {
      const had = await db(`gallery_buys?user_id=eq.${user.id}&pattern_id=eq.${encodeURIComponent(id)}&select=session_id&limit=1`);
      if (had.length) return out({ already: true });
    }
    const st = (await db("gallery_settings?id=eq.1&select=price_easy,price_medium,price_detailed"))[0] ?? {};
    const full = Number(g.price_p || (g.level === "easy" ? st.price_easy : g.level === "detailed" ? st.price_detailed : st.price_medium) || 449);
    if (!(full >= 50 && full <= 10000)) return out({ error: "This pattern has no price yet." }, 400);
    // a problem with a voucher never stops an ordinary sale
    let v: Awaited<ReturnType<typeof voucherFor>> = null;
    try { v = await voucherFor(user?.id ?? null, String(body?.voucher ?? "")); } catch (e) { console.error("voucher", e); }
    const price = v ? Math.max(50, Math.round(full * (100 - v.pct) / 100)) : Math.round(full);
    // never charge more than the price they were just shown
    if (Number(body?.expect) > 0 && price > Number(body.expect)) return out({ error: v || price === full && Number(body.expect) < full ? "That voucher can't be used right now, so nothing has been charged. Please close the Shop, open it again and check the price." : "The price has changed. Please close the Shop and open it again.", price }, 409);

    // 3) open a Stripe checkout (Stripe Managed Payments handles VAT, as for Plus)
    const f = new URLSearchParams();
    f.set("mode", "payment");
    f.set("managed_payments[enabled]", "true");
    f.set("line_items[0][quantity]", "1");
    f.set("line_items[0][price_data][currency]", "gbp");
    f.set("line_items[0][price_data][unit_amount]", String(price));
    f.set("line_items[0][price_data][tax_behavior]", "inclusive");
    f.set("line_items[0][price_data][product_data][name]", `${g.title} – cross stitch pattern`);
    f.set("line_items[0][price_data][product_data][description]", (v ? `Your ${v.pct}% thank-you voucher has been taken off. ` : "") + "Digital cross stitch pattern by Threaded Fields. Stitch it in the app and print or download the PDF. Yours to keep.");
    f.set("line_items[0][price_data][product_data][tax_code]", "txcd_10505001");
    f.set("metadata[tf_kind]", "pattern");
    f.set("metadata[pid]", g.id);
    if (v) { f.set("metadata[voucher]", v.id); f.set("expires_at", String(Math.floor(Date.now() / 1000) + 3600)); }
    if (user?.id) {
      if (user.email) f.set("customer_email", user.email);
      f.set("metadata[uid]", user.id);
      f.set("success_url", `${SITE}/?bought=${encodeURIComponent(g.id)}`);
    } else {
      f.set("metadata[guest]", "1");
      f.set("success_url", `${SITE}/?bought=${encodeURIComponent(g.id)}&sid={CHECKOUT_SESSION_ID}`);
    }
    f.set("cancel_url", `${SITE}/?shop=${encodeURIComponent(g.id)}`);
    const { ok, d: s } = await stripe("checkout/sessions", f);
    if (!ok || !s.url) {
      console.error("stripe", JSON.stringify(s));
      return out({ error: "Checkout couldn't open: " + (s?.error?.message ?? "unknown problem") }, 502);
    }
    // remember which voucher this checkout uses, and whether they'd like the voucher they earn by email
    try {
      await db("voucher_buys", "POST", { session_id: s.id, voucher_id: v?.id ?? null, mail: body?.vmail === true });
      if (v) {
        const got = await db(`vouchers?id=eq.${v.id}&used_at=is.null&open_session=${v.open_session ? "eq." + encodeURIComponent(v.open_session) : "is.null"}`, "PATCH", { open_session: s.id });
        if (!got.length) throw new Error("voucher taken by another checkout");
      }
    } catch (e) {
      console.error("voucher", e);
      if (v) { await stripe(`checkout/sessions/${s.id}/expire`, new URLSearchParams()); return out({ error: "Your voucher couldn't be used just now, so nothing has been charged. Please try again in a minute." }, 409); }
    }
    return out({ url: s.url });
  } catch (e) {
    console.error(e);
    return out({ error: "Something went wrong. Please try again in a minute." }, 500);
  }
});
