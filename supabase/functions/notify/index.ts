// Atei Devops OS — notification emails + 8am morning digest (Supabase Edge Function "notify")
// Runs every 5 minutes from a Supabase cron job (see supabase/notifications.sql).
// Secrets: RESEND_API_KEY, RESEND_FROM (same as the email function), CRON_SECRET (any long random phrase),
//          optional APP_URL (default https://agency.danmikeatei.co.ke), RESEND_REPLY_TO.
// The super admin can also trigger the digest from the bell ("Send today's digest now").
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { ...cors, "Content-Type": "application/json" } });
const ADMIN = "Danmike";
const APP = (Deno.env.get("APP_URL") ?? "https://agency.danmikeatei.co.ke").replace(/\/$/, "");
const MAX_EMAILS_PER_RUN = 40; // free Resend plan: 100 a day
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

// Nairobi is UTC+3 all year
const nairobi = () => new Date(Date.now() + 3 * 3600_000);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const nice = (s: string) => new Date(s + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function shell(title: string, inner: string) {
  return `<div style="background:#f4f4f6;padding:24px 12px;font-family:Arial,Helvetica,sans-serif"><div style="max-width:600px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;color:#15171f;font-size:15px;line-height:1.55">
<div style="border-bottom:3px solid #ff6a13;padding-bottom:12px;margin-bottom:18px"><b style="font-size:20px">Atei Devops OS</b><br><span style="color:#6a6a75">${esc(title)}</span></div>
${inner}
<p style="margin-top:24px"><a href="${APP}" style="background:#15171f;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:bold">Open the OS</a></p>
<div style="margin-top:22px;padding-top:12px;border-top:1px solid #eee;font-size:12px;color:#6a6a75">Atei Devops · We did it before</div></div></div>`;
}
const list = (rows: string[]) => `<ul style="padding-left:18px;margin:6px 0 14px">${rows.map((r) => `<li style="margin:4px 0">${r}</li>`).join("")}</ul>`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const key = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("RESEND_FROM");
    const replyTo = Deno.env.get("RESEND_REPLY_TO");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Who is calling: the cron job (secret header) or the super admin (signed in)
    let force = false;
    const cron = Deno.env.get("CRON_SECRET");
    if (cron && req.headers.get("x-cron-key") === cron) {
      // scheduled run
    } else {
      const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      const { data: { user } } = await admin.auth.getUser(token);
      if (!user) return json({ error: "Not allowed." });
      const { data: m } = await admin.from("members").select("is_admin").eq("user_id", user.id).maybeSingle();
      if (!m?.is_admin) return json({ error: "Only the super admin can send the digest." });
      const b = await req.json().catch(() => ({}));
      force = b?.digest === "now";
    }
    if (!key || !from) return json({ error: "Email isn't set up yet. Add RESEND_API_KEY and RESEND_FROM as secrets in Supabase." });

    // Everyone's email: team name → email
    const { data: team } = await admin.from("records").select("id, data").eq("collection", "team");
    const { data: mem } = await admin.from("members").select("email, is_admin, tid");
    const emailOf = new Map<string, string>();
    for (const t of team ?? []) if (t.data?.name && t.data?.email) emailOf.set(t.data.name, t.data.email);
    for (const m of mem ?? []) {
      if (!m.email) continue;
      if (m.is_admin) { if (!emailOf.has(ADMIN)) emailOf.set(ADMIN, m.email); continue; }
      const t = (team ?? []).find((x) => x.id === m.tid);
      if (t?.data?.name) emailOf.set(t.data.name, m.email); // their login email wins
    }

    let sent = 0;
    const send = async (to: string, subject: string, html: string) => {
      if (sent >= MAX_EMAILS_PER_RUN) return false;
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [to], subject, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
        signal: AbortSignal.timeout(20_000),
      });
      if (r.ok) { sent++; return true; }
      console.log("resend", r.status, await r.text().catch(() => ""));
      return false;
    };

    // ---------- 1. New notifications → one email per person
    const since = new Date(Date.now() - 2 * 86400_000).toISOString();
    const { data: notes } = await admin.from("records").select("id, data")
      .eq("collection", "notes").gte("updated_at", since).is("data->emailed", null).limit(300);
    const byPerson = new Map<string, Array<{ id: string; data: Record<string, any> }>>();
    for (const n of notes ?? []) {
      if (n.data?.read) continue;
      const k = n.data?.to ?? "";
      if (!byPerson.has(k)) byPerson.set(k, []);
      byPerson.get(k)!.push(n);
    }
    let notified = 0;
    for (const [who, ns] of byPerson) {
      const to = emailOf.get(who);
      let ok = true;
      if (to) {
        const subject = ns.length === 1 ? String(ns[0].data.text).slice(0, 120) : `${ns.length} new updates in Atei Devops OS`;
        ok = await send(to, subject, shell(`Hi ${who}, here's what's new`, list(ns.map((n) => esc(n.data.text)))));
        if (ok) notified++;
      }
      if (ok) for (const n of ns) await admin.from("records").update({ data: { ...n.data, emailed: true } }).eq("collection", "notes").eq("id", n.id);
    }

    // ---------- 2. Morning digest at 8am Nairobi
    const now = nairobi();
    const today = ymd(now);
    let digests = 0;
    const { data: dg } = await admin.from("records").select("data").eq("collection", "settings").eq("id", "digest").maybeSingle();
    const due = force || (now.getUTCHours() >= 8 && now.getUTCHours() < 20 && dg?.data?.last !== today);
    if (due) {
      const { data: rows } = await admin.from("records").select("data").eq("collection", "tasks");
      const open = (rows ?? []).map((r) => r.data).filter((t) => t && !t.done && t.due);
      const late = open.filter((t) => t.due < today).sort((a, b) => a.due.localeCompare(b.due));
      const todayT = open.filter((t) => t.due === today);
      const line = (t: Record<string, any>, showOwner = false) =>
        `<b>${esc(t.title || "Task")}</b>${t.client ? " · " + esc(t.client) : ""}${showOwner && t.owner ? " · " + esc(t.owner) : ""}${t.due < today ? ` · <span style="color:#d12">due ${nice(t.due)}</span>` : ""}`;

      const people = new Set<string>([...emailOf.keys()]);
      for (const who of people) {
        const to = emailOf.get(who)!;
        let inner = "";
        if (who === ADMIN) {
          const myToday = todayT, myLate = late;
          if (!myToday.length && !myLate.length) continue;
          inner = `<p>Here's the team's day, ${now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}.</p>`;
          if (myLate.length) inner += `<h3 style="margin:14px 0 4px;color:#d12">Late · ${myLate.length}</h3>` + list(myLate.slice(0, 30).map((t) => line(t, true)));
          if (myToday.length) inner += `<h3 style="margin:14px 0 4px">Due today · ${myToday.length}</h3>` + list(myToday.slice(0, 30).map((t) => line(t, true)));
        } else {
          const myLate = late.filter((t) => t.owner === who), myToday = todayT.filter((t) => t.owner === who);
          if (!myLate.length && !myToday.length) continue;
          inner = `<p>Good morning ${esc(who)}. Here's your day.</p>`;
          if (myToday.length) inner += `<h3 style="margin:14px 0 4px">Due today · ${myToday.length}</h3>` + list(myToday.map((t) => line(t)));
          if (myLate.length) inner += `<h3 style="margin:14px 0 4px;color:#d12">Late · ${myLate.length}</h3>` + list(myLate.map((t) => line(t)));
        }
        const late_n = who === ADMIN ? late.length : late.filter((t) => t.owner === who).length;
        const today_n = who === ADMIN ? todayT.length : todayT.filter((t) => t.owner === who).length;
        const subject = `Your day: ${today_n} due today${late_n ? `, ${late_n} late` : ""}`;
        if (await send(to, subject, shell("Morning digest", inner))) digests++;
      }
      if (!force) {
        await admin.from("records").upsert({ collection: "settings", id: "digest", data: { ...(dg?.data ?? {}), last: today, sentTo: digests } });
      }
    }

    // ---------- 3. Tidy up: notifications older than 30 days
    await admin.from("records").delete().eq("collection", "notes").lt("updated_at", new Date(Date.now() - 30 * 86400_000).toISOString());

    return json({ ok: true, notified, digests, sent });
  } catch (e) {
    return json({ error: "Notify failed: " + (e instanceof Error ? e.message : String(e)) });
  }
});
