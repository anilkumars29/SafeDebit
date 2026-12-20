// "Ask SafeDebit" tools: deterministic answers computed from the same SimView the
// phone shows. The language model only picks a tool and phrases the result; it never
// does money math. Every number it may say is in `facts`, already formatted.

import { RESERVE } from "../engine/config";
import type { SimView, UpcomingDue } from "../sim";
import { num, type Lang } from "../voice/templates";
import { compareSpending, recentPayments, spendByCategory, topMerchants, transactionsFor } from "./spending";

export type ToolName = "canISpend" | "nextDues" | "willDuePass" | "reserveStatus" | "spendByCategory" | "compareSpending" | "topMerchants" | "transactionsFor" | "showPayments";

export type ToolResult = {
  tool: ToolName;
  /** formatted values the answer must use verbatim */
  facts: Record<string, string>;
  /** numbers that MUST appear in the final answer (checked after the LLM phrases it) */
  mustInclude: string[];
  /** deterministic answer used if the LLM is unavailable or changes a number */
  fallback: Record<Lang, string>;
  /** rows to show under the answer */
  list?: { date: string; name: string; amount: number }[];
};

const dateStr = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]}`;
};
const typeName = (u: UpcomingDue) => (u.mandate.type === "utility" ? "bill" : u.mandate.type === "insurance" ? "insurance premium" : u.mandate.type);

/** Money free to spend now without putting any upcoming due or kept-aside payment at risk. */
export function safeToSpend(view: SimView, byDate?: string) {
  const sd = view.safedebit;
  const until = byDate ?? view.horizon.end;
  const shortfalls = view.upcoming.filter((u) => u.date <= until && (u.status === "at_risk" || u.status === undefined)).reduce((s, u) => s + (u.status === "at_risk" ? (u.shortfall ?? 0) : 0), 0);
  // SafeDebit OFF: nothing is reserved, so the bank must still hold every due before `until`
  const offDues = sd ? 0 : view.upcoming.filter((u) => u.date <= until).reduce((s, u) => s + u.amount, 0);
  const earmarked = sd?.earmarked ?? 0;
  const safe = Math.max(0, view.balance - RESERVE.livingFloor - earmarked - shortfalls - offDues);
  return { safe, bank: view.balance, earmarked, shortfalls, offDues, floor: RESERVE.livingFloor };
}

export function canISpend(view: SimView, amount: number, byDate?: string): ToolResult {
  const s = safeToSpend(view, byDate);
  const ok = amount <= s.safe;
  const facts = { amount: num(amount), safeToSpend: num(s.safe), bank: num(s.bank), keptForDues: num(view.safedebit?.reserve ?? 0), keptForRent: num(s.earmarked), verdict: ok ? "yes" : "no" };
  return {
    tool: "canISpend",
    facts,
    mustInclude: [facts.amount, facts.safeToSpend],
    fallback: {
      en: ok
        ? `Yes. You can spend ₹${facts.amount}. You can safely spend up to ₹${facts.safeToSpend} without putting any due at risk.`
        : `Not safely. ₹${facts.amount} is more than the ₹${facts.safeToSpend} you can spend without putting a due at risk.`,
      hi: ok ? `हाँ। आप ₹${facts.amount} खर्च कर सकते हैं। किसी भी किस्त को जोखिम में डाले बिना आप ₹${facts.safeToSpend} तक खर्च कर सकते हैं।` : `सुरक्षित नहीं। ₹${facts.amount} उस ₹${facts.safeToSpend} से ज़्यादा है जो आप बिना जोखिम के खर्च कर सकते हैं।`,
      kn: ok ? `ಹೌದು. ನೀವು ₹${facts.amount} ಖರ್ಚು ಮಾಡಬಹುದು. ಯಾವುದೇ ಪಾವತಿಗೆ ತೊಂದರೆ ಇಲ್ಲದೆ ₹${facts.safeToSpend} ವರೆಗೆ ಖರ್ಚು ಮಾಡಬಹುದು.` : `ಸುರಕ್ಷಿತವಲ್ಲ. ₹${facts.amount}, ತೊಂದರೆ ಇಲ್ಲದೆ ಖರ್ಚು ಮಾಡಬಹುದಾದ ₹${facts.safeToSpend} ಗಿಂತ ಹೆಚ್ಚು.`,
    },
  };
}

export function nextDues(view: SimView, count = 3): ToolResult {
  const list = view.upcoming.filter((u) => u.status !== "paused").slice(0, count);
  const facts: Record<string, string> = { count: String(list.length) };
  list.forEach((u, i) => {
    facts[`due${i + 1}`] = `${u.mandate.payee} ${typeName(u)} ₹${num(u.amount)} on ${dateStr(u.date)}${u.status ? ` (${u.status.replace("_", " ")})` : ""}`;
  });
  const lines = list.map((u) => `₹${num(u.amount)} ${typeName(u)} to ${u.mandate.payee} on ${dateStr(u.date)}`);
  return {
    tool: "nextDues",
    facts,
    mustInclude: list.map((u) => num(u.amount)),
    fallback: {
      en: list.length ? `Your next dues: ${lines.join("; ")}.` : "Nothing is due in the next 30 days.",
      hi: list.length ? `आपकी अगली किस्तें: ${lines.join("; ")}।` : "अगले 30 दिनों में कुछ देय नहीं है।",
      kn: list.length ? `ನಿಮ್ಮ ಮುಂದಿನ ಪಾವತಿಗಳು: ${lines.join("; ")}.` : "ಮುಂದಿನ 30 ದಿನಗಳಲ್ಲಿ ಯಾವುದೇ ಪಾವತಿ ಇಲ್ಲ.",
    },
  };
}

export function willDuePass(view: SimView, query?: string): ToolResult {
  const q = (query ?? "").toLowerCase();
  // asked about an EMI or SIP that isn't coming up: say so, never answer about another due
  if ((q === "emi" || q === "sip") && !view.upcoming.some((u) => u.mandate.type.toLowerCase() === q)) {
    const what = q.toUpperCase();
    return {
      tool: "willDuePass",
      facts: { found: "no", due: what, within: "30 days" },
      mustInclude: [],
      fallback: { en: `You have no ${what} due in the next 30 days.`, hi: `अगले 30 दिनों में आपकी कोई ${what} नहीं है।`, kn: `ಮುಂದಿನ 30 ದಿನಗಳಲ್ಲಿ ನಿಮಗೆ ಯಾವುದೇ ${what} ಇಲ್ಲ.` },
    };
  }
  const due =
    view.upcoming.find((u) => q && (u.mandate.payee.toLowerCase().includes(q) || u.mandate.type.toLowerCase() === q || typeName(u).toLowerCase().includes(q))) ??
    view.upcoming.find((u) => u.mandate.type === "EMI") ??
    view.upcoming[0];
  if (!due) {
    const none = { en: "You have no upcoming AutoPay in the next 30 days.", hi: "अगले 30 दिनों में कोई AutoPay नहीं है।", kn: "ಮುಂದಿನ 30 ದಿನಗಳಲ್ಲಿ ಯಾವುದೇ AutoPay ಇಲ್ಲ." };
    return { tool: "willDuePass", facts: { found: "no" }, mustInclude: [], fallback: none };
  }
  const covered = due.status === "covered" || due.status === "bridged";
  const verdict = due.status === "paused" ? "paused" : covered ? "yes" : due.status === "at_risk" ? "at risk" : "not protected (SafeDebit is off)";
  const facts = {
    payee: due.mandate.payee,
    type: typeName(due),
    amount: num(due.amount),
    date: dateStr(due.date),
    verdict,
    shortfall: num(due.shortfall ?? 0),
    riskPercent: due.risk !== undefined ? `${Math.round(due.risk * 100)}%` : "unknown",
  };
  const en = covered
    ? `Yes. Your ₹${facts.amount} ${facts.type} to ${facts.payee} on ${facts.date} is fully covered by your SafeDebit reserve.`
    : due.status === "at_risk"
      ? `It is at risk. Your ₹${facts.amount} ${facts.type} to ${facts.payee} on ${facts.date} is ₹${facts.shortfall} short right now. SafeDebit will alert you and offer a fix before the due date.`
      : due.status === "paused"
        ? `Your ${facts.type} to ${facts.payee} is paused this month, as you agreed.`
        : `SafeDebit is off, so your ₹${facts.amount} ${facts.type} on ${facts.date} is not protected.`;
  const hi = covered
    ? `हाँ। ${facts.date} को ${facts.payee} को आपकी ₹${facts.amount} की ${facts.type} आपके SafeDebit रिज़र्व से पूरी तरह सुरक्षित है।`
    : due.status === "at_risk"
      ? `जोखिम है। ${facts.date} को ${facts.payee} को आपकी ₹${facts.amount} की ${facts.type} में अभी ₹${facts.shortfall} कम हैं। SafeDebit पहले से सूचना देगा और उपाय सुझाएगा।`
      : `${facts.payee} को आपकी ₹${facts.amount} की ${facts.type}: ${verdict}।`;
  const kn = covered
    ? `ಹೌದು. ${facts.date} ರಂದು ${facts.payee} ಗೆ ನಿಮ್ಮ ₹${facts.amount} ${facts.type} ನಿಮ್ಮ SafeDebit ಮೀಸಲು ನಿಧಿಯಿಂದ ಸಂಪೂರ್ಣ ಸುರಕ್ಷಿತವಾಗಿದೆ.`
    : due.status === "at_risk"
      ? `ಅಪಾಯವಿದೆ. ${facts.date} ರಂದು ${facts.payee} ಗೆ ನಿಮ್ಮ ₹${facts.amount} ${facts.type} ಗೆ ಈಗ ₹${facts.shortfall} ಕಡಿಮೆ ಇದೆ. SafeDebit ಮುಂಚಿತವಾಗಿ ಎಚ್ಚರಿಸಿ ಪರಿಹಾರ ನೀಡುತ್ತದೆ.`
      : `${facts.payee} ಗೆ ನಿಮ್ಮ ₹${facts.amount} ${facts.type}: ${verdict}.`;
  return { tool: "willDuePass", facts, mustInclude: [facts.amount], fallback: { en, hi, kn } };
}

export function reserveStatus(view: SimView): ToolResult {
  const sd = view.safedebit;
  const facts = {
    safedebit: sd?.active ? "on" : "off",
    reserve: num(sd?.reserve ?? 0),
    target: num(sd?.target ?? 0),
    promisedThisMonth: num(sd?.promisedThisMonth ?? 0),
    keptForRent: num(sd?.earmarked ?? 0),
    bank: num(view.balance),
  };
  return {
    tool: "reserveStatus",
    facts,
    mustInclude: sd?.active ? [facts.reserve, facts.promisedThisMonth] : [facts.bank],
    fallback: sd?.active
      ? {
          en: `You have ₹${facts.reserve} kept safe for your dues, and ₹${facts.promisedThisMonth} is still promised to AutoPays this month.`,
          hi: `आपकी किस्तों के लिए ₹${facts.reserve} सुरक्षित रखे हैं, और इस महीने AutoPay के लिए ₹${facts.promisedThisMonth} अभी बाकी हैं।`,
          kn: `ನಿಮ್ಮ ಪಾವತಿಗಳಿಗಾಗಿ ₹${facts.reserve} ಸುರಕ್ಷಿತವಾಗಿ ಇಡಲಾಗಿದೆ, ಈ ತಿಂಗಳು AutoPay ಗೆ ಇನ್ನೂ ₹${facts.promisedThisMonth} ಬಾಕಿ ಇದೆ.`,
        }
      : {
          en: `SafeDebit is off, so nothing is kept aside. Your bank balance is ₹${facts.bank}.`,
          hi: `SafeDebit बंद है, इसलिए कुछ भी अलग नहीं रखा गया। आपका बैंक बैलेंस ₹${facts.bank} है।`,
          kn: `SafeDebit ಆಫ್ ಆಗಿದೆ, ಆದ್ದರಿಂದ ಏನನ್ನೂ ಮೀಸಲಿಟ್ಟಿಲ್ಲ. ನಿಮ್ಮ ಬ್ಯಾಂಕ್ ಬ್ಯಾಲೆನ್ಸ್ ₹${facts.bank}.`,
        },
  };
}

export function runTool(view: SimView, name: string, args: Record<string, unknown>): ToolResult {
  switch (name) {
    case "canISpend": {
      const amount = Math.max(0, Math.round(Number(args.amount) || 0));
      const byDate = typeof args.byDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.byDate) ? args.byDate : undefined;
      return canISpend(view, amount, byDate);
    }
    case "nextDues":
      return nextDues(view);
    case "spendByCategory":
      return spendByCategory(view, args.category, args.period);
    case "compareSpending":
      return compareSpending(view, args.category, args.periodA, args.periodB);
    case "topMerchants":
      return topMerchants(view, args.period);
    case "showPayments":
      return recentPayments(view);
    case "transactionsFor":
      return transactionsFor(view, args.query, args.period);
    case "willDuePass":
      return willDuePass(view, typeof args.due === "string" ? args.due : undefined);
    default:
      return reserveStatus(view);
  }
}

const numbersIn = (s: string) => (s.replace(/[०-९೦-೯]/g, (c) => String((c.charCodeAt(0) % 16) - 6)).match(/\d[\d,]*/g) ?? []).map((x) => x.replace(/,$/, ""));

/**
 * The phrased answer may be shown only if every required number is in it verbatim AND it
 * contains no number the engine did not produce.
 */
export function keepsNumbers(answer: string, r: ToolResult): boolean {
  // whole numbers only: "0" must not match inside "3,000"
  const found = new Set(numbersIn(answer));
  const known = new Set([...Object.values(r.facts), ...Object.values(r.fallback)].flatMap(numbersIn));
  return r.mustInclude.every((n) => found.has(n)) && [...found].every((n) => known.has(n));
}
