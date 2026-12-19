// npm run eval -> scores every AI part on TEST users in MONTHS 7-9 against a rule
// baseline, then runs the cohort through three worlds (OFF, ON rules, ON AI).
// Writes data/results/phase4_ai.json.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { addDays, addMonths, currentMonthIST, dateIn, diffDays, firstDay, monthOf, weekday } from "../lib/sim/dates";
import type { WorldRun } from "../lib/sim/types";
import { generateCohort } from "../lib/sim/cohort";
import { recentHistory, RuleForecaster, runOn, metrics, attributeAvoided, repaidOnTime, type Forecaster, type OnRun } from "../lib/engine";
import { AIForecaster, detectCommitments, forecastDueAmount, forecastIncome, incomeProfile, MODEL, mean, median } from "../lib/ai";
import { confusion, loadCohort, monthIdx, riskSamples, scores, TRAIN_MONTHS, type User } from "./lib";
import { noisyTransactions, type Noise } from "./noisy";
import { predictLogReg } from "../lib/ai/stats";

const t0 = Date.now();
const r1 = (x: number) => Math.round(x * 10) / 10;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const pct = (x: number) => `${r1(x * 100)}%`;
const users = loadCohort();
const test = users.filter((u) => u.split === "test");
const evalMonth = (u: User, d: string) => monthIdx(u, d) > TRAIN_MONTHS;
console.log(`Evaluating on ${test.length} TEST users, months ${TRAIN_MONTHS + 1}-9 (model trained on ${MODEL.trainedOn})\n`);

// ---- 1. detector ------------------------------------------------------------
function scoreDetector(txsOf: (u: User) => import("../lib/sim/types").Transaction[]) {
  const end = (u: User) => addDays(u.end, 1);
  let tp = 0, fp = 0, fn = 0, tpAuto = 0, fpAuto = 0, kindOk = 0, doubleCount = 0, usersNone = 0, usersNoneFlagged = 0, falseOnNone = 0, duplicates = 0;
  for (const u of test) {
    const all = detectCommitments(txsOf(u), u.mandates, end(u));
    // a payee found under two UPI IDs counts once (the duplicate is not a false positive)
    const found = all.filter((d, i) => all.findIndex((x) => x.counterparty === d.counterparty) === i);
    duplicates += all.length - found.length;
    const truth = new Map(u.labels.map((l) => [l.payee, l]));
    const payees = new Set(u.mandates.map((m) => m.payee.toLowerCase().replace(/[^a-z0-9]/g, "")));
    for (const d of found) {
      if (payees.has(d.counterparty.toLowerCase().replace(/[^a-z0-9]/g, ""))) doubleCount++;
      const t = truth.get(d.counterparty);
      if (t) {
        tp++;
        if (t.kind === d.kind) kindOk++;
        if (d.confidence >= MODEL.detector.autoInclude) tpAuto++;
      } else {
        fp++;
        if (d.confidence >= MODEL.detector.autoInclude) fpAuto++;
      }
    }
    fn += u.labels.filter((l) => !found.some((d) => d.counterparty === l.payee)).length;
    if (!u.labels.length) {
      usersNone++;
      if (found.length) usersNoneFlagged++;
      falseOnNone += found.length;
    }
  }
  const labels = tp + fn;
  return {
    askThreshold: { precision: r3(tp / Math.max(1, tp + fp)), recall: r3(tp / Math.max(1, labels)), truePositives: tp, falsePositives: fp, missed: fn },
    autoIncludeThreshold: { precision: r3(tpAuto / Math.max(1, tpAuto + fpAuto)), recall: r3(tpAuto / Math.max(1, labels)) },
    typeAccuracy: r3(kindOk / Math.max(1, tp)),
    usersWithNoCommitments: usersNone,
    falseDetectionsOnThoseUsers: falseOnNone,
    thoseUsersFlagged: usersNoneFlagged,
    detectionsDoubleCountingAMandate: doubleCount,
    sameRentFoundUnderTwoUpiIds: duplicates,
    ruleBaseline: "rules cannot see hand-paid commitments: recall 0",
  };
}
const detector = scoreDetector((u) => u.txs);
const detectorNoisy = scoreDetector((u) => noisyTransactions(u));
const only = (k: keyof Noise): Noise => ({ drift: false, upiChange: false, split: false, skipLate: false, [k]: true });
const noisyAblation = Object.fromEntries(
  (["drift", "upiChange", "split", "skipLate"] as const).map((k) => {
    const s = scoreDetector((u) => noisyTransactions(u, "noisy-v1", only(k)));
    return [k, { precision: s.askThreshold.precision, recall: s.askThreshold.recall, sameRentFoundUnderTwoUpiIds: s.sameRentFoundUnderTwoUpiIds }];
  }),
);
console.log("1. Hand-paid commitment detector (asked at p>=0.5, auto-included at p>=0.85)", detector);
console.log("   Messy-data check (same 60 test users, NOT retrained): amounts drift up to 10%, UPI ID changes once, 2 months split in two, 1 month skipped, 1 month late", detectorNoisy);
console.log("   One noise type at a time:", noisyAblation);

