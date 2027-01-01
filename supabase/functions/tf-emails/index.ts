// Threaded Fields: emails (23 Dec 2026, tutorial and phone tips added 30 Dec 2026, getting started and second reminder 1 Jan 2027)
// - Visitors sign up for "a free pattern every month" and confirm by email first.
// - On the 1st of each month (catching up until the 7th) everyone who said yes gets this month's free pattern.
// - A new member who hasn't made or started anything gets one "need a hand?" email, 3 to 10 days after joining.
// - A member who hasn't visited for 14 days gets a friendly reminder, and a second, last one after 6 weeks (one switch turns all of these off).
// - Every email has a link to stop it. Sent through Resend from hello@threadedfields.com.
// Secrets it needs in Supabase: RESEND_API_KEY (you add it). SUPABASE_URL and the service key are there already.

const RESEND = Deno.env.get("RESEND_API_KEY") ?? "";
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
const TUTORIAL = "https://youtu.be/UecDeu70ZoE";
const FN = `${SB_URL}/functions/v1/tf-emails`;
const FROM = "Nicola at Threaded Fields <hello@threadedfields.com>";
const OWNER = "cadlenic@gmail.com";
const DAILY_BUDGET = 80;   // Resend's free plan allows 100 emails a day (log-in emails count too)
const REMINDERS_MAX = 30;
const TIPS_MONTH = "2027-01"; // the monthly email with the tutorial and phone tips in it: only this month, so it isn't repeated every time. The welcome email always has them.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const go = (url: string) => new Response(null, { status: 302, headers: { ...CORS, Location: url } });

function H(extra: Record<string, string> = {}) {
  const h: Record<string, string> = { apikey: SB_KEY, "Content-Type": "application/json", ...extra };
  if (!SB_KEY.startsWith("sb_")) h.Authorization = `Bearer ${SB_KEY}`;
  return h;
}
async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: H((init.headers as Record<string, string>) || {}) });
  const t = await r.text();
  if (!r.ok) throw new Error(`database ${r.status}: ${t}`);
  return t ? JSON.parse(t) : null;
}
const rpc = (name: string, args: unknown = {}) => rest(`rpc/${name}`, { method: "POST", body: JSON.stringify(args) });

// ---------- the emails ----------
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const LV: Record<string, string> = { easy: "Easy", medium: "Medium", detailed: "Detailed" };
const gbp = (p: unknown) => (typeof p === "number" ? "£" + (p / 100).toFixed(2) : "");
type Pat = { id: string; slug: string; title: string; level?: string; w?: number; h?: number; price?: number; free?: boolean };
const pageUrl = (p: Pat, src: string) => `${SITE}/p/?${encodeURIComponent(p.slug || p.id)}&src=${src}`;
const pinUrl = (p: Pat) => `${SITE}/pins/${encodeURIComponent(p.slug || p.id)}.jpg`;

