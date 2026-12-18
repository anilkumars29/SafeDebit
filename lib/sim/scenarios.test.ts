import { describe, expect, it } from "vitest";
import { addMonths, dateIn, diffDays } from "./dates";
import { runWorld } from "./engine";
import { runScenario, simulate, SCENARIOS, scenarioRef } from "./index";
import type { MandateExecution } from "./types";

// Every scenario must hold in ANY demo month, not just the current one, so
// each is checked across 24 consecutive months (incl. February and 31-day months).
const MONTHS = Array.from({ length: 24 }, (_, i) => addMonths("2026-01", i));

const firstAttempt = (execs: MandateExecution[], type: string, date: string) =>
  execs.find((e) => e.type === type && e.dueDate === date && e.attempt === 1);

function checkExpected(id: (typeof SCENARIOS)[number]["id"], ym: string) {
  const { scenario, run } = runScenario(id, ym);
  const inMonth = run.executions.filter((e) => e.date.startsWith(ym));
  for (const f of scenario.expected.failures) {
    const ex = firstAttempt(run.executions, f.type, dateIn(ym, f.day));
    expect(ex, `${id}@${ym}: ${f.type} on ${f.day} should exist`).toBeDefined();
    expect(ex!.status, `${id}@${ym}: ${f.type} on ${f.day} should fail`).toBe("failed");
  }
  for (const s of scenario.expected.successes ?? []) {
    const ex = firstAttempt(run.executions, s.type, dateIn(ym, s.day));
    expect(ex?.status, `${id}@${ym}: ${s.type} on ${s.day} should succeed`).toBe("success");
  }
  if (scenario.expected.noFailures) {
    expect(inMonth.filter((e) => e.status === "failed"), `${id}@${ym}: no failures`).toEqual([]);
  }
  return run;
}

describe("scenario baseline outcomes (world without SafeDebit)", () => {
  it("1. normal_month: nothing fails", () => {
    for (const ym of MONTHS) checkExpected("normal_month", ym);
  });

  it("2. runs_out_early: EMI fails on the 20th after ~25k of spending by mid-month", () => {
    for (const ym of MONTHS) {
      const run = checkExpected("runs_out_early", ym);
      const bigSpends = run.transactions.filter((t) => t.date >= dateIn(ym, 1) && t.date <= dateIn(ym, 15) && t.direction === "debit" && t.category !== "mandate");
      expect(bigSpends.reduce((s, t) => s + t.amount, 0)).toBeGreaterThanOrEqual(25000);
    }
  });

  it("3. salary_late: EMI fails on the 5th, balance ~2,100 on the 4th, salary on the 7th, retry clears", () => {
    for (const ym of MONTHS) {
      const run = checkExpected("salary_late", ym);
      const d4 = run.days.find((d) => d.date === dateIn(ym, 4))!;
      expect(Math.abs(d4.close - 2100)).toBeLessThan(200);
      expect(run.transactions.find((t) => t.category === "salary" && t.date.startsWith(ym))!.date).toBe(dateIn(ym, 7));
      expect(run.executions.find((e) => e.type === "EMI" && e.dueDate === dateIn(ym, 5) && e.attempt === 2)?.status).toBe("success");
    }
  });

  it("4. dues_cluster: EMI clears, the later insurance and SIP fail", () => {
    for (const ym of MONTHS) {
      const run = checkExpected("dues_cluster", ym);
      const d21 = run.days.find((d) => d.date === dateIn(ym, 21))!;
      expect(Math.abs(d21.close - 11000)).toBeLessThan(200);
    }
  });

  it("5. big_bill: yearly premium fails; it appears exactly once in history", () => {
    for (const ym of MONTHS) {
      const run = checkExpected("big_bill", ym);
      const history = run.executions.filter((e) => e.mandateId === "kavya-term" && e.attempt === 1 && e.date < dateIn(ym, 1));
      expect(history).toHaveLength(1);
      expect(history[0].status).toBe("success");
      expect(firstAttempt(run.executions, "utility", dateIn(ym, 8))!.amount).toBe(4200);
    }
  });

  it("6. hand_paid_rent: EMI fails on the 8th; rent and help are plain UPI transfers", () => {
    for (const ym of MONTHS) {
      const run = checkExpected("hand_paid_rent", ym);
      const rent = run.transactions.filter((t) => t.counterparty === "Venkatesh Rao");
      expect(rent.length).toBeGreaterThanOrEqual(6);
      for (const t of rent) {
        expect(t.channel).toBe("upi_person");
        expect(t.category).toBe("transfer");
        expect(t.mandateId).toBeUndefined();
      }
      expect(run.days.find((d) => d.date === dateIn(ym, 1))!.close).toBeGreaterThan(25000);
    }
  });

  it("7. refund_pending: EMI fails on the 20th ~1,800 short; refund lands on the 26th", () => {
    for (const ym of MONTHS) {
      const run = checkExpected("refund_pending", ym);
      const emi = firstAttempt(run.executions, "EMI", dateIn(ym, 20))!;
      expect(Math.abs(emi.amount - emi.balanceBefore - 1800)).toBeLessThan(200);
      expect(run.transactions.find((t) => t.category === "refund")!.date).toBe(dateIn(ym, 26));
    }
  });

  it("8. irregular_income: EMI fails on the 15th after a low payout week", () => {
    for (const ym of MONTHS) {
      const run = checkExpected("irregular_income", ym);
      const payouts = run.transactions.filter((t) => t.category === "payout");
      for (const p of payouts) expect(p.amount).toBeGreaterThanOrEqual(4000);
      for (const p of payouts) expect(p.amount).toBeLessThanOrEqual(9500);
    }
  });

  it("9. new_autopay_check: no failures and a new-mandate request on the 9th", () => {
    for (const ym of MONTHS) {
      const run = checkExpected("new_autopay_check", ym);
      const ev = run.events.find((e) => e.type === "new_mandate_requested");
      expect(ev?.date).toBe(dateIn(ym, 9));
      expect(ev?.payload.amount).toBe(6800);
    }
  });

  it("10. bridge_repaid: EMI fails on the 28th ~2,300 short; next salary visible", () => {
    for (const ym of MONTHS) {
      const run = checkExpected("bridge_repaid", ym);
      const emi = firstAttempt(run.executions, "EMI", dateIn(ym, 28))!;
      expect(Math.abs(emi.amount - emi.balanceBefore - 2300)).toBeLessThan(200);
      const next = addMonths(ym, 1);
      expect(run.transactions.some((t) => t.category === "salary" && t.date === dateIn(next, 1))).toBe(true);
    }
  });

  it("11. bridge_not_allowed: EMI fails on the 18th after 2 shortfalls in the last 60 days", () => {
    for (const ym of MONTHS) {
      const run = checkExpected("bridge_not_allowed", ym);
      const today = dateIn(ym, 18);
      const earlier = new Set(
        run.executions
          .filter((e) => e.attempt === 1 && e.status === "failed" && e.date < today && diffDays(today, e.date) <= 60)
          .map((e) => `${e.mandateId}@${e.dueDate}`),
      );
      expect(earlier.size, `${ym}`).toBe(2);
    }
  });
});

