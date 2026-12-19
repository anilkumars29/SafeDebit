import { describe, expect, it } from "vitest";
import { addMonths, dateIn, diffDays } from "../sim/dates";
import { runScenario, runScenarioOn, simulate, scenarioRef, SCENARIOS, type ScenarioId } from "../sim";
import { checkAffordability, checkEligibility, keyFactStatement, metrics, repaidOnTime, RuleForecaster, BRIDGE, RESERVE, REGULATORY } from "./index";

/** Phase 3 specifies the rule forecaster; Phase 4 tests cover the AI one */
const RULES = { forecaster: "rules" as const };
const MONTHS = Array.from({ length: 24 }, (_, i) => addMonths("2026-01", i));
const DEMO = "2026-12";

function onMetrics(id: ScenarioId, ym: string) {
  const { horizon, run: off } = runScenario(id, ym);
  const on = runScenarioOn(id, ym, RULES);
  return { on, off, horizon, m: metrics(on, horizon.start, horizon.end), mOff: metrics(off, horizon.start, horizon.end) };
}

describe("ON world with RuleForecaster: expected scenario outcomes", () => {
  const protectedIds: ScenarioId[] = ["normal_month", "runs_out_early", "salary_late", "dues_cluster", "big_bill", "refund_pending", "bridge_repaid"];
  for (const id of protectedIds) {
    it(`${id}: no failed EMI or insurance in any demo month`, () => {
      for (const ym of MONTHS) {
        const { on, horizon } = onMetrics(id, ym);
        const bad = on.executions.filter((e) => e.date >= horizon.start && e.status === "failed" && (e.type === "EMI" || e.type === "insurance"));
        expect(bad, `${id}@${ym}`).toEqual([]);
      }
    });
  }

  it("3 salary_late and 10 bridge_repaid: a bridge pays the EMI and is repaid from the next income, on time", () => {
    for (const id of ["salary_late", "bridge_repaid"] as const) {
      for (const ym of MONTHS) {
        const { on } = onMetrics(id, ym);
        expect(on.bridges.length, `${id}@${ym}`).toBeGreaterThanOrEqual(1);
        for (const b of on.bridges) {
          expect(b.repaidOn, `${id}@${ym} repaid`).toBeDefined();
          expect(repaidOnTime(b)).toBe(true);
          const income = on.transactions.find((t) => t.date >= b.usedOn! && (t.category === "salary" || t.category === "payout"));
          expect(b.repaidOn).toBe(income!.date); // repaid from the very next income credit
          expect(b.amount).toBeLessThanOrEqual(BRIDGE.maxAmount);
        }
      }
    }
  });

  it("the bridge pays the biller directly and never credits the wallet or bank", () => {
    const { on } = onMetrics("salary_late", DEMO);
    expect(on.transactions.some((t) => t.direction === "credit" && (t.account === "postpaid" || /postpaid|bridge/i.test(t.counterparty)))).toBe(false);
    const postpaid = on.transactions.filter((t) => t.account === "postpaid");
    expect(postpaid.length).toBe(1);
    expect(postpaid[0].counterparty).toBe("Sahyog Finance: Personal Loan");
    const entry = on.ledger.find((l) => l.kind === "bridge_payment")!;
    expect(entry.from).toBe("Postpaid (lending partner)");
    const before = on.ledger[on.ledger.indexOf(entry) - 1];
    expect(entry.reserve).toBe(before.reserve); // wallet balances untouched by the bridge
    const bridge = on.bridges[0];
    expect(on.transactions.filter((t) => t.category === "bridge_repayment").reduce((s, t) => s + t.amount, 0)).toBe(bridge.amount + BRIDGE.flatFee);
  });

  it("9 new_autopay_check: verdict is unsafe or stretch with a safe EMI amount", () => {
    for (const ym of MONTHS) {
      const { on } = onMetrics("new_autopay_check", ym);
      const offer = on.offers.find((o) => o.kind === "autopay")!;
      expect(offer.date).toBe(dateIn(ym, 9));
      expect(["unsafe", "stretch"]).toContain(offer.affordability!.verdict);
      expect(offer.affordability!.safeEmi).toBeGreaterThan(0);
      expect(offer.affordability!.safeEmi).toBeLessThan(6800);
      expect(offer.affordability!.reasons.length).toBeGreaterThanOrEqual(2);
      expect(offer.affordability!.knownHandPaid.map((h) => h.payee)).toContain("Girish Kumar");
    }
  });

  it("11 bridge_not_allowed: bridge refused with a clear reason, least-damage fallback offered", () => {
    for (const ym of MONTHS) {
      const { on } = onMetrics("bridge_not_allowed", ym);
      const refusal = on.sdEvents.find((e) => e.type === "bridge_not_eligible");
      expect(refusal, ym).toBeDefined();
      expect(refusal!.message).toMatch(/failed debits in the last 60 days/);
      expect(on.bridges).toEqual([]);
      const fallback = on.sdEvents.some((e) => e.type === "date_move_suggested" || e.type === "sip_pause_suggested" || (e.type === "shortfall_predicted" && e.stage === "no_fix"));
      expect(fallback, ym).toBe(true);
    }
    // in the live demo month the date move is offered and the moved EMI clears
    const { on } = onMetrics("bridge_not_allowed", DEMO);
    const move = on.offers.find((o) => o.kind === "date_move")!;
    expect(move.dueDate).toBe("2026-12-18");
    expect(on.executions.find((e) => e.mandateId === "karthik-emi" && e.dueDate === "2026-12-18" && e.attempt === 1)?.status).toBe("success");
  });

  it("ON never makes things worse on bounce charges for the 11 scenarios (demo month)", () => {
    for (const s of SCENARIOS) {
      const { m, mOff } = onMetrics(s.id, DEMO);
      expect(m.bounceCharges, s.id).toBeLessThanOrEqual(mOff.bounceCharges);
    }
  });
});

