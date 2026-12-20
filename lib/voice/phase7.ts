// Spoken and on-screen lines for payments, splits, savings goals and insights, in English,
// Hindi and Kannada. As in templates.ts: fixed sentences, exact numbers inserted last.

import type { ActionResult } from "../actions/types";
import type { Change } from "../ai/insights";
import type { Goal } from "../goals/plan";
import type { KeptFor, PaymentCheck } from "../pay/resolve";
import { CATEGORY_NAME, fill, KIND, monthName, num, RUPEES, spokenDate, TYPE, type Lang } from "./templates";

type Line = { text: string; numbers: string[] };

const P = {
  paid: {
    en: "Done. {amount} paid to {payee}.",
    hi: "हो गया। {payee} को {amount} भेज दिए गए।",
    kn: "ಆಯಿತು. {payee} ಗೆ {amount} ಪಾವತಿಸಲಾಗಿದೆ.",
  },
  paidSafe: {
    en: " Your money kept for dues is untouched.",
    hi: " आपकी किस्तों के लिए रखा पैसा सुरक्षित है।",
    kn: " ನಿಮ್ಮ ಪಾವತಿಗಳಿಗೆ ಮೀಸಲಿಟ್ಟ ಹಣ ಹಾಗೆಯೇ ಇದೆ.",
  },
  paidKept: {
    en: " {kept} of it came from money you had kept aside, as you confirmed.",
    hi: " इसमें से {kept} अलग रखे पैसे से आए, जैसा आपने पुष्टि की।",
    kn: " ಇದರಲ್ಲಿ {kept} ನೀವು ದೃಢೀಕರಿಸಿದಂತೆ ಮೀಸಲಿಟ್ಟ ಹಣದಿಂದ ಬಂದಿದೆ.",
  },
  notPaidKept: {
    en: "Not paid. Sending {amount} to {payee} would use money kept aside for your dues.",
    hi: "भुगतान नहीं हुआ। {payee} को {amount} भेजने पर आपकी किस्तों के लिए रखा पैसा खर्च होता।",
    kn: "ಪಾವತಿ ಆಗಿಲ್ಲ. {payee} ಗೆ {amount} ಕಳುಹಿಸಿದರೆ ನಿಮ್ಮ ಪಾವತಿಗಳಿಗೆ ಮೀಸಲಿಟ್ಟ ಹಣ ಬಳಕೆಯಾಗುತ್ತಿತ್ತು.",
  },
  notPaidShort: {
    en: "Not paid. There isn't enough money to send {amount} to {payee}.",
    hi: "भुगतान नहीं हुआ। {payee} को {amount} भेजने के लिए पैसा पूरा नहीं है।",
    kn: "ಪಾವತಿ ಆಗಿಲ್ಲ. {payee} ಗೆ {amount} ಕಳುಹಿಸಲು ಸಾಕಷ್ಟು ಹಣ ಇಲ್ಲ.",
  },
  split: {
    en: "Done. You asked {names} for {each} each for {title}. Your share is {mine}.",
    hi: "हो गया। {title} के लिए आपने {names} से {each} प्रति व्यक्ति माँगे हैं। आपका हिस्सा {mine} है।",
    kn: "ಆಯಿತು. {title} ಗಾಗಿ ನೀವು {names} ಅವರಿಂದ ತಲಾ {each} ಕೇಳಿದ್ದೀರಿ. ನಿಮ್ಮ ಪಾಲು {mine}.",
  },
  goalNew: {
    en: "Goal set: {name}, {target} by {when}. That is about {monthly} a month. Your dues always come first.",
    hi: "लक्ष्य बन गया: {name}, {when} तक {target}। यानी हर महीने लगभग {monthly}। आपकी किस्तें हमेशा पहले रहेंगी।",
    kn: "ಗುರಿ ನಿಗದಿಯಾಗಿದೆ: {name}, {when} ವೇಳೆಗೆ {target}. ಅಂದರೆ ತಿಂಗಳಿಗೆ ಸುಮಾರು {monthly}. ನಿಮ್ಮ ಪಾವತಿಗಳಿಗೆ ಯಾವಾಗಲೂ ಮೊದಲ ಆದ್ಯತೆ.",
  },
  goalTopUp: {
    en: "{amount} moved to {name}.",
    hi: "{amount} {name} में डाल दिए गए।",
    kn: "{amount} {name} ಗೆ ಸೇರಿಸಲಾಗಿದೆ.",
  },
  goalTopUpFailed: {
    en: "Nothing was moved to {name}. Your dues come first.",
    hi: "{name} में कुछ नहीं डाला गया। आपकी किस्तें पहले हैं।",
    kn: "{name} ಗೆ ಏನೂ ಸೇರಿಸಿಲ್ಲ. ನಿಮ್ಮ ಪಾವತಿಗಳು ಮೊದಲು.",
  },
  goalOut: {
    en: "{amount} taken out of {name} and back in your bank.",
    hi: "{name} से {amount} निकालकर आपके बैंक में वापस डाल दिए गए।",
    kn: "{name} ನಿಂದ {amount} ತೆಗೆದು ನಿಮ್ಮ ಬ್ಯಾಂಕ್‌ಗೆ ಹಿಂತಿರುಗಿಸಲಾಗಿದೆ.",
  },
  plan: {
    en: "You've saved {saved} of {target}. To reach it by {when}, save {monthly} a month.",
    hi: "आपने {target} में से {saved} बचा लिए हैं। {when} तक पहुँचने के लिए हर महीने {monthly} बचाएँ।",
    kn: "ನೀವು {target} ರಲ್ಲಿ {saved} ಉಳಿಸಿದ್ದೀರಿ. {when} ವೇಳೆಗೆ ತಲುಪಲು ತಿಂಗಳಿಗೆ {monthly} ಉಳಿಸಿ.",
  },
  planDone: {
    en: "You've reached your goal: {saved} saved for {name}.",
    hi: "आपका लक्ष्य पूरा हुआ: {name} के लिए {saved} बच गए।",
    kn: "ನಿಮ್ಮ ಗುರಿ ತಲುಪಿದ್ದೀರಿ: {name} ಗಾಗಿ {saved} ಉಳಿಸಲಾಗಿದೆ.",
  },
  planBad: {
    en: { spending: "Spending ran ahead this month, so the plan was worked out again. ", bridge: "You needed a bridge this month, so the plan was worked out again. " },
    hi: { spending: "इस महीने खर्च ज़्यादा रहा, इसलिए योजना फिर से बनाई गई। ", bridge: "इस महीने ब्रिज की ज़रूरत पड़ी, इसलिए योजना फिर से बनाई गई। " },
    kn: { spending: "ಈ ತಿಂಗಳು ಖರ್ಚು ಹೆಚ್ಚಾಗಿತ್ತು, ಆದ್ದರಿಂದ ಯೋಜನೆಯನ್ನು ಮತ್ತೆ ಲೆಕ್ಕ ಹಾಕಲಾಗಿದೆ. ", bridge: "ಈ ತಿಂಗಳು ಬ್ರಿಡ್ಜ್ ಬೇಕಾಯಿತು, ಆದ್ದರಿಂದ ಯೋಜನೆಯನ್ನು ಮತ್ತೆ ಲೆಕ್ಕ ಹಾಕಲಾಗಿದೆ. " },
  },
  fits: {
    en: "This is safe. It doesn't touch the money kept for your dues.",
    hi: "यह सुरक्षित है। आपकी किस्तों के लिए रखा पैसा नहीं छुएगा।",
    kn: "ಇದು ಸುರಕ್ಷಿತ. ನಿಮ್ಮ ಪಾವತಿಗಳಿಗೆ ಮೀಸಲಿಟ್ಟ ಹಣವನ್ನು ಮುಟ್ಟುವುದಿಲ್ಲ.",
  },
  wouldUse: {
    en: "This would use {items}.",
    hi: "इसमें {items} खर्च होंगे।",
    kn: "ಇದು {items} ಬಳಸುತ್ತದೆ.",
  },
  canPay: {
    en: " You can safely pay up to {safe}.",
    hi: " आप सुरक्षित रूप से {safe} तक भेज सकते हैं।",
    kn: " ನೀವು ಸುರಕ್ಷಿತವಾಗಿ {safe} ವರೆಗೆ ಪಾವತಿಸಬಹುದು.",
  },
  notEnough: {
    en: "There isn't enough money for this, even with what is kept aside.",
    hi: "अलग रखे पैसे को मिलाकर भी इसके लिए पैसा पूरा नहीं है।",
    kn: "ಮೀಸಲಿಟ್ಟ ಹಣ ಸೇರಿಸಿದರೂ ಇದಕ್ಕೆ ಸಾಕಷ್ಟು ಹಣ ಇಲ್ಲ.",
  },
} as const;

