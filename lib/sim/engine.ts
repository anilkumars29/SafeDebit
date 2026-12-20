// Deterministic day-by-day money simulator: the world WITHOUT SafeDebit.
//
// Each day applies, in order:
//   1. credits (salary, payouts, refunds that land, one-off credits)
//   2. hand-paid commitments (UPI to a person, no mandate)
//   3. everyday spends (one-off purchases, then discretionary spends)
//   4. mandate executions (retries first, then by priority). A mandate fails
//      when the bank balance is below the amount: a bounce charge is levied
//      and the mandate is retried once, 3 days later.
//
// Discretionary spending is adaptive: each day the spender looks at the next
// balance anchor (a month-end savings target, or a scenario-defined balance
// on a key date) and spends a weighted share of what is left over after known
// commitments. Weekends and festivals get bigger shares. This keeps 6+ months
// of history realistic while letting scenarios land exactly where the story
// needs them, with no randomness leaking between runs.

import { festivalOn } from "./calendar";
import { addDays, addMonths, dateIn, eachDay, lastDay, monthOf, monthsBetween, weekday, type ISODate } from "./dates";
import { pickMerchant, TYPICAL } from "./merchants";
import { rng, roundTo, type Rng } from "./rng";
import type { ActionResult, PaymentPayload, UserAction } from "../actions/types";
import type {
  Anchor,
  DayRecord,
  HandPaidCommitment,
  Mandate,
  MandateDue,
  MandateExecution,
  OneOff,
  SpendProfile,
  Transaction,
  WorldRun,
  WorldSpec,
} from "./types";

/** ILLUSTRATIVE value: real mandate-return charges vary by bank (often 250-750 + GST). */
export const BOUNCE_CHARGE = 500;
export const RETRY_AFTER_DAYS = 3;
const GUARD_DAYS = 7; // a prudent spender keeps a week's known commitments aside
const MIN_SPEND = 60;
const BANK = "Bank charges: mandate return";

type Flow = Omit<Transaction, "id" | "date" | "status">;
type Job = { m: Mandate; amount: number; dueDate: ISODate };

export function mandateAmount(spec: WorldSpec, m: Mandate, ym: string): number {
  const override = spec.mandateAmountOverrides?.[`${m.id}@${ym}`];
  if (override != null) return override;
  if (m.amount.kind === "fixed") return m.amount.value;
  const r = rng(spec.seed, `amt:${m.id}:${ym}`);
  const { typical, min, max } = m.amount;
  const season = /electric|power/i.test(m.payee) ? ELECTRICITY_SEASON[Number(ym.slice(5)) - 1] : 1;
  return Math.min(max, Math.max(min, roundTo(typical * season * r.range(0.85, 1.15), 10)));
}

/** Electricity bills peak in the Indian summer (Mar-Jun). Illustrative month-of-year multipliers, Jan..Dec. */
export const ELECTRICITY_SEASON = [0.9, 0.95, 1.1, 1.3, 1.35, 1.1, 0.95, 0.95, 0.95, 1.0, 0.9, 0.9];

export function isDueIn(m: Mandate, ym: string): boolean {
  if (m.startMonth && ym < m.startMonth) return false;
  if (m.frequency === "yearly") return Number(ym.slice(5)) === m.dueMonth;
  return true;
}

function splitSpend(total: number, r: Rng, profile: SpendProfile): Flow[] {
  const out: Flow[] = [];
  let rem = total;
  while (rem >= MIN_SPEND && out.length < 5) {
    let kind = r.weighted(profile.mix);
    let amt = Math.round(TYPICAL[kind] * r.range(0.45, 1.7));
    if (out.length === 4 || amt > rem || rem - amt < MIN_SPEND) amt = rem;
    if (amt > TYPICAL[kind] * 3 && kind !== "shopping") kind = "shopping"; // big leftovers look like a purchase
    out.push({ amount: amt, direction: "debit", ...pickMerchant(kind, r) });
    rem -= amt;
  }
  return out;
}

/** A payment made on the phone, as it appears in the bank statement. */
export function paymentFlow(p: PaymentPayload): Flow {
  return p.bill
    ? { amount: p.amount, direction: "debit", category: "bill_payment", counterparty: p.to, channel: "upi_merchant", mandateId: p.bill.mandateId, note: p.note ?? "Paid by hand before the due date" }
    : { amount: p.amount, direction: "debit", category: "transfer", counterparty: p.to, channel: "upi_person", ...(p.vpa ? { vpa: p.vpa } : {}), ...(p.note ? { note: p.note } : {}) };
}