// ---- 2. due amounts ------------------------------------------------------------
const dues = (() => {
  const errAI: number[] = [], errRule: number[] = [];
  let covered = 0, n = 0, fixedExact = 0, fixedN = 0;
  for (const u of test) {
    for (const m of u.mandates) {
      for (const e of u.execs.filter((x) => x.mandateId === m.id && x.attempt === 1 && evalMonth(u, x.dueDate))) {
        const hist = u.txs.filter((t) => t.date < addDays(e.dueDate, -3));
        const f = forecastDueAmount(m, hist, monthOf(e.dueDate));
        if (m.amount.kind === "fixed") {
          fixedN++;
          if (f.p50 === e.amount) fixedExact++;
          continue;
        }
        const last = [...hist].reverse().find((t) => t.mandateId === m.id && t.category === "mandate")?.amount ?? m.amount.typical;
        errAI.push(Math.abs(f.p50 - e.amount) / e.amount);
        errRule.push(Math.abs(last - e.amount) / e.amount);
        n++;
        if (e.amount <= f.p90) covered++;
      }
    }
  }
  return {
    variableBills: n,
    mapeAI_P50: pct(mean(errAI)),
    mapeRule_lastAmount: pct(mean(errRule)),
    p90Coverage: pct(covered / Math.max(1, n)),
    fixedDuesExact: `${fixedExact}/${fixedN}`,
  };
})();
console.log("\n2. Due amounts (variable bills, test months)", dues);

