// "Can I buy this?": the Afford Check. The question only supplies an item, an amount and whether it is
// monthly. The figures come from what the app already uses: the safe EMI maths for an EMI, and the
// payment safety check for a one-time price. Nothing new is decided here.

import type { Offer, SimView } from "../sim";
import type { Mandate } from "../sim/types";
import { MANDATE_PRIORITY } from "../sim/types";
import { checkAffordability, type AffordabilityResult } from "../engine/affordability";
import { checkPayment } from "../pay/resolve";
import { checkText } from "../voice/phase7";
import { fill, num, RUPEES, type Lang } from "../voice/templates";

/** Hero story only: the purchase request the user asks about by voice. Other scenarios keep their card. */
export function askedPurchase(view: SimView | null): Offer | undefined {
  if (!view?.scenario.hero || view.mode !== "on" || !view.safedebit) return undefined;
  return [...view.safedebit.waitingFor, ...view.safedebit.offersToday].find((o) => o.kind === "autopay" && !o.auto);
}

export const isPhone = (item: string | undefined) => !item || /phone|mobile|फोन|फ़ोन|ಫೋನ್/i.test(item);

/** What to say on stage, with the story's own amount. */
export const scriptedQuestion = (o: Offer, lang: Lang = "en") =>
  fill({ en: "Can I buy a new phone on EMI of ₹{a} a month?", hi: "क्या मैं ₹{a} महीने की EMI पर नया फोन खरीद सकती हूँ?", kn: "ತಿಂಗಳಿಗೆ ₹{a} EMI ನಲ್ಲಿ ಹೊಸ ಫೋನ್ ಖರೀದಿಸಬಹುದೇ?" }[lang], { a: num(o.amount!) });

export const HINT: Record<Lang, string> = {
  en: "Thinking of buying something big? Ask me if you can afford it.",
  hi: "कुछ बड़ा खरीदने की सोच रहे हैं? मुझसे पूछिए कि क्या यह आपके बजट में है।",
  kn: "ದೊಡ್ಡದೇನಾದರೂ ಖರೀದಿಸುವ ಯೋಚನೆಯಿದೆಯೇ? ನಿಮಗೆ ಸಾಧ್ಯವೇ ಎಂದು ನನ್ನನ್ನು ಕೇಳಿ.",
};
export const CHIP: Record<Lang, string> = { en: "Can I buy a new phone on EMI?", hi: "क्या मैं EMI पर नया फोन खरीद सकती हूँ?", kn: "EMI ನಲ್ಲಿ ಹೊಸ ಫೋನ್ ಖರೀದಿಸಬಹುದೇ?" };
/** One tap to answer "what's the EMI?" with the amount the shop asked for. */
export const monthlyChip = (amount: number, lang: Lang) => fill({ en: "₹{a} a month", hi: "₹{a} महीना", kn: "ತಿಂಗಳಿಗೆ ₹{a}" }[lang], { a: num(amount) });

export function howMuch(item: string | undefined, lang: Lang): string {
  return isPhone(item)
    ? { en: "How much is the phone, or what's the EMI?", hi: "फोन कितने का है, या EMI कितनी है?", kn: "ಫೋನ್ ಬೆಲೆ ಎಷ್ಟು, ಅಥವಾ EMI ಎಷ್ಟು?" }[lang]
    : { en: "How much is it, or what's the EMI?", hi: "यह कितने का है, या EMI कितनी है?", kn: "ಅದರ ಬೆಲೆ ಎಷ್ಟು, ಅಥವಾ EMI ಎಷ್ಟು?" }[lang];
}

export type AffordResult = {
  monthly: boolean;
  amount: number;
  verdict: "safe" | "stretch" | "unsafe";
  /** the most that is safe: a month for an EMI, right now for a one-time price */
  limit: number;
  /** EMI only: the engine's full result */
  emi?: AffordabilityResult;
  reasons: string[];
};

/** AutoPays the user has: the ones they started with and any approved since. */
function mandatesOf(view: SimView): Mandate[] {
  const added = (view.mode === "on" && "offers" in view.run ? view.run.offers : []).flatMap((o): Mandate[] =>
    o.kind === "autopay" && o.decision === "accept" && o.request && o.date < view.simDate
      ? [{ id: o.key, type: "EMI", payee: o.request.payee, amount: { kind: "fixed", value: o.request.amount }, frequency: "monthly", dueDay: o.request.dueDay, priority: MANDATE_PRIORITY.EMI, method: "upi_autopay" }]
      : [],
  );
  return [...view.run.spec.mandates, ...added];
}

