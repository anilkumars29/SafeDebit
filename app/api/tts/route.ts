import { NextRequest } from "next/server";
import { tts } from "@/lib/server/sarvam";
import { clipUrl } from "@/lib/voice/clips";
import { LANGS, type Lang } from "@/lib/voice/templates";

// GET /api/tts?lang=kn&text=... -> audio/wav (Sarvam). Same text+lang = same URL,
// so the CDN and the browser cache it and the demo never waits on the API twice.
export async function GET(req: NextRequest) {
  const text = (req.nextUrl.searchParams.get("text") ?? "").slice(0, 900);
  const lang = req.nextUrl.searchParams.get("lang") as Lang;
  if (!text || !LANGS.includes(lang)) return Response.json({ error: "text and lang (en|kn|hi) required" }, { status: 400 });
  // a ready-made clip is never generated again
  const clip = clipUrl(text, lang);
  if (clip) return Response.redirect(new URL(clip, req.url), 307);
  try {
    const audio = await tts(text, lang);
    return new Response(new Uint8Array(audio), {
      headers: { "content-type": "audio/wav", "cache-control": "public, max-age=31536000, s-maxage=31536000, immutable" },
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
