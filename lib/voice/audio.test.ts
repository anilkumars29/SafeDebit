import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clipId, clipUrl } from "./clips";
import { pickVoice } from "./device";
import { heroLines } from "./heroLines";
import { LANGS } from "./templates";

vi.mock("server-only", () => ({}));
const LINES = heroLines("2026-12");

describe("ready-made clips for the hero story", () => {
  it("every line of all 10 moments has a real audio file in all three languages, and there are no others", () => {
    for (const lang of LANGS) expect(LINES.filter((l) => l.lang === lang)).toHaveLength(14);
    expect(new Set(LINES.map((l) => l.moment))).toEqual(new Set(["1", "2", "3", "6", "7", "8", "9", "9 (stronger version)", "10", "10 (moment 9 skipped)"]));
    for (const l of LINES) {
      const url = clipUrl(l.text, l.lang);
      expect(url, l.text).not.toBeNull();
      expect(existsSync(`public${url}`), url!).toBe(true);
      expect(statSync(`public${url}`).size).toBeGreaterThan(10_000);
    }
    expect(readdirSync("public/voice").sort()).toEqual(LINES.map((l) => `${clipId(l.text, l.lang)}.mp3`).sort());
  });
  it("a clip only plays for exactly its own words", () => {
    const l = LINES.find((x) => x.text.includes("8,500"))!;
    expect(clipUrl(l.text.replace("8,500", "8,501"), l.lang)).toBeNull();
    expect(clipUrl(l.text, l.lang === "en" ? "kn" : "en")).toBeNull();
  });
});