function button(href: string, label: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td align="center" bgcolor="#55603f" style="border-radius:999px;">
<a href="${esc(href)}" style="display:inline-block;padding:14px 30px;font-family:Arial,Helvetica,sans-serif;font-size:17px;font-weight:bold;color:#fbf7ee;text-decoration:none;border-radius:999px;">${esc(label)}</a></td></tr></table>`;
}
function bigPattern(p: Pat, src: string, note: string) {
  const bits = [LV[p.level || ""] || "", p.w && p.h ? `${p.w} × ${p.h} stitches` : ""].filter(Boolean).join(" · ");
  return `<tr><td align="center" style="padding:6px 32px 0 32px;">
<a href="${esc(pageUrl(p, src))}"><img src="${esc(pinUrl(p))}" alt="${esc(p.title)}" width="300" style="display:block;width:300px;max-width:100%;height:auto;border-radius:14px;border:1px solid #ddd2bb;"></a>
<div style="font-family:Georgia,'Times New Roman',serif;font-size:22px;color:#3f4830;padding:14px 0 4px 0;">${esc(p.title)}</div>
<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#a97f43;padding-bottom:16px;">${esc([bits, note].filter(Boolean).join(" · "))}</div>
</td></tr>`;
}
function smallPatterns(list: Pat[], src: string) {
  if (!list.length) return "";
  const cells = list.slice(0, 3).map((p) => `<td width="33%" valign="top" align="center" style="padding:0 5px;">
<a href="${esc(pageUrl(p, src))}" style="text-decoration:none;color:#3f4830;"><img src="${esc(pinUrl(p))}" alt="${esc(p.title)}" width="130" style="display:block;width:100%;max-width:130px;height:auto;border-radius:10px;border:1px solid #ddd2bb;">
<div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.3;padding-top:6px;">${esc(p.title)}</div>
<div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#a97f43;">${esc(gbp(p.price))}</div></a></td>`).join("");
  return `<tr><td style="padding:22px 24px 0 24px;">
<div style="font-family:Georgia,'Times New Roman',serif;font-size:19px;color:#3f4830;text-align:center;padding-bottom:12px;">New in the Pattern Shop</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table></td></tr>`;
}
// The tutorial video, and how to keep Threaded Fields on a phone
function tips(src: string) {
  const phone = `${SITE}/?go=phone&src=${src}`;
  return `<tr><td style="padding:26px 24px 0 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fffdf8;border:1px solid #ddd2bb;border-radius:14px;">
<tr><td align="center" style="padding:16px 16px 0 16px;"><div style="font-family:Georgia,'Times New Roman',serif;font-size:19px;color:#3f4830;padding-bottom:12px;">See how it all works</div>
<a href="${TUTORIAL}"><img src="${SITE}/tutorial-cover.jpg" alt="Watch the full tutorial: turn a photo into a cross stitch pattern" width="400" style="display:block;width:100%;max-width:400px;height:auto;border-radius:10px;border:1px solid #ddd2bb;"></a></td></tr>
<tr><td align="center" style="padding:12px 16px 16px 16px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#34362a;">
<a href="${TUTORIAL}" style="color:#55603f;font-weight:bold;">&#9654; Watch the full tutorial</a><br>5 and a half minutes, from your first photo to your last stitch.</td></tr>
<tr><td style="padding:0 16px;"><div style="border-top:1px dashed #c49a52;font-size:0;line-height:0;">&nbsp;</div></td></tr>
<tr><td align="center" style="padding:14px 16px 18px 16px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#34362a;">
<b>Keep Threaded Fields on your phone</b><br>Put it on your Home Screen and open it like an app.<br><a href="${esc(phone)}" style="color:#55603f;font-weight:bold;">Show me how</a></td></tr>
</table></td></tr>`;
}
const tipsText = (src: string) => `Watch the full tutorial (5 and a half minutes): ${TUTORIAL}\nKeep Threaded Fields on your phone, like an app: ${SITE}/?go=phone&src=${src}\n\n`;

