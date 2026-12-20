import { describe, expect, it } from "vitest";
import { metrics } from "../engine";
import { addMonths, currentMonthIST, dateIn } from "./dates";
import { DEFAULT_SCENARIO, parseScenarioRef, runScenario, runScenarioOn, scenarioRef, SCENARIOS, simulate, type DecisionValue, type OnRun, type WorldRun } from "./index";
import { LANGS, voiceLinesFor } from "../voice/templates";
import { nextStoryDate, storyMoments, storyOutcome } from "./story";

// the live month and the next two must work on stage; 24 more months show it is not a lucky seed
const NOW = currentMonthIST();
const MONTHS = [...new Set([NOW, addMonths(NOW, 1), addMonths(NOW, 2), ...Array.from({ length: 24 }, (_, i) => addMonths("2026-01", i))])];
const ID = "hero_demo";
const LANDLORD = "Lakshmamma K";
const AI = { forecaster: "ai", decisionMode: "auto" } as const;

const first = (run: WorldRun, type: string, date: string) => run.executions.find((e) => e.type === type && e.dueDate === date && e.attempt === 1);
const rent = (run: WorldRun, ym: string) => run.transactions.filter((t) => t.counterparty === LANDLORD && t.date.startsWith(ym));
const daysOf = (run: OnRun, type: string) => run.sdEvents.filter((e) => e.type === type).map((e) => e.date);
const inMonth = (run: WorldRun, ym: string) => {
  const { horizon } = runScenario(ID, ym);
  return metrics(run, horizon.start, horizon.end);
};

describe("hero_demo: SafeDebit ON, AI, offers accepted", () => {
  it.each(MONTHS)("%s: each moment happens on its day", (ym) => {
    const on = runScenarioOn(ID, ym, AI);
    const d = (n: number) => dateIn(ym, n);

    // 1. rent found and asked about on day 1
    const found = on.offers.find((o) => o.kind === "confirm_commitment")!;
    expect(found).toMatchObject({ date: d(1), payee: LANDLORD, amount: 12000 });
    expect(found.commitment!.kind).toBe("rent");
    expect(found.message).toMatch(/We found a regular payment.*Is this your rent\?/);
    // 2. no salary on the 1st; bridge with a Key Fact Statement on day 2
    expect(on.transactions.filter((t) => t.category === "salary" && t.date.startsWith(ym)).map((t) => t.date)).toEqual([d(7)]);
    const bridge = on.offers.find((o) => o.kind === "bridge")!;
    expect(bridge.date).toBe(d(2));
    expect(bridge.kfs).toMatchObject({ fee: 49, amount: bridge.amount });
    // 3. EMI paid by reserve + bridge
    const emi = first(on, "EMI", d(5))!;
    expect(emi.status).toBe("success");
    expect(emi.funding!.reserve).toBeGreaterThan(0);
    expect(emi.funding!.bridge).toBeGreaterThan(0);
    // 4. rent goes through
    expect(rent(on, ym).map((t) => [t.date, t.status])).toEqual([[d(6), "success"]]);
    // 5. salary: bridge repaid, reserve refilled to its target
    expect(daysOf(on, "bridge_repaid")).toEqual([d(7)]);
    const day7 = on.daily[d(7)];
    expect(day7.reserve).toBeGreaterThanOrEqual(3000 + 2400 + 8500); // SIP, insurance and the next EMI
    expect(day7.reserve).toBeGreaterThanOrEqual(day7.target);
    // 6. phone EMI is not safe
    const check = on.offers.find((o) => o.kind === "autopay")!;
    expect(check.date).toBe(d(9));
    expect(check.affordability!.verdict).toBe("unsafe");
    expect(check.affordability!.safeEmi).toBeGreaterThan(0);
    // 7. one heads-up, counted from the late salary day, with money still left to act on
    const pace = on.paceEvents!.filter((e) => e.date.startsWith(ym));
    expect(pace.map((e) => e.date)).toEqual([d(14)]);
    expect(pace[0].payload!.pace).toMatchObject({ cycleStart: d(7), day: 8 });
    expect((pace[0].payload!.pace as { available: number }).available).toBeGreaterThan(0);
    // 8. SIP and insurance from the reserve alone
    for (const [type, n] of [["SIP", 15], ["insurance", 20]] as const) expect(first(on, type, d(n))).toMatchObject({ status: "success", funding: { bridge: 0 } });
    // end of month: nothing failed, nothing owed
    expect(inMonth(on, ym)).toMatchObject({ failedDebits: 0, handPaidFailed: 0, bounceCharges: 0, bridgesUsed: 1, bridgesRepaidOnTime: 1 });
    expect(on.bridges.every((b) => b.outstanding === 0)).toBe(true);
  });

  it("works the same with the taps used on stage, and waits for the phone only on days 1, 2 and 9", () => {
    for (const ym of MONTHS) {
      const decisions: Record<string, DecisionValue> = {};
      const halts: string[] = [];
      for (let i = 0; i < 10; i++) {
        const run = runScenarioOn(ID, ym, { forecaster: "ai", decisionMode: "ask", decisions: { ...decisions } });
        if (!run.haltedAt) break;
        expect(run.waitingFor, ym).toHaveLength(1);
        halts.push(run.haltedAt);
        decisions[run.waitingFor[0].key] = run.waitingFor[0].kind === "autopay" ? "decline" : "accept";
      }
      expect(halts, ym).toEqual([1, 2, 9].map((n) => dateIn(ym, n)));
      const run = runScenarioOn(ID, ym, { forecaster: "ai", decisionMode: "ask", decisions });
      expect(inMonth(run, ym), ym).toMatchObject({ failedDebits: 0, handPaidFailed: 0, bounceCharges: 0 });
      expect(storyMoments(ID, ym).every((m) => storyOutcome(m, run).ok), ym).toBe(true);
      // the Rules flip on stage reuses the same taps and must not stop to ask anything
      expect(runScenarioOn(ID, ym, { forecaster: "rules", decisionMode: "ask", decisions }).haltedAt, ym).toBeUndefined();
    }
  });
});

