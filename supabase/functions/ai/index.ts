// Atei Devops OS — AI writer (Supabase Edge Function "ai")
// Uses GEMINI_API_KEY (free tier, Google) if set, otherwise ANTHROPIC_API_KEY (Claude, paid).
// Only signed-in, linked team members can use it. Keys live in Supabase secrets, never in the website.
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

// ---------- Gemini (free tier) ----------
const GEMINI_MODELS = [Deno.env.get("GEMINI_MODEL"), "gemini-flash-latest", "gemini-flash-lite-latest", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"].filter(Boolean) as string[];
function toGemini(messages: Array<{ role: string; content: unknown }>) {
  return messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: (typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content as Array<Record<string, any>>)).map((b) =>
      b.type === "image" ? { inline_data: { mime_type: b.source?.media_type ?? "image/jpeg", data: b.source?.data } } : { text: String(b.text ?? "") }),
  }));
}
async function callGemini(messages: Array<{ role: string; content: unknown }>, webSearch: boolean, maxTokens: number) {
  const key = Deno.env.get("GEMINI_API_KEY")!;
  let last = "The free AI service didn't answer.";
  let limited = false;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const deadline = Date.now() + 110_000; // stay inside Supabase's time limit
  for (const model of GEMINI_MODELS) {
    if (Date.now() > deadline) break;
    for (const search of webSearch ? [true, false] : [false]) {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (Date.now() > deadline) break;
        const body: Record<string, unknown> = { contents: toGemini(messages), generationConfig: { maxOutputTokens: maxTokens } };
        if (search) body.tools = [{ google_search: {} }];
        let r: Response;
        try {
          r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: "POST", headers: { "x-goog-api-key": key, "content-type": "application/json" }, body: JSON.stringify(body),
            signal: AbortSignal.timeout(Math.max(5_000, Math.min(90_000, deadline - Date.now()))),
          });
        } catch (_) { last = "A free model took too long to answer."; break; }
        const d = await r.json().catch(() => ({}));
        if (r.ok) {
          const c = d.candidates?.[0] ?? {};
          const text = (c.content?.parts ?? []).map((p: any) => p.text ?? "").join("");
          if (!text && attempt === 0) continue; // empty reply: try once more
          const sources = (c.groundingMetadata?.groundingChunks ?? []).filter((g: any) => g.web?.uri).map((g: any) => ({ url: g.web.uri, title: g.web.title ?? g.web.uri }));
          return { text, sources, truncated: c.finishReason === "MAX_TOKENS" };
        }
        last = d?.error?.message ?? last;
        if (r.status === 503 || r.status === 500) { if (attempt === 0) { await wait(1500); continue; } break; } // busy: retry, then next model
        if (r.status === 429) { limited = true; break; }   // this model's free limit: try the next model
        if (r.status === 400 && search) break;              // search not allowed: try without it
        if (r.status === 404 || r.status === 400) break;    // model not available: next model
        return { error: last };
      }
    }
  }
  return { error: limited ? "The free AI limit is used up for now. Wait a minute and try again (or a few hours if the daily limit is reached)." : "Google's free AI models are busy right now. Try again in a minute. (" + last + ")" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (!Deno.env.get("GEMINI_API_KEY") && !Deno.env.get("ANTHROPIC_API_KEY")) return json({ error: "No AI key is set in Supabase yet. Add GEMINI_API_KEY (free) or ANTHROPIC_API_KEY as a secret." }, 500);

    // Who is asking? Must be signed in and linked to the team (or the super admin).
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "Sign in to use the AI team." }, 401);
    const { data: m } = await admin.from("members").select("is_admin, tid").eq("user_id", user.id).maybeSingle();
    if (!m || (!m.is_admin && !m.tid)) return json({ error: "Your account isn't linked to the team yet." }, 403);

    const { messages, tier, webSearch, maxTokens } = await req.json();
    if (!Array.isArray(messages) || !messages.length) return json({ error: "Nothing to send." }, 400);

    if (Deno.env.get("GEMINI_API_KEY")) {
      const g = await callGemini(messages, !!webSearch, Math.min(Number(maxTokens) || 8000, 16000));
      return json("error" in g ? { error: g.error } : g); // always 200 so the app can show the real message
    }

    const body: Record<string, unknown> = {
      model: MODELS[tier] ?? MODELS.default,
      max_tokens: Math.min(Number(maxTokens) || 8000, 16000),
      messages,
    };
    if (webSearch) body.tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }];

    let r = await callClaude(body);
    if (!r.ok && webSearch) { delete body.tools; r = await callClaude(body); } // retry without search
    const d = await r.json();
    if (!r.ok) return json({ error: d?.error?.message ?? "The AI service returned an error." });

    const blocks = (d.content ?? []) as Array<Record<string, any>>;
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("");
    const sources = blocks
      .filter((b) => b.type === "web_search_tool_result" && Array.isArray(b.content))
      .flatMap((b) => b.content)
      .filter((s: any) => s?.url)
      .map((s: any) => ({ url: s.url, title: s.title ?? s.url }));
    return json({ text, sources, truncated: d.stop_reason === "max_tokens" });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) });
  }
});