function page(title: string, heading: string, intro: string, middle: string, footer: string) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f7f2e7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f7f2e7;"><tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#fbf8f1;border:1px solid #ddd2bb;border-radius:18px;">
<tr><td align="center" style="padding:30px 12px 6px 12px;">
<div style="font-family:Georgia,'Times New Roman',serif;font-size:30px;line-height:1.1;color:#55603f;font-style:italic;">Threaded Fields</div>
<div style="font-family:Georgia,'Times New Roman',serif;font-size:10px;letter-spacing:2px;color:#a97f43;padding-top:6px;white-space:nowrap;">CROSS-STITCH PATTERN MAKER</div>
<div style="font-size:16px;line-height:16px;color:#c4867c;padding-top:12px;">&#10005;&nbsp;&#10005;&nbsp;&#10005;</div></td></tr>
<tr><td style="padding:14px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;color:#34362a;">
<h1 style="font-family:Georgia,'Times New Roman',serif;font-weight:normal;font-size:26px;line-height:1.2;color:#3f4830;margin:0 0 12px 0;text-align:center;">${esc(heading)}</h1>
<p style="font-size:16px;line-height:1.55;margin:0 0 18px 0;text-align:center;">${intro}</p></td></tr>
${middle}
<tr><td style="padding:24px 32px 26px 32px;"><div style="border-top:1px dashed #c49a52;padding-top:16px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#6f6e5d;text-align:center;">
Happy stitching!<br>Nicola at Threaded Fields<br>
<a href="${SITE}/?src=email" style="color:#55603f;font-weight:bold;">threadedfields.com</a> &middot; <a href="mailto:hello@threadedfields.com" style="color:#55603f;">hello@threadedfields.com</a>
${footer ? `<br><br>${footer}` : ""}</div></td></tr>
</table></td></tr></table></body></html>`;
}
const unsubUrl = (token: string, what: string) => `${FN}?a=unsub&t=${encodeURIComponent(token)}&w=${what}`;

function monthlyEmail(free: Pat | null, news: Pat[], token: string, month: string, withTips = false) {
  const src = "email-monthly";
  const subject = free ? `Your free cross stitch pattern for ${month} 🧵` : `New cross stitch patterns for ${month} 🧵`;
  const intro = free
    ? `Here's this month's free pattern. Stitch it in the Threaded Fields app with a free account and tick off every stitch as you go.`
    : `Here are the newest patterns in the Pattern Shop.`;
  const mid = (free ? bigPattern(free, src, "Free this month") + `<tr><td style="padding:0 32px;">${button(pageUrl(free, src), "🎁 Stitch it free")}</td></tr>` : "") +
    smallPatterns(news, src) + (withTips ? tips(src) : "") +
    `<tr><td style="padding:22px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#34362a;text-align:center;">
On Threaded Fields you can also turn any picture into your own pattern, buy ready-made patterns and print them in colour or black and white.</td></tr>`;
  const footer = `You're getting this because you asked for a free pattern each month. <a href="${esc(unsubUrl(token, "monthly"))}" style="color:#6f6e5d;">Stop these emails</a>`;
  const html = page(subject, free ? `This month's free pattern` : `New patterns this month`, esc(intro), mid, footer);
  const text = `${subject}\n\n${intro}\n\n${free ? `${free.title}: ${pageUrl(free, src)}\n\n` : ""}${news.slice(0, 3).map((p) => `${p.title} (${gbp(p.price)}): ${pageUrl(p, src)}`).join("\n")}\n\n${withTips ? tipsText(src) : ""}Happy stitching!\nNicola at Threaded Fields\n${SITE}\n\nStop these emails: ${unsubUrl(token, "monthly")}`;
  return { subject, html, text, unsub: unsubUrl(token, "monthly") };
}

function reminderEmail(r: { pattern?: { name?: string; progress?: number } | null; shop?: { name?: string } | null }, news: Pat[], token: string) {
  const src = "email-reminder";
  const name = r.pattern?.name || r.shop?.name || "";
  const pct = r.pattern?.name && typeof r.pattern.progress === "number" && r.pattern.progress > 0 ? Math.round(Number(r.pattern.progress)) : 0;
  const subject = name ? `Your ${name} is waiting for you 🧵` : `Your next stitch is waiting 🧵`;
  const intro = name
    ? `It's been a little while! <b>${esc(name)}</b> is saved in your account${pct ? ` and it's ${pct}% done` : ""}. Pick up right where you left off: every stitch you've ticked is still there.`
    : `It's been a little while! Your patterns are saved in your account, ready when you are. Why not turn a favourite photo into a pattern, or pick one from the Pattern Shop?`;
  const mid = `<tr><td style="padding:0 32px;">${button(`${SITE}/?src=${src}`, "Carry on stitching")}</td></tr>` + smallPatterns(news, src);
  const footer = `This is a friendly reminder because you haven't visited for a couple of weeks. <a href="${esc(unsubUrl(token, "reminders"))}" style="color:#6f6e5d;">No more reminders</a>`;
  const html = page(subject, name ? "Your pattern is waiting" : "We've missed you", intro, mid, footer);
  const text = `${subject}\n\n${intro.replace(/<[^>]+>/g, "")}\n\nCarry on stitching: ${SITE}/?src=${src}\n\nHappy stitching!\nNicola at Threaded Fields\n\nNo more reminders: ${unsubUrl(token, "reminders")}`;
  return { subject, html, text, unsub: unsubUrl(token, "reminders") };
}