// ---- 3. income ---------------------------------------------------------------------
const income = (() => {
  const rule = new RuleForecaster();
  const dayErrAI: number[] = [], dayErrRule: number[] = [], etaErrAI: number[] = [], etaErrRule: number[] = [];
  const wkErrAI: number[] = [], wkErrRule: number[] = [];
  let p25Cover = 0, weeks = 0;
  for (const u of test) {
    const sal = u.txs.filter((t) => t.category === "salary" && evalMonth(u, t.date));
    for (const s of sal) {
      const asOf = addDays(s.date, -10);
      const hist = recentHistory(u.txs, asOf, 200);
      const ai = forecastIncome(incomeProfile(hist, asOf), hist, asOf, addDays(asOf, 40)).filter((i) => !i.note)[0];
      const rl = rule.forecast({ persona: u.persona, mandates: u.mandates, transactions: u.txs }, asOf).income.filter((i) => !i.note)[0];
      if (ai) dayErrAI.push(Math.abs(diffDays(s.date, ai.date)));
      if (rl) dayErrRule.push(Math.abs(diffDays(s.date, rl.date)));
      // late salaries: once overdue, when do we expect it?
      const p = incomeProfile(hist, asOf);
      if (p.kind === "salary") {
        const expected = dateIn(monthOf(s.date), p.payDay);
        if (diffDays(s.date, expected) >= 2) {
          const od = addDays(expected, 1);
          const h2 = recentHistory(u.txs, od, 200);
          const aiEta = forecastIncome(incomeProfile(h2, od), h2, od, addDays(od, 40))[0];
          const ruleEta = rule.forecast({ persona: u.persona, mandates: u.mandates, transactions: u.txs }, od).income[0];
          if (aiEta) etaErrAI.push(Math.abs(diffDays(s.date, aiEta.date)));
          if (ruleEta) etaErrRule.push(Math.abs(diffDays(s.date, ruleEta.date)));
        }
      }
    }
    if (u.persona.income.kind !== "salary") {
      for (let d = firstDay(u.months[TRAIN_MONTHS]); d <= addDays(u.end, -7); d = addDays(d, 7)) {
        const asOf = addDays(d, -1);
        const hist = recentHistory(u.txs, asOf, 200);
        const f = forecastIncome(incomeProfile(hist, asOf), hist, asOf, addDays(asOf, 7));
        const actual = u.txs.filter((t) => t.category === "payout" && t.date > asOf && t.date <= addDays(asOf, 7)).reduce((s, t) => s + t.amount, 0);
        if (!actual) continue;
        const p50 = f.reduce((s, i) => s + i.p50, 0);
        const p25 = f.reduce((s, i) => s + i.p25, 0);
        const rl = rule.forecast({ persona: u.persona, mandates: u.mandates, transactions: u.txs }, asOf, 7).income.reduce((s, i) => s + i.amount, 0);
        wkErrAI.push(Math.abs(p50 - actual) / actual);
        wkErrRule.push(Math.abs(rl - actual) / actual);
        weeks++;
        if (actual >= p25) p25Cover++;
      }
    }
  }
  void weekday;
  return {
    salaried: {
      payDayMAE_days: { ai: r1(mean(dayErrAI)), rule: r1(mean(dayErrRule)), salaries: dayErrAI.length },
      lateSalaryETA_MAE_days: { ai: r1(mean(etaErrAI)), rule: r1(mean(etaErrRule)), lateSalaries: etaErrAI.length },
    },
    gigAndShop: {
      weeklyIncomeMAPE: { aiP50: pct(mean(wkErrAI)), rule: pct(mean(wkErrRule)), weeks },
      p25ConservativeCoverage: `${pct(p25Cover / Math.max(1, weeks))} of weeks earned at least the P25 forecast`,
    },
  };
})();
console.log("\n3. Income forecast", JSON.stringify(income, null, 1));

// ---- 4. risk model vs flat baseline -------------------------------------------------
const risk = (() => {
  const samples = test.flatMap((u) => riskSamples(u, (mi) => mi > TRAIN_MONTHS, MODEL));
  const thr = MODEL.risk.threshold;
  const byH: Record<string, unknown> = {};
  for (const h of [7, 3, 1]) {
    const s = samples.filter((x) => x.h === h);
    const y = s.map((x) => x.y);
    byH[`${h}d`] = {
      model: scores(confusion(s.map((x) => predictLogReg(MODEL.risk.horizons[String(h) as "7"], x.x) >= thr), y)),
      baseline: scores(confusion(s.map((x) => x.baselineFlag), y)),
    };
  }
  // lead time: earliest horizon at which each real failure was flagged
  const fails = new Map<string, { m?: number; b?: number }>();
  for (const x of samples.filter((s) => s.y)) {
    const k = `${x.userId}:${x.dueKey}`;
    const e = fails.get(k) ?? {};
    if (predictLogReg(MODEL.risk.horizons[String(x.h) as "7"], x.x) >= thr) e.m = Math.max(e.m ?? 0, x.h);
    if (x.baselineFlag) e.b = Math.max(e.b ?? 0, x.h);
    fails.set(k, e);
  }
  const lead = (k: "m" | "b") => {
    const v = [...fails.values()].map((e) => e[k]).filter((x): x is number => x !== undefined);
    return { caughtAtAnyHorizon: `${v.length}/${fails.size}`, avgLeadDays: r1(mean(v)) };
  };
  const table = [7, 3, 1].map((h) => {
    const x = byH[`${h}d`] as { model: ReturnType<typeof scores>; baseline: ReturnType<typeof scores> };
    const pick = (s: ReturnType<typeof scores>) => ({ precision: s.precision, recall: s.recall, falseAlarmRate: s.falseAlarmRate, f1: s.f1 });
    return { daysBefore: h, model: pick(x.model), baseline: pick(x.baseline) };
  });
  return { threshold: thr, thresholdReason: MODEL.risk.thresholdReason, samples: samples.length, failures: samples.filter((s) => s.y).length / 3, table, byHorizon: byH, leadTime: { model: lead("m"), baseline: lead("b") } };
})();
console.log("\n4. Failure risk model vs flat baseline (flag if balance < due), test users, months 7-9");
console.log("   days before | model precision / recall / false-alarm | baseline precision / recall / false-alarm");
for (const r of risk.table) console.log(`   ${String(r.daysBefore).padEnd(11)} | ${pct(r.model.precision)} / ${pct(r.model.recall)} / ${pct(r.model.falseAlarmRate)}`.padEnd(58) + `| ${pct(r.baseline.precision)} / ${pct(r.baseline.recall)} / ${pct(r.baseline.falseAlarmRate)}`);
console.log("   lead time", JSON.stringify(risk.leadTime));

