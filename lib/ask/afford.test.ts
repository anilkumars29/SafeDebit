// Moment 6 of the hero story: Priya asks "Can I buy this?" and the old day 9 result answers.
import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { requestMarks } from "../ai/explain";
import { amountIsSaid, toIntent, type AffordIntent } from "../pay/resolve";
import { runScenarioOn, SCENARIOS, simulate, type DecisionValue } from "../sim";
import { storyMoments, storyOutcome } from "../sim/story";
import { clipId, clipUrl } from "../voice/clips";
import { LANGS } from "../voice/templates";
import { affordCheck, affordText, askedPurchase, CHIP, howMuch, monthlyChip, scriptedQuestion } from "./afford";
import { parseAsk } from "./parse";
import { understand } from "./understand";

const REF = "hero_demo@2026-12";
const AI = { forecaster: "ai", decisionMode: "ask" } as const;
const taps: Record<string, DecisionValue> = Object.fromEntries(runScenarioOn("hero_demo", "2026-12").offers.filter((o) => o.kind !== "autopay").map((o) => [o.key, "accept"]));
const at = (day: number, phone?: DecisionValue) => simulate(REF, `2026-12-${String(day).padStart(2, "0")}`, "on", { ...AI, decisions: phone ? { ...taps, [KEY]: phone } : taps });
const KEY = runScenarioOn("hero_demo", "2026-12").offers.find((o) => o.kind === "autopay")!.key;
const day9 = at(9);
const offer = askedPurchase(day9)!;
const read = (text: string, prev: Parameters<typeof parseAsk>[2] = null) => {
  const c = parseAsk(text, day9, prev);
  return c && (toIntent(c.name, c.args) as AffordIntent | null);
};

// [sentence, amount, monthly, item]
const CASES: [string, number | undefined, boolean, string?][] = [
  ["Can I buy a new phone on EMI of ₹8,900 a month?", 8900, true],
  ["Can I buy a new phone on E.M.I. of 8900 rupees a month", 8900, true],
  ["Can I buy a phone on an EMI of Rs. 8,900 per month?", 8900, true, "phone"],
  ["Can I get a new phone for 8,900 a month?", 8900, true],
  ["Can I afford an EMI of ₹8,900 for a new phone?", 8900, true],
  ["Could I buy a new phone on ₹8,900/month EMI?", 8900, true],
  ["Should I buy an iPhone 15 for ₹60,000?", 60000, false, "iPhone 15"],
  ["Can I spend ₹20,000 on a new phone?", 20000, false],
  ["Can I buy a new phone for 20k?", 20000, false],
  ["Can I buy a ₹20,000 phone?", 20000, false, "phone"],
  ["Can I buy a new phone on EMI?", undefined, true],
  ["Can I buy a new phone?", undefined, false],
  ["क्या मैं ₹8,900 महीने की EMI पर नया फोन खरीद सकती हूँ?", 8900, true],
  ["क्या मैं हर महीने 8,900 रुपये की ईएमआई पर नया फ़ोन ले सकता हूं?", 8900, true],
  ["क्या मैं नया फोन 8900 रुपये महीने की EMI पर खरीद सकती हूँ", 8900, true],
  ["क्या मैं नए फोन पर 20,000 रुपये खर्च कर सकती हूँ?", 20000, false],
  ["क्या मैं 20 हज़ार रुपये का नया फोन खरीद सकती हूँ?", 20000, false],
  ["क्या मैं EMI पर नया फोन खरीद सकती हूँ?", undefined, true],
  ["ತಿಂಗಳಿಗೆ ₹8,900 EMI ನಲ್ಲಿ ಹೊಸ ಫೋನ್ ಖರೀದಿಸಬಹುದೇ?", 8900, true],
  ["ನಾನು ತಿಂಗಳಿಗೆ 8,900 ರೂಪಾಯಿ ಇಎಂಐನಲ್ಲಿ ಹೊಸ ಫೋನ್ ತೆಗೆದುಕೊಳ್ಳಬಹುದಾ?", 8900, true],
  ["ನಾನು ಹೊಸ ಫೋನ್ ತಿಂಗಳಿಗೆ 8900 ರೂಪಾಯಿ EMI ಮೇಲೆ ಖರೀದಿಸಬಹುದೇ", 8900, true],
  ["ನಾನು ಹೊಸ ಫೋನ್‌ಗೆ 20,000 ರೂಪಾಯಿ ಖರ್ಚು ಮಾಡಬಹುದೇ?", 20000, false],
  ["ನಾನು 20 ಸಾವಿರ ರೂಪಾಯಿಗೆ ಹೊಸ ಫೋನ್ ಖರೀದಿಸಬಹುದೇ?", 20000, false],
  ["EMI ನಲ್ಲಿ ಹೊಸ ಫೋನ್ ಖರೀದಿಸಬಹುದೇ?", undefined, true],
];