// A new member who joined a few days ago and hasn't made or started a pattern yet
function startEmail(free: Pat | null, token: string) {
  const src = "email-start"; const photo = `${SITE}/?go=photo&src=${src}`;
  const subject = "Need a hand getting started? 🧵";
  const intro = "You joined Threaded Fields a few days ago, so here's the easiest way to begin. Pick a photo you love, and see it as a cross stitch pattern in about a minute.";
  const mid = `<tr><td style="padding:0 32px;">${button(photo, "📷 Choose a photo")}</td></tr>` +
    (free ? `<tr><td style="padding:28px 32px 10px 32px;font-family:Georgia,'Times New Roman',serif;font-size:19px;color:#3f4830;text-align:center;">Or start with one that's ready to stitch</td></tr>` + bigPattern(free, src, "Free this month") +
      `<tr><td style="padding:0 32px;">${button(pageUrl(free, src), "🎁 Stitch it free")}</td></tr>` : "") + tips(src) +
    `<tr><td style="padding:22px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#34362a;text-align:center;"><b>Stuck on something?</b><br>Just reply to this email and tell me. I'm happy to help.</td></tr>`;
  const footer = `You're getting this once because you created a Threaded Fields account. <a href="${esc(unsubUrl(token, "reminders"))}" style="color:#6f6e5d;">No more help or reminder emails</a>`;
  const html = page(subject, "Need a hand getting started?", esc(intro), mid, footer);
  const text = `${subject}\n\n${intro}\n\nTurn a photo into a pattern: ${photo}\n\n${free ? `Or stitch this month's free pattern, ${free.title}: ${pageUrl(free, src)}\n\n` : ""}${tipsText(src)}Stuck on something? Just reply to this email and tell me. I'm happy to help.\n\nHappy stitching!\nNicola at Threaded Fields\n${SITE}\n\nNo more help or reminder emails: ${unsubUrl(token, "reminders")}`;
  return { subject, html, text, unsub: unsubUrl(token, "reminders") };
}

// Six weeks quiet: the last one until they visit again. Shop patterns for sale only go to people who asked for the monthly email.
function secondEmail(r: { pattern?: { name?: string; progress?: number } | null; shop?: { name?: string } | null; news?: boolean }, free: Pat | null, news: Pat[], token: string) {
  const src = "email-reminder2"; const name = r.pattern?.name || r.shop?.name || "";
  const pct = r.pattern?.name && Number(r.pattern.progress) > 0 ? Math.round(Number(r.pattern.progress)) : 0;
  const subject = name ? `${name} is still safe and waiting 🧵` : "Still here whenever you're ready 🧵";
  const intro = (name ? `<b>${esc(name)}</b> is still safe in your account${pct ? `, ${pct}% done` : ""}, just where you left it. ` : "Your Threaded Fields account is still here for you. ") + "There's no rush. Life gets busy, and stitching should never feel like a chore.";
  const mid = `<tr><td style="padding:0 32px;">${button(`${SITE}/?src=${src}`, name ? "Carry on stitching" : "Have a look round")}</td></tr>` +
    (free ? `<tr><td style="padding:28px 32px 10px 32px;font-family:Georgia,'Times New Roman',serif;font-size:19px;color:#3f4830;text-align:center;">Fancy something new? This one's free</td></tr>` + bigPattern(free, src, "Free this month") : "") +
    (r.news ? smallPatterns(news, src) : "") +
    `<tr><td style="padding:20px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#34362a;text-align:center;">This is the last reminder. We won't send another unless you visit us again.</td></tr>`;
  const footer = `You're getting this because you have a Threaded Fields account and haven't visited for a few weeks. <a href="${esc(unsubUrl(token, "reminders"))}" style="color:#6f6e5d;">No more help or reminder emails</a>`;
  const html = page(subject, "Whenever you're ready", intro, mid, footer);
  const text = `${subject}\n\n${intro.replace(/<[^>]+>/g, "")}\n\nVisit Threaded Fields: ${SITE}/?src=${src}\n\n${free ? `Free this month, ${free.title}: ${pageUrl(free, src)}\n\n` : ""}This is the last reminder. We won't send another unless you visit us again.\n\nHappy stitching!\nNicola at Threaded Fields\n\nNo more help or reminder emails: ${unsubUrl(token, "reminders")}`;
  return { subject, html, text, unsub: unsubUrl(token, "reminders") };
}

