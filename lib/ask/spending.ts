// Ask SafeDebit: questions about past spending. The language model only says WHICH subject and
// WHICH period; the sums are done here, on the same transactions the History tab shows.

import { addDays, addMonths, firstDay, lastDay, monthOf, weekday, type ISODate } from "../sim/dates";
import type { SimView } from "../sim";
import type { Transaction } from "../sim/types";
import { CATEGORIES, categorize, isSpending, type Category } from "../ai/categorize";
import { categorizeContext, countPayments, FOOD_DELIVERY } from "../ai/insights";
import { cycleStarts } from "../ai/spendingPace";
import { CATEGORY_NAME, monthName, num, spokenDate, type Lang } from "../voice/templates";
import type { ToolResult } from "./tools";

export const PERIODS = ["today", "yesterday", "this_week", "last_week", "this_month", "last_month", "this_cycle", "last_cycle", "last_3_months", "last_6_months"] as const;

type Text = Record<Lang, string>;
type Range = { from: ISODate; to: ISODate; label: Text; running: boolean };
const L = (en: string, hi: string, kn: string): Text => ({ en, hi, kn });

export function periodRange(view: SimView, period: unknown): Range {
  const t = view.simDate;
  const ym = monthOf(t);
  const monday = addDays(t, -((weekday(t) + 6) % 7));
  const month = (m: string): Range => ({
    from: firstDay(m),
    to: m === ym ? t : lastDay(m),
    label: L(`in ${monthName("en", m)}`, `${monthName("hi", m)} में`, `${monthName("kn", m)} ನಲ್ಲಿ`),
    running: m === ym,
  });
  const full = (n: number): Range => ({
    from: firstDay(addMonths(ym, -n)),
    to: lastDay(addMonths(ym, -1)),
    label: L(`in the last ${n} full months`, `पिछले ${n} पूरे महीनों में`, `ಕಳೆದ ${n} ಪೂರ್ಣ ತಿಂಗಳುಗಳಲ್ಲಿ`),
    running: false,
  });
  const starts = cycleStarts(view.transactions, t);
  const cyc = starts.at(-1) ?? firstDay(ym);
  switch (period) {
    case "today":
      return { from: t, to: t, label: L("today", "आज", "ಇಂದು"), running: true };
    case "yesterday":
      return { from: addDays(t, -1), to: addDays(t, -1), label: L("yesterday", "कल", "ನಿನ್ನೆ"), running: false };
    case "this_week":
      return { from: monday, to: t, label: L("this week", "इस हफ़्ते", "ಈ ವಾರ"), running: true };
    case "last_week":
      return { from: addDays(monday, -7), to: addDays(monday, -1), label: L("last week", "पिछले हफ़्ते", "ಕಳೆದ ವಾರ"), running: false };
    case "last_month":
      return month(addMonths(ym, -1));
    case "this_cycle":
      return { from: cyc, to: t, label: L(`since your income on ${spokenDate(cyc, "en")}`, `${spokenDate(cyc, "hi")} की आय के बाद से`, `${spokenDate(cyc, "kn")} ರ ಆದಾಯದ ನಂತರ`), running: true };
    case "last_cycle": {
      const prev = starts.at(-2) ?? addDays(cyc, -30);
      const to = addDays(cyc, -1);
      return {
        from: prev,
        to,
        label: L(`between ${spokenDate(prev, "en")} and ${spokenDate(to, "en")}`, `${spokenDate(prev, "hi")} से ${spokenDate(to, "hi")} के बीच`, `${spokenDate(prev, "kn")} ರಿಂದ ${spokenDate(to, "kn")} ರ ನಡುವೆ`),
        running: false,
      };
    }
    case "last_3_months":
      return full(3);
    case "last_6_months":
      return full(6);
    default:
      return typeof period === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(period) && period <= ym ? month(period) : month(ym);
  }
}

export type Subject =
  | { kind: "all" }
  | { kind: "category"; category: Category }
  | { kind: "delivery" }
  | { kind: "payee"; name: string; match: (t: Transaction) => boolean }
  | { kind: "unknown"; text: string };