function handPaidFlow(c: HandPaidCommitment): Flow {
  return {
    amount: c.amount,
    direction: "debit",
    category: "transfer", // deliberately looks like any other UPI transfer
    counterparty: c.payee,
    vpa: c.vpa,
    channel: "upi_person",
  };
}

/**
 * `actions`: payments the user made on the phone. They leave the bank at the end of their
 * day; without SafeDebit nothing checks them against the dues ahead.
 */
export function runWorld(spec: WorldSpec, actions: UserAction[] = []): WorldRun {
  const { seed, persona } = spec;
  // Schedule one month past the end so budgeting always sees the next pay-cycle anchor
  // (and "upcoming dues" near the end of the run are known).
  const schedEnd = lastDay(addMonths(monthOf(spec.end), 1));
  const sched = eachDay(spec.start, schedEnd);
  const idx = new Map(sched.map((d, i) => [d, i]));
  const months = monthsBetween(spec.start, schedEnd);

  const credits = new Map<ISODate, Flow[]>();
  const hand = new Map<ISODate, HandPaidCommitment[]>();
  const oneOffDebits = new Map<ISODate, OneOff[]>();
  const dues = new Map<ISODate, Job[]>();
  const retries = new Map<ISODate, Job[]>();
  const push = <T>(map: Map<ISODate, T[]>, d: ISODate, v: T) => {
    if (!idx.has(d)) return;
    const list = map.get(d);
    if (list) list.push(v);
    else map.set(d, [v]);
  };

  // ---- income ------------------------------------------------------------
  const inc = persona.income;
  if (inc.kind === "salary") {
    for (const ym of months) {
      push(credits, dateIn(ym, inc.moved?.[ym] ?? inc.payDay), {
        amount: inc.amount,
        direction: "credit",
        category: "salary",
        counterparty: inc.employer,
        channel: "bank_transfer",
        note: "Salary credit",
      });
    }
  } else if (inc.kind === "weekly") {
    for (const d of sched) {
      if (weekday(d) !== inc.weekday) continue;
      const amount = inc.fixed?.[d] ?? roundTo(rng(seed, `pay:${d}`).range(inc.min, inc.max), 10);
      push(credits, d, { amount, direction: "credit", category: "payout", counterparty: inc.payer, channel: "bank_transfer", note: "Weekly partner payout" });
    }
  } else {
    for (const d of sched) {
      const wd = weekday(d);
      if (wd === inc.closedWeekday) continue;
      const boost = (festivalOn(d) ? 1.6 : 1) * (wd === 6 ? 1.25 : 1);
      const amount = roundTo(rng(seed, `sales:${d}`).range(inc.min, inc.max) * boost, 10);
      push(credits, d, { amount, direction: "credit", category: "payout", counterparty: inc.payer, channel: "upi_merchant", note: "Shop QR settlement" });
    }
  }

  for (const rf of spec.refunds) {
    push(credits, rf.actualDate, {
      amount: rf.expectedAmount,
      direction: "credit",
      category: "refund",
      counterparty: rf.merchant,
      channel: "upi_merchant",
      note: `Refund ${rf.id}`,
    });
  }

  for (const o of spec.oneOffs) {
    if (o.direction === "credit") {
      const { date: _date, ...flow } = o;
      void _date;
      push(credits, o.date, flow);
    } else push(oneOffDebits, o.date, o);
  }

  // ---- hand-paid commitments ------------------------------------------------
  for (const c of spec.handPaid) {
    for (const ym of months) {
      const day = c.fixedDays?.[ym] ?? rng(seed, `hp:${c.id}:${ym}`).int(c.dayFrom, c.dayTo);
      push(hand, dateIn(ym, day), c);
    }
  }

  // ---- mandates ------------------------------------------------------------
  const allDues: MandateDue[] = [];
  for (const m of spec.mandates) {
    for (const ym of months) {
      if (!isDueIn(m, ym)) continue;
      const date = dateIn(ym, m.dueDay);
      const amount = mandateAmount(spec, m, ym);
      push(dues, date, { m, amount, dueDate: date });
      if (idx.has(date)) allDues.push({ mandateId: m.id, date, amount });
    }
  }
  allDues.sort((a, b) => a.date.localeCompare(b.date));

  // ---- anchors -----------------------------------------------------------------
  // Soft savings targets sit at the end of each pay cycle: the day before a
  // salaried user's usual pay day, or the calendar month end for gig/shop income.
  const anchorMap = new Map<ISODate, Anchor>();
  const cycleEnd = (ym: string) => (inc.kind !== "salary" || inc.payDay === 1 ? lastDay(ym) : dateIn(ym, inc.payDay - 1));
  for (const ym of months) {
    const d = cycleEnd(ym);
    if (!idx.has(d)) continue;
    const target = roundTo(rng(seed, `end:${ym}`).range(spec.monthEnd[0], spec.monthEnd[1]), 10);
    anchorMap.set(d, { date: d, balance: target, hard: false });
  }
  for (const a of spec.anchors) if (idx.has(a.date)) anchorMap.set(a.date, a);
  const anchors = [...anchorMap.values()].sort((a, b) => a.date.localeCompare(b.date));

  // ---- per-day weights and known flows ---------------------------------------
  const weight = sched.map((d) => {
    let w = rng(seed, `w:${d}`).range(0.55, 1.45);
    const wd = weekday(d);
    if (wd === 0 || wd === 6) w *= 1.5;
    if (festivalOn(d)) w *= 2.2;
    else if (festivalOn(addDays(d, 1))) w *= 1.5;
    return w;
  });
  const sum = <T>(list: T[] | undefined, f: (x: T) => number) => (list ?? []).reduce((s, x) => s + f(x), 0);
  const inflow = sched.map((d) => sum(credits.get(d), (c) => c.amount));
  const outHand = sched.map((d) => sum(hand.get(d), (c) => c.amount));
  const outOne = sched.map((d) => sum(oneOffDebits.get(d), (o) => o.amount));
  const outMandate = sched.map((d) => sum(dues.get(d), (j) => j.amount));
  const retryOut = sched.map(() => 0);

  // ---- day loop ------------------------------------------------------------------
  const txs: Transaction[] = [];
  const execs: MandateExecution[] = [];
  const days: DayRecord[] = [];
  let bal = persona.openingBalance;
  let pendingCharges = 0;
  let seq = 0;
  let ai = 0;
  const results: ActionResult[] = [];
  const paidByPhone = new Map<string, ISODate>(); // regular hand-paid payee -> day paid on the phone instead
  const settled = new Set<string>(); // `${mandateId}@${dueDate}` paid by hand

  for (const d of eachDay(spec.start, spec.end)) {
    const si = idx.get(d)!;
    const open = bal;
    let cr = 0;
    let db = 0;
    let fails = 0;
    const record = (f: Flow, status: Transaction["status"] = "success") => {
      txs.push({ id: `${persona.id}-${d.replaceAll("-", "")}-${String(++seq).padStart(5, "0")}`, date: d, status, ...f });
      if (status === "success") {
        if (f.direction === "credit") {
          bal += f.amount;
          cr += f.amount;
        } else {
          bal -= f.amount;
          db += f.amount;
        }
      }
    };

    // 1. credits
    const todaysCredits = credits.get(d) ?? [];
    for (const c of todaysCredits) record(c);
    if (todaysCredits.length && pendingCharges > 0 && bal > 0) {
      const rec = Math.min(pendingCharges, bal);
      record({ amount: rec, direction: "debit", category: "bounce_charge", counterparty: BANK, channel: "bank_transfer", note: "Recovery of earlier return charges" });
      pendingCharges -= rec;
    }

    // 2. hand-paid commitments
    for (const c of (hand.get(d) ?? []).filter((c) => monthOf(paidByPhone.get(c.payee) ?? "") !== monthOf(d))) record(handPaidFlow(c), bal >= c.amount ? "success" : "failed");

    // 3. everyday spends
    while (anchors[ai].date < d) ai++;
    const a = anchors[ai];
    const aIdx = idx.get(a.date)!;
    let committed = 0;
    let wsum = 0;
    for (let k = si; k <= aIdx; k++) {
      if (k > si) committed += outHand[k] - inflow[k];
      committed += outOne[k];
      if (k < aIdx) committed += outMandate[k] + retryOut[k];
      wsum += weight[k];
    }
    const share = ((bal - committed - a.balance) * weight[si]) / wsum;
    // Prudence guard: keep the next week's known commitments aside. On a hard
    // anchor the mandates due ON the anchor day are left exposed: that is the
    // shortfall the scenario is about.
    let cum = 0;
    let reserve = 0;
    for (let k = si; k <= Math.min(si + GUARD_DAYS, aIdx); k++) {
      if (k > si) cum += outHand[k] - inflow[k];
      cum += outOne[k];
      if (!(a.hard && k === aIdx)) cum += outMandate[k] + retryOut[k];
      reserve = Math.max(reserve, cum);
    }
    const cap = Math.min(bal - outOne[si], bal - reserve);
    const spend = Math.floor(Math.max(0, Math.min(share, cap)));

    for (const o of oneOffDebits.get(d) ?? []) {
      const { date: _date, ...flow } = o;
      void _date;
      record(flow, bal >= o.amount ? "success" : "failed");
    }
    if (spend >= MIN_SPEND) for (const f of splitSpend(spend, rng(seed, `sp:${d}`), spec.spend)) record(f);

    // 4. mandate executions
    const jobs = [
      ...(retries.get(d) ?? []).map((j) => ({ ...j, attempt: 2 as const })),
      ...(dues.get(d) ?? []).filter((j) => !settled.has(`${j.m.id}@${j.dueDate}`)).map((j) => ({ ...j, attempt: 1 as const })),
    ].sort((p, q) => p.m.priority - q.m.priority || q.attempt - p.attempt);

    for (const job of jobs) {
      const ok = bal >= job.amount;
      execs.push({
        id: `${job.m.id}-${d}-${job.attempt}`,
        mandateId: job.m.id,
        type: job.m.type,
        payee: job.m.payee,
        dueDate: job.dueDate,
        date: d,
        attempt: job.attempt,
        amount: job.amount,
        balanceBefore: bal,
        status: ok ? "success" : "failed",
      });
      record(
        {
          amount: job.amount,
          direction: "debit",
          category: "mandate",
          counterparty: job.m.payee,
          channel: "mandate",
          mandateId: job.m.id,
          note: `${job.m.method === "enach" ? "e-NACH" : "UPI AutoPay"} ${job.m.type}${job.attempt === 2 ? " (retry)" : ""}`,
        },
        ok ? "success" : "failed",
      );
      if (ok) continue;

      fails++;
      if (bal >= BOUNCE_CHARGE) {
        record({ amount: BOUNCE_CHARGE, direction: "debit", category: "bounce_charge", counterparty: BANK, channel: "bank_transfer", mandateId: job.m.id, note: `Return charge: ${job.m.payee}` });
      } else {
        pendingCharges += BOUNCE_CHARGE; // recovered from the next credit
      }
      if (job.attempt === 1) {
        const rd = addDays(d, RETRY_AFTER_DAYS);
        push(retries, rd, { m: job.m, amount: job.amount, dueDate: job.dueDate });
        const ri = idx.get(rd);
        if (ri !== undefined) retryOut[ri] += job.amount;
      }
    }

    // 5. what the user did on the phone today
    for (const a of actions) {
      if (a.date !== d) continue;
      if (a.kind !== "payment") {
        results.push({ action: a, ok: a.kind === "split" }); // goals need SafeDebit
        continue;
      }
      const ok = bal >= a.payload.amount;
      record(paymentFlow(a.payload), ok ? "success" : "failed");
      results.push(ok ? { action: a, ok, kept: 0, fromReserve: 0 } : { action: a, ok, reason: "not_enough" });
      if (!ok) continue;
      if (spec.handPaid.some((h) => h.payee === a.payload.to && a.payload.amount >= h.amount)) paidByPhone.set(a.payload.to, d);
      const { bill } = a.payload;
      const due = bill && dues.get(bill.dueDate)?.find((j) => j.m.id === bill.mandateId);
      if (bill && due && bill.dueDate > d && a.payload.amount >= due.amount) {
        settled.add(`${bill.mandateId}@${bill.dueDate}`);
        outMandate[idx.get(bill.dueDate)!] -= due.amount;
      }
    }

    days.push({ date: d, open, close: bal, credits: cr, debits: db, failures: fails, pending: pendingCharges });
  }

  const events = spec.events.filter((e) => e.date >= spec.start && e.date <= spec.end);
  return { spec, days, transactions: txs, executions: execs, events, dues: allDues.filter((x) => !settled.has(`${x.mandateId}@${x.date}`)), ...(results.length ? { actions: results } : {}) };
}
