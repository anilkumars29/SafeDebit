// Payments by voice or text. The language model only fills in the fields of `Intent`.
// Everything else (who that is, how much is safe, shares, dates) is worked out here.

import type { SimView } from "../sim";
import type { ISODate } from "../sim/dates";
import { safeToSpend } from "../ask/tools";
import { RESERVE } from "../engine/config";
import { allocate } from "../engine/priority";
import { deadlineFrom, monthlyNeeded } from "../goals/plan";

/** "Can I buy this?" Nothing is bought: the phone shows the Afford Check. */
export type AffordIntent = { kind: "affordability_check"; item?: string; amount?: number; /** an EMI, not a one-time price */ monthly?: boolean };
export type Intent = PayIntent | AffordIntent;
export type PayIntent =
  | { kind: "send"; recipient?: string; amount?: number; note?: string }
  | { kind: "bill"; biller?: string }
  | { kind: "split"; total?: number; people?: string[]; note?: string }
  | { kind: "goal"; name?: string; target?: number; months?: number; month?: number; year?: number };

export type Contact = { name: string; vpa?: string; times: number; lastPaid: ISODate; lastAmount: number; kind?: string };
export type Biller = { mandateId: string; name: string; type: string; due?: { date: ISODate; amount: number } };

/** People this user has paid before, most often first. Nobody else can be paid. */
export function contactsOf(view: SimView): Contact[] {
  const out = new Map<string, Contact>();
  const kinds = new Map<string, string>((view.safedebit?.detected ?? []).map((c) => [c.counterparty, c.kind]));
  for (const t of view.transactions) {
    if (t.channel !== "upi_person" || t.direction !== "debit" || t.status !== "success") continue;
    const c = out.get(t.counterparty);
    out.set(t.counterparty, { name: t.counterparty, kind: kinds.get(t.counterparty), vpa: t.vpa ?? c?.vpa, times: (c?.times ?? 0) + 1, lastPaid: t.date, lastAmount: t.amount });
  }
  return [...out.values()].sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));
}

/** Companies the user already pays by AutoPay, with the next amount if one is due in the next 30 days. */
export function billersOf(view: SimView): Biller[] {
  const all = new Map([...view.run.spec.mandates, ...view.upcoming.map((u) => u.mandate)].map((m) => [m.id, m]));
  return [...all.values()].map((m) => {
    const next = view.upcoming.find((u) => u.mandate.id === m.id && !u.retry && u.status !== "paused");
    const exact = next && view.run.dues.find((d) => d.mandateId === m.id && d.date === next.date);
    return { mandateId: m.id, name: m.payee, type: m.type, due: next && exact ? { date: next.date, amount: exact.amount } : undefined };
  });
}

export type Match<T> = { status: "one"; item: T } | { status: "ask"; why: "many" | "unclear" | "missing"; options: T[] };

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
const similar = (n: string, w: string) => n.length >= 3 && w.length >= 3 && (n.startsWith(w) || w.startsWith(n) || distance(n, w) <= (w.length >= 6 ? 2 : 1));

/** Only an exact name, or one whole word of exactly one name, counts as sure. A near miss is always asked about. */
export function matchName<T extends { name: string }>(items: T[], query: string | undefined): Match<T> {
  const q = words(query ?? "");
  if (!q.length) return { status: "ask", why: query?.trim() ? "unclear" : "missing", options: items.slice(0, 6) };
  const full = items.filter((i) => words(i.name).join(" ") === q.join(" "));
  if (full.length === 1) return { status: "one", item: full[0] };
  const part = items.filter((i) => q.every((w) => words(i.name).includes(w)));
  if (part.length === 1) return { status: "one", item: part[0] };
  if (part.length > 1) return { status: "ask", why: "many", options: part };
  const near = items.filter((i) => q.some((w) => words(i.name).some((n) => similar(n, w))));
  return { status: "ask", why: "unclear", options: near.length ? near : items.slice(0, 6) };
}

const KIND_WORDS: [RegExp, string][] = [
  [/^(my )?(house )?(rent|landlord|landlady|house owner|owner)$/i, "rent"],
  [/^(my )?(maid|house help|cook|helper)$/i, "house_help"],
];
export function matchContact(view: SimView, query: string | undefined): Match<Contact> {
  const contacts = contactsOf(view);
  const kind = KIND_WORDS.find(([re]) => re.test((query ?? "").trim()))?.[1];
  const byKind = kind ? contacts.filter((c) => c.kind === kind) : [];
  if (byKind.length === 1) return { status: "one", item: byKind[0] };
  return matchName(contacts, query);
}

