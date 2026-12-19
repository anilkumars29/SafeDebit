// npm run eval:pace -> spending heads-up: the user's own pattern vs one fixed rule.
// Scored on TEST users, months 7-9, in the world without SafeDebit, so the outcome is
// what the spending alone led to. `--train` scores train users (months 4-6) and is the
// only split the guards in lib/ai/spendingPace.ts were picked on.
// Writes data/results/phase6_pace.json.

import { writeFileSync } from "node:fs";
import path from "node:path";
import { monthlyIncomeOf } from "../lib/ai/detectCommitments";
import { detectPace, isDiscretionary, PACE, type PaceConfig } from "../lib/ai/spendingPace";
import { addDays, lastDay, monthOf, type ISODate } from "../lib/sim/dates";
import { loadCohort, TRAIN_MONTHS, type User } from "./lib";

/** "very low balance" = the bank closes a day below this share of typical monthly income */
const LOW_BALANCE_SHARE = 0.05;
const FIXED_RULE = { incomeShare: 0.5, beforeDay: 15 };

type Alerter = (u: User, from: ISODate, to: ISODate) => ISODate | undefined;
const personal = (cfg: PaceConfig): Alerter => (u, from, to) => detectPace(u.txs, from, to, cfg)[0]?.date;
const fixedRule: Alerter = (u, from) => {
  const limit = FIXED_RULE.incomeShare * monthlyIncomeOf(u.txs, from);
  let spent = 0;
  for (let i = 1; i < FIXED_RULE.beforeDay; i++) {
    const d = addDays(from, i - 1);
    for (const t of u.txs) if (t.date === d && isDiscretionary(t)) spent += t.amount;
    if (limit > 0 && spent > limit) return d;
  }
};

/** Days on which the month went wrong: an AutoPay failed or the balance was very low. */
function badDays(u: User, ym: string): ISODate[] {
  const low = LOW_BALANCE_SHARE * monthlyIncomeOf(u.txs, `${ym}-01`);
  const out = u.execs.filter((e) => e.attempt === 1 && e.status === "failed" && monthOf(e.date) === ym).map((e) => e.date);
  for (const [d, close] of u.close) if (monthOf(d) === ym && close < low) out.push(d);
  return out.sort();
}

function score(users: User[], monthIdx: number[], alert: Alerter) {
  const c = { troubledMonths: 0, warnedInTime: 0, warnedTooLate: 0, fineMonths: 0, warnedButFine: 0 };
  const lead: number[] = [];
  for (const u of users)
    for (const m of monthIdx) {
      const ym = u.months[m - 1];
      const from = `${ym}-01`;
      const at = alert(u, from, lastDay(ym));
      const bad = badDays(u, ym);
      if (!bad.length) {
        c.fineMonths++;
        if (at) c.warnedButFine++;
        continue;
      }
      c.troubledMonths++;
      const after = at && bad.find((d) => d > at);
      if (after) {
        c.warnedInTime++;
        lead.push((Date.parse(after) - Date.parse(at)) / 86_400_000);
      } else if (at) c.warnedTooLate++;
    }
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  const alerts = c.warnedInTime + c.warnedTooLate + c.warnedButFine;
  return {
    ...c,
    alerts,
    recall: r3(c.warnedInTime / Math.max(1, c.troubledMonths)),
    falseAlarmRate: r3(c.warnedButFine / Math.max(1, c.fineMonths)),
    precision: alerts ? r3(c.warnedInTime / alerts) : null,
    avgDaysWarning: lead.length ? Math.round((lead.reduce((a, b) => a + b, 0) / lead.length) * 10) / 10 : null,
  };
}

const users = loadCohort();
if (process.argv.includes("--train")) {
  const train = users.filter((u) => u.split === "train");
  for (const minDay of [4, 6, 8, 10, 12])
    for (const minExtraShare of [0, 0.03, 0.05, 0.1]) {
      const s = score(train, [4, 5, 6], personal({ ...PACE, minDay, minExtraShare }));
      console.log(`day>=${minDay} extra>=${minExtraShare}: caught ${s.warnedInTime}/${s.troubledMonths} (${s.recall}) false ${s.warnedButFine}/${s.fineMonths} (${s.falseAlarmRate}) precision ${s.precision} lead ${s.avgDaysWarning}`);
    }
  console.log("fixed rule:", JSON.stringify(score(train, [4, 5, 6], fixedRule)));
} else {
  const test = users.filter((u) => u.split === "test");
  const months = [7, 8, 9].filter((m) => m > TRAIN_MONTHS);
  const result = {
    generatedAt: new Date().toISOString(),
    evaluation: `${test.length} test users, months 7-9, one user-month at a time, world without SafeDebit`,
    outcome: `troubled month = an AutoPay failed, or the bank closed a day below ${LOW_BALANCE_SHARE * 100}% of typical monthly income. A warning counts only if it came before that day.`,
    discretionary: "shopping, food and travel; not groceries, person-to-person transfers, health, school, repairs or phone bills (same definition for both)",
    personalRule: PACE,
    fixedRule: FIXED_RULE,
    personal: score(test, months, personal(PACE)),
    fixed: score(test, months, fixedRule),
  };
  writeFileSync(path.join(process.cwd(), "data", "results", "phase6_pace.json"), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 1));
}
