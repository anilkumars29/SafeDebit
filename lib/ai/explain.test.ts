// AI labels: they may only say "AI" when a model did the work, only show the model's own values,
// and never change an outcome.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AiActivity from "@/components/ai/AiActivity";
import { Chips, WhyBody } from "@/components/ai/chips";
import OfferCard from "@/components/phone/OfferCard";
import PaceCard from "@/components/phone/PaceCard";
import { fingerprint } from "../sim/fingerprint";
import { runScenario, runScenarioOn, SCENARIOS, simulate, type OnRun, type SdEvent } from "../sim";
import { SD_EVENT_TYPES } from "../engine/risk";
import { aiActivity, AI_EVENTS, detectorMark, eventMarks, offerMarks, requestMarks, riskMark, voiceMark, type AiMark, type Marks } from "./explain";
import { incomeProfile, forecastIncome } from "./forecastIncome";
import type { DetectedCommitment } from "./detectCommitments";
import type { PaceFacts } from "./spendingPace";
import { addDays } from "../sim/dates";

const YM = "2026-12";
const html = (marks: Marks, still = false) => renderToStaticMarkup(createElement(Chips, { marks, still }));
const hasAi = (h: string) => h.includes("ai-chip");
const hasRule = (h: string) => h.includes("rule-chip");
const runs = (forecaster: "ai" | "rules") => SCENARIOS.map((s) => runScenarioOn(s.id, YM, { forecaster }));
const eventsOf = (r: OnRun): SdEvent[] => [...r.sdEvents, ...(r.paceEvents ?? [])];
const numbers = (s: string) => (s.match(/\d[\d,]*(\.\d+)?/g) ?? []).map((x) => x.replace(/,/g, ""));

describe("AI chips", () => {
  it("every AI event type in every scenario shows the AI chip, on the phone and the panel", () => {
    const met = new Set<string>();
    for (const r of runs("ai"))
      for (const e of eventsOf(r).filter((x) => AI_EVENTS.includes(x.type))) {
        met.add(e.type);
        expect(hasAi(html(eventMarks(e, r))), e.message).toBe(true);
        expect(hasAi(html(eventMarks(e, r), true)), e.message).toBe(true);
      }
    expect([...met].sort()).toEqual([...AI_EVENTS].sort());
  });

  it("rule-only events never show it", () => {
    const ruleOnly = SD_EVENT_TYPES.filter((t) => !AI_EVENTS.includes(t));
    const r = runScenarioOn("hero_demo", YM, { forecaster: "ai" });
    for (const type of ruleOnly) expect(hasAi(html(eventMarks({ date: `${YM}-02`, type, message: "" }, r))), type).toBe(false);
    for (const run of runs("ai")) for (const e of eventsOf(run).filter((x) => ruleOnly.includes(x.type))) expect(hasAi(html(eventMarks(e, run))), e.message).toBe(false);
    for (const type of ["bridge_not_eligible", "autopay_check_result", "reserve_topped_up"] as const) expect(hasRule(html(eventMarks({ date: `${YM}-02`, type, message: "" }, r)))).toBe(true);
  });

  it("nothing is called AI with Forecaster: Rules or SafeDebit off", () => {
    for (const r of runs("rules")) {
      for (const e of eventsOf(r)) expect(eventMarks(e, r).ai, e.message).toEqual([]);
      for (const o of r.offers) expect(offerMarks(o, r).ai).toEqual([]);
      expect(aiActivity(r, "2027-12-31")).toEqual([]);
    }
    expect(aiActivity(runScenario("hero_demo", YM).run, "2027-12-31")).toEqual([]);
  });

  it("a bridge offer shows both: AI predicted, rules decided", () => {
    const r = runScenarioOn("hero_demo", YM, { forecaster: "ai" });
    const card = (kind: string) => renderToStaticMarkup(createElement(OfferCard, { offer: r.offers.find((o) => o.kind === kind)!, run: r, waiting: true, onDecide: async () => {} }));
    expect(card("bridge")).toMatch(/ai-glow[\s\S]*predicted the shortfall[\s\S]*Rule: (<!-- -->)?bridge eligibility/);
    expect(card("confirm_commitment")).toMatch(/ai-glow[\s\S]*detected rent/);
    expect(hasAi(card("autopay"))).toBe(false);
    expect(card("autopay")).toContain("safe EMI maths");
    expect(card("autopay")).not.toContain("ai-glow");
    const pace = renderToStaticMarkup(createElement(PaceCard, { event: r.paceEvents![0], onSeen: () => {}, onShowSpending: () => {} }));
    expect(pace).toMatch(/ai-glow[\s\S]*noticed faster spending/);
  });

  it("requests: speech and the language model are AI, known sentences are a rule", () => {
    const view = simulate(`hero_demo@${YM}`, `${YM}-21`, "on", { forecaster: "ai" });
    const labels = (m: Marks) => m.ai.map((a) => a.label);
    expect(labels(requestMarks({ heard: "sarvam", by: "code", phrased: false }, { intent: "goal" }, view))).toEqual(["heard your voice"]);
    expect(requestMarks({ heard: "whisper", by: "code", phrased: false }, { intent: "goal" }, view).ai[0].model).toContain("Whisper");
    expect(labels(requestMarks({ heard: null, by: "model", phrased: false }, { intent: "goal" }, view))).toEqual(["understood your request"]);
    const typed = requestMarks({ heard: null, by: "code", phrased: false }, { intent: "goal" }, view);
    expect(typed).toEqual({ ai: [], rules: ["known sentence", "savings maths"] });
    expect(labels(requestMarks({ heard: null, by: "code", phrased: false }, { tool: "spendByCategory" }, view))).toEqual([]);
    expect(labels(requestMarks({ heard: null, by: "code", phrased: false }, { tool: "willDuePass" }, view))).toEqual(["forecast"]);
    const rules = simulate(`hero_demo@${YM}`, `${YM}-21`, "on", { forecaster: "rules" });
    expect(labels(requestMarks({ heard: null, by: "code", phrased: false }, { tool: "willDuePass" }, rules))).toEqual([]);
    expect(voiceMark.model).toContain("Sarvam");
  });
});

