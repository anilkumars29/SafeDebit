// Things the user did on the phone: payments, split requests, savings goals, category
// corrections. Stored in Supabase (user_actions) and replayed by the simulator, so both
// screens always compute the same world. A PIN is never part of an action.

import type { ISODate } from "../sim/dates";

/** Rupees per action: a demo ceiling that also rejects junk rows (the demo table is open) */
export const MAX_ACTION = 200_000;

export type PaymentPayload = {
  to: string;
  vpa?: string;
  amount: number;
  note?: string;
  /** set when the payment settles an AutoPay due by hand */
  bill?: { mandateId: string; dueDate: ISODate };
  /** rupees of kept-aside money the user agreed to use in the SECOND confirmation; 0 = everyday money only */
  allowKept: number;
};
export type SplitPayload = { title: string; total: number; mine: number; requests: { name: string; vpa?: string; amount: number }[] };
export type GoalCreatePayload = { goalId: string; name: string; target: number; deadline: ISODate };
export type GoalMovePayload = { goalId: string; amount: number; /** income cycle the suggestion belonged to */ cycle?: string };
export type GoalSkipPayload = { goalId: string; cycle: string };
export type CategoryFixPayload = { counterparty: string; category: string };

type Base = { key: string; date: ISODate };
export type UserAction = Base &
  (
    | { kind: "payment"; payload: PaymentPayload }
    | { kind: "split"; payload: SplitPayload }
    | { kind: "goal_create"; payload: GoalCreatePayload }
    | { kind: "goal_topup"; payload: GoalMovePayload }
    | { kind: "goal_skip"; payload: GoalSkipPayload }
    | { kind: "goal_withdraw"; payload: GoalMovePayload }
    | { kind: "category_fix"; payload: CategoryFixPayload }
  );
export type ActionKind = UserAction["kind"];

/** What the simulator did with an action on its day. */
export type ActionResult = {
  action: UserAction;
  ok: boolean;
  /** why it was not done */
  reason?: "not_enough" | "kept_money" | "no_goal" | "reserve_first";
  /** payments: rupees that came out of kept-aside money (0 = none) */
  kept?: number;
  /** payments: the part of `kept` taken from the wallet reserve */
  fromReserve?: number;
};

const money = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= MAX_ACTION;
const str = (s: unknown, max = 80) => typeof s === "string" && s.trim().length > 0 && s.length <= max;
const date = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Reject anything malformed: a bad row must never reach the simulator. */
export function isValidAction(a: UserAction): boolean {
  if (!str(a.key, 200) || !date(a.date) || !a.payload || typeof a.payload !== "object") return false;
  switch (a.kind) {
    case "payment": {
      const p = a.payload;
      return str(p.to) && money(p.amount) && Number.isInteger(p.allowKept) && p.allowKept >= 0 && (!p.bill || (str(p.bill.mandateId) && date(p.bill.dueDate)));
    }
    case "split": {
      const p = a.payload;
      return str(p.title) && money(p.total) && Number.isInteger(p.mine) && p.mine >= 0 && Array.isArray(p.requests) && p.requests.length > 0 && p.requests.every((r) => str(r.name) && money(r.amount)) && p.mine + p.requests.reduce((s, r) => s + r.amount, 0) === p.total;
    }
    case "goal_create":
      return str(a.payload.goalId) && str(a.payload.name) && Number.isInteger(a.payload.target) && a.payload.target > 0 && a.payload.target <= 10_000_000 && date(a.payload.deadline);
    case "goal_topup":
    case "goal_withdraw":
      return str(a.payload.goalId) && money(a.payload.amount);
    case "goal_skip":
      return str(a.payload.goalId) && str(a.payload.cycle);
    case "category_fix":
      return str(a.payload.counterparty) && str(a.payload.category);
    default:
      return false;
  }
}

type Row = { id: number; action_key: string; sim_date: string; kind: string; payload: unknown };

/** Database rows -> actions, in the one order both screens and the server use: day, then id. */
export function toActions(rows: Row[]): UserAction[] {
  return [...rows]
    .sort((a, b) => a.sim_date.localeCompare(b.sim_date) || a.id - b.id)
    .map((r) => ({ key: r.action_key, date: r.sim_date, kind: r.kind, payload: r.payload }) as UserAction)
    .filter(isValidAction);
}
