import { describe, expect, it } from "vitest";
import { addMonths, dateIn } from "../sim/dates";
import { runScenario, runScenarioOn, scenarioRef, simulate, SCENARIOS, type ScenarioId } from "../sim";
import { metrics } from "../engine";
import { AIForecaster, detectCommitments, forecastDueAmount, incomeProfile, MODEL, riskScore } from "./index";

const MONTHS = Array.from({ length: 24 }, (_, i) => addMonths("2026-01", i));
const DEMO = "2026-12";
const AI = { forecaster: "ai" as const };

describe("Phase 4: scenarios handled by foresight with the AI forecaster", () => {
  it("6 hand_paid_rent: the detector finds the rent, the reserve plan keeps it aside, rent and EMI both go through", () => {
    for (const ym of MONTHS) {
      const on = runScenarioOn("hand_paid_rent", ym, AI);
      const rent = on.detectedCommitments.find((c) => c.counterparty === "Venkatesh Rao");
      expect(rent, ym).toBeDefined();
      expect(rent!.kind).toBe("rent");
      expect(rent!.typicalAmount).toBe(15000);
      expect(rent!.confidence).toBeGreaterThanOrEqual(MODEL.detector.autoInclude);
      expect(rent!.reason).toMatch(/Paid ₹15,000 to Venkatesh Rao .* between the \d+(st|nd|rd|th) and \d+(st|nd|rd|th) for \d months/);
      // asked on the phone, and kept aside in the bank from day 1 (rent falls before the next income)
      expect(on.offers.some((o) => o.kind === "confirm_commitment" && o.payee === "Venkatesh Rao")).toBe(true);
      const day1 = on.daily[dateIn(ym, 1)];
      expect(day1.earmarked, ym).toBeGreaterThanOrEqual(15000);
      expect(day1.commitments.map((c) => c.counterparty)).toContain("Venkatesh Rao");
      // outcomes
      const rentTx = on.transactions.find((t) => t.counterparty === "Venkatesh Rao" && t.date.startsWith(ym));
      expect(rentTx?.status, ym).toBe("success");
      expect(on.executions.find((e) => e.mandateId === "suresh-emi" && e.dueDate === dateIn(ym, 8) && e.attempt === 1)?.status, ym).toBe("success");
    }
  });

  it("6: the rule forecaster cannot see the rent (nothing detected, nothing kept aside)", () => {
    const on = runScenarioOn("hand_paid_rent", DEMO, { forecaster: "rules" });
    expect(on.detectedCommitments).toEqual([]);
    expect(on.daily["2026-12-01"].earmarked).toBe(0);
  });

  it("8 irregular_income: rent detected and paid every month (moved past the payout when needed); EMI protected in at least 22 of 24 months", () => {
    let moved = 0;
    let emiOk = 0;
    for (const ym of MONTHS) {
      const on = runScenarioOn("irregular_income", ym, AI);
      expect(on.detectedCommitments.find((c) => c.counterparty === "Shabana Begum")?.kind, ym).toBe("rent");
      const rent = on.transactions.filter((t) => t.counterparty === "Shabana Begum" && t.date.startsWith(ym));
      expect(rent.some((t) => t.status === "success"), ym).toBe(true);
      if (on.executions.find((e) => e.mandateId === "imran-emi" && e.dueDate === dateIn(ym, 15) && e.attempt === 1)?.status === "success") emiOk++;
      if (on.offers.some((o) => o.kind === "date_move" && o.payee === "Shabana Begum")) moved++;
    }
    expect(moved).toBeGreaterThan(0);
    // in the other months his money can't cover both rent and EMI and no bridge is allowed (recent failed debits)
    expect(emiOk).toBeGreaterThanOrEqual(22);
    // Dec 2026: OFF and rules both fail the rent; AI foresees it on the 2nd and moves it to the payout day
    const rules = runScenarioOn("irregular_income", DEMO, { forecaster: "rules" });
    expect(rules.transactions.find((t) => t.counterparty === "Shabana Begum" && t.date.startsWith(DEMO))?.status).toBe("failed");
    const ai = runScenarioOn("irregular_income", DEMO, AI);
    const offer = ai.offers.find((o) => o.kind === "date_move" && o.payee === "Shabana Begum")!;
    expect(offer.date).toBe("2026-12-02");
    expect(offer.newDate).toBe("2026-12-07");
    expect(ai.transactions.find((t) => t.counterparty === "Shabana Begum" && t.date.startsWith(DEMO))).toMatchObject({ status: "success", date: "2026-12-07" });
    expect(ai.executions.find((e) => e.mandateId === "imran-emi" && e.dueDate === "2026-12-15" && e.attempt === 1)?.status).toBe("success");
  });

  it("protected scenarios still have no failed EMI or insurance with AI (every demo month)", () => {
    const ids: ScenarioId[] = ["normal_month", "runs_out_early", "salary_late", "dues_cluster", "big_bill", "refund_pending", "bridge_repaid", "hand_paid_rent"];
    for (const id of ids)
      for (const ym of MONTHS) {
        const { horizon } = runScenario(id, ym);
        const on = runScenarioOn(id, ym, AI);
        expect(metrics(on, horizon.start, horizon.end).failedEmiOrInsurance, `${id}@${ym}`).toBe(0);
      }
  });

  it("AI never causes a failure that the world without SafeDebit didn't have (all scenarios, every month)", () => {
    for (const s of SCENARIOS)
      for (const ym of MONTHS) {
        const off = runScenario(s.id, ym).run;
        const on = runScenarioOn(s.id, ym, AI);
        const offFailed = new Set(off.executions.filter((e) => e.attempt === 1 && e.status === "failed").map((e) => `${e.mandateId}@${e.dueDate}`));
        const newOnes = on.executions.filter((e) => e.attempt === 1 && e.status === "failed" && e.date >= on.optInDate && !offFailed.has(`${e.mandateId}@${e.dueDate}`));
        expect(newOnes.map((e) => `${e.type}@${e.date}`), `${s.id}@${ym}`).toEqual([]);
      }
  });

  it("ask mode: the rent question waits for the phone; 'No' removes it from the plan", () => {
    const ask = runScenarioOn("hand_paid_rent", DEMO, { ...AI, decisionMode: "ask" });
    expect(ask.haltedAt).toBe("2026-12-01");
    const keys = ask.waitingFor.filter((o) => o.kind === "confirm_commitment").map((o) => o.key);
    expect(keys).toContain("confirm_commitment:venkatesh.rao@oksbi");
    const v = simulate(scenarioRef("hand_paid_rent", DEMO), "2026-12-01", "on", { ...AI, decisionMode: "ask" });
    expect(v.safedebit!.waitingFor.find((o) => o.payee === "Venkatesh Rao")!.message).toMatch(/Is this your rent\?/);

    const yes = Object.fromEntries(keys.map((k) => [k, "accept" as const]));
    expect(runScenarioOn("hand_paid_rent", DEMO, { ...AI, decisionMode: "ask", decisions: yes }).haltedAt).toBeUndefined();
    const no = Object.fromEntries(keys.map((k) => [k, "decline" as const]));
    const declined = runScenarioOn("hand_paid_rent", DEMO, { ...AI, decisionMode: "ask", decisions: no });
    expect(declined.daily["2026-12-01"].commitments).toEqual([]);
    expect(declined.daily["2026-12-01"].earmarked).toBe(0);
  });

  it("upcoming dues carry a risk level with its probability", () => {
    const v = simulate(scenarioRef("salary_late", DEMO), "2026-12-02", "on", AI);
    const emi = v.upcoming.find((u) => u.mandate.type === "EMI")!;
    expect(emi.risk).toBeGreaterThan(0);
    expect(["low", "medium", "high"]).toContain(emi.riskLevel);
  });
});