// ---- three worlds ------------------------------------------------------------------------
type WorldSummary = ReturnType<typeof summarise>;
function summarise(runs: { off: WorldRun; on: WorldRun | OnRun; from: string; to: string }[], isOff: boolean) {
  let first = 0, failed = 0, emiIns = 0, bounce = 0, held = 0, heldRent = 0, paidInsteadOfMissed = 0, newFail = 0, offered = 0, used = 0, refused = 0, onTime = 0, handPaidFailed = 0;
  const reserveDays: number[] = [], neededDays: number[] = [];
  const avoided = { reserve: 0, plan: 0, bridge: 0, stillFailed: 0 };
  let heldUsed = 0, heldNeverNeeded = 0, heldNeverNeededInReserve = 0, usersRentWorse = 0, rentWorseTransfers = 0;
  for (const { off, on, from, to } of runs) {
    const m = metrics(on, from, to);
    first += m.firstAttempts;
    failed += m.failedFirstAttempts;
    emiIns += m.failedEmiOrInsurance;
    bounce += m.bounceCharges;
    held += m.spendHeldBack;
    heldRent += m.spendHeldBackForRent;
    handPaidFailed += m.handPaidFailed;
    if (isOff || !("mode" in on)) continue;
    const offFailed = new Set(off.executions.filter((e) => e.attempt === 1 && e.status === "failed").map((e) => `${e.mandateId}@${e.dueDate}`));
    newFail += on.executions.filter((e) => e.attempt === 1 && e.status === "failed" && e.date >= from && !offFailed.has(`${e.mandateId}@${e.dueDate}`)).length;
    // money that went to dues / rent which FAILED without SafeDebit: it was never really free to spend
    const offTx = new Map(off.transactions.map((t) => [t.id, t]));
    paidInsteadOfMissed += on.executions.filter((e) => e.attempt === 1 && e.status === "success" && e.date >= from && offFailed.has(`${e.mandateId}@${e.dueDate}`)).reduce((s, e) => s + e.amount, 0);
    paidInsteadOfMissed += on.transactions.filter((t) => t.channel === "upi_person" && t.status === "success" && t.date >= from && offTx.get(t.id)?.status === "failed").reduce((s, t) => s + t.amount, 0);
    offered += on.offers.filter((o) => o.kind === "bridge").length;
    used += on.bridges.length;
    onTime += on.bridges.filter((b) => repaidOnTime(b)).length;
    refused += on.sdEvents.filter((e) => e.type === "bridge_not_eligible").length;
    // held back, split: (b) never needed = extra money the user still has at the end vs OFF
    // (bank + reserve - bridge still owed - unrecovered charges), capped at what was held back;
    // (a) the rest went to dues / rent / fees that actually went out
    const H = m.spendHeldBack;
    const lastOn = on.days[on.days.length - 1];
    const lastOff = off.days[off.days.length - 1];
    const owed = on.bridges.reduce((s, b) => s + b.outstanding, 0);
    const delta = lastOn.close + (lastOn.reserve ?? 0) + (lastOn.spendable ?? 0) - owed - (lastOn.pending ?? 0) - (lastOff.close - (lastOff.pending ?? 0));
    const never = Math.max(0, Math.min(H, delta));
    heldNeverNeeded += never;
    heldUsed += H - never;
    heldNeverNeededInReserve += Math.min(never, lastOn.reserve ?? 0);
    // rent: is any user worse off than without SafeDebit?
    const payees = new Set(on.spec.handPaid.map((h) => h.payee));
    const hpFailed = (r: WorldRun) => r.transactions.filter((t) => t.status === "failed" && t.channel === "upi_person" && payees.has(t.counterparty) && t.date >= from && t.date <= to).length;
    const worse = hpFailed(on) - hpFailed(off);
    if (worse > 0) {
      usersRentWorse++;
      rentWorseTransfers += worse;
    }
    const a = attributeAvoided(off, on, from, to);
    for (const k of Object.keys(avoided) as (keyof typeof avoided)[]) avoided[k] += a[k];
    // reserve held vs actually needed (dues before the next real income)
    const incomeDates = on.transactions.filter((t) => t.category === "salary" || t.category === "payout").map((t) => t.date);
    for (const d of on.days.filter((x) => x.date >= from)) {
      const next = incomeDates.find((x) => x > d.date) ?? addDays(d.date, 30);
      neededDays.push(on.executions.filter((e) => e.date >= d.date && e.date < next && e.status === "success").reduce((s, e) => s + e.amount, 0));
      reserveDays.push(d.reserve ?? 0);
    }
  }
  return {
    firstAttemptFailureRate: pct(failed / Math.max(1, first)),
    firstAttemptFailures: failed,
    emiOrInsuranceFailures: emiIns,
    bounceChargesPaid: bounce,
    newFailuresOnlyInOn: isOff ? null : newFail,
    spendingHeldBack: held,
    heldBackToProtectRent: isOff ? null : heldRent,
    heldBackLaterUsedForDuesOrRent: isOff ? null : heldUsed,
    heldBackNeverNeeded: isOff ? null : heldNeverNeeded,
    heldBackNeverNeededStillInReserveAtEnd: isOff ? null : heldNeverNeededInReserve,
    usersWithMoreFailedRentThanOff: isOff ? null : usersRentWorse,
    extraFailedRentTransfersVsOff: isOff ? null : rentWorseTransfers,
    duesAndRentPaidThatFailedWithoutSafeDebit: isOff ? null : paidInsteadOfMissed,
    handPaidTransfersFailed: handPaidFailed,
    avgReserveHeld: isOff ? null : Math.round(mean(reserveDays)),
    avgActuallyNeeded: isOff ? null : Math.round(mean(neededDays)),
    bridges: isOff ? null : { offered, used, refused, repaidOnTime: onTime },
    failuresAvoided: isOff ? null : avoided,
  };
}

