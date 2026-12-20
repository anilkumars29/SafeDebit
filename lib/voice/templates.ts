// Voice alert text in English, Kannada and Hindi.
//
// Every sentence is a fixed, hand-written template per language. The engine's
// exact numbers and names are inserted LAST, into {placeholders}, so no
// translation step can ever change an amount, a date or a payee.

import type { Offer, SdEvent, SimView } from "../sim";
import type { Mandate } from "../sim/types";
import type { PaceFacts } from "../ai/spendingPace";
import type { Category } from "../ai/categorize";
import { actionText } from "./phase7";

export type Lang = "en" | "kn" | "hi";
export const LANGS: Lang[] = ["en", "kn", "hi"];
export const LANG_NAME: Record<Lang, string> = { en: "English", kn: "ಕನ್ನಡ", hi: "हिन्दी" };
export const SARVAM_LANG: Record<Lang, string> = { en: "en-IN", kn: "kn-IN", hi: "hi-IN" };

/** Indian digit grouping, e.g. 123456 -> "1,23,456" */
export const num = (n: number) => Math.round(n).toLocaleString("en-IN");

const MONTHS: Record<Lang, string[]> = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  hi: ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"],
  kn: ["ಜನವರಿ", "ಫೆಬ್ರವರಿ", "ಮಾರ್ಚ್", "ಏಪ್ರಿಲ್", "ಮೇ", "ಜೂನ್", "ಜುಲೈ", "ಆಗಸ್ಟ್", "ಸೆಪ್ಟೆಂಬರ್", "ಅಕ್ಟೋಬರ್", "ನವೆಂಬರ್", "ಡಿಸೆಂಬರ್"],
};
/** Month name of a "YYYY-MM" month */
export const monthName = (lang: Lang, ym: string) => MONTHS[lang][Number(ym.slice(5, 7)) - 1];
export function spokenDate(iso: string, lang: Lang) {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[lang][m - 1]}`;
}

export const TYPE: Record<Lang, Record<string, string>> = {
  en: { EMI: "EMI", insurance: "insurance premium", utility: "bill", SIP: "SIP", subscription: "subscription" },
  hi: { EMI: "EMI", insurance: "बीमा प्रीमियम", utility: "बिल", SIP: "SIP", subscription: "सब्सक्रिप्शन" },
  kn: { EMI: "EMI", insurance: "ವಿಮೆ ಪ್ರೀಮಿಯಂ", utility: "ಬಿಲ್", SIP: "SIP", subscription: "ಚಂದಾದಾರಿಕೆ" },
};
export const KIND: Record<Lang, Record<string, string>> = {
  en: { rent: "rent", house_help: "house help", family_support: "money sent home", other: "regular payment" },
  hi: { rent: "किराया", house_help: "घरेलू सहायक का वेतन", family_support: "घर भेजा जाने वाला पैसा", other: "नियमित भुगतान" },
  kn: { rent: "ಬಾಡಿಗೆ", house_help: "ಮನೆಕೆಲಸದವರ ಸಂಬಳ", family_support: "ಮನೆಗೆ ಕಳುಹಿಸುವ ಹಣ", other: "ನಿಯಮಿತ ಪಾವತಿ" },
};
export const CATEGORY_NAME: Record<Lang, Record<Category, string>> = {
  en: Object.fromEntries(["Food and dining", "Groceries", "Shopping", "Travel and transport", "Entertainment", "Health", "Utilities", "Education", "Housing (rent)", "EMIs and loans", "Investments (SIP)", "Insurance", "Personal transfers", "Income", "Other"].map((c) => [c, c])) as Record<Category, string>,
  hi: { "Food and dining": "खाना-पीना", Groceries: "किराना", Shopping: "शॉपिंग", "Travel and transport": "यात्रा", Entertainment: "मनोरंजन", Health: "स्वास्थ्य", Utilities: "बिल", Education: "पढ़ाई", "Housing (rent)": "किराया", "EMIs and loans": "EMI और लोन", "Investments (SIP)": "निवेश", Insurance: "बीमा", "Personal transfers": "लोगों को भेजा पैसा", Income: "आय", Other: "अन्य" },
  kn: { "Food and dining": "ಊಟ-ತಿಂಡಿ", Groceries: "ದಿನಸಿ", Shopping: "ಶಾಪಿಂಗ್", "Travel and transport": "ಪ್ರಯಾಣ", Entertainment: "ಮನರಂಜನೆ", Health: "ಆರೋಗ್ಯ", Utilities: "ಬಿಲ್‌ಗಳು", Education: "ಶಿಕ್ಷಣ", "Housing (rent)": "ಬಾಡಿಗೆ", "EMIs and loans": "EMI ಮತ್ತು ಸಾಲ", "Investments (SIP)": "ಹೂಡಿಕೆ", Insurance: "ವಿಮೆ", "Personal transfers": "ಜನರಿಗೆ ಕಳುಹಿಸಿದ ಹಣ", Income: "ಆದಾಯ", Other: "ಇತರೆ" },
};
const VERDICT: Record<Lang, Record<string, string>> = {
  en: { safe: "safe for you", stretch: "a stretch", unsafe: "not safe" },
  hi: { safe: "सुरक्षित", stretch: "थोड़ा भारी", unsafe: "सुरक्षित नहीं" },
  kn: { safe: "ಸುರಕ್ಷಿತ", stretch: "ಸ್ವಲ್ಪ ಭಾರ", unsafe: "ಸುರಕ್ಷಿತವಲ್ಲ" },
};

export const T = {
  shortfall: {
    en: "Heads up. Your {type} of {amount} rupees to {payee} is due on {date}. Your SafeDebit reserve is short by {short} rupees.",
    hi: "ध्यान दें। {payee} को आपकी {amount} रुपये की {type} {date} को देय है। आपके SafeDebit रिज़र्व में {short} रुपये कम हैं।",
    kn: "ಗಮನಿಸಿ. {payee} ಗೆ ನಿಮ್ಮ {amount} ರೂಪಾಯಿ {type} {date} ರಂದು ಪಾವತಿಸಬೇಕಿದೆ. ನಿಮ್ಮ SafeDebit ಮೀಸಲು ನಿಧಿಯಲ್ಲಿ {short} ರೂಪಾಯಿ ಕಡಿಮೆ ಇದೆ.",
  },
  bridge: {
    en: "Bridge offer. Paytm Postpaid can pay {amount} rupees of your {type} directly to {payee}. Fee {fee} rupees. Total to repay {total} rupees, taken from your next income on about {date}. Lender: {lender}. Tap accept on screen if you agree.",
    hi: "ब्रिज ऑफ़र। Paytm Postpaid आपकी {type} के {amount} रुपये सीधे {payee} को चुका सकता है। शुल्क {fee} रुपये। कुल चुकाना होगा {total} रुपये, जो लगभग {date} को आपकी अगली आय से कटेगा। ऋणदाता: {lender}। सहमत हों तो स्क्रीन पर स्वीकार दबाएँ।",
    kn: "ಬ್ರಿಡ್ಜ್ ಆಫರ್. Paytm Postpaid ನಿಮ್ಮ {type} ನ {amount} ರೂಪಾಯಿಯನ್ನು ನೇರವಾಗಿ {payee} ಗೆ ಪಾವತಿಸಬಹುದು. ಶುಲ್ಕ {fee} ರೂಪಾಯಿ. ಒಟ್ಟು ಮರುಪಾವತಿ {total} ರೂಪಾಯಿ, ಸುಮಾರು {date} ರಂದು ನಿಮ್ಮ ಮುಂದಿನ ಆದಾಯದಿಂದ ಕಡಿತವಾಗುತ್ತದೆ. ಸಾಲದಾತರು: {lender}. ಒಪ್ಪಿದರೆ ಪರದೆಯ ಮೇಲೆ ಸ್ವೀಕರಿಸಿ ಒತ್ತಿ.",
  },
  paid: {
    en: "Done. Your {type} of {amount} rupees to {payee} was paid from your SafeDebit reserve.",
    hi: "हो गया। {payee} को आपकी {amount} रुपये की {type} आपके SafeDebit रिज़र्व से चुका दी गई।",
    kn: "ಆಯಿತು. {payee} ಗೆ ನಿಮ್ಮ {amount} ರೂಪಾಯಿ {type} ನಿಮ್ಮ SafeDebit ಮೀಸಲು ನಿಧಿಯಿಂದ ಪಾವತಿಯಾಗಿದೆ.",
  },
  paidBridge: {
    en: " {bridge} rupees of it came from the Postpaid bridge.",
    hi: " इसमें {bridge} रुपये Postpaid ब्रिज से आए।",
    kn: " ಇದರಲ್ಲಿ {bridge} ರೂಪಾಯಿ Postpaid ಬ್ರಿಡ್ಜ್‌ನಿಂದ ಬಂದಿದೆ.",
  },
  commitment: {
    en: "We found a regular payment: {amount} rupees to {payee} around day {day} of each month. Is this your {kind}? Tap yes or no on screen.",
    hi: "हमें एक नियमित भुगतान मिला: हर महीने लगभग {day} तारीख को {payee} को {amount} रुपये। क्या यह आपका {kind} है? स्क्रीन पर हाँ या नहीं दबाएँ।",
    kn: "ಒಂದು ನಿಯಮಿತ ಪಾವತಿ ಕಂಡುಬಂದಿದೆ: ಪ್ರತಿ ತಿಂಗಳು ಸುಮಾರು {day} ನೇ ತಾರೀಖಿನಂದು {payee} ಗೆ {amount} ರೂಪಾಯಿ. ಇದು ನಿಮ್ಮ {kind} ಆಗಿದೆಯೇ? ಪರದೆಯ ಮೇಲೆ ಹೌದು ಅಥವಾ ಇಲ್ಲ ಒತ್ತಿ.",
  },
  autopay: {
    en: "New AutoPay check. {payee} wants {amount} rupees a month. This is {verdict}. A safe EMI for you is up to {safe} rupees a month.",
    hi: "नए AutoPay की जाँच। {payee} हर महीने {amount} रुपये चाहता है। यह {verdict} है। आपके लिए सुरक्षित EMI अधिकतम {safe} रुपये प्रति माह है।",
    kn: "ಹೊಸ AutoPay ಪರಿಶೀಲನೆ. {payee} ತಿಂಗಳಿಗೆ {amount} ರೂಪಾಯಿ ಕೇಳುತ್ತಿದೆ. ಇದು {verdict}. ನಿಮಗೆ ಸುರಕ್ಷಿತ EMI ತಿಂಗಳಿಗೆ ಗರಿಷ್ಠ {safe} ರೂಪಾಯಿ.",
  },
  pace: {
    en: "Heads-up: you've spent {spent} on shopping, food and travel in {days} days, about {times} times your usual pace.",
    hi: "एक छोटी सी जानकारी: आपने {days} दिनों में शॉपिंग, खाने और यात्रा पर {spent} खर्च किए हैं, जो आपकी सामान्य रफ़्तार का लगभग {times} गुना है।",
    kn: "ಒಂದು ಸಣ್ಣ ಮಾಹಿತಿ: ನೀವು {days} ದಿನಗಳಲ್ಲಿ ಶಾಪಿಂಗ್, ಊಟ ಮತ್ತು ಪ್ರಯಾಣಕ್ಕೆ {spent} ಖರ್ಚು ಮಾಡಿದ್ದೀರಿ, ಇದು ನಿಮ್ಮ ಸಾಮಾನ್ಯ ವೇಗದ ಸುಮಾರು {times} ಪಟ್ಟು.",
  },
  paceLeft: {
    en: " At this rate you'd have about {left} left for everyday spending when your next income comes around {date}, {daysLeft} days from now.",
    hi: " इसी रफ़्तार से, {daysLeft} दिन बाद लगभग {date} को अगली आय आने तक रोज़मर्रा के खर्च के लिए करीब {left} बचेंगे।",
    kn: " ಇದೇ ವೇಗದಲ್ಲಿ, {daysLeft} ದಿನಗಳ ನಂತರ ಸುಮಾರು {date} ರಂದು ಮುಂದಿನ ಆದಾಯ ಬರುವ ವೇಳೆಗೆ ದಿನನಿತ್ಯದ ಖರ್ಚಿಗೆ ಸುಮಾರು {left} ಉಳಿಯುತ್ತದೆ.",
  },
  paceRunsOut: {
    en: " You have about {available} left for everyday spending. At this rate it would run out around {runsOut}, and your next income is around {date}, {daysLeft} days from now.",
    hi: " रोज़मर्रा के खर्च के लिए आपके पास करीब {available} बचे हैं। इसी रफ़्तार से ये लगभग {runsOut} तक खत्म हो जाएँगे, और अगली आय {daysLeft} दिन बाद, लगभग {date} को है।",
    kn: " ದಿನನಿತ್ಯದ ಖರ್ಚಿಗೆ ನಿಮ್ಮ ಬಳಿ ಸುಮಾರು {available} ಉಳಿದಿದೆ. ಇದೇ ವೇಗದಲ್ಲಿ ಅದು ಸುಮಾರು {runsOut} ವೇಳೆಗೆ ಮುಗಿಯಬಹುದು, ನಿಮ್ಮ ಮುಂದಿನ ಆದಾಯ {daysLeft} ದಿನಗಳ ನಂತರ, ಸುಮಾರು {date} ರಂದು.",
  },
  paceNone: {
    en: " After your dues and a small cushion, nothing extra is left for everyday spending until your next income around {date}, {daysLeft} days from now.",
    hi: " आपकी किस्तों और थोड़ी बचत के बाद, {daysLeft} दिन बाद, लगभग {date} को अगली आय आने तक रोज़मर्रा के खर्च के लिए अतिरिक्त पैसा नहीं बचा है।",
    kn: " ನಿಮ್ಮ ಪಾವತಿಗಳು ಮತ್ತು ಸ್ವಲ್ಪ ಉಳಿತಾಯದ ನಂತರ, {daysLeft} ದಿನಗಳ ಬಳಿಕ ಸುಮಾರು {date} ರಂದು ಮುಂದಿನ ಆದಾಯ ಬರುವವರೆಗೆ ದಿನನಿತ್ಯದ ಖರ್ಚಿಗೆ ಹೆಚ್ಚುವರಿ ಹಣ ಉಳಿದಿಲ್ಲ.",
  },
  paceSafe: {
    en: " Your {types} money is already kept safe.",
    hi: " आपके {types} का पैसा पहले से सुरक्षित रखा है।",
    kn: " ನಿಮ್ಮ {types} ಹಣವನ್ನು ಈಗಾಗಲೇ ಸುರಕ್ಷಿತವಾಗಿ ಇಡಲಾಗಿದೆ.",
  },
  paceEnd: {
    en: " Totally your call.",
    hi: " फ़ैसला पूरी तरह आपका है।",
    kn: " ನಿರ್ಧಾರ ಸಂಪೂರ್ಣವಾಗಿ ನಿಮ್ಮದು.",
  },
  test: {
    en: "This is SafeDebit. You have {reserve} rupees kept safe for your dues.",
    hi: "यह SafeDebit है। आपकी किस्तों के लिए {reserve} रुपये सुरक्षित रखे गए हैं।",
    kn: "ಇದು SafeDebit. ನಿಮ್ಮ ಪಾವತಿಗಳಿಗಾಗಿ {reserve} ರೂಪಾಯಿ ಸುರಕ್ಷಿತವಾಗಿ ಇಡಲಾಗಿದೆ.",
  },
} satisfies Record<string, Record<Lang, string>>;

/** Insert values into a template. Values are inserted verbatim (no translation after this). */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => {
    if (!(k in vars)) throw new Error(`missing template value: ${k}`);
    return String(vars[k]);
  });
}

export const RUPEES: Record<Lang, string> = { en: "rupees", hi: "रुपये", kn: "ರೂಪಾಯಿ" };
const AND: Record<Lang, string> = { en: "and", hi: "और", kn: "ಮತ್ತು" };

/** The spending heads-up. `spoken` says "18,000 rupees"; on screen it is "₹18,000". */
export function paceText(f: PaceFacts, lang: Lang, spoken: boolean): { text: string; numbers: string[] } {
  const money = (n: number) => (spoken ? `${num(n)} ${RUPEES[lang]}` : `₹${num(n)}`);
  const times = String(Math.round(f.ratio * 10) / 10);
  const when = { date: spokenDate(f.nextIncome, lang), daysLeft: f.daysLeft };
  let text = fill(T.pace[lang], { spent: money(f.spent), days: f.day, times });
  const left = f.runsOutOn ? f.available : f.projectedLeft;
  if (f.available === 0) text += fill(T.paceNone[lang], when);
  else
    text += f.runsOutOn
      ? fill(T.paceRunsOut[lang], { ...when, available: money(left), runsOut: spokenDate(f.runsOutOn, lang) })
      : fill(T.paceLeft[lang], { ...when, left: money(left) });
  if (f.safeTypes.length) {
    const names = f.safeTypes.map((t) => TYPE[lang][t]);
    const types = names.length > 1 ? `${names.slice(0, -1).join(", ")} ${AND[lang]} ${names.at(-1)}` : names[0];
    text += fill(T.paceSafe[lang], { types });
  }
  return { text: text + T.paceEnd[lang], numbers: [num(f.spent), String(f.day), times, ...(f.available ? [num(left)] : []), String(f.daysLeft)] };
}

const lenderName = (l: string) => l.replace(/\s*\(simulated\)/, "").replace("·", "");

export type VoiceLine = { key: string; event: SdEvent["type"] | "user_payment" | "user_split" | "user_goal"; text: string; numbers: string[] };

/**
 * Lines to speak for the current sim date, in `lang`. Only these events speak:
 * shortfall predicted, bridge offered (full KFS), mandate paid from reserve,
 * regular payment found, AutoPay check result, spending heads-up.
 */
export function voiceLinesFor(view: SimView, lang: Lang): VoiceLine[] {
  const sd = view.safedebit;
  const out: VoiceLine[] = actionLines(view, lang);
  if (!sd?.active) return out;
  const mandates = new Map<string, Mandate>(view.run.spec.mandates.map((m) => [m.id, m]));
  const mandateOf = (dueKey?: unknown) => (typeof dueKey === "string" ? mandates.get(dueKey.split("@")[0]) : undefined);
  const offers = new Map<string, Offer>([...sd.offersToday, ...sd.waitingFor].map((o) => [o.key, o]));

  sd.eventsToday.forEach((e, i) => {
    const p = (e.payload ?? {}) as Record<string, unknown>;
    const key = `${view.simDate}#${i}#${e.type}`;
    if (e.type === "shortfall_predicted") {
      const m = mandateOf(p.dueKey);
      if (!m || typeof p.shortfall !== "number" || e.stage === "held_in_bank" || e.stage === "no_fix") return;
      // early warnings carry only the due's key: take the amount and date from the engine's due list
      const due = view.upcoming.find((u) => u.mandate.id === m.id);
      const dueAmount = p.amount ?? due?.amount;
      const dueDate = p.dueDate ?? due?.date;
      if (dueAmount === undefined || dueDate === undefined) return;
      const amount = num(Number(dueAmount));
      const short = num(p.shortfall);
      out.push({ key, event: e.type, numbers: [amount, short], text: fill(T.shortfall[lang], { type: TYPE[lang][m.type], amount, payee: m.payee, date: spokenDate(String(dueDate), lang), short }) });
    } else if (e.type === "bridge_offered") {
      const kfs = p.kfs as { amount: number; fee: number; totalRepayable: number; repaymentDate: string; lender: string; paidTo: string } | undefined;
      const m = mandateOf(p.dueKey);
      if (!kfs) return;
      const vals = { amount: num(kfs.amount), fee: num(kfs.fee), total: num(kfs.totalRepayable) };
      out.push({
        key,
        event: e.type,
        numbers: Object.values(vals),
        text: fill(T.bridge[lang], { ...vals, type: TYPE[lang][m?.type ?? "EMI"], payee: kfs.paidTo, date: spokenDate(kfs.repaymentDate, lang), lender: lenderName(kfs.lender) }),
      });
    } else if (e.type === "mandate_paid_from_reserve") {
      const m = mandates.get(String(p.mandateId));
      if (!m) return;
      const amount = num(Number(p.amount));
      let text = fill(T.paid[lang], { type: TYPE[lang][m.type], amount, payee: m.payee });
      const numbers = [amount];
      if (Number(p.bridge) > 0) {
        const bridge = num(Number(p.bridge));
        text += fill(T.paidBridge[lang], { bridge });
        numbers.push(bridge);
      }
      out.push({ key, event: e.type, numbers, text });
    } else if (e.type === "commitment_detected") {
      const c = p.commitment as { counterparty: string; typicalAmount: number; kind: string; usualDay: number } | undefined;
      if (!c) return;
      const amount = num(c.typicalAmount);
      out.push({ key, event: e.type, numbers: [amount], text: fill(T.commitment[lang], { amount, payee: c.counterparty, day: c.usualDay, kind: KIND[lang][c.kind] ?? KIND[lang].other }) });
    } else if (e.type === "spending_pace") {
      out.push({ key, event: e.type, ...paceText(p.pace as PaceFacts, lang, true) });
    } else if (e.type === "autopay_check_result") {
      const r = p.result as { verdict: string; safeEmi: number; requested: number } | undefined;
      const o = e.decisionKey ? offers.get(e.decisionKey) : undefined;
      if (!r) return;
      const vals = { amount: num(r.requested), safe: num(r.safeEmi) };
      out.push({ key, event: e.type, numbers: Object.values(vals), text: fill(T.autopay[lang], { ...vals, payee: o?.payee ?? "", verdict: VERDICT[lang][r.verdict] }) });
    }
  });
  return out;
}

/** A spoken confirmation for each thing the user did today. */
function actionLines(view: SimView, lang: Lang): VoiceLine[] {
  return view.actionsToday.flatMap((r) => {
    const line = actionText(r, view.safedebit?.goals ?? [], lang, true);
    const event = r.action.kind === "payment" ? "user_payment" : r.action.kind === "split" ? "user_split" : "user_goal";
    return line ? [{ key: `${view.simDate}#act#${r.action.key}`, event: event as VoiceLine["event"], ...line }] : [];
  });
}

export function testLine(view: SimView | null, lang: Lang): string {
  return fill(T.test[lang], { reserve: num(view?.safedebit?.reserve ?? 0) });
}