describe("the Why? sheet", () => {
  const words = (m: AiMark) => [m.confidence ?? "", ...m.signals];

  it("shows the model, how sure it is and what it looked at", () => {
    const r = runScenarioOn("hero_demo", YM, { forecaster: "ai" });
    const mark = detectorMark(r.detectedCommitments[0]);
    const h = renderToStaticMarkup(createElement(WhyBody, { mark }));
    for (const s of [mark.model, mark.confidence!, ...mark.signals]) expect(h).toContain(s);
    expect(mark.signals[0]).toContain("Paid ₹12,000 to Lakshmamma K (lakshmamma.k@oksbi) between the 3rd and 6th for 6 months");
  });

  it("contains no number that isn't in the model's output", () => {
    let checked = 0;
    for (const r of runs("ai"))
      for (const e of eventsOf(r).filter((x) => AI_EVENTS.includes(x.type)))
        for (const mark of eventMarks(e, r).ai) {
          const ok = new Set<string>(["90", "99", "1", "1.6"]); // the model's window, the "over 99%" / "under 1%" caps, the pace threshold
          const put = (...xs: (number | undefined)[]) => xs.forEach((x) => x !== undefined && [x, Math.round(x), Math.round(x * 100), Number(x.toFixed(1))].forEach((y) => ok.add(String(y))));
          const p = (e.payload ?? {}) as { commitment?: DetectedCommitment; pace?: PaceFacts; shortfall?: number; risk?: number; dueKey?: string; handPaid?: string };
          const c = p.commitment ?? r.detectedCommitments.find((x) => x.counterparty === p.handPaid);
          if (c) {
            numbers(c.reason).forEach((n) => ok.add(n));
            put(c.confidence, ...c.features);
          }
          if (p.pace) put(p.pace.spent, p.pace.day, p.pace.median, p.pace.ratio, p.pace.cycles);
          const s = r.daily[e.date].statuses.find((x) => x.key === p.dueKey);
          put(p.shortfall, p.risk, s?.amount, s?.risk, s?.shortfall, s && Number(s.date.slice(8)));
          if (s) numbers(s.payee).forEach((n) => ok.add(n));
          const profile = incomeProfile(r.transactions.filter((t) => t.date <= e.date), e.date);
          for (const i of forecastIncome(profile, r.transactions, e.date, addDays(e.date, 45))) put(Number(i.date.slice(8)));
          if (profile.kind === "salary") put(profile.payDay);
          const fails = r.transactions.filter((t) => t.category === "mandate" && t.status === "failed" && t.date < e.date && t.date > addDays(e.date, -90)).length;
          put(fails);
          for (const n of words(mark).flatMap(numbers)) expect(ok.has(String(Number(n))), `${n} in "${words(mark).join(" | ")}"`).toBe(true);
          checked++;
        }
    expect(checked).toBeGreaterThan(30);
  });

  it("risk on a due is the engine's own score, and a paused due gets none", () => {
    for (const r of runs("ai"))
      for (const [date, day] of Object.entries(r.daily))
        for (const s of day.statuses) {
          const m = riskMark(r, date, s.key);
          if (s.status === "paused") expect(m).toBeNull();
          else if (s.risk! >= 0.01 && s.risk! <= 0.99) expect(m!.confidence).toContain(`${Math.round(s.risk! * 100)}%`);
        }
  });
});

describe("the activity strip", () => {
  const r = runScenarioOn("hero_demo", YM, { forecaster: "ai" });
  const strip = (today: string, off: string | null = null) => renderToStaticMarkup(createElement(AiActivity, { actions: aiActivity(r, today), today, start: `${YM}-01`, off }));

  it("lights up on the days the AI acts and counts what it did", () => {
    expect(strip(`${YM}-01`)).toMatch(/data-ai="lit"[\s\S]*AI rent detector · over 99% confident · found ₹12,000 rent to Lakshmamma K/);
    expect(strip(`${YM}-02`).replaceAll("<!-- -->", "")).toMatch(/Day 2 · AI risk model · \d+% chance the ₹8,500 EMI on 5 Dec fails/);
    expect(strip(`${YM}-06`)).toContain('data-ai="idle"');
    expect(strip(`${YM}-14`)).toMatch(/data-ai="lit"[\s\S]*AI spending pattern · 5.8 times/);
    expect(aiActivity(r, `${YM}-14`).length).toBeGreaterThan(aiActivity(r, `${YM}-01`).length);
  });

  it("goes grey when the AI is off", () => {
    const h = strip(`${YM}-02`, "AI off: rules only");
    expect(h).toContain('data-ai="off"');
    expect(h).toContain("AI off: rules only");
    expect(h).not.toContain("AI risk model");
  });
});

it("labelling a run changes nothing in it", () => {
  for (const s of SCENARIOS) {
    const r = runScenarioOn(s.id, YM, { forecaster: "ai" });
    const before = [JSON.stringify(r), fingerprint(r)];
    for (const e of eventsOf(r)) eventMarks(e, r);
    for (const o of r.offers) offerMarks(o, r);
    for (const [d, day] of Object.entries(r.daily)) for (const x of day.statuses) riskMark(r, d, x.key);
    aiActivity(r, "2027-12-31");
    expect([JSON.stringify(r), fingerprint(r)]).toEqual(before);
  }
});