describe("understanding the question without a language model", () => {
  it.each(CASES)("%s", (text, amount, monthly, item = "new phone") => {
    expect(read(text)).toMatchObject({ kind: "affordability_check", item, amount });
    expect(!!read(text)!.monthly).toBe(monthly);
    if (amount) expect(amountIsSaid(amount, text)).toBe(true);
  });

  it("the sentences the app itself suggests are understood in every language", () => {
    for (const l of LANGS) {
      expect(read(scriptedQuestion(offer, l))).toMatchObject({ amount: 8900, monthly: true });
      expect(read(CHIP[l])).toMatchObject({ amount: undefined, monthly: true });
      expect(howMuch("new phone", l).length).toBeGreaterThan(10);
    }
  });

  it("no amount: the app asks, and the next sentence may be just the amount", () => {
    const emi = { tool: "affordability_check", args: { item: "new phone", emi: "yes" } };
    for (const t of [...LANGS.map((l) => monthlyChip(8900, l)), "8,900", "It's 8900 rupees a month", "the EMI is ₹8,900", "EMI 8,900 रुपये है"]) expect(read(t, emi), t).toMatchObject({ item: "new phone", amount: 8900, monthly: true });
    for (const t of ["the phone is 20,000", "फोन 20,000 रुपये का है"]) expect(read(t, emi)!, t).toEqual({ kind: "affordability_check", item: "new phone", amount: 20000 });
    expect(read("8,900 a month")).toBeNull(); // means nothing on its own
  });

  it("leaves the other questions alone", () => {
    expect(parseAsk("Can I spend ₹3,000 on shopping this weekend?", day9)!.name).toBe("canISpend");
    expect(parseAsk("Can I afford ₹3,000?", day9)!.name).toBe("canISpend");
    for (const t of ["Can I buy a phone and a laptop for ₹50,000?", "Can I buy my brother's gift tomorrow?", "Can I get a refund from Myntra?"]) expect(parseAsk(t, day9), t).toBeNull();
  });

  it("asks the language model only when the patterns don't match", async () => {
    const model = vi.fn(async () => ({ name: "affordability_check", args: { item: "phone", amount: 8900, monthly: true } }));
    expect(await understand("Can I buy a new phone on EMI of ₹8,900 a month?", day9, null, model)).toMatchObject({ by: "code" });
    expect(model).not.toHaveBeenCalled();
    expect(await understand("thinking of a phone, they want 8,900 every month, is that ok for me", day9, null, model)).toMatchObject({ by: "model", call: { name: "affordability_check" } });
  });
});

