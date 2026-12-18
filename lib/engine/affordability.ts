// Safe EMI check for a requested new mandate. Deterministic, no AI.

import { addDays, addMonths, monthOf, type ISODate } from "../sim/dates";
import type { Mandate, Persona, Transaction } from "../sim/types";
import { DEFAULT_CONFIG, type EngineConfig } from "./config";

export type AutopayRequest = { payee: string; type: string; amount: number; frequency: string; dueDay: number; tenureMonths?: number };

export type KnownHandPaid = { payee: string; vpa?: string; amount: number; months: number };

export type AffordabilityResult = {
  verdict: "safe" | "stretch" | "unsafe";
  requested: number;
  safeEmi: number;
  incomeFloor: number;
  incomeShare: number; // requested / income floor
  existingEmis: number;
  commitments: number;
  essentials: number;
  knownHandPaid: KnownHandPaid[];
  reasons: string[];
};

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const percentile = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const idx = (s.length - 1) * p;
  const lo = Math.floor(idx);
  return s[lo] + (s[Math.ceil(idx)] - s[lo]) * (idx - lo);
};

/** Simple deterministic rule: UPI-to-person payments to the same payee, similar amount (±10%), in each of the last 3 months. */
export function detectRecurringTransfers(txs: Transaction[], months: string[]): KnownHandPaid[] {
  const byPayee = new Map<string, Transaction[]>();
  for (const t of txs) {
    if (t.channel !== "upi_person" || t.direction !== "debit" || t.status !== "success") continue;
    if (!months.includes(monthOf(t.date))) continue;
    const list = byPayee.get(t.counterparty) ?? [];
    list.push(t);
    byPayee.set(t.counterparty, list);
  }
  const out: KnownHandPaid[] = [];
  for (const [payee, list] of byPayee) {
    const perMonth = months.map((m) => list.filter((t) => monthOf(t.date) === m).reduce((s, t) => s + t.amount, 0));
    if (perMonth.some((v) => v === 0)) continue;
    const med = median(perMonth);
    if (perMonth.every((v) => Math.abs(v - med) <= med * 0.1) && med >= 1000) out.push({ payee, vpa: list[0].vpa, amount: Math.round(med), months: months.length });
  }
  return out;
}

const isEssential = (t: Transaction) =>
  t.category === "groceries" ||
  (t.category === "travel" && /fuel|petrol/i.test(t.counterparty)) ||
  (t.category === "shopping" && /recharge/i.test(t.counterparty));

export function checkAffordability(
  req: AutopayRequest,
  ctx: { asOf: ISODate; persona: Persona; mandates: Mandate[]; transactions: Transaction[] },
  cfg: EngineConfig = DEFAULT_CONFIG,
): AffordabilityResult {
  const a = cfg.affordability;
  const thisMonth = monthOf(ctx.asOf);
  const months = Array.from({ length: a.lookbackMonths }, (_, i) => addMonths(thisMonth, -(i + 1)));
  const since = addDays(ctx.asOf, -120);
  const hist = ctx.transactions.filter((t) => t.date > since && t.date <= ctx.asOf);
  const inMonths = hist.filter((t) => months.includes(monthOf(t.date)));

  // income floor
  let incomeFloor: number;
  const salaries = inMonths.filter((t) => t.category === "salary" && t.direction === "credit" && t.status === "success");
  if (ctx.persona.income.kind === "salary" && salaries.length) {
    incomeFloor = median(salaries.map((t) => t.amount)); // typical net salary
  } else {
    const monthlyIncome = months.map((m) => inMonths.filter((t) => monthOf(t.date) === m && t.direction === "credit" && (t.category === "payout" || t.category === "salary")).reduce((s, t) => s + t.amount, 0));
    incomeFloor = percentile(monthlyIncome, 0.25); // irregular income: 25th percentile
  }

  // commitments
  const monthlyMandate = (m: Mandate) => {
    const amt = m.amount.kind === "fixed" ? m.amount.value : m.amount.typical;
    return m.frequency === "yearly" ? amt / 12 : amt;
  };
  const existingEmis = ctx.mandates.filter((m) => m.type === "EMI").reduce((s, m) => s + monthlyMandate(m), 0);
  const declared = ctx.mandates.reduce((s, m) => s + monthlyMandate(m), 0);
  const knownHandPaid = detectRecurringTransfers(inMonths, months);
  const commitments = declared + knownHandPaid.reduce((s, h) => s + h.amount, 0);

  // essentials: groceries, utilities, fuel, recharges (median month)
  const essentials = median(
    months.map(
      (m) =>
        inMonths.filter((t) => monthOf(t.date) === m && t.direction === "debit" && t.status === "success" && isEssential(t)).reduce((s, t) => s + t.amount, 0) +
        ctx.mandates.filter((x) => x.type === "utility").reduce((s, x) => s + monthlyMandate(x), 0),
    ),
  );

  const byShare = a.maxEmiShareOfIncome * incomeFloor - existingEmis;
  const byBudget = incomeFloor - commitments - essentials - a.bufferPct * incomeFloor;
  const safeEmi = Math.max(0, Math.floor(Math.min(byShare, byBudget) / 100) * 100);
  const verdict = req.amount <= safeEmi ? "safe" : req.amount <= safeEmi * a.stretchMultiple ? "stretch" : "unsafe";
  const incomeShare = incomeFloor > 0 ? req.amount / incomeFloor : 1;

  const spare = Math.max(0, Math.round(byBudget));
  const reasons = [
    `Your income floor is ${inr(incomeFloor)} a month; ${inr(commitments)} already goes to AutoPays${knownHandPaid.length ? `, rent and other regular transfers` : ""}, and essentials take about ${inr(essentials)}.`,
    verdict === "safe"
      ? `A ${inr(req.amount)} EMI fits: you can safely take on up to ${inr(safeEmi)} a month.`
      : `This EMI needs ${inr(req.amount)} a month (${Math.round(incomeShare * 100)}% of income), but only about ${inr(spare)} is free after a 10% safety buffer.`,
  ];
  if (verdict !== "safe") reasons.push(`A safe EMI for you is up to ${inr(safeEmi)} a month: try a longer tenure or a smaller amount.`);

  return { verdict, requested: req.amount, safeEmi, incomeFloor: Math.round(incomeFloor), incomeShare, existingEmis, commitments: Math.round(commitments), essentials: Math.round(essentials), knownHandPaid, reasons };
}
