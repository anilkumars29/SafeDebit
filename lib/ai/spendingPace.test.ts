import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runOn } from "../engine";
import { safeToSpend } from "../ask/tools";
import { runScenario, runScenarioOn, scenarioRef, SCENARIOS, simulate } from "../sim";
import { addDays, addMonths, monthOf } from "../sim/dates";
import { buildTimeline } from "../sim/timeline";
import { LANGS, num, paceText, voiceLinesFor } from "../voice/templates";
import { AIForecaster } from "./AIForecaster";
import { detectPace, isDiscretionary, PACE, readPace, type PaceFacts } from "./spendingPace";

const DEMO = "2026-12";
const AI = { forecaster: "ai" as const };
const events = (id: (typeof SCENARIOS)[number]["id"], ym = DEMO) => runScenarioOn(id, ym, AI).paceEvents!.filter((e) => monthOf(e.date) === ym);
const ravi = () => {
  const e = events("runs_out_early")[0];
  return { e, f: e.payload!.pace as PaceFacts, run: runScenarioOn("runs_out_early", DEMO, AI) };
};
const months = Array.from({ length: 24 }, (_, i) => addMonths("2026-01", i));

describe("when the spending heads-up fires", () => {
  it("fires for Ravi around day 8 to 12, in every demo month", () => {
    for (const ym of months) {
      const days = events("runs_out_early", ym).map((e) => Number(e.date.slice(8)));
      expect(days[0], ym).toBeGreaterThanOrEqual(8);
      expect(days[0], ym).toBeLessThanOrEqual(12);
    }
  });

  it("never fires for Priya's normal month", () => {
    for (const ym of months) expect(events("normal_month", ym), ym).toEqual([]);
  });

  it("needs more than P75, 1.6x the median and enough money to matter; repeats only 30% further on", () => {
    for (const s of SCENARIOS) {
      const { run } = { run: runScenarioOn(s.id, DEMO, AI) };
      const hits = detectPace(run.transactions, run.optInDate, run.days.at(-1)!.date);
      hits.forEach((h, i) => {
        expect(h.spent).toBeGreaterThan(h.p75);
        expect(h.ratio).toBeGreaterThanOrEqual(PACE.minRatio);
        expect(h.day).toBeGreaterThanOrEqual(PACE.minDay);
        const prev = hits[i - 1];
        if (prev?.cycleStart === h.cycleStart) expect(h.ratio).toBeGreaterThanOrEqual(prev.ratio * PACE.repeatGrowth);
      });
    }
  });

  it("uses only what was known that day, and stays quiet with too little history", () => {
    const { f, run } = ravi();
    const known = run.transactions.filter((t) => t.date <= f.date);
    expect(readPace(known, f.date)).toEqual(readPace(run.transactions, f.date));
    expect(readPace(run.transactions, addDays(run.spec.start, 60))).toBeNull();
  });

  it("counts shopping, food and travel, not commitments or essentials", () => {
    const { run } = ravi();
    const counted = run.transactions.filter(isDiscretionary);
    expect(new Set(counted.map((t) => t.category))).toEqual(new Set(["shopping", "food", "travel"]));
    expect(counted.some((t) => /Pharmacy|Recharge/.test(t.counterparty) || t.mandateId)).toBe(false);
  });

  it("is off when SafeDebit is off or the rule forecaster is used", () => {
    const { e } = ravi();
    expect(simulate(scenarioRef("runs_out_early", DEMO), e.date, "off").safedebit).toBeUndefined();
    expect(runScenarioOn("runs_out_early", DEMO, { forecaster: "rules" }).paceEvents).toBeUndefined();
  });
});

describe("the heads-up only informs", () => {
  it("leaves every transaction, balance, reserve, event and offer exactly as the engine made them", () => {
    for (const s of SCENARIOS) {
      const { run } = runScenario(s.id, DEMO);
      const shown = runScenarioOn(s.id, DEMO, AI);
      const engineOnly = runOn(run.spec, run, { optInDate: shown.optInDate, forecaster: new AIForecaster(), decisions: {}, decisionMode: "auto" });
      const { paceEvents, ...rest } = shown;
      expect(paceEvents, s.id).toBeDefined();
      expect(rest, s.id).toEqual(engineOnly);
    }
  });

  it("asks for no decision, so it can never pause the demo", () => {
    for (const s of SCENARIOS) for (const e of events(s.id)) expect(e.decisionKey).toBeUndefined();
    const v = simulate(scenarioRef("runs_out_early", DEMO), ravi().e.date, "on", { ...AI, decisionMode: "ask" });
    expect(v.safedebit!.waitingFor).toEqual([]);
    expect(v.safedebit!.paceAlert).toBeDefined();
  });
});

describe("every number comes from the engine", () => {
  it("recomputes from the transactions and agrees with Ask SafeDebit", () => {
    for (const s of SCENARIOS)
      for (const e of events(s.id)) {
        const f = e.payload!.pace as PaceFacts;
        const v = simulate(scenarioRef(s.id, DEMO), e.date, "on", AI);
        expect(f.spent).toBe(v.transactions.filter((t) => isDiscretionary(t) && t.date >= f.cycleStart).reduce((a, t) => a + t.amount, 0));
        expect(f.available, s.id).toBe(safeToSpend(v).safe);
        if (f.safeTypes.length) {
          const due = v.upcoming.filter((u) => u.date < f.nextIncome && u.status !== "paused").reduce((a, u) => a + u.amount, 0);
          expect(due).toBeLessThanOrEqual(v.safedebit!.reserve);
        }
      }
  });

  it("shows no number that the engine did not compute, in any language", () => {
    for (const s of SCENARIOS)
      for (const e of events(s.id)) {
        const f = e.payload!.pace as PaceFacts;
        const dates = [f.nextIncome, f.runsOutOn].filter(Boolean).map((d) => String(Number(d!.slice(8))));
        for (const lang of LANGS) {
          const { text, numbers } = paceText(f, lang, true);
          expect(text).not.toMatch(/\{\w+\}/);
          const allowed = new Set([...numbers, ...dates]);
          for (const n of text.match(/\d[\d,.]*\d|\d/g) ?? []) expect(allowed.has(n), `${s.id} ${lang}: ${n}`).toBe(true);
          const spoken = voiceLinesFor(simulate(scenarioRef(s.id, DEMO), e.date, "on", AI), lang).find((l) => l.event === "spending_pace")!;
          expect(spoken.text).toBe(text);
        }
      }
  });

  it("has no path to a language model", () => {
    for (const file of ["lib/ai/spendingPace.ts", "lib/voice/templates.ts", "lib/sim/index.ts", "components/phone/PaceCard.tsx"]) expect(readFileSync(file, "utf8"), file).not.toMatch(/groq|fetch\(|api\/ask/i);
  });

  it("says what Ravi needs to hear, kindly", () => {
    const { e, f } = ravi();
    expect(e.message).toContain(`₹${num(f.spent)}`);
    expect(e.message).toContain("Your EMI, SIP and insurance premium money is already kept safe.");
    expect(e.message).toMatch(/Totally your call\.$/);
    expect(e.message).not.toMatch(/should|must|stop|too much/i);
  });
});

it("the panel timeline gets one marker on the alert day", () => {
  const { e, run } = ravi();
  const days = buildTimeline(runScenario("runs_out_early", DEMO), run).filter((d) => d.markers.some((m) => m.kind === "pace"));
  expect(days.map((d) => d.date)).toEqual([e.date]);
});