describe("Phase 4: AI parts (unit)", () => {
  it("detector: no false detections on scenario users and never double-counts a mandate", () => {
    for (const s of SCENARIOS) {
      const { run } = runScenario(s.id, DEMO);
      const found = detectCommitments(run.transactions, run.spec.mandates, "2026-12-01");
      const truth = new Set(run.spec.handPaid.map((h) => h.payee));
      for (const f of found) expect(truth.has(f.counterparty), `${s.id}: ${f.counterparty}`).toBe(true);
    }
    // a transfer to a payee that already has a mandate is never a "hand-paid commitment"
    const { run } = runScenario("hand_paid_rent", DEMO);
    const asMandate = [...run.spec.mandates, { ...run.spec.mandates[0], id: "x", payee: "Venkatesh Rao" }];
    expect(detectCommitments(run.transactions, asMandate, "2026-12-01").some((c) => c.counterparty === "Venkatesh Rao")).toBe(false);
  });

  it("due amounts: fixed stays fixed, bills get a P50-P90 range, yearly dues use the last payment", () => {
    const { run } = runScenario("big_bill", DEMO);
    const hist = run.transactions.filter((t) => t.date < "2026-12-01");
    const m = (id: string) => run.spec.mandates.find((x) => x.id === id)!;
    expect(forecastDueAmount(m("kavya-sip"), hist, DEMO)).toMatchObject({ p50: 4000, p90: 4000 });
    const power = forecastDueAmount(m("kavya-power"), hist, DEMO);
    expect(power.p90).toBeGreaterThan(power.p50);
    expect(forecastDueAmount(m("kavya-term"), hist, DEMO)).toMatchObject({ p50: 14500, basis: "last yearly payment" });
  });

  it("income: pay day for salaried users, P25 <= P50 for gig and shop income", () => {
    const sal = incomeProfile(runScenario("salary_late", DEMO).run.transactions.filter((t) => t.date < DEMO), "2026-11-30");
    expect(sal).toMatchObject({ kind: "salary", payDay: 1, amount: 42000 });
    const gig = incomeProfile(runScenario("irregular_income", DEMO).run.transactions.filter((t) => t.date < DEMO), "2026-11-30");
    expect(gig.kind).toBe("weekly");
    if (gig.kind === "weekly") expect(gig.p25).toBeLessThanOrEqual(gig.p50);
    const shop = incomeProfile(runScenario("bridge_not_allowed", DEMO).run.transactions.filter((t) => t.date < DEMO), "2026-11-30");
    expect(shop.kind).toBe("daily");
  });

  it("risk model: a projected gap scores higher than comfortable cover, at every horizon", () => {
    for (const h of [7, 3, 1]) {
      const short = riskScore([-1, 3, 1, 0.1, 0, 1, 0.2, 0.3], h);
      const fine = riskScore([3, 3, 1, 0.1, 0, 1, 0.2, 6], h);
      expect(short).toBeGreaterThan(fine);
      expect(short).toBeGreaterThanOrEqual(MODEL.risk.threshold);
    }
  });

  it("the shipped model is trained (not the placeholder) and the threshold is justified", () => {
    expect(MODEL.version).toBeGreaterThanOrEqual(1);
    expect(MODEL.trainedOn).toMatch(/train users, months 1-6/);
    expect(MODEL.risk.thresholdReason).toMatch(/F2/);
    expect(new AIForecaster().riskThreshold).toBe(MODEL.risk.threshold);
  });
});
