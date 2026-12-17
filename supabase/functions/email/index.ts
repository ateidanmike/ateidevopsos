// Atei Devops OS — email sender (Supabase Edge Function "email"), powered by Resend.
// Secrets (Supabase → Edge Functions → Secrets), never in the website:
//   RESEND_API_KEY   re_...                     (required)
//   RESEND_FROM      Atei Devops <hello@agency.danmikeatei.co.ke>   (required, must be on your verified domain)
//   RESEND_REPLY_TO  danmikeatei952@gmail.com   (optional: where client replies go)
// Only signed-in team members can send. Free Resend plan: 100 emails a day, 3,000 a month.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
// Always 200 so the app can show the real message.
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { ...cors, "Content-Type": "application/json" } });
const isEmail = (s: string) => /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(s);
const MAX_TO = 10;
const MAX_ATTACH = 8 * 1024 * 1024; // keep well under Resend's 40 MB limit

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const key = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("RESEND_FROM");
    if (!key || !from) return json({ error: "Email isn't set up yet. Add RESEND_API_KEY and RESEND_FROM as secrets in Supabase." });

    // Who is asking? Must be signed in and linked to the team (or the super admin).
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "Sign in to send email." });
    const { data: m } = await admin.from("members").select("is_admin, tid").eq("user_id", user.id).maybeSingle();
    if (!m || (!m.is_admin && !m.tid)) return json({ error: "Your account isn't linked to the team yet." });

    const b = await req.json();
    const to = (Array.isArray(b.to) ? b.to : String(b.to ?? "").split(/[,;\s]+/)).map((x: string) => String(x).trim()).filter(Boolean);
    if (!to.length) return json({ error: "Add at least one email address." });
    if (to.length > MAX_TO) return json({ error: `Send to ${MAX_TO} people or fewer at a time.` });
    const bad = to.find((x: string) => !isEmail(x));
    if (bad) return json({ error: `"${bad}" isn't a valid email address.` });
    const subject = String(b.subject ?? "").trim().slice(0, 300);
    if (!subject) return json({ error: "Add a subject." });
    const text = String(b.text ?? "").slice(0, 50_000);
    const html = String(b.html ?? "").slice(0, 200_000);
    if (!text && !html) return json({ error: "The message is empty." });

    let attachments: Array<{ filename: string; content: string }> | undefined;
    if (Array.isArray(b.attachments) && b.attachments.length) {
      attachments = b.attachments.slice(0, 3).map((a: Record<string, unknown>) => ({
        filename: String(a.filename ?? "file.pdf").replace(/[^\w .()-]/g, "").slice(0, 120) || "file.pdf",
        content: String(a.content ?? ""),
      }));
      const size = attachments.reduce((n, a) => n + a.content.length * 0.75, 0);
      if (size > MAX_ATTACH) return json({ error: "The attachment is too big to email. Download it and share it instead." });
    }

    const payload: Record<string, unknown> = { from, to, subject, text: text || undefined, html: html || undefined, attachments };
    const replyTo = Deno.env.get("RESEND_REPLY_TO");
    if (replyTo) payload.reply_to = replyTo;

    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
    const out = await r.json().catch(() => ({}));
    if (r.ok && out.id) return json({ id: out.id });

    const name = String(out.name ?? "");
    const msg = String(out.message ?? "");
    if (name === "daily_quota_exceeded") return json({ error: "Today's free email limit (100) is used up. It resets at midnight UTC (3am Nairobi)." });
    if (name === "monthly_quota_exceeded") return json({ error: "This month's free email limit (3,000) is used up." });
    if (r.status === 429) return json({ error: "Sending too fast. Wait a few seconds and try again." });
    if (/domain/i.test(msg) && /verif/i.test(msg)) return json({ error: "Your sending domain isn't verified in Resend yet. Finish the DNS step, or check RESEND_FROM uses that domain." });
    if (r.status === 401 || r.status === 403) return json({ error: "Resend rejected the API key or sender. Check RESEND_API_KEY and RESEND_FROM. (" + msg + ")" });
    return json({ error: "Resend: " + (msg || `error ${r.status}`) });
  } catch (e) {
    return json({ error: "Email failed: " + (e instanceof Error ? e.message : String(e)) });
  }
});