const BILL_WORDS: [RegExp, (b: Biller) => boolean][] = [
  [/electric|current|power|bescom/i, (b) => /electric|power|bescom/i.test(b.name)],
  [/insurance|premium/i, (b) => b.type === "insurance"],
  [/\bemi\b|loan/i, (b) => b.type === "EMI"],
  [/\bsip\b|mutual fund/i, (b) => b.type === "SIP"],
  [/broadband|internet|wifi/i, (b) => /broadband|fiber|internet|wifi/i.test(b.name)],
];
export function matchBiller(view: SimView, query: string | undefined): Match<Biller> {
  const billers = billersOf(view);
  const q = (query ?? "").replace(/\b(my|bill|the|pay)\b/gi, " ").trim();
  const rule = BILL_WORDS.find(([re]) => re.test(q));
  const hits = rule ? billers.filter(rule[1]) : [];
  if (hits.length === 1) return { status: "one", item: hits[0] };
  if (hits.length > 1) return { status: "ask", why: "many", options: hits };
  return matchName(billers, q);
}

// ---------------------------------------------------------------------------
// Is it safe to pay?
// ---------------------------------------------------------------------------
export type KeptFor = { label: "due"; payee: string; type: string; date: ISODate } | { label: "regular"; payee: string; kind: string; date: ISODate } | { label: "cushion" };
export type PaymentCheck = {
  verdict: "safe" | "uses_kept" | "impossible";
  amount: number;
  /** most that can be paid without touching kept money */
  safe: number;
  /** kept-aside rupees this payment would use */
  kept: number;
  /** the part of `kept` that comes out of the wallet reserve */
  fromReserve: number;
  fromBank: number;
  /** the part of `kept` still in the bank: the everyday cushion and money kept for rent */
  bankKept: number;
  /** what the reserve part and the bank part were kept for */
  reserveFor?: KeptFor;
  bankFor?: KeptFor;
};

/** SafeDebit's own check, from the same figures the phone shows. */
export function checkPayment(view: SimView, amount: number): PaymentCheck {
  const sd = view.safedebit?.active ? view.safedebit : undefined;
  const { safe, earmarked, shortfalls } = safeToSpend(view);
  const reserve = sd?.reserve ?? 0;
  const fromReserve = Math.max(0, amount - view.balance);
  const kept = Math.max(0, amount - safe);
  const out: PaymentCheck = { verdict: "safe", amount, safe, kept, fromReserve, fromBank: amount - fromReserve, bankKept: kept - fromReserve };
  if (fromReserve > reserve) return { ...out, verdict: "impossible" };
  if (!kept) return out;
  out.verdict = "uses_kept";
  if (fromReserve) out.reserveFor = dueThatLoses(view, reserve, fromReserve);
  if (out.bankKept) {
    const short = shortfalls > 0 ? view.upcoming.find((u) => u.status === "at_risk") : undefined;
    const rent = earmarked > 0 ? sd?.commitments.find((c) => c.nextDate) : undefined;
    const offDue = sd ? undefined : view.upcoming[0]; // SafeDebit off: the bank itself must hold the next due
    const due = short ?? offDue;
    // the cushion is taken first; only what goes beyond it touches a due or the rent
    const beyond = out.bankKept > RESERVE.livingFloor;
    if (beyond && due) out.bankFor = { label: "due", payee: due.mandate.payee, type: due.mandate.type, date: due.date };
    else if (beyond && rent) out.bankFor = { label: "regular", payee: rent.counterparty, kind: rent.kind, date: rent.nextDate! };
    else out.bankFor = { label: "cushion" };
  }
  return out;
}