describe("speaking on the phone", () => {
  const wanted: string[] = [];
  const said: { text: string; lang: string }[] = [];
  let voices: { lang: string }[] = [];
  let up: (url: string) => boolean = () => true;
  beforeEach(() => {
    vi.resetModules();
    wanted.length = said.length = 0;
    voices = [{ lang: "en-US" }, { lang: "en-IN" }, { lang: "hi_IN" }];
    up = () => true;
    class FakeContext {
      state = "running";
      destination = {};
      createBufferSource = () => ({ connect() {}, stop() {}, onended: null as null | (() => void), start() { setTimeout(() => this.onended?.()); } });
      decodeAudioData = async () => ({});
    }
    vi.stubGlobal("window", { AudioContext: FakeContext });
    vi.stubGlobal("fetch", async (url: string) => (wanted.push(decodeURIComponent(url)), new Response("x", { status: up(url) ? 200 : 502 })));
    vi.stubGlobal("SpeechSynthesisUtterance", class { onend?: () => void; lang = ""; constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { getVoices: () => voices, cancel() {}, speak: (u: { text: string; lang: string; onend?: () => void }) => (said.push({ text: u.text, lang: u.lang }), setTimeout(() => u.onend?.())) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("plays the ready-made clip and never asks for a live voice, even if the clip can't be loaded", async () => {
    const { speak, prefetch } = await import("./client");
    const l = LINES.find((x) => x.lang === "kn")!;
    prefetch(l.text, "kn");
    await speak(l.text, "kn", "english");
    expect(wanted).toEqual([clipUrl(l.text, "kn")]);
    expect(said).toEqual([]);
    up = () => false;
    const other = LINES.findLast((x) => x.lang === "hi")!;
    await speak(other.text, "hi", "english");
    expect(wanted.some((u) => u.includes("/api/tts"))).toBe(false);
    expect(said).toEqual([{ text: other.text, lang: "hi_IN" }]);
  });
  it("asks for any other line live, once", async () => {
    const { speak, prefetch } = await import("./client");
    prefetch("Something new", "en");
    await speak("Something new", "en", "Something new");
    await speak("Something new", "en", "Something new");
    expect(wanted).toEqual(["/api/tts?lang=en&text=Something new"]);
  });
  it("uses the device's voice when the live one fails: chosen language, else the English line", async () => {
    up = () => false;
    const { speak } = await import("./client");
    await speak("नमस्ते", "hi", "Hello");
    await speak("ನಮಸ್ಕಾರ", "kn", "Hello");
    expect(said).toEqual([{ text: "नमस्ते", lang: "hi_IN" }, { text: "Hello", lang: "en-IN" }]);
    vi.stubGlobal("speechSynthesis", undefined);
    await expect(speak("ಮತ್ತೆ", "kn", "Again")).resolves.toBeUndefined(); // no voice at all: silent, no error
  });
  it("stopping drops the lines still waiting", async () => {
    up = () => false;
    const { speak, stopSpeaking } = await import("./client");
    const [a, b] = [speak("one", "en", "one"), speak("two", "en", "two")];
    stopSpeaking();
    await Promise.all([a, b]);
    expect(said).toEqual([]);
  });
  it("finds a voice by language", () => {
    expect(pickVoice([{ lang: "en-US" }, { lang: "en-IN" }], "en")!.lang).toBe("en-IN");
    expect(pickVoice([{ lang: "kn_IN" }], "kn")).toBeDefined();
    expect(pickVoice([{ lang: "en-US" }], "kn")).toBeUndefined();
  });
});

describe("listening", () => {
  const calls: { host: string; model: unknown; language: unknown; key: string | null }[] = [];
  let sarvam = 200;
  let groq: (key: string) => number = () => 200;
  beforeEach(() => {
    vi.resetModules();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    calls.length = 0;
    sarvam = 200;
    groq = () => 200;
    for (const [k, v] of [["SARVAM_API_KEY", "s"], ["GROQ_API_KEY", "g1"], ["GROQ_API_KEY_2", "g2"]]) vi.stubEnv(k, v);
    vi.stubGlobal("fetch", async (url: string, init: { body: FormData; headers: Record<string, string> }) => {
      const host = new URL(url).hostname;
      const key = (init.headers.Authorization ?? "").replace("Bearer ", "") || null;
      calls.push({ host, model: init.body.get("model"), language: init.body.get("language"), key });
      if (host.includes("sarvam")) return Response.json({ transcript: "from sarvam", language_code: "hi-IN" }, { status: sarvam });
      return Response.json({ text: "from whisper" }, { status: groq(key!) });
    });
  });
  afterEach(() => (vi.unstubAllGlobals(), vi.unstubAllEnvs(), vi.restoreAllMocks()));
  const hear = async (lang: "en" | "kn" | "hi") => (await import("../server/speech")).transcribe(Buffer.from("x"), "audio/wav", lang);

  it("tells the AI label which model heard it, and nothing when neither could", async () => {
    const { transcribe } = await import("../server/speech");
    const by: string[] = [];
    const hearBy = () => transcribe(Buffer.from("x"), "audio/wav", "kn", (m) => by.push(m));
    await hearBy();
    sarvam = 402;
    await hearBy();
    groq = () => 429;
    await hearBy().catch(() => {});
    expect(by).toEqual(["sarvam", "whisper"]);
  });

  it("Sarvam first", async () => {
    expect(await hear("kn")).toEqual({ transcript: "from sarvam", lang: "hi" });
    expect(calls.map((c) => c.host)).toEqual(["api.sarvam.ai"]);
  });
  it("Whisper when Sarvam fails, in the language from Settings, with the backup key if needed", async () => {
    sarvam = 402;
    groq = (k) => (k === "g1" ? 429 : 200);
    expect(await hear("kn")).toEqual({ transcript: "from whisper", lang: "kn" });
    expect(calls.slice(1)).toEqual(["g1", "g2"].map((key) => ({ host: "api.groq.com", model: "whisper-large-v3", language: "kn", key })));
  });
  it("if nothing can listen, it asks the user to type, without technical details", async () => {
    sarvam = 402;
    groq = () => 500;
    await expect(hear("en")).rejects.toThrow("I couldn't listen just now. Please type it instead.");
  });
});

it("automated tests cannot reach Sarvam", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  expect((await fetch("https://api.sarvam.ai/text-to-speech", { method: "POST" })).status).toBe(402);
  expect(log).toHaveBeenCalled();
  log.mockRestore();
  expect(readFileSync("vitest.config.mts", "utf8")).toContain("block-sarvam");
});
