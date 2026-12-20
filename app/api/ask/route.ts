import { unstable_cache } from "next/cache";
import { after, NextRequest } from "next/server";
import { HELP, understand } from "@/lib/ask/understand";
import type { AskAi } from "@/lib/ai/explain";
import { loadWorld, serverSupabase } from "@/lib/server/world";
import { transcribe } from "@/lib/server/speech";
import { phrase, pickTool } from "@/lib/server/groq";
import { keepsNumbers, runTool } from "@/lib/ask/tools";
import { isSpendingTool, keepSubject, type Turn } from "@/lib/ask/spending";
import { amountIsSaid, toIntent } from "@/lib/pay/resolve";
import { LANGS, type Lang } from "@/lib/voice/templates";

// POST /api/ask  { audio?: base64 wav, text?: string, lang: "en"|"kn"|"hi", prev?: last spending question }
// 1. speech -> text (Sarvam, then Groq Whisper)
// 2. plain code recognises common sentences; the LLM (Groq) reads the rest and picks ONE deterministic tool
// 3. the engine computes the answer   4. the LLM phrases what it read itself, numbers checked verbatim
// The same question on the same simulated date goes to the LLM only once. Only the LLM's words are
// cached: the engine works the numbers out every time, so a cached answer is never out of date.
// Requests to pay, split or save come back as an "intent": only what was said, nothing is done here.
// The phone matches names, checks safety in code and always asks the user to confirm.
const asTurn = (p: unknown): Turn | null => {
  const t = p as Turn | null;
  if (!t || typeof t.tool !== "string" || !(isSpendingTool(t.tool) || t.tool === "affordability_check") || !t.args || typeof t.args !== "object") return null;
  return { tool: t.tool, args: Object.fromEntries(Object.entries(t.args).flatMap(([k, v]) => (typeof v === "string" ? [[k.slice(0, 20), v.slice(0, 60)]] : []))) };
};

const tidy = (s: string) => s.toLowerCase().replace(/[?!.।]+\s*$/u, "").replace(/\s+/g, " ").trim();
/** Runs an LLM call once per key. A failed call is not cached. */
const once = <T>(key: unknown[], fn: () => Promise<T>) => unstable_cache(fn, ["ask-v1", JSON.stringify(key)], { revalidate: 7 * 86_400 })();

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { audio?: string; mime?: string; text?: string; lang?: Lang; prev?: unknown };
    let lang: Lang = LANGS.includes(body.lang as Lang) ? (body.lang as Lang) : "en";
    let transcript = (body.text ?? "").trim().slice(0, 500);
    const ai: AskAi = { heard: null, by: "code", phrased: false }; // which AI had a part, for the labels on screen
    if (!transcript && body.audio) {
      const said = await transcribe(Buffer.from(body.audio, "base64"), body.mime ?? "audio/wav", lang, (model) => (ai.heard = model));
      transcript = said.transcript.trim();
      lang = said.lang;
    }
    if (!transcript) return Response.json({ error: "I didn't catch that. Please try again." }, { status: 400 });

    const { view, scenarioKey } = await loadWorld();
    const prev = asTurn(body.prev);
    const heard = await understand(transcript, view, prev, () => once(["pick", view.simDate, prev, tidy(transcript)], () => pickTool(transcript, view.simDate, prev)));
    ai.by = heard.by;
    if (ai.heard || ai.by === "model") {
      // tells the panel's activity strip; only a label, so it runs afterwards and may fail
      const payload = { scenario: scenarioKey, date: view.simDate, heard: ai.heard, by: ai.by, tool: heard.call?.name ?? null };
      after(async () => void (await serverSupabase().from("sim_events").insert({ type: "ai_used", payload })));
    }
    if (!heard.call) return Response.json({ ai, kind: "answer", transcript, lang, tool: "help", args: {}, facts: {}, answer: HELP[lang], english: HELP.en, source: "template" });
    const asked = heard.call;
    const intent = toIntent(asked.name, asked.args);
    if (intent) {
      // an amount the user did not literally say is dropped, and the phone asks for it
      const amount = intent.kind === "send" ? intent.amount : intent.kind === "split" ? intent.total : intent.kind === "goal" ? intent.target : intent.kind === "affordability_check" ? intent.amount : undefined;
      if (!amountIsSaid(amount, transcript)) {
        if (intent.kind === "send") delete intent.amount;
        else if (intent.kind === "split") delete intent.total;
        else if (intent.kind === "goal") delete intent.target;
        else if (intent.kind === "affordability_check") delete intent.amount;
      }
      // "₹8,900 a month", after being asked for the price: the item comes from the question before
      if (intent.kind === "affordability_check" && prev?.tool === "affordability_check") intent.item ??= prev.args.item as string | undefined;
      return Response.json({ ai, kind: "intent", transcript, lang, intent });
    }
    const pick = keepSubject(prev, { tool: asked.name, args: asked.args });
    const result = runTool(view, pick.tool, pick.args);
    let answer = result.fallback[lang];
    let source: "llm" | "template" = "template";
    // what plain code understood, plain code answers: no LLM, no limit, no wait
    if (heard.by === "model") {
      try {
        const phrased = await once(["phrase", lang, view.simDate, tidy(transcript), result.facts], () => phrase(transcript, lang, result.facts, result.fallback[lang]));
        if (phrased && keepsNumbers(phrased, result)) {
          answer = phrased;
          source = "llm";
          ai.phrased = true;
        }
      } catch {
        // keep the deterministic answer
      }
    }
    return Response.json({ ai, kind: "answer", transcript, lang, list: result.list, tool: result.tool, args: pick.args, facts: result.facts, answer, english: lang === "en" ? answer : result.fallback.en, source });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