describe("money engine invariants", () => {
  it("ON copies OFF exactly before opt-in and is deterministic", () => {
    for (const s of SCENARIOS) {
      const { run: off } = runScenario(s.id, DEMO);
      const on = runScenarioOn(s.id, DEMO, RULES);
      const before = (t: { date: string }) => t.date < on.optInDate;
      expect(on.transactions.filter(before)).toEqual(off.transactions.filter(before));
      expect(on.executions.filter(before)).toEqual(off.executions.filter(before));
      const again = runScenarioOn(s.id, DEMO, { ...RULES, decisions: { __bust_cache: "accept" } });
      expect(again.executions).toEqual(on.executions);
    }
  });

  it("bank stays consistent, never negative, and top-ups never breach the living floor", () => {
    for (const s of SCENARIOS) {
      const on = runScenarioOn(s.id, DEMO, RULES);
      let bank = on.days.find((d) => d.date === on.optInDate)!.open;
      for (const day of on.days.filter((d) => d.date >= on.optInDate)) {
        expect(day.open).toBe(bank);
        for (const t of on.transactions.filter((x) => x.date === day.date && x.status === "success" && (x.account ?? "bank") === "bank")) {
          bank += t.direction === "credit" ? t.amount : -t.amount;
          if (t.category === "wallet_topup") expect(bank, `${s.id} ${t.date}`).toBeGreaterThanOrEqual(RESERVE.livingFloor);
        }
        expect(day.close).toBe(bank);
        expect(bank).toBeGreaterThanOrEqual(0);
        expect((day.reserve ?? 0) + (day.spendable ?? 0)).toBeLessThanOrEqual(REGULATORY.walletBalanceCap);
      }
    }
  });

  it("one consent event when AutoPays move to the wallet", () => {
    const on = runScenarioOn("normal_month", DEMO, RULES);
    expect(on.ledger.filter((l) => l.kind === "consent")).toHaveLength(1);
    expect(on.sdEvents.filter((e) => e.type === "autopays_moved")).toHaveLength(1);
  });

  it("alerts fire 3 days and 1 day before, plus the pre-debit notice", () => {
    const { on } = onMetrics("salary_late", DEMO);
    const stages = on.sdEvents.filter((e) => e.type === "shortfall_predicted").map((e) => `${e.date.slice(8)}:${e.stage}`);
    expect(stages).toEqual(expect.arrayContaining(["02:T-3"]));
    // the bridge (accepted on the 2nd) closes the gap, so no T-1 alert is needed
    const divya = runScenarioOn("bridge_repaid", DEMO, RULES).sdEvents.filter((e) => e.type === "shortfall_predicted").map((e) => e.stage);
    expect(divya).toEqual(expect.arrayContaining(["T-1", "pre_debit_notice"]));
  });

  it("every SafeDebit event has a plain-English message", () => {
    for (const s of SCENARIOS) for (const e of runScenarioOn(s.id, DEMO, RULES).sdEvents) expect(e.message.length, `${s.id} ${e.type}`).toBeGreaterThan(10);
  });

  it("ask mode waits on the offer day until the phone answers, then continues", () => {
    const ask = runScenarioOn("salary_late", DEMO, { ...RULES, decisionMode: "ask" });
    expect(ask.haltedAt).toBe("2026-12-02");
    expect(ask.waitingFor.map((o) => o.kind)).toEqual(["bridge"]);
    const v = simulate(scenarioRef("salary_late", DEMO), "2026-12-20", "on", { ...RULES, decisionMode: "ask" });
    expect(v.simDate).toBe("2026-12-02"); // clamped to where the simulation waits
    expect(v.safedebit!.waitingFor[0].kfs!.totalRepayable).toBe(7049);

    const key = ask.waitingFor[0].key;
    const accepted = runScenarioOn("salary_late", DEMO, { ...RULES, decisionMode: "ask", decisions: { [key]: "accept" } });
    expect(accepted.haltedAt).toBeUndefined();
    expect(accepted.bridges).toHaveLength(1);

    const declined = runScenarioOn("salary_late", DEMO, { ...RULES, decisionMode: "ask", decisions: { [key]: "decline" } });
    expect(declined.sdEvents.some((e) => e.type === "bridge_declined")).toBe(true);
    expect(declined.bridges).toHaveLength(0);
    expect(declined.executions.find((e) => e.mandateId === "meena-emi" && e.dueDate === "2026-12-05" && e.attempt === 1)?.status).toBe("failed");
  });

  it("'money already promised this month' drops a payment on the day it goes through", () => {
    // Meena, bridge accepted: the ₹8,000 EMI is paid on the 5th; nothing else is due 4th-5th
    const opts = { ...RULES, decisionMode: "ask" as const, decisions: { "bridge:meena-emi@2026-12-05": "accept" as const } };
    const ref = scenarioRef("salary_late", DEMO);
    const on4 = simulate(ref, "2026-12-04", "on", opts).safedebit!.promisedThisMonth;
    const on5 = simulate(ref, "2026-12-05", "on", opts).safedebit!.promisedThisMonth;
    expect(on4 - on5).toBe(8000);

    // ...but a payment that FAILED today is still promised (it will be retried)
    const declined = runScenarioOn("salary_late", DEMO, { ...RULES, decisionMode: "ask", decisions: { "bridge:meena-emi@2026-12-05": "decline" } });
    expect(declined.executions.find((e) => e.mandateId === "meena-emi" && e.date === "2026-12-05")?.status).toBe("failed");
    expect(declined.daily["2026-12-04"].promisedThisMonth - declined.daily["2026-12-05"].promisedThisMonth).toBe(0);
  });

  it("'money already promised' never counts anything paid successfully that day (all scenarios, every day)", () => {
    for (const s of SCENARIOS) {
      const on = runScenarioOn(s.id, DEMO, RULES);
      for (const [d, snap] of Object.entries(on.daily)) {
        const paid = new Set(on.executions.filter((e) => e.date === d && e.status === "success").map((e) => `${e.mandateId}@${e.dueDate}`));
        const monthEnd = `${d.slice(0, 7)}-31`;
        const expected = snap.statuses
          .filter((x) => x.status !== "paused" && x.date >= d && x.date <= monthEnd && !(x.date === d && paid.has(x.key)))
          .reduce((sum, x) => sum + x.amount, 0);
        expect(snap.promisedThisMonth, `${s.id} ${d}`).toBe(expected);
      }
    }
  });

  it("SIP pause is proposed before an EMI is put at risk (priority order)", () => {
    const { on } = onMetrics("irregular_income", DEMO);
    const pause = on.offers.find((o) => o.kind === "sip_pause");
    expect(pause?.dueType).toBe("SIP");
    expect(on.executions.find((e) => e.mandateId === "imran-emi" && e.dueDate === "2026-12-15")?.status).toBe("success");
  });
});

