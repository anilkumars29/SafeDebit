// npm run cohort -> regenerates data/cohort/*.jsonl (gitignored)
//
//   users.jsonl               one line per user: persona, mandates, and the
//                             ground-truth hand-paid commitments (labels for Phase 4)
//   transactions.jsonl        one line per transaction (with userId)
//   mandate_executions.jsonl  one line per mandate attempt, labeled success/failed
//
// Covers the 9 full months before the current month, so it never overlaps the live demo month.

import { createWriteStream, mkdirSync } from "node:fs";
import { once } from "node:events";
import path from "node:path";
import { generateCohort } from "../lib/sim/cohort";
import { addMonths, currentMonthIST } from "../lib/sim/dates";

const COUNT = Number(process.env.COHORT_USERS ?? 200);
const MONTHS = 9;
const OUT = path.join(process.cwd(), "data", "cohort");

async function writeJsonl(file: string, rows: Iterable<unknown>) {
  const ws = createWriteStream(path.join(OUT, file));
  for (const row of rows) {
    if (!ws.write(JSON.stringify(row) + "\n")) await once(ws, "drain");
  }
  ws.end();
  await once(ws, "finish");
}

async function main() {
  const t0 = Date.now();
  const endMonth = addMonths(currentMonthIST(), -1);
  const users = generateCohort({ count: COUNT, endMonth, months: MONTHS });
  mkdirSync(OUT, { recursive: true });

  await writeJsonl(
    "users.jsonl",
    users.map((u) => ({
      userId: u.userId,
      archetype: u.archetype,
      persona: u.spec.persona,
      mandates: u.spec.mandates,
      labels: { handPaidCommitments: u.spec.handPaid },
      period: { start: u.spec.start, end: u.spec.end },
    })),
  );
  await writeJsonl("transactions.jsonl", (function* () {
    for (const u of users) for (const t of u.run.transactions) yield { userId: u.userId, ...t };
  })());
  await writeJsonl("mandate_executions.jsonl", (function* () {
    for (const u of users) for (const e of u.run.executions) yield { userId: u.userId, ...e };
  })());

  const txCount = users.reduce((s, u) => s + u.run.transactions.length, 0);
  const execs = users.flatMap((u) => u.run.executions);
  const failed = execs.filter((e) => e.status === "failed").length;
  const firstAttempts = execs.filter((e) => e.attempt === 1);
  const firstFailed = firstAttempts.filter((e) => e.status === "failed").length;
  const byArch = new Map<string, { users: number; att: number; fail: number }>();
  for (const u of users) {
    const a = byArch.get(u.archetype) ?? { users: 0, att: 0, fail: 0 };
    a.users++;
    for (const e of u.run.executions) if (e.attempt === 1) {
      a.att++;
      if (e.status === "failed") a.fail++;
    }
    byArch.set(u.archetype, a);
  }
  const pct = (n: number, d: number) => `${((100 * n) / Math.max(1, d)).toFixed(1)}%`;

  console.log(`\nSafeDebit cohort  (${users[0].spec.start} to ${users[0].spec.end}, ${MONTHS} months)`);
  console.log("-".repeat(60));
  console.log(`Users                      ${users.length}`);
  console.log(`Transactions               ${txCount.toLocaleString("en-IN")}`);
  console.log(`Mandate executions         ${execs.length.toLocaleString("en-IN")}  (incl. retries)`);
  console.log(`  failed                   ${failed.toLocaleString("en-IN")}  -> failure rate ${pct(failed, execs.length)}`);
  console.log(`  first-attempt failures   ${firstFailed} of ${firstAttempts.length}  -> ${pct(firstFailed, firstAttempts.length)}`);
  console.log(`Hand-paid commitments      ${users.reduce((s, u) => s + u.spec.handPaid.length, 0)} (labels only; look like plain UPI transfers)`);
  console.log("By archetype (first-attempt failure rate):");
  for (const [k, a] of byArch) console.log(`  ${k.padEnd(20)} ${String(a.users).padStart(4)} users   ${pct(a.fail, a.att)}`);
  console.log(`\nWrote ${path.relative(process.cwd(), OUT)}/{users,transactions,mandate_executions}.jsonl in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