export function affordCheck(view: SimView, ask: { item?: string; amount: number; monthly?: boolean }): AffordResult {
  const { amount } = ask;
  if (ask.monthly) {
    const emi = checkAffordability({ payee: ask.item ?? "", type: "EMI", amount, frequency: "monthly", dueDay: 1 }, { asOf: view.simDate, persona: view.persona, mandates: mandatesOf(view), transactions: view.transactions });
    return { monthly: true, amount, verdict: emi.verdict, limit: emi.safeEmi, emi, reasons: emi.reasons };
  }
  const c = checkPayment(view, amount);
  const why = c.verdict === "uses_kept" ? `Paying now would use ₹${num(c.kept)} you have kept aside.` : null;
  return { monthly: false, amount, verdict: c.verdict === "safe" ? "safe" : "unsafe", limit: c.safe, reasons: [checkText(c, "en", false).text, ...(why && c.safe === 0 ? [why] : [])] };
}

const T = {
  safe: { en: "Yes, this looks safe.", hi: "हाँ, यह सुरक्षित लगता है।", kn: "ಹೌದು, ಇದು ಸುರಕ್ಷಿತವಾಗಿದೆ." },
  stretch: { en: "This is a stretch.", hi: "यह थोड़ा भारी पड़ेगा।", kn: "ಇದು ಸ್ವಲ್ಪ ಭಾರವಾಗುತ್ತದೆ." },
  unsafe: { en: "This is not safe.", hi: "यह सुरक्षित नहीं है।", kn: "ಇದು ಸುರಕ್ಷಿತವಲ್ಲ." },
  emi: {
    en: " An EMI of {amount} a month would take {share} of your income. A safe EMI for you is up to {limit} a month.",
    hi: " हर महीने {amount} की EMI आपकी आय का {share} ले लेगी। आपके लिए सुरक्षित EMI हर महीने अधिकतम {limit} है।",
    kn: " ತಿಂಗಳಿಗೆ {amount} EMI ನಿಮ್ಮ ಆದಾಯದ {share} ತೆಗೆದುಕೊಳ್ಳುತ್ತದೆ. ನಿಮಗೆ ಸುರಕ್ಷಿತ EMI ತಿಂಗಳಿಗೆ ಗರಿಷ್ಠ {limit}.",
  },
  emiNone: {
    en: " An EMI of {amount} a month would take {share} of your income, and no new EMI is safe for you right now.",
    hi: " हर महीने {amount} की EMI आपकी आय का {share} ले लेगी, और अभी आपके लिए कोई नई EMI सुरक्षित नहीं है।",
    kn: " ತಿಂಗಳಿಗೆ {amount} EMI ನಿಮ್ಮ ಆದಾಯದ {share} ತೆಗೆದುಕೊಳ್ಳುತ್ತದೆ, ಮತ್ತು ಈಗ ನಿಮಗೆ ಯಾವ ಹೊಸ EMI ಸಹ ಸುರಕ್ಷಿತವಲ್ಲ.",
  },
  most: { en: " The most you can safely spend now is {limit}.", hi: " अभी आप सुरक्षित रूप से अधिकतम {limit} खर्च कर सकते हैं।", kn: " ಈಗ ನೀವು ಸುರಕ್ಷಿತವಾಗಿ ಗರಿಷ್ಠ {limit} ಖರ್ಚು ಮಾಡಬಹುದು." },
};

/** The answer, on screen ("₹8,900", "20%") or spoken ("8,900 rupees", "20 percent"). */
export function affordText(view: SimView, r: AffordResult, lang: Lang, spoken: boolean): string {
  const money = (n: number) => (spoken ? `${num(n)} ${RUPEES[lang]}` : `₹${num(n)}`);
  const percent = { en: " percent", hi: " प्रतिशत", kn: " ಪ್ರತಿಶತ" }[lang];
  if (r.emi) return T[r.verdict][lang] + fill((r.limit ? T.emi : T.emiNone)[lang], { amount: money(r.amount), limit: money(r.limit), share: `${Math.round(r.emi.incomeShare * 100)}${spoken ? percent : "%"}` });
  const c = checkPayment(view, r.amount);
  const why = checkText(c, lang, spoken).text;
  // the "would use" sentence already ends with the safe amount when there is one
  const most = c.verdict === "uses_kept" && c.safe > 0 ? "" : fill(T.most[lang], { limit: money(r.limit) });
  return `${T[r.verdict][lang]} ${why}${most}`;
}

export const CANCELLED = "Cancelled. Your dues stay safe.";
