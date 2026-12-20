// Spending categories. Rules over the payee's name, the channel, the AutoPay type, the
// regular payments the AI detected, and the user's own corrections and history.
// The simulator's internal spend label is deliberately NOT used: a real app would not have it.

import type { MandateType, Transaction } from "../sim/types";
import type { CommitmentKind } from "./detectCommitments";

export const CATEGORIES = [
  "Food and dining",
  "Groceries",
  "Shopping",
  "Travel and transport",
  "Entertainment",
  "Health",
  "Utilities",
  "Education",
  "Housing (rent)",
  "EMIs and loans",
  "Investments (SIP)",
  "Insurance",
  "Personal transfers",
  "Income",
  "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];
export const isCategory = (s: unknown): s is Category => CATEGORIES.includes(s as Category);

/** Categories a user can pick for a payment (Income is worked out, not picked). */
export const PICKABLE = CATEGORIES.filter((c) => c !== "Income");

const NAME_RULES: [RegExp, Category][] = [
  [/school|college|tuition|academy|university|vidya|coaching/i, "Education"],
  [/pharmacy|pharma|hospital|clinic|medical|apollo|1mg|diagnostic|dental/i, "Health"],
  [/insurance|suraksha|\blic\b|premium/i, "Insurance"],
  [/mutual fund|\bsip\b|zerodha|groww/i, "Investments (SIP)"],
  [/\bloan|finance|finserv|\bemi\b|credit card bill/i, "EMIs and loans"],
  [/electric|bescom|water board|\bgas\b|broadband|\bwifi\b|fibernet|recharge|prepaid|postpaid|airtel|\bjio\b/i, "Utilities"],
  [/netflix|hotstar|spotify|prime video|bookmyshow|cinema|pvr|inox|gaming/i, "Entertainment"],
  [/bigbasket|zepto|blinkit|instamart|supermarket|provision|kirana|grocer|fresh|reliance smart|dmart|\bmart\b|dairy|nandini/i, "Groceries"],
  [/swiggy|zomato|restaurant|cafe|chai|coffee|udupi|foods?\b|brewpub|\bpub\b|biryani|bakery|hotel|kitchen|dhaba|pizza/i, "Food and dining"],
  [/fuel|petrol|metro|uber|\bola\b|rapido|irctc|railway|ksrtc|redbus|indigo|makemytrip|\btrip\b|toll|parking|travels?\b|resort|stay/i, "Travel and transport"],
  [/amazon|flipkart|myntra|ajio|decathlon|croma|meesho|store|mall|fashion|silks|jewel|electronics|furniture|ikea/i, "Shopping"],
];
const BY_MANDATE: Record<MandateType, Category> = { EMI: "EMIs and loans", SIP: "Investments (SIP)", insurance: "Insurance", utility: "Utilities", subscription: "Entertainment" };
const BY_COMMITMENT: Record<CommitmentKind, Category> = { rent: "Housing (rent)", house_help: "Other", family_support: "Personal transfers", other: "Personal transfers" };

export type CategorizeContext = {
  fixes: Record<string, string>;
  mandateTypes: Map<string, MandateType>;
  /** counterparty -> kind, for detected regular payments the user has not rejected */
  commitments: Map<string, CommitmentKind>;
};

/** Money moving between the user's own pots, or repaying a bridge whose payment was already counted. */
export const isInternal = (t: Transaction) => t.category === "wallet_topup" || t.category === "goal_topup" || t.category === "goal_withdraw" || t.category === "bridge_repayment";

/** Real money spent: successful debits, without moves between the user's own pots. */
export const isSpending = (t: Transaction) => t.direction === "debit" && t.status === "success" && !isInternal(t);

const byName = (name: string): Category | undefined => NAME_RULES.find(([re]) => re.test(name))?.[1];

export function categorize(t: Transaction, ctx: CategorizeContext): Category {
  if (isInternal(t) || t.category === "bounce_charge") return "Other";
  const fixed = ctx.fixes[t.counterparty];
  if (isCategory(fixed)) return fixed;
  if (t.direction === "credit") {
    // a refund belongs where the purchase was; money from a person is a transfer; the rest is income
    if (t.category === "refund") return byName(t.counterparty) ?? "Other";
    return t.channel === "upi_person" ? "Personal transfers" : "Income";
  }
  const type = t.mandateId ? ctx.mandateTypes.get(t.mandateId) : undefined;
  if (type) return BY_MANDATE[type];
  if (t.channel === "upi_person") {
    const kind = ctx.commitments.get(t.counterparty);
    return kind ? BY_COMMITMENT[kind] : "Personal transfers";
  }
  return byName(t.counterparty) ?? "Other";
}