/** Which due loses its cover when `taken` leaves the reserve? The engine's own allocation decides. */
function dueThatLoses(view: SimView, reserve: number, taken: number): KeptFor {
  const dues = view.upcoming
    .filter((u) => u.status !== "paused")
    .map((u) => ({ key: `${u.mandate.id}@${u.date}`, mandateId: u.mandate.id, payee: u.mandate.payee, type: u.mandate.type, priority: u.mandate.priority, date: u.date, amount: u.amount }));
  const cover = (money: number) => allocate([{ from: view.simDate, amount: money, source: "reserve" }], dues);
  const [before, after] = [cover(reserve), cover(reserve - taken)];
  const byPriority = [...dues].sort((a, b) => a.priority - b.priority || a.date.localeCompare(b.date));
  const due = byPriority.find((d) => before.get(d.key)!.shortfall === 0 && after.get(d.key)!.shortfall > 0) ?? byPriority.find((d) => after.get(d.key)!.covered < before.get(d.key)!.covered);
  return due ? { label: "due", payee: due.payee, type: due.type, date: due.date } : { label: "cushion" };
}

// ---------------------------------------------------------------------------
// Splitting a bill and setting a goal
// ---------------------------------------------------------------------------
/** Equal shares in whole rupees. Any leftover rupees stay with the user, so nobody is over-asked. */
export function splitShares(total: number, others: number): { each: number; mine: number } {
  const each = Math.floor(total / (others + 1));
  return { each, mine: total - each * others };
}

export type GoalDraft = { name: string; target: number; deadline: ISODate; monthly: number };
export function goalDraft(today: ISODate, i: Extract<Intent, { kind: "goal" }>): { ok: true; goal: GoalDraft } | { ok: false; missing: "target" | "deadline"; name: string } {
  const raw = (i.name ?? "").trim().slice(0, 40) || "My goal";
  const name = raw[0].toUpperCase() + raw.slice(1);
  if (!i.target || i.target < 100) return { ok: false, missing: "target", name };
  const deadline = deadlineFrom(today, i);
  if (!deadline) return { ok: false, missing: "deadline", name };
  return { ok: true, goal: { name, target: i.target, deadline, monthly: monthlyNeeded(i.target, 0, today, deadline) } };
}

// ---------------------------------------------------------------------------
// Trusting an amount the model read out of a sentence
// ---------------------------------------------------------------------------
const toAscii = (s: string) => s.replace(/[०-९೦-೯]/g, (c) => String((c.charCodeAt(0) % 16) - 6)); // both scripts put zero at ...6
const SCALE: [RegExp, number][] = [
  [/^\s*(k\b|thousand|hazaar|hazar|हज़ार|हजार|ಸಾವಿರ)/i, 1000],
  [/^\s*(lakhs?|lacs?|लाख|ಲಕ್ಷ)/i, 100_000],
  [/^\s*(hundred|सौ|ನೂರು)/i, 100],
];
/** Every amount written in digits in the user's own words ("2,400", "5k", "30 ಸಾವಿರ"). */
export function amountsIn(text: string): number[] {
  const s = toAscii(text);
  return [...s.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => {
    const scale = SCALE.find(([re]) => re.test(s.slice(m.index + m[0].length)))?.[1] ?? 1;
    return Math.round(Number(m[0].replace(/,/g, "")) * scale);
  });
}
/** False when the model's amount is not in the user's own words: the app then asks the user to check it. */
export const amountIsSaid = (amount: number | undefined, text: string) => amount === undefined || amountsIn(text).includes(amount);

/** Turn the model's tool call into an Intent: wrong types and impossible numbers are dropped, not trusted. */
export function toIntent(tool: string, args: Record<string, unknown>): Intent | null {
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : undefined);
  const label = (v: unknown) => text(v)?.replace(/^./, (c) => c.toUpperCase());
  const whole = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && Math.round(v) > 0 && Math.round(v) <= max ? Math.round(v) : undefined);
  switch (tool) {
    case "sendMoney":
      return { kind: "send", recipient: text(args.recipient), amount: whole(args.amount, 200_000), note: label(args.note) };
    case "payBill":
      return { kind: "bill", biller: text(args.biller) };
    case "splitBill":
      return { kind: "split", total: whole(args.total, 200_000), people: Array.isArray(args.people) ? args.people.flatMap((p) => text(p) ?? []).filter((p) => !/^(me|myself|i|self)$/i.test(p)).slice(0, 10) : [], note: label(args.note) };
    case "createGoal":
      return { kind: "goal", name: text(args.name), target: whole(args.target, 10_000_000), months: whole(args.months, 120), month: whole(args.month, 12), year: whole(args.year, 2100) };
    case "affordability_check":
      return { kind: "affordability_check", item: text(args.item), amount: whole(args.amount, 10_000_000), ...(args.monthly === true ? { monthly: true } : {}) };
    default:
      return null;
  }
}