function confirmEmail(token: string) {
  const subject = "Please confirm: a free cross stitch pattern every month";
  const link = `${FN}?a=confirm&t=${encodeURIComponent(token)}`;
  const mid = `<tr><td style="padding:0 32px;">${button(link, "Yes, send me free patterns")}</td></tr>
<tr><td style="padding:16px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.55;color:#6f6e5d;text-align:center;">If you didn't ask for this, just ignore this email and you won't hear from us.</td></tr>`;
  const html = page(subject, "One tap to confirm", "Tap the button to get a free cross stitch pattern from Threaded Fields every month. You can stop any time.", mid, "");
  const text = `${subject}\n\nTap this link to get a free cross stitch pattern every month:\n${link}\n\nIf you didn't ask for this, just ignore this email.\n\nNicola at Threaded Fields\n${SITE}`;
  return { subject, html, text };
}

function welcomeEmail(free: Pat | null, token: string) {
  const src = "email-welcome";
  const subject = "You're in! Here's your free cross stitch pattern 🧵";
  const mid = (free ? bigPattern(free, src, "Free this month") + `<tr><td style="padding:0 32px;">${button(pageUrl(free, src), "🎁 Stitch it free")}</td></tr>` : `<tr><td style="padding:0 32px;">${button(`${SITE}/?src=${src}`, "Visit Threaded Fields")}</td></tr>`) + tips(src);
  const footer = `<a href="${esc(unsubUrl(token, "monthly"))}" style="color:#6f6e5d;">Stop these emails</a>`;
  const html = page(subject, "You're in!", "Thank you for joining. You'll get a free pattern on the 1st of every month." + (free ? " Here's this month's one to start you off:" : ""), mid, footer);
  const text = `${subject}\n\nYou'll get a free pattern on the 1st of every month.${free ? `\n\nThis month: ${free.title}: ${pageUrl(free, src)}` : ""}\n\n${tipsText(src)}Nicola at Threaded Fields\n${SITE}\n\nStop these emails: ${unsubUrl(token, "monthly")}`;
  return { subject, html, text, unsub: unsubUrl(token, "monthly") };
}