const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const ALIASES: [RegExp, Category][] = [
  [/^(food|dining|eating out|restaurants?|food and dining)$/, "Food and dining"],
  [/^(grocery|groceries)$/, "Groceries"],
  [/^shopping$/, "Shopping"],
  [/^(travel|transport|fuel|petrol|cabs?|travel and transport)$/, "Travel and transport"],
  [/^(entertainment|movies|subscriptions?)$/, "Entertainment"],
  [/^(health|medical|medicines?)$/, "Health"],
  [/^(utilities|utility|bills?|electricity|recharges?)$/, "Utilities"],
  [/^(education|school|fees)$/, "Education"],
  [/^(rent|housing|housing rent)$/, "Housing (rent)"],
  [/^(emis?|loans?|emis and loans)$/, "EMIs and loans"],
  [/^(sips?|investments?|investments sip)$/, "Investments (SIP)"],
  [/^insurance$/, "Insurance"],
  [/^(transfers?|friends|people|personal transfers)$/, "Personal transfers"],
  [/^other$/, "Other"],
];

/** What the user means: a category, a merchant or person they have paid, "food delivery", or everything. */
export function resolveSubject(view: SimView, text: unknown): Subject {
  const q = typeof text === "string" ? clean(text) : "";
  if (!q) return typeof text === "string" && text.trim() ? { kind: "unknown", text: text.trim().slice(0, 40) } : { kind: "all" };
  if (/^(all|everything|total|overall|anything)$/.test(q)) return { kind: "all" };
  if (/^(food delivery|delivery|online food|food orders?)$/.test(q)) return { kind: "delivery" };
  const exact = CATEGORIES.find((c) => clean(c) === q) ?? ALIASES.find(([re]) => re.test(q))?.[1];
  if (exact && exact !== "Income") return { kind: "category", category: exact };
  const names = [...new Set(view.transactions.filter((t) => t.direction === "debit").map((t) => t.counterparty))];
  const same = names.filter((n) => clean(n) === q);
  const found = same.length ? same : names.filter((n) => ` ${clean(n)} `.includes(` ${q} `) || (q.length >= 4 && clean(n).startsWith(q)));
  if (found.length) return { kind: "payee", name: found.length === 1 ? found[0] : String(text).trim(), match: (t) => found.includes(t.counterparty) };
  return { kind: "unknown", text: String(text).trim().slice(0, 40) };
}

const DELIVERY = L("food delivery", "फ़ूड डिलीवरी", "ಫುಡ್ ಡೆಲಿವರಿ");
const EVERYTHING = L("everything", "सब कुछ", "ಎಲ್ಲದಕ್ಕೂ");
function subjectName(s: Subject, lang: Lang): string {
  if (s.kind === "category") return CATEGORY_NAME[lang][s.category];
  if (s.kind === "delivery") return DELIVERY[lang];
  if (s.kind === "payee") return s.name;
  return s.kind === "unknown" ? s.text : EVERYTHING[lang];
}

function pick(view: SimView, s: Subject, r: Range): Transaction[] {
  const ctx = categorizeContext(view);
  const match = (t: Transaction) => {
    if (s.kind === "all") return true;
    if (s.kind === "category") return categorize(t, ctx) === s.category;
    if (s.kind === "delivery") return FOOD_DELIVERY.test(t.counterparty);
    return s.kind === "payee" && s.match(t);
  };
  return view.transactions.filter((t) => isSpending(t) && t.date >= r.from && t.date <= r.to && match(t));
}
const sum = (xs: Transaction[]) => xs.reduce((a, t) => a + t.amount, 0);

function notFound(tool: ToolResult["tool"], s: Subject): ToolResult {
  const n = subjectName(s, "en");
  return {
    tool,
    facts: { found: "no", subject: n },
    mustInclude: [],
    fallback: L(`I couldn't find any payments to "${n}" in your history.`, `मुझे आपके लेन-देन में "${n}" को कोई भुगतान नहीं मिला।`, `ನಿಮ್ಮ ವಹಿವಾಟಿನಲ್ಲಿ "${n}" ಗೆ ಯಾವುದೇ ಪಾವತಿ ಸಿಗಲಿಲ್ಲ.`),
  };
}

