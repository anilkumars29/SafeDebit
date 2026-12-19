// npm run impact -> runs every cohort user through OFF and ON (RuleForecaster)
// and writes data/results/phase3_rule_forecaster.json
//
// Users opt in on the 1st of their 2nd month (so the forecaster has a month of
// history); both worlds are compared over the same window: month 2 to month 9.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { generateCohort } from "../lib/sim/cohort";
import { addMonths, currentMonthIST, firstDay } from "../lib/sim/dates";
import { attributeAvoided, metrics, RuleForecaster, runOn, type Forecaster, type WorldMetrics } from "../lib/engine";

export async function runImpact(forecaster: Forecaster, outName: string) {
  const t0 = Date.now();
  const endMonth = addMonths(currentMonthIST(), -1);
  const users = generateCohort({ count: Number(process.env.COHORT_USERS ?? 200), endMonth, months: 9 });

  const sum = (a: WorldMetrics, b: WorldMetrics): WorldMetrics => Object.fromEntries(Object.keys(a).map((k) => [k, a[k as keyof WorldMetrics] + b[k as keyof WorldMetrics]])) as WorldMetrics;
  const zero: WorldMetrics = { firstAttempts: 0, failedFirstAttempts: 0, failedEmiOrInsurance: 0, failedDebits: 0, bounceCharges: 0, bridgesUsed: 0, bridgesRepaidOnTime: 0, bridgeFees: 0, spendHeldBack: 0, spendHeldBackForRent: 0, handPaidFailed: 0 };
  let off = { ...zero };
  let on = { ...zero };
  const avoided = { reserve: 0, plan: 0, bridge: 0, stillFailed: 0 };
  const byArchetype: Record<string, { users: number; off: number; on: number; attempts: number }> = {};
  let bridgesOffered = 0;
  let bridgesRefused = 0;
  let newFailures = 0;

  for (const u of users) {
    const from = firstDay(addMonths(u.spec.start.slice(0, 7), 1));
    const to = u.spec.end;
    const onRun = runOn(u.spec, u.run, { optInDate: from, forecaster, decisionMode: "auto" });
    const mOff = metrics(u.run, from, to);
    const mOn = metrics(onRun, from, to);
    off = sum(off, mOff);
    on = sum(on, mOn);
    const a = attributeAvoided(u.run, onRun, from, to);
    avoided.reserve += a.reserve;
    avoided.plan += a.plan;
    avoided.bridge += a.bridge;
    avoided.stillFailed += a.stillFailed;
    bridgesOffered += onRun.offers.filter((o) => o.kind === "bridge").length;
    bridgesRefused += onRun.sdEvents.filter((e) => e.type === "bridge_not_eligible").length;
    // failures in ON on dues that did NOT fail in OFF
    const offFailed = new Set(u.run.executions.filter((e) => e.attempt === 1 && e.status === "failed").map((e) => `${e.mandateId}@${e.dueDate}`));
    newFailures += onRun.executions.filter((e) => e.attempt === 1 && e.status === "failed" && e.date >= from && !offFailed.has(`${e.mandateId}@${e.dueDate}`)).length;
    const arch = (byArchetype[u.archetype] ??= { users: 0, off: 0, on: 0, attempts: 0 });
    arch.users++;
    arch.off += mOff.failedFirstAttempts;
    arch.on += mOn.failedFirstAttempts;
    arch.attempts += mOff.firstAttempts;
  }

  const pct = (n: number, d: number) => Math.round((1000 * n) / Math.max(1, d)) / 10;
  const result = {
    forecaster: forecaster.name,
    generatedAt: new Date().toISOString(),
    users: users.length,
    window: "month 2 to month 9 of each user (opt-in on the 1st of month 2)",
    firstAttemptFailureRate: { off: pct(off.failedFirstAttempts, off.firstAttempts), on: pct(on.failedFirstAttempts, on.firstAttempts) },
    firstAttemptFailures: { off: off.failedFirstAttempts, on: on.failedFirstAttempts, attemptsOff: off.firstAttempts, attemptsOn: on.firstAttempts },
    emiOrInsuranceFailures: { off: off.failedEmiOrInsurance, on: on.failedEmiOrInsurance },
    bounceChargesPaid: { off: off.bounceCharges, on: on.bounceCharges },
    bridges: { offered: bridgesOffered, used: on.bridgesUsed, repaidOnTime: on.bridgesRepaidOnTime, refusedByRules: bridgesRefused, feesPaid: on.bridgeFees },
    failuresAvoided: { byReserve: avoided.reserve, byPriorityPlan: avoided.plan, byBridge: avoided.bridge, stillFailed: avoided.stillFailed },
    newFailuresInOn: newFailures,
    spendHeldBack: on.spendHeldBack,
    handPaidTransfersFailed: { off: off.handPaidFailed, on: on.handPaidFailed },
    byArchetype: Object.fromEntries(Object.entries(byArchetype).map(([k, v]) => [k, { users: v.users, failureRateOff: pct(v.off, v.attempts), failureRateOn: pct(v.on, v.attempts) }])),
  };

  const dir = path.join(process.cwd(), "data", "results");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, outName), JSON.stringify(result, null, 2));

  const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  console.log(`\nCohort impact: SafeDebit OFF vs ON (${forecaster.name} forecaster)`);
  console.log("-".repeat(64));
  console.log(`Users                          ${result.users}   (${result.window})`);
  console.log(`First-attempt failure rate     OFF ${result.firstAttemptFailureRate.off}%  ->  ON ${result.firstAttemptFailureRate.on}%   (${off.failedFirstAttempts} -> ${on.failedFirstAttempts} of ${off.firstAttempts})`);
  console.log(`EMI / insurance failures       OFF ${off.failedEmiOrInsurance}  ->  ON ${on.failedEmiOrInsurance}`);
  console.log(`Bounce charges paid            OFF ${inr(off.bounceCharges)}  ->  ON ${inr(on.bounceCharges)}`);
  console.log(`Bridges                        offered ${bridgesOffered}, used ${on.bridgesUsed}, repaid on time ${on.bridgesRepaidOnTime}, refused by rules ${bridgesRefused}`);
  console.log(`OFF failures avoided by        reserve ${avoided.reserve} · priority plan ${avoided.plan} · bridge ${avoided.bridge} · still failed ${avoided.stillFailed}`);
  console.log(`New failures only in ON        ${newFailures}`);
  console.log(`Hand-paid transfers failed     OFF ${off.handPaidFailed}  ->  ON ${on.handPaidFailed}`);
  console.log(`Spending held back in ON       ${inr(on.spendHeldBack)}`);
  console.log(`\nWrote data/results/${outName} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  return result;
}

if (process.argv[1]?.endsWith("impact.ts")) {
  runImpact(new RuleForecaster(), "phase3_rule_forecaster.json").catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