describe("hero_demo: the other worlds", () => {
  it("OFF: EMI bounces on the 5th, rent fails on the 6th, SIP and insurance bounce too", () => {
    for (const ym of MONTHS) {
      const { run } = runScenario(ID, ym);
      for (const [type, n] of [["EMI", 5], ["SIP", 15], ["insurance", 20]] as const) expect(first(run, type, dateIn(ym, n))!.status, `${ym} ${type}`).toBe("failed");
      expect(rent(run, ym).map((t) => [t.date, t.status]), ym).toEqual([[dateIn(ym, 6), "failed"]]);
      expect(inMonth(run, ym), ym).toMatchObject({ failedFirstAttempts: 3, failedEmiOrInsurance: 2, handPaidFailed: 1, bounceCharges: 2000 });
    }
  });

  it("history is a normal life: six months, nothing failed, rent paid by hand between the 3rd and 6th", () => {
    for (const ym of MONTHS) {
      const { run } = runScenario(ID, ym);
      const before = run.transactions.filter((t) => t.date < dateIn(ym, 1));
      expect(before.filter((t) => t.status === "failed"), ym).toEqual([]);
      const paid = before.filter((t) => t.counterparty === LANDLORD);
      expect(paid).toHaveLength(6);
      for (const t of paid) {
        expect(t).toMatchObject({ amount: 12000, channel: "upi_person" });
        expect(t.mandateId).toBeUndefined();
        expect(Number(t.date.slice(8))).toBeGreaterThanOrEqual(3);
        expect(Number(t.date.slice(8))).toBeLessThanOrEqual(6);
      }
    }
  });

  it("Rules: cannot see the rent, so it fails; AI protects it", () => {
    for (const ym of MONTHS) {
      const rules = runScenarioOn(ID, ym, { forecaster: "rules" });
      expect(rules.detectedCommitments).toEqual([]);
      expect(rent(rules, ym)[0].status, ym).toBe("failed");
      expect(rent(runScenarioOn(ID, ym, AI), ym)[0].status, ym).toBe("success");
      expect(first(rules, "EMI", dateIn(ym, 5))!.status, ym).toBe("success"); // the flip is about the rent only
    }
  });
});

