// Money insights: this income cycle by category, against the user's own usual at the same
// point in the cycle. Every number is computed here; templates only insert them.

import { addDays, diffDays, weekday, type ISODate } from "../sim/dates";
import type { OnRun, SimView } from "../sim";
import type { Transaction } from "../sim/types";
import { safeToSpend } from "../ask/tools";
import { categorize, isSpending, type Category, type CategorizeContext } from "./categorize";
import { cycleStarts } from "./spendingPace";
import { forecastIncome, incomeProfile } from "./forecastIncome";
import { median } from "./stats";

export const INSIGHTS = {
  maxCycles: 6,
  minCycles: 2,
  /** a rise must be at least this big, in rupees and against the usual, to be worth a line */
  minChange: 300,
  minRatio: 1.3,
  maxChanges: 3,
} as const;

export const FOOD_DELIVERY = /swiggy|zomato/i;

export function categorizeContext(view: SimView): CategorizeContext {
  const offers = view.mode === "on" ? (view.run as OnRun).offers : [];
  const rejected = new Set(offers.filter((o) => o.kind === "confirm_commitment" && o.decision === "decline").map((o) => o.payee));
  return {
    fixes: view.categoryFixes,
    mandateTypes: new Map([...view.run.spec.mandates, ...view.upcoming.map((u) => u.mandate)].map((m) => [m.id, m.type])),
    commitments: new Map((view.safedebit?.detected ?? []).filter((c) => !rejected.has(c.counterparty)).map((c) => [c.counterparty, c.kind])),
  };
}

export type CategorySpend = { category: Category; spent: number; usual: number | null; count: number };
export type Change = {
  label: Category | "Food delivery";
  spent: number;
  usual: number;
  /** spent / usual, one decimal; null when the usual is nothing */
  times: number | null;
  count: number;
  weekend: boolean;
  topMerchant: string;
  topMerchantCount: number;
};
export type Insights = {
  cycleStart: ISODate;
  day: number;
  categories: CategorySpend[];
  changes: Change[];
  total: number;
  safeToSpend: number;
  nextIncome: ISODate | null;
  daysLeft: number | null;
};

const sum = (xs: Transaction[]) => xs.reduce((s, t) => s + t.amount, 0);
/** Payments as a person counts them: an AutoPay paid partly by the bridge is one payment. */
export const countPayments = (xs: Transaction[]) => new Set(xs.map((t) => (t.mandateId ? `${t.mandateId}@${t.date}` : t.id))).size;

// What changed: only things people choose, never a fixed due that simply moved a few days
const CHOSEN: Category[] = ["Food and dining", "Groceries", "Shopping", "Travel and transport", "Entertainment", "Health", "Education", "Personal transfers", "Other"];

export function insightsFor(view: SimView): Insights | null {
  const starts = cycleStarts(view.transactions, view.simDate);
  const cycleStart = starts.at(-1);
  if (!cycleStart) return null;
  const ctx = categorizeContext(view);
  const spends = view.transactions.filter(isSpending).map((t) => ({ t, c: categorize(t, ctx) }));
  type Spend = (typeof spends)[number];
  const day = diffDays(view.simDate, cycleStart) + 1;
  const windows: [ISODate, ISODate][] = [];
  for (let i = Math.max(0, starts.length - 1 - INSIGHTS.maxCycles); i < starts.length - 1; i++) {
    const same = addDays(starts[i], day - 1);
    const last = addDays(starts[i + 1], -1);
    windows.push([starts[i], same < last ? same : last]);
  }
  const now = spends.filter((x) => x.t.date >= cycleStart);
  const usualOf = (match: (x: Spend) => boolean) =>
    windows.length < INSIGHTS.minCycles ? null : Math.round(median(windows.map(([a, b]) => sum(spends.filter((x) => x.t.date >= a && x.t.date <= b && match(x)).map((x) => x.t)))));

  const categories = [...new Set(now.map((x) => x.c))]
    .map((category) => {
      const mine = now.filter((x) => x.c === category).map((x) => x.t);
      return { category, spent: sum(mine), usual: usualOf((x) => x.c === category), count: countPayments(mine) };
    })
    .sort((a, b) => b.spent - a.spent);

  const changeFor = (label: Change["label"], match: (x: Spend) => boolean): Change[] => {
    const mine = now.filter(match).map((x) => x.t);
    const spent = sum(mine);
    const usual = usualOf(match);
    if (usual === null || spent - usual < INSIGHTS.minChange || (usual > 0 && spent / usual < INSIGHTS.minRatio)) return [];
    const by = new Map<string, number>();
    for (const t of mine) by.set(t.counterparty, (by.get(t.counterparty) ?? 0) + t.amount);
    const top = [...by].sort((a, b) => b[1] - a[1])[0][0];
    const weekendSpend = sum(mine.filter((t) => [0, 6].includes(weekday(t.date))));
    return [
      {
        label,
        spent,
        usual,
        times: usual > 0 ? (spent / usual >= 10 ? Math.round(spent / usual) : Math.round((spent / usual) * 10) / 10) : null,
        count: countPayments(mine),
        weekend: mine.length >= 3 && weekendSpend >= spent * 0.6,
        topMerchant: top,
        topMerchantCount: countPayments(mine.filter((t) => t.counterparty === top)),
      },
    ];
  };
  const rise = (c: Change) => c.spent - c.usual;
  const changes = CHOSEN.flatMap((c) => {
    const all = changeFor(c, (x) => x.c === c);
    if (c !== "Food and dining" || !all[0]) return all;
    // name the delivery apps when they are most of the rise
    const delivery = changeFor("Food delivery", (x) => x.c === c && FOOD_DELIVERY.test(x.t.counterparty));
    return delivery[0] && rise(delivery[0]) >= rise(all[0]) * 0.6 ? delivery : all;
  })
    .sort((a, b) => rise(b) - rise(a))
    .slice(0, INSIGHTS.maxChanges);

  const profile = incomeProfile(view.transactions, view.simDate);
  const nextIncome =
    forecastIncome(profile, view.transactions, view.simDate, addDays(view.simDate, 45))
      .map((i) => i.date)
      .sort()[0] ?? null;
  return {
    cycleStart,
    day,
    categories,
    changes,
    total: sum(now.map((x) => x.t)),
    safeToSpend: safeToSpend(view).safe,
    nextIncome,
    daysLeft: nextIncome ? diffDays(nextIncome, view.simDate) : null,
  };
}
