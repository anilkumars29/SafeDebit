// SafeDebit events: what the engine tells the user. Every event carries a short
// plain-English message for the phone (voice comes in Phase 7).

import type { ISODate } from "../sim/dates";

export const SD_EVENT_TYPES = [
  "autopays_moved",
  "reserve_topped_up",
  "shortfall_predicted",
  "bridge_offered",
  "bridge_accepted",
  "bridge_declined",
  "bridge_not_eligible",
  "bridge_repaid",
  "sip_pause_suggested",
  "date_move_suggested",
  "plan_accepted",
  "plan_declined",
  "autopay_check_result",
  "mandate_paid_from_reserve",
  "mandate_failed",
  "commitment_detected",
  "spending_pace", // added by lib/sim after the engine has finished; never read by the engine
] as const;
export type SdEventType = (typeof SD_EVENT_TYPES)[number];

export type SdEvent = {
  date: ISODate;
  type: SdEventType;
  message: string;
  /** stage for shortfall alerts: "T-3", "T-1", "pre_debit_notice" */
  stage?: string;
  /** links to a decision, when one is needed */
  decisionKey?: string;
  payload?: Record<string, unknown>;
};

export const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function shortDay(iso: ISODate) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}

const label = (type: string) => ({ EMI: "EMI", insurance: "insurance premium", utility: "bill", SIP: "SIP", subscription: "subscription" })[type] ?? type;

export const msg = {
  moved: (n: number) => `You moved ${n} AutoPay${n === 1 ? "" : "s"} to your Paytm Wallet. SafeDebit will now keep money aside for them.`,
  toppedUp: (amount: number, reserve: number, target: number) =>
    reserve >= target
      ? `${inr(amount)} kept safe for your upcoming dues. Your reserve is fully funded at ${inr(reserve)}.`
      : `${inr(amount)} kept safe for your dues. Your reserve is ${inr(reserve)}, ${inr(target - reserve)} short of what's needed.`,
  shortfall: (stage: string, type: string, payee: string, amount: number, short: number, dueDate: ISODate) =>
    stage === "pre_debit_notice"
      ? `Pre-debit notice: ${payee} will debit ${inr(amount)} tomorrow. Your reserve is ${inr(short)} short.`
      : stage === "T-1"
        ? `Tomorrow your ${inr(amount)} ${label(type)} to ${payee} is due and you're ${inr(short)} short.`
        : `Heads up: your ${inr(amount)} ${label(type)} to ${payee} is due on ${shortDay(dueDate)} and your reserve is ${inr(short)} short.`,
  bridgeOffered: (amount: number, fee: number, payee: string, type: string) =>
    `We can pay ${inr(amount)} of your ${label(type)} directly to ${payee}. Fee ${inr(fee)}, repaid automatically from your next income.`,
  bridgeAccepted: (amount: number, payee: string) => `Bridge accepted. ${inr(amount)} will be paid straight to ${payee} on the due date.`,
  bridgeDeclined: (payee: string) => `Bridge declined. We'll look for another way to protect your payment to ${payee}.`,
  bridgeNotEligible: (reason: string) => `A bridge isn't available right now: ${reason}`,
  bridgeRepaid: (amount: number) => `Bridge of ${inr(amount)} repaid from your income. You're all clear.`,
  sipPause: (type: string, amount: number, payee: string) =>
    `Pause your ${inr(amount)} ${label(type)} (${payee}) for this month to keep your EMI safe? It restarts next month.`,
  dateMove: (type: string, amount: number, from: ISODate, to: ISODate, why?: string) =>
    `Move your ${inr(amount)} ${label(type)} from ${shortDay(from)} to ${shortDay(to)}, after your next income?${why ? ` ${why}` : ""}`,
  planAccepted: (what: string) => `Done: ${what}.`,
  planDeclined: (what: string) => `Okay, we won't ${what}.`,
  paidFromReserve: (type: string, amount: number, payee: string, bridge: number) =>
    bridge > 0
      ? `${inr(amount)} ${label(type)} to ${payee} paid: ${inr(amount - bridge)} from your reserve and ${inr(bridge)} by the Postpaid bridge.`
      : `${inr(amount)} ${label(type)} to ${payee} paid from your SafeDebit reserve.`,
  failed: (type: string, amount: number, payee: string) => `Your ${inr(amount)} ${label(type)} to ${payee} could not be paid.`,
};