const AND: Record<Lang, string> = { en: "and", hi: "और", kn: "ಮತ್ತು" };
const list = (xs: string[], lang: Lang) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} ${AND[lang]} ${xs.at(-1)}` : (xs[0] ?? ""));
const moneyIn = (lang: Lang, spoken: boolean) => (n: number) => (spoken ? `${num(n)} ${RUPEES[lang]}` : `₹${num(n)}`);

function keptForText(k: KeptFor, lang: Lang): string {
  if (k.label === "cushion") return { en: "of the small cushion you keep for daily needs", hi: "रोज़ की ज़रूरतों के लिए रखी छोटी बचत से", kn: "ದಿನನಿತ್ಯದ ಅಗತ್ಯಕ್ಕೆ ಇಟ್ಟ ಸಣ್ಣ ಮೊತ್ತದಿಂದ" }[lang];
  const what = k.label === "due" ? (TYPE[lang][k.type] ?? k.type) : (KIND[lang][k.kind] ?? KIND[lang].other);
  const date = spokenDate(k.date, lang);
  return { en: `kept for your ${what} on ${date}`, hi: `${date} की ${what} के लिए रखे`, kn: `${date} ರ ${what} ಗಾಗಿ ಇಟ್ಟ` }[lang];
}

/** What the confirmation sheet says about safety. */
export function checkText(c: PaymentCheck, lang: Lang, spoken: boolean): Line {
  const money = moneyIn(lang, spoken);
  if (c.verdict === "impossible") return { text: P.notEnough[lang], numbers: [] };
  if (c.verdict === "safe") return { text: P.fits[lang], numbers: [] };
  const items: string[] = [];
  const numbers: string[] = [];
  for (const [amount, why] of [
    [c.fromReserve, c.reserveFor],
    [c.bankKept, c.bankFor],
  ] as const) {
    if (!amount || !why) continue;
    const what = keptForText(why, lang);
    items.push(lang === "en" ? `${money(amount)} ${what}` : `${what} ${money(amount)}`);
    numbers.push(num(amount));
  }
  const parts = [fill(P.wouldUse[lang], { items: list(items, lang) })];
  if (c.safe > 0) {
    parts.push(fill(P.canPay[lang], { safe: money(c.safe) }).trim());
    numbers.push(num(c.safe));
  }
  return { text: parts.join(" "), numbers };
}

const when = (deadline: string, lang: Lang) => `${monthName(lang, deadline.slice(0, 7))} ${deadline.slice(0, 4)}`;

/** "You've saved ₹8,000 of ₹30,000. To reach it by June 2027, save ₹5,500 a month." */
export function planText(g: Goal, lang: Lang, spoken: boolean): Line {
  const money = moneyIn(lang, spoken);
  if (g.done) return { text: fill(P.planDone[lang], { saved: money(g.saved), name: g.name }), numbers: [num(g.saved)] };
  const why = g.badMonth ? P.planBad[lang][g.badMonth] : "";
  return { text: why + fill(P.plan[lang], { saved: money(g.saved), target: money(g.target), when: when(g.deadline, lang), monthly: money(g.monthly) }), numbers: [num(g.saved), num(g.target), num(g.monthly)] };
}

export const goalNewText = (g: { name: string; target: number; deadline: string; monthly: number }, lang: Lang, spoken: boolean): Line => {
  const money = moneyIn(lang, spoken);
  return { text: fill(P.goalNew[lang], { name: g.name, target: money(g.target), when: when(g.deadline, lang), monthly: money(g.monthly) }), numbers: [num(g.target), num(g.monthly)] };
};

/** One line for something the user did: spoken after paying, and shown on the panel. */
export function actionText(r: ActionResult, goals: Goal[], lang: Lang, spoken: boolean): Line | null {
  const money = moneyIn(lang, spoken);
  const a = r.action;
  switch (a.kind) {
    case "payment": {
      const v = { amount: money(a.payload.amount), payee: a.payload.to };
      const numbers = [num(a.payload.amount)];
      if (!r.ok) return { text: fill(r.reason === "kept_money" ? P.notPaidKept[lang] : P.notPaidShort[lang], v), numbers };
      let text = fill(P.paid[lang], v);
      if (r.kept) {
        text += fill(P.paidKept[lang], { kept: money(r.kept) });
        numbers.push(num(r.kept));
      } else text += P.paidSafe[lang];
      return { text, numbers };
    }
    case "split": {
      const p = a.payload;
      return { text: fill(P.split[lang], { names: list(p.requests.map((x) => x.name), lang), each: money(p.requests[0].amount), title: p.title, mine: money(p.mine) }), numbers: [num(p.requests[0].amount), num(p.mine)] };
    }
    case "goal_create": {
      const g = goals.find((x) => x.id === a.payload.goalId);
      return g && r.ok ? goalNewText({ ...g, monthly: g.planned }, lang, spoken) : null;
    }
    case "goal_topup": {
      const g = goals.find((x) => x.id === a.payload.goalId);
      if (!g) return null;
      if (!r.ok) return { text: fill(P.goalTopUpFailed[lang], { name: g.name }), numbers: [] };
      const plan = planText(g, lang, spoken);
      return { text: `${fill(P.goalTopUp[lang], { amount: money(a.payload.amount), name: g.name })} ${plan.text}`, numbers: [num(a.payload.amount), ...plan.numbers] };
    }
    case "goal_withdraw": {
      const g = goals.find((x) => x.id === a.payload.goalId);
      return g && r.ok ? { text: fill(P.goalOut[lang], { amount: money(a.payload.amount), name: g.name }), numbers: [num(a.payload.amount)] } : null;
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Insights
// ---------------------------------------------------------------------------
const I = {
  rise: {
    en: "{what} is {spent} this cycle, about {times} times your usual.",
    hi: "इस बार {what} पर {spent} खर्च हुए, आपके सामान्य खर्च का लगभग {times} गुना।",
    kn: "ಈ ಬಾರಿ {what} ಗೆ {spent} ಖರ್ಚಾಗಿದೆ, ನಿಮ್ಮ ಸಾಮಾನ್ಯ ಖರ್ಚಿನ ಸುಮಾರು {times} ಪಟ್ಟು.",
  },
  fresh: {
    en: "{what} is {spent} this cycle. By this point you usually spend nothing on it.",
    hi: "इस बार {what} पर {spent} खर्च हुए। आमतौर पर इस समय तक आप इस पर कुछ खर्च नहीं करते।",
    kn: "ಈ ಬಾರಿ {what} ಗೆ {spent} ಖರ್ಚಾಗಿದೆ. ಸಾಮಾನ್ಯವಾಗಿ ಈ ಹೊತ್ತಿಗೆ ನೀವು ಇದಕ್ಕೆ ಏನೂ ಖರ್ಚು ಮಾಡಿರುವುದಿಲ್ಲ.",
  },
  count: { en: " {n} payments", hi: " {n} भुगतान", kn: " {n} ಪಾವತಿಗಳು" },
  one: { en: " One payment", hi: " एक भुगतान", kn: " ಒಂದು ಪಾವತಿ" },
  weekend: { en: ", mostly on weekends", hi: ", ज़्यादातर वीकेंड पर", kn: ", ಹೆಚ್ಚಾಗಿ ವಾರಾಂತ್ಯದಲ್ಲಿ" },
  top: { en: ". Biggest: {name}.", hi: "। सबसे ज़्यादा: {name}।", kn: ". ಅತಿ ಹೆಚ್ಚು: {name}." },
} as const;
const DELIVERY: Record<Lang, string> = { en: "Food delivery", hi: "फ़ूड डिलीवरी", kn: "ಫುಡ್ ಡೆಲಿವರಿ" };

/** "Food delivery is ₹4,200 this cycle, about 2 times your usual. 14 payments, mostly on weekends. Biggest: Swiggy." */
export function changeText(c: Change, lang: Lang, spoken = false): Line {
  const what = c.label === "Food delivery" ? DELIVERY[lang] : CATEGORY_NAME[lang][c.label];
  const spent = moneyIn(lang, spoken)(c.spent);
  const head = c.times === null ? fill(I.fresh[lang], { what, spent }) : fill(I.rise[lang], { what, spent, times: c.times });
  const count = c.count === 1 ? I.one[lang] : fill(I.count[lang], { n: c.count });
  return { text: head + count + (c.weekend ? I.weekend[lang] : "") + fill(I.top[lang], { name: c.topMerchant }), numbers: [num(c.spent), ...(c.times === null ? [] : [String(c.times)])] };
}