// ---------- sending ----------
type Mail = { to: string; subject: string; html: string; text: string; unsub?: string };
function resendBody(m: Mail) {
  const b: Record<string, unknown> = { from: FROM, to: [m.to], subject: m.subject, html: m.html, text: m.text, reply_to: "hello@threadedfields.com" };
  if (m.unsub) b.headers = { "List-Unsubscribe": `<${m.unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
  return b;
}
async function sendOne(m: Mail) {
  if (!RESEND) throw new Error("RESEND_API_KEY is missing");
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" }, body: JSON.stringify(resendBody(m)) });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
}
async function sendMany(ms: Mail[]) {
  const sent: string[] = [];
  for (let i = 0; i < ms.length; i += 100) {
    const chunk = ms.slice(i, i + 100);
    if (!RESEND) throw new Error("RESEND_API_KEY is missing");
    const r = await fetch("https://api.resend.com/emails/batch", { method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" }, body: JSON.stringify(chunk.map(resendBody)) });
    if (!r.ok) { const t = await r.text(); await log(chunk.map((m) => m.to), "error", false, `Resend ${r.status}: ${t.slice(0, 300)}`); break; }
    sent.push(...chunk.map((m) => m.to));
    await new Promise((res) => setTimeout(res, 600));
  }
  return sent;
}
async function log(emails: string[], kind: string, ok: boolean, info = "") {
  try { await rest("email_log", { method: "POST", body: JSON.stringify(emails.map((e) => ({ email: e, kind, ok, info }))) }); } catch (_) { /* ignore */ }
}

// ---------- shop patterns ----------
async function shop() {
  const list: Pat[] = (await rpc("shop_list")) || [];
  const free = list.find((p) => p.free) || null;
  const news = list.filter((p) => !p.free).slice(0, 3);
  return { free, news };
}
function londonNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date()).map((p) => [p.type, p.value]));
  const month = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", month: "long" }).format(new Date());
  return { ym: `${parts.year}-${parts.month}`, day: Number(parts.day), month };
}
const okEmail = (e: string) => e.length <= 254 && /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/.test(e);

// ---------- the daily run ----------
async function daily() {
  let budget = DAILY_BUDGET; const res: Record<string, unknown> = {};
  try { res.cleaned = await rpc("tf_email_cleanup"); } catch (_) { /* ignore */ }
  const { free, news } = await (async () => { try { return await shop(); } catch (_) { return { free: null, news: [] as Pat[] }; } })();
  // 1) reminders
  const due: any[] = (await rpc("tf_email_due_reminders", { lim: REMINDERS_MAX })) || [];
  const rm: Mail[] = [];
  for (const r of due) {
    const token = r.token || await rpc("tf_email_token", { em: r.email });
    rm.push({ to: r.email, ...reminderEmail(r, news, token) });
  }
  const rs = rm.length ? await sendMany(rm) : [];
  if (rs.length) await rpc("tf_email_mark", { kind: "reminder", emails: rs });
  budget -= rs.length; res.reminders = rs.length;
  // new members who haven't started, and the last reminder after 6 weeks. A fault here never holds up the monthly email.
  for (const [kind, fn, make] of [
    ["start", "tf_email_due_start", (r: any, t: string) => startEmail(free, t)],
    ["second", "tf_email_due_second", (r: any, t: string) => secondEmail(r, free, news, t)],
  ] as [string, string, (r: any, t: string) => Omit<Mail, "to">][]) {
    try {
      const list: any[] = (await rpc(fn, { lim: Math.min(REMINDERS_MAX, Math.max(0, budget)) })) || [];
      const ms: Mail[] = [];
      for (const r of list) ms.push({ to: r.email, ...make(r, r.token || await rpc("tf_email_token", { em: r.email })) });
      const sent = ms.length ? await sendMany(ms) : [];
      if (sent.length) await rpc("tf_email_mark", { kind, emails: sent });
      budget -= sent.length; res[kind] = sent.length;
    } catch (e) { res[kind] = String(e).slice(0, 120); }
  }
  // 2) the monthly free pattern (1st of the month, catching up until the 7th)
  const { ym, day, month } = londonNow();
  if (day <= 7 && budget > 0) {
    try { await rpc("gallery_auto_free"); } catch (_) { /* not set up */ }
    const s = await shop();
    const list: any[] = (await rpc("tf_email_due_monthly", { ym, lim: budget })) || [];
    const ms = list.map((r) => ({ to: r.email, ...monthlyEmail(s.free, s.news, r.token, month, ym === TIPS_MONTH) }));
    const sent = ms.length ? await sendMany(ms) : [];
    if (sent.length) await rpc("tf_email_mark", { kind: "monthly", emails: sent, ym });
    res.monthly = sent.length; res.monthly_waiting = Math.max(0, list.length - sent.length);
  }
  return res;
}

// ---------- requests ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const u = new URL(req.url); const a = u.searchParams.get("a"); const t = u.searchParams.get("t") || "";
  try {
    // links in emails
    if (a === "confirm") {
      if (!/^[0-9a-f-]{36}$/i.test(t)) return go(`${SITE}/?email=bad`);
      const { ym } = londonNow();
      const rows = await rest(`email_list?token=eq.${t}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ monthly: true, confirmed: true, confirmed_at: new Date().toISOString() }) });
      if (!rows || !rows.length) return go(`${SITE}/?email=bad`);
      const row = rows[0];
      if (row.last_monthly !== ym) {
        try { const s = await shop(); await sendOne({ to: row.email, ...welcomeEmail(s.free, row.token) }); await rest(`email_list?token=eq.${t}`, { method: "PATCH", body: JSON.stringify({ last_monthly: ym }) }); await log([row.email], "welcome", true); } catch (e) { await log([row.email], "welcome", false, String(e).slice(0, 300)); }
      }
      return go(`${SITE}/?email=confirmed`);
    }
    if (a === "unsub") {
      const w = u.searchParams.get("w") || "monthly";
      if (!/^[0-9a-f-]{36}$/i.test(t)) return req.method === "GET" ? go(`${SITE}/?email=bad`) : out({ ok: false }, 400);
      if (req.method === "GET") return go(`${SITE}/?unsub=${t}&w=${encodeURIComponent(w)}`); // the website asks "are you sure?" first
      const patch = w === "reminders" ? { reminders: false } : w === "all" ? { monthly: false, reminders: false } : { monthly: false };
      await rest(`email_list?token=eq.${t}`, { method: "PATCH", body: JSON.stringify(patch) });
      return out({ ok: true });
    }
    if (req.method !== "POST") return out({ ok: true, info: "Threaded Fields emails are running." });
    let body: any = {}; try { body = await req.json(); } catch (_) { body = {}; }
    // a visitor signs up from the website
    if (body.action === "subscribe") {
      const email = String(body.email || "").trim().toLowerCase();
      if (!okEmail(email)) return out({ ok: false, error: "Please check the email address." }, 400);
      const have = await rest(`email_list?email=eq.${encodeURIComponent(email)}&select=monthly,confirmed,confirm_sent_at,token`);
      const row = have && have[0];
      if (row && row.monthly && row.confirmed) return out({ ok: true, already: true });
      if (row && row.confirm_sent_at && Date.now() - Date.parse(row.confirm_sent_at) < 10 * 60 * 1000) return out({ ok: true, sent: true });
      const src = String(body.src || "website").slice(0, 40);
      const rows = row
        ? await rest(`email_list?email=eq.${encodeURIComponent(email)}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ confirm_sent_at: new Date().toISOString() }) })
        : await rest("email_list", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ email, source: src, confirmed: false, monthly: false, confirm_sent_at: new Date().toISOString() }) });
      await sendOne({ to: email, ...confirmEmail(rows[0].token) });
      await log([email], "confirm", true);
      return out({ ok: true, sent: true });
    }
    // the daily timer
    if (body.action === "daily") {
      const k = await rest("tf_keys?k=eq.cron&select=v");
      if (!k || !k[0] || !body.key || body.key !== k[0].v) return out({ ok: false }, 403);
      return out({ ok: true, ...(await daily()) });
    }
    // the owner: send me test copies of every email
    if (body.action === "test") {
      const auth = req.headers.get("Authorization") || "";
      const ur = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: auth } });
      const me = ur.ok ? await ur.json() : null;
      if (!me || String(me.email || "").toLowerCase() !== OWNER) return out({ ok: false }, 403);
      const s = await shop(); const { month } = londonNow(); const tok = "00000000-0000-0000-0000-000000000000";
      const made = [monthlyEmail(s.free, s.news, tok, month, true), reminderEmail({ pattern: { name: "Dove of Peace", progress: 42 } }, s.news, tok), startEmail(s.free, tok), secondEmail({ pattern: { name: "Dove of Peace", progress: 42 }, news: true }, s.free, s.news, tok), confirmEmail(tok), welcomeEmail(s.free, tok)];
      for (const m of made) { await sendOne({ to: OWNER, ...m, subject: "[Test] " + m.subject }); await new Promise((r) => setTimeout(r, 600)); }
      return out({ ok: true, sent: made.length });
    }
    // a member stops reminders from the website's "are you sure?" page (POST with token)
    return out({ ok: false, error: "unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return out({ ok: false, error: String(e).slice(0, 300) }, 500);
  }
});
