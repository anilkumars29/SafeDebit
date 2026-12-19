// Messy-data stress test for the hand-paid commitment detector (never used for training).
// For each labelled commitment of a test user, the payment history is made messier:
//   - the amount drifts by up to +-10% in some months
//   - the payee's UPI ID changes once (same name, new handle) from a random month on
//   - in two months the payment is split into two transfers a few days apart
//   - one month is skipped entirely and one month is paid late (6-9 days)
import { addDays, monthOf } from "../lib/sim/dates";
import { rng, roundTo } from "../lib/sim/rng";
import type { Transaction } from "../lib/sim/types";
import type { User } from "./lib";

export type Noise = { drift: boolean; upiChange: boolean; split: boolean; skipLate: boolean };
export const ALL_NOISE: Noise = { drift: true, upiChange: true, split: true, skipLate: true };

export function noisyTransactions(u: User, seed = "noisy-v1", noise: Noise = ALL_NOISE): Transaction[] {
  const payees = new Set(u.labels.map((l) => l.payee));
  const out: Transaction[] = [];
  const plan = new Map<string, { changeAt: number; split: Set<number>; skip: number; late: number; newVpa: string }>();
  for (const l of u.labels) {
    const r = rng(seed, `${u.userId}:${l.payee}`);
    const months = [3, 4, 5, 6, 7, 8, 9];
    const pick = () => months.splice(r.int(0, months.length - 1), 1)[0];
    plan.set(l.payee, {
      changeAt: r.int(4, 7),
      split: new Set([pick(), pick()]),
      skip: pick(),
      late: pick(),
      newVpa: `${l.payee.toLowerCase().replace(/[^a-z]+/g, "")}${r.int(10, 99)}@${r.pick(["okaxis", "ybl", "okicici"])}`,
    });
  }
  let n = 0;
  for (const t of u.txs) {
    if (!(t.channel === "upi_person" && t.direction === "debit" && payees.has(t.counterparty))) {
      out.push(t);
      continue;
    }
    const p = plan.get(t.counterparty)!;
    const r = rng(seed, `${t.id}`);
    const mi = u.months.indexOf(monthOf(t.date)) + 1;
    if (noise.skipLate && mi === p.skip) continue; // skipped month
    let amount = t.amount;
    if (r.chance(0.5) && noise.drift) amount = roundTo(amount * r.range(0.9, 1.1), 10); // drift up to 10%
    const vpa = noise.upiChange && mi >= p.changeAt ? p.newVpa : t.vpa;
    let date = t.date;
    if (noise.skipLate && mi === p.late) date = addDays(date, r.int(6, 9));
    if (noise.split && p.split.has(mi)) {
      const first = roundTo(amount * 0.55, 10);
      out.push({ ...t, id: `${t.id}-a${n++}`, date, amount: first, vpa });
      out.push({ ...t, id: `${t.id}-b${n++}`, date: addDays(date, r.int(2, 4)), amount: amount - first, vpa });
    } else out.push({ ...t, id: `${t.id}-n${n++}`, date, amount, vpa });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
