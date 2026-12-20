// "Safe to spend": the one rule used by the phone, Ask SafeDebit, payments and goals.

import { addDays, type ISODate } from "../sim/dates";
import { RESERVE } from "./config";
import type { DueStatus } from "./simulateOn";

/** Bank money that is free once the living floor, kept rent and any projected shortfall are left alone. */
export function safeNow(x: { bank: number; earmarked: number; statuses: Pick<DueStatus, "date" | "status" | "shortfall">[]; date: ISODate; end: ISODate }): number {
  const until = addDays(x.date, 30) < x.end ? addDays(x.date, 30) : x.end;
  const short = x.statuses.filter((s) => s.date > x.date && s.date <= until && s.status === "at_risk").reduce((s, u) => s + u.shortfall, 0);
  return Math.max(0, x.bank - RESERVE.livingFloor - x.earmarked - short);
}