function spent(tool: ToolResult["tool"], view: SimView, s: Subject, period: unknown): ToolResult {
  if (s.kind === "unknown") return notFound(tool, s);
  const r = periodRange(view, period);
  const txs = pick(view, s, r);
  const amount = num(sum(txs));
  const count = countPayments(txs);
  const far = r.running ? L(" so far", " अब तक", " ಇಲ್ಲಿಯವರೆಗೆ") : L("", "", "");
  const all = s.kind === "all";
  const on = L(all ? "in total" : `on ${subjectName(s, "en")}`, all ? "कुल" : `${subjectName(s, "hi")} पर`, all ? "ಒಟ್ಟು" : `${subjectName(s, "kn")} ಗೆ`);
  return {
    tool,
    facts: { subject: subjectName(s, "en"), period: r.label.en + far.en, totalSpent: amount, payments: String(count) },
    mustInclude: count ? [amount, String(count)] : [],
    fallback: count
      ? L(
          `You ${s.kind === "payee" ? "paid" : "spent"} ₹${amount} ${s.kind === "payee" ? `to ${s.name}` : on.en} ${r.label.en}${far.en}, in ${count} payment${count === 1 ? "" : "s"}.`,
          `आपने ${r.label.hi}${far.hi} ${on.hi} ₹${amount} खर्च किए, ${count} भुगतान में।`,
          `ನೀವು ${r.label.kn}${far.kn} ${on.kn} ₹${amount} ಖರ್ಚು ಮಾಡಿದ್ದೀರಿ, ${count} ಪಾವತಿಗಳಲ್ಲಿ.`,
        )
      : L(`You haven't spent anything ${all ? "" : `${on.en} `}${r.label.en}${far.en}.`, `आपने ${r.label.hi}${far.hi} ${on.hi} कुछ खर्च नहीं किया।`, `ನೀವು ${r.label.kn}${far.kn} ${on.kn} ಏನೂ ಖರ್ಚು ಮಾಡಿಲ್ಲ.`),
  };
}

export const spendByCategory = (view: SimView, category: unknown, period: unknown) => spent("spendByCategory", view, resolveSubject(view, category), period);

export function transactionsFor(view: SimView, query: unknown, period: unknown): ToolResult {
  const s = resolveSubject(view, query);
  const base = spent("transactionsFor", view, s, period);
  const txs = s.kind === "unknown" ? [] : pick(view, s, periodRange(view, period));
  const last = txs.at(-1);
  if (!last) return base;
  const amt = num(last.amount);
  const who = s.kind === "payee" ? L("", "", "") : L(` to ${last.counterparty}`, ` ${last.counterparty} को`, ` ${last.counterparty} ಗೆ`);
  return {
    ...base,
    facts: { ...base.facts, latestAmount: amt, latestDate: spokenDate(last.date, "en"), latestTo: last.counterparty },
    list: txs
      .slice(-8)
      .reverse()
      .map((t) => ({ date: t.date, name: t.counterparty, amount: t.amount })),
    fallback: L(
      `${base.fallback.en} The latest was ₹${amt}${who.en} on ${spokenDate(last.date, "en")}.`,
      `${base.fallback.hi} सबसे हाल का ${spokenDate(last.date, "hi")} को${who.hi} ₹${amt} था।`,
      `${base.fallback.kn} ಇತ್ತೀಚಿನದು ${spokenDate(last.date, "kn")} ರಂದು${who.kn} ₹${amt}.`,
    ),
  };
}

export function compareSpending(view: SimView, category: unknown, periodA: unknown, periodB: unknown): ToolResult {
  const s = resolveSubject(view, category);
  if (s.kind === "unknown") return notFound("compareSpending", s);
  const [ra, rb] = [periodRange(view, periodA), periodRange(view, periodB)];
  const [a, b] = [sum(pick(view, s, ra)), sum(pick(view, s, rb))];
  const diff = num(Math.abs(a - b));
  const part = ra.running !== rb.running;
  const note = part ? L(" One of the two isn't finished yet.", " इनमें से एक अवधि अभी पूरी नहीं हुई है।", " ಇವುಗಳಲ್ಲಿ ಒಂದು ಅವಧಿ ಇನ್ನೂ ಮುಗಿದಿಲ್ಲ.") : L("", "", "");
  const name = subjectName(s, "en");
  return {
    tool: "compareSpending",
    facts: {
      subject: name,
      first: `₹${num(a)} ${ra.label.en}`,
      second: `₹${num(b)} ${rb.label.en}`,
      difference: diff,
      firstIs: a > b ? "higher" : a < b ? "lower" : "the same",
      ...(part ? { note: "one of the two periods is not finished yet" } : {}),
    },
    mustInclude: [num(a), num(b)],
    fallback: L(
      `${name[0].toUpperCase()}${name.slice(1)}: ₹${num(a)} ${ra.label.en} and ₹${num(b)} ${rb.label.en}. ${a === b ? "That is the same." : `That is ₹${diff} ${a > b ? "more" : "less"}.`}${note.en}`,
      `${subjectName(s, "hi")}: ${ra.label.hi} ₹${num(a)} और ${rb.label.hi} ₹${num(b)}। ${a === b ? "यानी बराबर।" : `यानी ₹${diff} ${a > b ? "ज़्यादा" : "कम"}।`}${note.hi}`,
      `${subjectName(s, "kn")}: ${ra.label.kn} ₹${num(a)} ಮತ್ತು ${rb.label.kn} ₹${num(b)}. ${a === b ? "ಅಂದರೆ ಸಮಾನ." : `ಅಂದರೆ ₹${diff} ${a > b ? "ಹೆಚ್ಚು" : "ಕಡಿಮೆ"}.`}${note.kn}`,
    ),
  };
}

