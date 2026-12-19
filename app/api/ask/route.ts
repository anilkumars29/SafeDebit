import { NextRequest } from "next/server";
import { loadWorld } from "@/lib/server/world";
import { stt } from "@/lib/server/sarvam";
import { phrase, pickTool } from "@/lib/server/groq";
import { keepsNumbers, runTool } from "@/lib/ask/tools";
import { LANGS, type Lang } from "@/lib/voice/templates";

// POST /api/ask  { audio?: base64 wav, text?: string, lang: "en"|"kn"|"hi" }
// 1. speech -> text (Sarvam)   2. LLM picks ONE deterministic tool (Groq)
// 3. the engine computes the answer   4. LLM phrases it, numbers checked verbatim
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { audio?: string; mime?: string; text?: string; lang?: Lang };
    let lang: Lang = LANGS.includes(body.lang as Lang) ? (body.lang as Lang) : "en";
    let transcript = (body.text ?? "").trim().slice(0, 500);
    if (!transcript && body.audio) {
      const heard = await stt(Buffer.from(body.audio, "base64"), body.mime ?? "audio/wav");
      transcript = heard.transcript.trim();
      if (heard.lang) lang = heard.lang;
    }
    if (!transcript) return Response.json({ error: "I didn't catch that. Please try again." }, { status: 400 });

    const { view } = await loadWorld();
    const pick = await pickTool(transcript, view.simDate);
    const result = runTool(view, pick.name, pick.args);
    let answer = result.fallback[lang];
    let source: "llm" | "template" = "template";
    try {
      const phrased = await phrase(transcript, lang, result.facts, result.fallback[lang]);
      if (phrased && keepsNumbers(phrased, result)) {
        answer = phrased;
        source = "llm";
      }
    } catch {
      // keep the deterministic answer
    }
    return Response.json({ transcript, lang, tool: result.tool, args: pick.args, facts: result.facts, answer, source });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