describe("bugs the hero story uncovered (they also affected older scenarios)", () => {
  it("approving the phone EMI does not crash the following days, and it shows up as a due", () => {
    for (const id of [ID, "new_autopay_check"] as const)
      for (const n of [9, 10, 14, 31]) {
        const v = simulate(scenarioRef(id, "2026-12"), dateIn("2026-12", n), "on", AI);
        if (n > 9 && n < 31) expect(v.upcoming.some((u) => u.mandate.payee.startsWith("PhoneKart")), `${id} day ${n}`).toBe(true);
      }
  });

  it("a card never reaches the phone before its own day", () => {
    const decisions: Record<string, DecisionValue> = {};
    for (const [n, card] of [[1, "confirm_commitment"], [2, "bridge"], [5, null], [6, null], [7, null], [9, "autopay"]] as const) {
      const at = () => simulate(scenarioRef(ID, "2026-12"), dateIn("2026-12", n), "on", { forecaster: "ai", decisionMode: "ask", decisions: { ...decisions } }).safedebit!;
      expect(at().waitingFor.map((o) => o.kind), `day ${n}`).toEqual(card ? [card] : []);
      for (const o of at().waitingFor) decisions[o.key] = "accept";
      expect(at().waitingFor, `day ${n}, answered`).toEqual([]);
    }
  });

  it("every spoken line on every day is complete: no NaN, no undefined", () => {
    for (const s of SCENARIOS)
      for (let n = 1; n <= 31; n++) {
        const v = simulate(scenarioRef(s.id, "2026-12"), dateIn("2026-12", n), "on", AI);
        for (const lang of LANGS) for (const l of voiceLinesFor(v, lang)) expect(l.text, `${s.id} day ${n}`).not.toMatch(/NaN|undefined|\{\w+\}/);
      }
  });
});

describe("panel helpers", () => {
  it("badges 1-10 sit on the days the engine produced, and Next moment visits each, then month end", () => {
    for (const ym of MONTHS) {
      const moments = storyMoments(ID, ym);
      expect(moments.map((m) => [m.n, Number(m.date.slice(8))]), ym).toEqual([[1, 1], [2, 2], [3, 5], [4, 6], [5, 7], [6, 9], [7, 14], [8, 15], [8, 20], [9, 21], [10, 22]]);
      const visited: string[] = [];
      for (let d: string | null = dateIn(ym, 1); d; d = nextStoryDate(ID, ym, d)) visited.push(d);
      expect(visited, ym).toEqual([...moments.map((m) => m.date), runScenario(ID, ym).horizon.end]);
    }
    for (const s of SCENARIOS.filter((x) => !x.hero)) expect(storyMoments(s.id, "2026-12")).toEqual([]);
  });

  it("the caption tells the truth for the world being shown", () => {
    const m = storyMoments(ID, "2026-12");
    const texts = (run: WorldRun) => m.map((x) => storyOutcome(x, run));
    const off = texts(runScenario(ID, "2026-12").run);
    expect(off.map((o) => o.ok)).toEqual([false, false, false, false, true, false, false, false, false, true, true]);
    const rules = texts(runScenarioOn(ID, "2026-12", { forecaster: "rules" }));
    expect(rules.map((o) => o.ok)).toEqual([false, true, true, false, true, true, false, true, true, true, true]);
    expect(texts(runScenarioOn(ID, "2026-12", AI)).every((o) => o.ok)).toBe(true);
    const halted = runScenarioOn(ID, "2026-12", { forecaster: "ai", decisionMode: "ask" });
    expect(storyOutcome(m[1], halted).text).toBe("Waiting for the phone.");
  });

  it("is the last card, number 12, and the default scenario", () => {
    expect(SCENARIOS.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(new Set(SCENARIOS.map((s) => s.personaName)).size).toBe(12);
    expect(SCENARIOS[11]).toMatchObject({ id: ID, n: 12, hero: true });
    expect(DEFAULT_SCENARIO).toBe(ID);
    expect(parseScenarioRef("baseline").id).toBe(ID);
    expect(simulate(scenarioRef(ID, "2026-12"), "2026-12-05", "on", AI).safedebit!.eventsToday.some((e) => e.type === "mandate_paid_from_reserve")).toBe(true);
  });
});