function worlds(subset: "all" | "test") {
  const endMonth = addMonths(currentMonthIST(), -1);
  const testIds = new Set(test.map((u) => u.userId));
  const cohort = generateCohort({ count: 200, endMonth, months: 9 }).filter((u) => subset === "all" || testIds.has(u.userId));
  const out: Record<string, WorldSummary> = {};
  const fcs: [string, Forecaster | null][] = [["OFF", null], ["ON (rules)", new RuleForecaster()], ["ON (AI)", new AIForecaster()]];
  for (const [name, fc] of fcs) {
    const runs = cohort.map((u) => {
      const from = firstDay(addMonths(u.spec.start.slice(0, 7), 1));
      const on = fc ? runOn(u.spec, u.run, { optInDate: from, forecaster: fc, decisionMode: "auto" }) : u.run;
      return { off: u.run, on, from, to: u.spec.end };
    });
    out[name] = summarise(runs, !fc);
  }
  return { users: cohort.length, worlds: out };
}

const all = worlds("all");
const testOnly = worlds("test");

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
console.log(`\nThree worlds, ${all.users} cohort users (months 2-9; opt-in on the 1st of month 2)`);
console.log("World        | 1st-attempt fail | EMI+ins fails | bounce charges | new-in-ON | spend held back (rent part) | paid that OFF missed | rent fails | avg reserve / needed | bridges off/used/ref/onTime");
for (const [name, w] of Object.entries(all.worlds)) {
  console.log(
    `${name.padEnd(12)} | ${w.firstAttemptFailureRate.padEnd(16)} | ${String(w.emiOrInsuranceFailures).padEnd(13)} | ${inr(w.bounceChargesPaid).padEnd(14)} | ${String(w.newFailuresOnlyInOn ?? "-").padEnd(9)} | ${`${inr(w.spendingHeldBack)}${w.heldBackToProtectRent ? ` (${inr(w.heldBackToProtectRent)})` : ""}`.padEnd(27)} | ${(w.duesAndRentPaidThatFailedWithoutSafeDebit === null ? "-" : inr(w.duesAndRentPaidThatFailedWithoutSafeDebit)).padEnd(19)} | ${String(w.handPaidTransfersFailed).padEnd(10)} | ${w.avgReserveHeld === null ? "-".padEnd(20) : `${inr(w.avgReserveHeld)} / ${inr(w.avgActuallyNeeded!)}`.padEnd(20)} | ${w.bridges ? `${w.bridges.offered}/${w.bridges.used}/${w.bridges.refused}/${w.bridges.repaidOnTime}` : "-"}`,
  );
}
console.log("\nSpending held back, split (lakh = 1,00,000):");
for (const [name, w] of Object.entries(all.worlds)) {
  if (w.heldBackNeverNeeded === null) continue;
  console.log(`  ${name.padEnd(11)} total ${inr(w.spendingHeldBack)} = (a) later used for dues/rent that went out ${inr(w.heldBackLaterUsedForDuesOrRent!)} + (b) never needed ${inr(w.heldBackNeverNeeded)} (of which still in the reserve at the end, for next month's dues: ${inr(w.heldBackNeverNeededStillInReserveAtEnd!)})`);
}
console.log("\nFailed hand-paid transfers (rent, help, money home):", Object.entries(all.worlds).map(([k, w]) => `${k} ${w.handPaidTransfersFailed}`).join(" · "));
for (const [name, w] of Object.entries(all.worlds)) if (w.usersWithMoreFailedRentThanOff !== null) console.log(`  ${name}: ${w.usersWithMoreFailedRentThanOff} users have more failed hand-paid transfers than OFF (${w.extraFailedRentTransfersVsOff} extra transfers)`);
console.log(`Test users only (${testOnly.users}):`, Object.entries(testOnly.worlds).map(([k, w]) => `${k} ${w.firstAttemptFailureRate}, new-in-ON ${w.newFailuresOnlyInOn ?? "-"}`).join(" · "));

const result = {
  generatedAt: new Date().toISOString(),
  model: { trainedOn: MODEL.trainedOn, version: MODEL.version },
  evaluation: "test users, months 7-9",
  detector,
  // Phase 4 detector (grouped by UPI ID only, no tolerance for missing / late months), same test sets
  detectorBeforePhase5: { clean: { precision: 1, recall: 1 }, messy: { precision: 1, recall: 0.714 } },
  detectorNoisy: { ...detectorNoisy, oneNoiseTypeAtATime: noisyAblation, perturbations: "amount +-10% in ~half the months, UPI ID changes once, 2 months split into two transfers 2-4 days apart, 1 month skipped, 1 month paid 6-9 days late; not retrained" },
  dues,
  income,
  risk,
  threeWorlds: { allUsers: all, testUsersOnly: testOnly },
};
const dir = path.join(process.cwd(), "data", "results");
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, "phase4_ai.json"), JSON.stringify(result, null, 2));
console.log(`\nWrote data/results/phase4_ai.json in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
void median;
