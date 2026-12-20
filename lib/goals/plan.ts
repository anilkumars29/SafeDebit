// Savings goals: buckets inside the wallet. Every figure here is plain arithmetic on what
// the simulator recorded; no language model is involved.

import { addDays, addMonths, monthOf, weekday, type ISODate, type YearMonth } from "../sim/dates";
import type { Transaction } from "../sim/types";
import type { ActionResult } from "../actions/types";

export const GOALS = {
  /** suggest at most this share of the money that is safe to spend, so everyday money is left */
  shareOfSafe: 0.5,
  roundTo: 50,
  minTopUp: 100,
} as const;

export type Goal = {
  id: string;
  name: string;
  target: number;
  deadline: ISODate;
  createdOn: ISODate;
  saved: number;
  percent: number;
  /** months in a row with a top-up, counting back from the latest one */
  streak: number;
  /** monthly amount when the goal was made */
  planned: number;
  /** monthly amount needed now to finish on time (0 when done) */
  monthly: number;
  done: boolean;
  /** why the plan was worked out again this cycle */
  badMonth?: "spending" | "bridge";
};

/** A top-up the user can approve or skip, once per income cycle. */
export type SavingsCard = { goalId: string; name: string; amount: number; cycle: ISODate; monthly: number };

const monthIndex = (ym: YearMonth) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5));
const roundUp = (n: number) => Math.ceil(n / GOALS.roundTo) * GOALS.roundTo;
const roundDown = (n: number) => Math.floor(n / GOALS.roundTo) * GOALS.roundTo;

/** Whole months from `from` to the deadline's month (at least 1). */
export const monthsLeft = (from: ISODate, deadline: ISODate) => Math.max(1, monthIndex(monthOf(deadline)) - monthIndex(monthOf(from)));

export const monthlyNeeded = (target: number, saved: number, from: ISODate, deadline: ISODate) => (saved >= target ? 0 : Math.min(target - saved, roundUp((target - saved) / monthsLeft(from, deadline))));

/** Months in a row, ending with the latest month that has a top-up. Broken if a whole month was missed since. */
export function streakOf(months: YearMonth[], now: YearMonth): number {
  const set = new Set(months);
  let m = set.has(now) ? now : addMonths(now, -1);
  let n = 0;
  while (set.has(m)) {
    n++;
    m = addMonths(m, -1);
  }
  return n;
}

export function goalsAt(results: ActionResult[], date: ISODate, bad: { paceOn?: ISODate; bridgeOn?: ISODate } = {}): Goal[] {
  const ok = results.filter((r) => r.ok && r.action.date <= date).map((r) => r.action);
  const out: Goal[] = [];
  for (const a of ok) {
    if (a.kind !== "goal_create" || out.some((g) => g.id === a.payload.goalId)) continue;
    const { goalId: id, name, target, deadline } = a.payload;
    const moves = ok.flatMap((m) => ((m.kind === "goal_topup" || m.kind === "goal_withdraw") && m.payload.goalId === id ? [{ date: m.date, amount: m.kind === "goal_topup" ? m.payload.amount : -m.payload.amount }] : []));
    const saved = moves.reduce((s, m) => s + m.amount, 0);
    const recent = (d?: ISODate) => !!d && d >= a.date && d <= date;
    out.push({
      id,
      name,
      target,
      deadline,
      createdOn: a.date,
      saved,
      percent: Math.min(100, Math.floor((saved / target) * 100)),
      streak: streakOf(moves.filter((m) => m.amount > 0).map((m) => monthOf(m.date)), monthOf(date)),
      planned: monthlyNeeded(target, 0, a.date, deadline),
      monthly: monthlyNeeded(target, saved, date, deadline),
      done: saved >= target,
      badMonth: recent(bad.bridgeOn) ? "bridge" : recent(bad.paceOn) ? "spending" : undefined,
    });
  }
  return out;
}

/** First day of the income cycle a suggestion belongs to. Daily earners get one card a week, not one a day. */
export function incomeCycle(txs: Transaction[], date: ISODate): ISODate | null {
  const credits = txs.filter((t) => t.date <= date && t.direction === "credit" && t.status === "success" && (t.category === "salary" || t.category === "payout"));
  const last = credits.at(-1)?.date;
  if (!last) return null;
  const recent = new Set(credits.filter((t) => t.date > addDays(last, -14)).map((t) => t.date)).size;
  return recent > 4 ? addDays(last, -((weekday(last) + 6) % 7)) : last;
}

/**
 * "Safe to save": only when the dues reserve is already full, only from money that is safe to
 * spend, and never more than half of it. `safe` comes from the money engine.
 */
export function savingsCards(goals: Goal[], results: ActionResult[], x: { date: ISODate; safe: number; reserve: number; target: number; cycle: ISODate | null }): SavingsCard[] {
  if (!x.cycle || x.reserve < x.target) return [];
  let left = roundDown(x.safe * GOALS.shareOfSafe);
  const out: SavingsCard[] = [];
  for (const g of goals) {
    if (g.done) continue;
    const mine = results.filter((r) => r.action.date <= x.date).flatMap((r) => ((r.action.kind === "goal_topup" && r.ok) || r.action.kind === "goal_skip" ? [r.action] : [])).filter((a) => a.payload.goalId === g.id);
    if (mine.some((a) => a.payload.cycle === x.cycle)) continue;
    const thisMonth = mine.reduce((s, a) => (a.kind === "goal_topup" && monthOf(a.date) === monthOf(x.date) ? s + a.payload.amount : s), 0);
    const want = monthlyNeeded(g.target, g.saved - thisMonth, x.date, g.deadline) - thisMonth;
    const amount = Math.min(want, left);
    if (amount < Math.min(GOALS.minTopUp, g.target - g.saved)) continue;
    left -= amount;
    out.push({ goalId: g.id, name: g.name, amount, cycle: x.cycle, monthly: g.monthly });
  }
  return out;
}

/** Deadline from what the user said: "in 6 months", "by June", "by June 2027". Dates are worked out here, never by the LLM. */
export function deadlineFrom(today: ISODate, x: { months?: number; month?: number; year?: number }): ISODate | null {
  const end = (ym: YearMonth) => addDays(`${addMonths(ym, 1)}-01`, -1);
  if (x.months && x.months >= 1 && x.months <= 120) {
    const ym = addMonths(monthOf(today), Math.round(x.months));
    const last = end(ym);
    const same = `${ym}-${today.slice(8)}`;
    return same < last ? same : last;
  }
  if (x.month && x.month >= 1 && x.month <= 12) {
    // "by June" means the next June, also when the model added a year that has already passed
    const at = (year: number) => `${year}-${String(x.month).padStart(2, "0")}`;
    const thisYear = Number(today.slice(0, 4));
    let y = x.year && at(x.year) > monthOf(today) ? x.year : thisYear;
    if (at(y) <= monthOf(today)) y++;
    const ym = at(y);
    return ym > monthOf(today) && y <= Number(today.slice(0, 4)) + 10 ? end(ym) : null;
  }
  return null;
}