describe("engine properties", () => {
  it("is deterministic", () => {
    for (const s of SCENARIOS) {
      const spec = s.build("2026-12");
      expect(runWorld(spec)).toEqual(runWorld(s.build("2026-12")));
    }
  });

  it("covers 6 months of history plus the demo month, whole rupees, consistent balances", () => {
    for (const s of SCENARIOS) {
      const { run } = runScenario(s.id, "2026-12");
      expect(run.spec.start <= "2026-06-01").toBe(true);
      let bal = run.spec.persona.openingBalance;
      for (const day of run.days) {
        expect(day.open).toBe(bal);
        const txs = run.transactions.filter((t) => t.date === day.date && t.status === "success");
        for (const t of txs) {
          expect(Number.isInteger(t.amount) && t.amount > 0).toBe(true);
          bal += t.direction === "credit" ? t.amount : -t.amount;
        }
        expect(day.close).toBe(bal);
        expect(bal).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("failed mandates charge a bounce fee and retry once after 3 days", () => {
    const { run } = runScenario("runs_out_early", "2026-12");
    const fail = firstAttempt(run.executions, "EMI", "2026-12-20")!;
    expect(fail.status).toBe("failed");
    expect(run.transactions.some((t) => t.category === "bounce_charge" && t.mandateId === "ravi-emi")).toBe(true);
    expect(run.executions.find((e) => e.mandateId === "ravi-emi" && e.dueDate === "2026-12-20" && e.attempt === 2)?.date).toBe("2026-12-23");
  });

  it("simulate() slices the run by date and lists upcoming dues", () => {
    const v = simulate(scenarioRef("runs_out_early", "2026-12"), "2026-12-20");
    expect(v.failuresToday.map((f) => f.type)).toEqual(["EMI"]);
    expect(v.transactions.every((t) => t.date <= "2026-12-20")).toBe(true);
    expect(v.recent).toHaveLength(10);
    expect(v.upcoming.map((u) => u.mandate.type)).toEqual(expect.arrayContaining(["EMI", "SIP", "insurance"]));
    const v1 = simulate(scenarioRef("normal_month", "2026-12"), "2026-12-01");
    expect(v1.failuresToday).toEqual([]);
    expect(v1.upcoming.length).toBeGreaterThanOrEqual(4);
  });
});