export function topMerchants(view: SimView, period: unknown): ToolResult {
  const r = periodRange(view, period);
  const by = new Map<string, number>();
  for (const t of pick(view, { kind: "all" }, r)) {
    if (t.mandateId || (t.channel !== "upi_merchant" && t.channel !== "card")) continue;
    by.set(t.counterparty, (by.get(t.counterparty) ?? 0) + t.amount);
  }
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const facts: Record<string, string> = { period: r.label.en };
  top.forEach(([n, a], i) => (facts[`top${i + 1}`] = `${n} ₹${num(a)}`));
  const list = top.map(([n, a]) => `${n} ₹${num(a)}`).join(", ");
  return {
    tool: "topMerchants",
    facts,
    mustInclude: top.map(([, a]) => num(a)),
    fallback: top.length
      ? L(`Where you spent the most ${r.label.en}: ${list}.`, `${r.label.hi} आपने सबसे ज़्यादा यहाँ खर्च किया: ${list}।`, `${r.label.kn} ನೀವು ಹೆಚ್ಚು ಖರ್ಚು ಮಾಡಿದ್ದು: ${list}.`)
      : L(`No shop payments ${r.label.en}.`, `${r.label.hi} किसी दुकान को भुगतान नहीं हुआ।`, `${r.label.kn} ಯಾವುದೇ ಅಂಗಡಿಗೆ ಪಾವತಿ ಇಲ್ಲ.`),
  };
}

/** The last few payments the user made themselves (not AutoPay). */
export function recentPayments(view: SimView): ToolResult {
  const txs = view.transactions
    .filter((t) => isSpending(t) && !t.mandateId && t.category !== "bounce_charge")
    .slice(-5)
    .reverse();
  const facts: Record<string, string> = {};
  txs.forEach((t, i) => (facts[`payment${i + 1}`] = `${t.counterparty} ₹${num(t.amount)} on ${spokenDate(t.date, "en")}`));
  const list = (lang: Lang) =>
    txs
      .slice(0, 3)
      .map((t) => `${t.counterparty} ₹${num(t.amount)} (${spokenDate(t.date, lang)})`)
      .join(", ");
  return {
    tool: "showPayments",
    facts,
    mustInclude: txs.slice(0, 3).map((t) => num(t.amount)),
    list: txs.map((t) => ({ date: t.date, name: t.counterparty, amount: t.amount })),
    fallback: txs.length
      ? L(`Your latest payments: ${list("en")}.`, `आपके हाल के भुगतान: ${list("hi")}।`, `ನಿಮ್ಮ ಇತ್ತೀಚಿನ ಪಾವತಿಗಳು: ${list("kn")}.`)
      : L("No payments yet.", "अभी तक कोई भुगतान नहीं।", "ಇನ್ನೂ ಯಾವುದೇ ಪಾವತಿ ಇಲ್ಲ."),
  };
}

// ---------------------------------------------------------------------------
// Follow-up questions
// ---------------------------------------------------------------------------
export type Turn = { tool: string; args: Record<string, unknown> };
const SUBJECT_KEY: Record<string, string> = { spendByCategory: "category", compareSpending: "category", transactionsFor: "query" };
export const isSpendingTool = (tool: string) => tool in SUBJECT_KEY || tool === "topMerchants";

/**
 * "How much on Swiggy last month?" then "What about this month?": whatever the second question
 * leaves out (subject or period) comes from the first. Done in code, so it never depends on the model.
 */
export function keepSubject(prev: Turn | null | undefined, next: Turn): Turn {
  if (!prev || !isSpendingTool(prev.tool) || !isSpendingTool(next.tool)) return next;
  const args = { ...next.args };
  const key = SUBJECT_KEY[next.tool];
  const prevSubject = prev.args[SUBJECT_KEY[prev.tool]];
  if (key && !args[key] && prevSubject) args[key] = prevSubject;
  const prevPeriod = prev.args.period ?? prev.args.periodA;
  if (next.tool !== "compareSpending") {
    if (!args.period && prevPeriod) args.period = prevPeriod;
  } else if (prevPeriod) {
    if (!args.periodA && args.periodB !== prevPeriod) args.periodA = prevPeriod;
    else if (!args.periodB && args.periodA !== prevPeriod) args.periodB = prevPeriod;
  }
  return { tool: next.tool, args };
}