describe("the answer", () => {
  it("EMI: exactly the old day 9 result", () => {
    const r = affordCheck(day9, { item: "new phone", amount: 8900, monthly: true });
    expect(r.emi).toEqual(offer.affordability);
    expect(r).toMatchObject({ verdict: "unsafe", limit: 2300, reasons: offer.affordability!.reasons });
    expect(affordText(day9, r, "en", false)).toBe("This is not safe. An EMI of ₹8,900 a month would take 20% of your income. A safe EMI for you is up to ₹2,300 a month.");
  });

  it("one-time: says whether kept money is touched, and the most that is safe now", () => {
    const big = affordCheck(day9, { item: "new phone", amount: 30000 });
    expect(big.verdict).toBe("unsafe");
    expect(affordText(day9, big, "en", false)).toMatch(new RegExp(`This would use .*₹${big.limit.toLocaleString("en-IN")}`));
    const small = affordCheck(day9, { item: "case", amount: 500 });
    expect(small.verdict).toBe("safe");
    expect(affordText(day9, small, "en", false)).toContain(`The most you can safely spend now is ₹${small.limit.toLocaleString("en-IN")}`);
    expect(affordCheck(day9, { amount: big.limit }).verdict).toBe("safe");
    expect(affordCheck(day9, { amount: big.limit + 1 }).verdict).toBe("unsafe");
  });

  it("every language says the same numbers, with nothing left out", () => {
    for (const s of SCENARIOS)
      for (const day of ["05", "09", "20"]) {
        const v = simulate(`${s.id}@2026-12`, `2026-12-${day}`, "on", { decisionMode: "auto" });
        for (const ask of [{ amount: 8900, monthly: true }, { amount: 500 }, { amount: 900000 }]) {
          const r = affordCheck(v, ask);
          const found = LANGS.map((l) => affordText(v, r, l, true).match(/\d[\d,]*/g)!.sort().join());
          expect(new Set(found).size, `${s.id} ${day} ${found}`).toBe(1);
          for (const l of LANGS) expect(affordText(v, r, l, true)).not.toMatch(/NaN|undefined|\{/);
        }
      }
  });

  it("labels: a spoken question is AI, a tapped one is a rule", () => {
    const what = { intent: "affordability_check" };
    expect(requestMarks({ heard: "sarvam", by: "code", phrased: false }, what, day9)).toMatchObject({ ai: [{ label: "understood your question" }], rules: [] });
    expect(requestMarks({ heard: "whisper", by: "model", phrased: false }, what, day9).ai).toHaveLength(1);
    expect(requestMarks({ heard: null, by: "code", phrased: false }, what, day9)).toEqual({ ai: [], rules: ["known sentence"] });
  });
});

describe("the story around it", () => {
  it("only the hero story asks first, only on day 9; other scenarios keep their card", () => {
    for (let d = 1; d <= 9; d++) expect(!!askedPurchase(at(d)), `day ${d}`).toBe(d === 9);
    expect(askedPurchase(at(10, "decline"))).toBeUndefined();
    expect(askedPurchase(simulate("new_autopay_check@2026-12", "2026-12-09", "on", AI))).toBeUndefined();
    expect(askedPurchase(simulate(REF, "2026-12-09", "on", { decisionMode: "auto" }))).toBeUndefined(); // Auto-accept answers by itself
  });

  it("Cancel changes no balance; Go ahead anyway approves the same EMI as the old card", () => {
    const after = at(9, "decline");
    expect([after.balance, after.safedebit!.reserve]).toEqual([day9.balance, day9.safedebit!.reserve]);
    expect(after.transactions).toEqual(day9.transactions);
    expect(after.safedebit!.waitingFor).toEqual([]);
    expect(at(10, "decline").upcoming.some((u) => u.mandate.payee.startsWith("PhoneKart"))).toBe(false);
    expect(at(10, "accept").upcoming.find((u) => u.mandate.payee.startsWith("PhoneKart"))).toMatchObject({ amount: 8900 });
  });

  it("every moment keeps its day and outcome", () => {
    const end = at(31, "decline").run;
    expect(storyMoments("hero_demo", "2026-12").map((m) => [m.n, Number(m.date.slice(8)), storyOutcome(m, end).ok])).toEqual([[1, 1], [2, 2], [3, 5], [4, 6], [5, 7], [6, 9], [7, 14], [8, 15], [8, 20], [9, 21], [10, 22]].map(([n, d]) => [n, d, true]));
  });
});

it("ready-made English audio: what is listed exists, and it is only for the scripted question", () => {
  const r = affordCheck(day9, { item: "new phone", amount: 8900, monthly: true });
  const lines = [affordText(day9, r, "en", true), howMuch("new phone", "en")];
  const files = readdirSync("public/voice-ask");
  for (const t of lines) expect(existsSync(`public${clipUrl(t, "en")}`), t).toBe(true);
  expect(files.sort()).toEqual(lines.map((t) => `${clipId(t, "en")}.mp3`).sort());
  for (const l of ["kn", "hi"] as const) expect(clipUrl(affordText(day9, r, l, true), l)).toBeNull();
});