describe("bridge rules, KFS and affordability (unit)", () => {
  const base = { asOf: "2026-12-10", bridges: [], executions: [], transactions: [{ id: "s", date: "2026-11-01", amount: 30000, direction: "credit" as const, category: "salary" as const, counterparty: "X", channel: "bank_transfer" as const, status: "success" as const }] };
  it("eligibility rules", () => {
    expect(checkEligibility(2000, base).eligible).toBe(true);
    expect(checkEligibility(12000, base)).toMatchObject({ eligible: false, rule: "max_amount" });
    expect(checkEligibility(4000, base)).toMatchObject({ eligible: false, rule: "income_share" }); // 30% of 10,000/month avg
    const outstanding = { ...base, bridges: [{ id: "b", offeredOn: "2026-12-01", dueKey: "k", payee: "p", amount: 1000, fee: 49, outstanding: 500, expectedRepayment: "2027-01-01" }] };
    expect(checkEligibility(1000, outstanding)).toMatchObject({ eligible: false, rule: "outstanding" });
  });
  it("KFS has amount, fee, total, repayment date and lender", () => {
    const k = keyFactStatement(2300, "Griha Finance", "2027-01-01");
    expect(k).toMatchObject({ amount: 2300, fee: 49, totalRepayable: 2349, repaymentDate: "2027-01-01", lender: BRIDGE.lender });
  });
  it("affordability: safe for a small EMI, scaled verdicts for larger ones", () => {
    const { run } = runScenario("new_autopay_check", DEMO);
    const ctx = { asOf: "2026-12-09", persona: run.spec.persona, mandates: run.spec.mandates, transactions: run.transactions };
    const small = checkAffordability({ payee: "X", type: "EMI", amount: 500, frequency: "monthly", dueDay: 9 }, ctx);
    expect(small.verdict).toBe("safe");
    const big = checkAffordability({ payee: "X", type: "EMI", amount: 20000, frequency: "monthly", dueDay: 9 }, ctx);
    expect(big.verdict).toBe("unsafe");
    expect(big.incomeShare).toBeCloseTo(20000 / 32000, 2);
  });
  it("rule forecaster sees declared mandates (incl. yearly) and pay day, not hand-paid rent", () => {
    const { run } = runScenario("big_bill", DEMO);
    const fc = new RuleForecaster().forecast({ persona: run.spec.persona, mandates: run.spec.mandates, transactions: run.transactions }, "2026-12-01");
    expect(fc.dues.find((d) => d.mandateId === "kavya-term")?.amount).toBe(14500);
    expect(fc.income[0]).toMatchObject({ date: "2027-01-01", amount: 48000 });
    expect(fc.dues.every((d) => d.date <= "2027-01-15" && diffDays(d.date, "2026-12-01") >= 0)).toBe(true);
    const sr = runScenario("hand_paid_rent", DEMO).run;
    const fc2 = new RuleForecaster().forecast({ persona: sr.spec.persona, mandates: sr.spec.mandates, transactions: sr.transactions }, "2026-12-01");
    expect(fc2.dues.some((d) => /Venkatesh/.test(d.payee))).toBe(false);
  });
});
