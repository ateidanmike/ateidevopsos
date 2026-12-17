// Atei Devops OS — AI writer (Supabase Edge Function "ai")
// Calls Claude with the ANTHROPIC_API_KEY secret. Only signed-in, linked team members can use it.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MODELS: Record<string, string> = {
  quick: "claude-haiku-5-5",
  default: "claude-sonnet-5-5",
  complex: "claude-sonnet-5-5", // switch to "claude-opus-5-5" for the hardest jobs (costs more)
};

async function callClaude(body: Record<string, unknown>) {
  return await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") ?? "",
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (!Deno.env.get("ANTHROPIC_API_KEY")) return json({ error: "The ANTHROPIC_API_KEY secret isn't set in Supabase yet." }, 500);

    // Who is asking? Must be signed in and linked to the team (or the super admin).
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "Sign in to use the AI team." }, 401);
    const { data: m } = await admin.from("members").select("is_admin, tid").eq("user_id", user.id).maybeSingle();
    if (!m || (!m.is_admin && !m.tid)) return json({ error: "Your account isn't linked to the team yet." }, 403);

    const { messages, tier, webSearch, maxTokens } = await req.json();
    if (!Array.isArray(messages) || !messages.length) return json({ error: "Nothing to send." }, 400);

    const body: Record<string, unknown> = {
      model: MODELS[tier] ?? MODELS.default,
      max_tokens: Math.min(Number(maxTokens) || 8000, 16000),
      messages,
    };
    if (webSearch) body.tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }];

    let r = await callClaude(body);
    if (!r.ok && webSearch) { delete body.tools; r = await callClaude(body); } // retry without search
    const d = await r.json();
    if (!r.ok) return json({ error: d?.error?.message ?? "The AI service returned an error." }, 502);

    const blocks = (d.content ?? []) as Array<Record<string, any>>;
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("");
    const sources = blocks
      .filter((b) => b.type === "web_search_tool_result" && Array.isArray(b.content))
      .flatMap((b) => b.content)
      .filter((s: any) => s?.url)
      .map((s: any) => ({ url: s.url, title: s.title ?? s.url }));
    return json({ text, sources, truncated: d.stop_reason === "max_tokens" });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
