// Priority order and the "least damage plan".
// Pay order when money is short: EMI, insurance, utility, SIP, subscription.
// Never silently skip an EMI or insurance premium.

import { addDays, type ISODate } from "../sim/dates";
import type { MandateType } from "../sim/types";

export const PRIORITY_ORDER: MandateType[] = ["EMI", "insurance", "utility", "SIP", "subscription"];

export type DueItem = {
  key: string; // `${mandateId}@${dueDate}` (stable across date moves)
  mandateId: string;
  payee: string;
  type: MandateType;
  priority: number;
  date: ISODate; // current execution date (after any move)
  amount: number;
  /** approved bridge earmarked for this due */
  bridge?: number;
};

export type Fund = { from: ISODate; amount: number; source: "reserve" | "income" };

export type Coverage = { covered: number; shortfall: number };

/**
 * Allocate money to dues by priority. Each due may only use funds available on
 * or before its date; higher-priority dues take the latest usable funds first,
 * leaving earlier money for earlier, lower-priority dues where possible.
 */
export function allocate(funds: Fund[], dues: DueItem[]): Map<string, Coverage> {
  const pool = funds.map((f) => ({ ...f, left: f.amount })).sort((a, b) => b.from.localeCompare(a.from));
  const out = new Map<string, Coverage>();
  const order = [...dues].sort((a, b) => a.priority - b.priority || a.date.localeCompare(b.date));
  for (const d of order) {
    let need = d.amount - Math.min(d.amount, d.bridge ?? 0);
    for (const f of pool) {
      if (need <= 0) break;
      if (f.from > d.date || f.left <= 0) continue;
      const take = Math.min(f.left, need);
      f.left -= take;
      need -= take;
    }
    out.set(d.key, { covered: d.amount - need, shortfall: need });
  }
  return out;
}

export type PlanAction =
  | { kind: "sip_pause"; due: DueItem; reason: string }
  | { kind: "date_move"; due: DueItem; newDate: ISODate; reason: string }
  | { kind: "bridge_needed"; due: DueItem; shortfall: number }
  | { kind: "no_fix"; due: DueItem; shortfall: number; reason: string };

/**
 * For each due at risk within the action window, propose the least damaging fix:
 * - SIP / subscription: pause it for this month (frees money for higher priorities)
 * - utility: move the date to just after the next income (<= maxMoveDays)
 * - EMI / insurance: needs a bridge (the caller checks eligibility and falls back
 *   to a date move via `dateMoveFor`)
 */
export function leastDamagePlan(
  atRisk: { due: DueItem; shortfall: number }[],
  inflows: Fund[],
  maxMoveDays: number,
  /** money that must arrive before a moved date (shortfall plus margins) */
  needFor: (shortfall: number) => number = (s) => s,
): PlanAction[] {
  const actions: PlanAction[] = [];
  for (const { due, shortfall } of atRisk) {
    if (due.type === "SIP" || due.type === "subscription") {
      actions.push({ kind: "sip_pause", due, reason: `Pausing this ${due.type === "SIP" ? "SIP" : "subscription"} for one month keeps money for higher-priority dues.` });
    } else if (due.type === "utility") {
      const newDate = dateMoveFor(due, needFor(shortfall), inflows, maxMoveDays);
      if (newDate) actions.push({ kind: "date_move", due, newDate, reason: "Your next income lands before the new date." });
      else actions.push({ kind: "no_fix", due, shortfall, reason: "No income is expected soon enough to move this bill." });
    } else {
      actions.push({ kind: "bridge_needed", due, shortfall });
    }
  }
  return actions;
}

/** Earliest date within maxMoveDays after the due by which expected income covers `needed`. */
export function dateMoveFor(due: DueItem, needed: number, inflows: Fund[], maxMoveDays: number): ISODate | null {
  let cum = 0;
  for (let k = 1; k <= maxMoveDays; k++) {
    const day = addDays(due.date, k);
    cum += inflows.filter((f) => f.from === day).reduce((s, f) => s + f.amount, 0);
    if (cum >= needed) return day;
  }
  return null;
}
