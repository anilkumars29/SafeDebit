// Understanding common requests without a language model, in English, Hindi and Kannada.
// Every pattern covers the WHOLE sentence. Anything extra ("tomorrow", a second payee, "don't")
// means no match, and the language model is asked instead: a wrong guess is worse than no guess.
// It returns the same tool calls as the model, so the same checks and confirmations follow.

import { addDays, addMonths, monthOf, weekday } from "../sim/dates";
import type { SimView } from "../sim";
import { amountsIn, contactsOf, matchBiller, matchContact } from "../pay/resolve";
import { resolveSubject, type Turn } from "./spending";

export type Call = { name: string; args: Record<string, unknown> };

// Devanagari patterns are written without the nukta dot (हजार, not हज़ार); the dot is removed from the sentence too.
const AMT = String.raw`((?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:k|thousand|hundred|lakhs?|हजार|लाख|सौ|ಸಾವಿರ|ಲಕ್ಷ|ನೂರು)(?=\s|$))?(?:\s*(?:rupees?|rs|bucks|रुपये|रुपए|रुपया|ರೂಪಾಯಿ))?)`;
const rupees = (s: string | undefined) => (s ? amountsIn(s)[0] : undefined);

// words that mean the sentence holds more than a name or a note
const EXTRA = /\d|₹|\b(and|to|for|from|the|by|every|each|daily|weekly|monthly|tomorrow|today|tonight|next|after|before|later|if|when|unless|not|don't|but|then|also|instead|my|his|her)\b/i;
const name = (s: string | undefined) => {
  const t = s?.trim();
  return t && t.length <= 40 && t.split(/\s+/).length <= 3 && !EXTRA.test(t) && /^[\p{L}\p{M} .'-]+$/u.test(t) ? t : undefined;
};

// ---------------------------------------------------------------------------
// Periods
// ---------------------------------------------------------------------------
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** 1-12, or 0 */
const monthNo = (s: string) => MONTHS.findIndex((m) => m === s.toLowerCase() || m.slice(0, 3) === s.toLowerCase()) + 1;
const PERIOD: [RegExp, string][] = [
  [/^(today|आज|ಇಂದು|ಇವತ್ತು)$/i, "today"],
  [/^(yesterday|ನಿನ್ನೆ)$/i, "yesterday"],
  [/^(this week|इस हफ्ते|ಈ ವಾರ)$/i, "this_week"],
  [/^(last week|पिछले हफ्ते|ಕಳೆದ ವಾರ)$/i, "last_week"],
  [/^(this month|इस महीने|इस माह|ಈ ತಿಂಗಳು|ಈ ತಿಂಗಳ)$/i, "this_month"],
  [/^(last month|previous month|पिछले महीने|पिछले माह|ಕಳೆದ ತಿಂಗಳು|ಹಿಂದಿನ ತಿಂಗಳು)$/i, "last_month"],
  [/^this cycle$/i, "this_cycle"],
  [/^last cycle$/i, "last_cycle"],
  [/^(the )?(last|past) (3|three) months$/i, "last_3_months"],
  [/^(the )?(last|past) (6|six) months$/i, "last_6_months"],
];
function period(view: SimView, s: string): string | undefined {
  const t = s.trim().replace(/^(?:in|during|for) /i, "");
  const hit = PERIOD.find(([re]) => re.test(t))?.[1];
  if (hit) return hit;
  const m = monthNo(t);
  if (!m) return undefined;
  // "in November" is the latest November that has started
  const now = monthOf(view.simDate);
  const ym = `${now.slice(0, 4)}-${String(m).padStart(2, "0")}`;
  return ym <= now ? ym : addMonths(ym, -12);
}
/** Split "Swiggy last month" into its subject and period; either may be missing. */
function subjectAndPeriod(view: SimView, s: string): { subject: string; period?: string } {
  const w = s.trim().split(/\s+/);
  for (let i = 0; i < w.length; i++) {
    const p = period(view, w.slice(i).join(" "));
    if (p) return { subject: w.slice(0, i).join(" "), period: p };
  }
  return { subject: s.trim() };
}
const sunday = (view: SimView) => addDays(view.simDate, (7 - weekday(view.simDate)) % 7);

// ---------------------------------------------------------------------------
// Names in Kannada or Devanagari letters. The two blocks share one layout, so one table does both.
// ---------------------------------------------------------------------------
const CONSONANT = "k kh g gh n ch chh j jh n t th d dh n t th d dh n n p ph b bh m y r r l l l v sh sh s h".split(" ");
const VOWEL = "a a i i u u ri l e e e ai o o o au".split(" ");
export function toLatin(text: string): string {
  const words = text
    .normalize("NFC")
    .replace(/[\u200b-\u200d]/g, "")
    .trim()
    .split(/\s+/)
    .map((word) => {
      let s = "";
      let open = false; // the last consonant still carries its built-in "a"
      let hindi = false;
      for (const ch of word) {
        const c = ch.charCodeAt(0);
        const block = c >= 0x900 && c < 0x980 ? 0x900 : c >= 0xc80 && c < 0xd00 ? 0xc80 : 0;
        if (!block) {
          s += ch;
          continue;
        }
        hindi = block === 0x900;
        const o = c - block;
        const before = open ? "a" : "";
        if (o >= 0x15 && o <= 0x39) {
          s += before + CONSONANT[o - 0x15];
          open = true;
        } else if (o >= 0x05 && o <= 0x14) {
          s += before + VOWEL[o - 0x05];
          open = false;
        } else if (o >= 0x3e && o <= 0x4c) {
          s += VOWEL[o - 0x3e + 1];
          open = false;
        } else if (o === 0x4d) {
          open = false; // the sign that removes the built-in "a"
        } else if (o === 0x01 || o === 0x02) {
          s += before + "n";
          open = false;
        }
      }
      return s + (open && !hindi ? "a" : ""); // Hindi drops a final "a", Kannada keeps it
    });
  return words.join(" ").replace(/(^| )\p{L}/gu, (c) => c.toUpperCase());
}
const sound = (s: string) => s.toLowerCase().replace(/oo/g, "u").replace(/ee/g, "i").replace(/w/g, "v").replace(/(.)\1/g, "$1");

/** A spoken name in Latin letters. If it sounds exactly like one person the user has paid, their spelling is used. */
function person(view: SimView, s: string | undefined): string | undefined {
  const n = name(s);
  if (!n || /^[\p{Script=Latin} .'-]+$/u.test(n)) return n;
  const latin = toLatin(n);
  const same = contactsOf(view).filter((c) => sound(c.name) === sound(latin) || sound(c.name.split(" ")[0]) === sound(latin));
  return same.length === 1 ? same[0].name : latin;
}

const NATIVE: [RegExp, string][] = [
  [/^(स्विगी|स्विग्गी|ಸ್ವಿಗ್ಗಿ)$/, "Swiggy"],
  [/^(जोमैटो|जोमाटो|ಜೊಮ್ಯಾಟೊ|ಜೊಮಾಟೊ|ಜೊಮಾಟೋ)$/, "Zomato"],
  [/^(किराने|किराना|ದಿನಸಿ)$/, "Groceries"],
  [/^(खाने|खाने-पीने|खाना|ಊಟ|ಊಟದ)$/, "Food and dining"],
  [/^(शॉपिंग|खरीदारी|ಶಾಪಿಂಗ್)$/, "Shopping"],
];
const NOTE: [RegExp, string][] = [
  [/^(डिनर|ಡಿನ್ನರ್)$/, "Dinner"],
  [/^(लंच|ಲಂಚ್)$/, "Lunch"],
  [/^(खाने|ಊಟ)$/, "Food"],
];
const lookUp = (table: [RegExp, string][], s: string) => table.find(([re]) => re.test(s.trim()))?.[1];
const indic = (s: string) => /[\u0900-\u0cff]/.test(s);

/** One spending question about `raw`. Unknown subjects are left to the model unless `loose`. */
function spending(view: SimView, raw: string, p: string | undefined, loose: boolean): Call | null {
  const subject = lookUp(NATIVE, raw) ?? raw.replace(/^(?:my|the) /i, "");
  const s = resolveSubject(view, subject);
  if (s.kind === "unknown" && (!loose || !name(subject))) return null;
  const when = p ? { period: p } : {};
  return s.kind === "payee" || s.kind === "unknown" ? { name: "transactionsFor", args: { query: subject, ...when } } : { name: "spendByCategory", args: { category: subject, ...when } };
}

/** A thing to buy: "new phone", "iPhone 15". Numbers are fine here, unlike in names. */
const thing = (s: string | undefined) => {
  const t = s?.trim();
  if (!t || t.length > 40 || t.split(/\s+/).length > 4 || EXTRA.test(t.replace(/\d/g, "")) || /\bemi\b|ईएमआई|ಇಎಂಐ/i.test(t) || !/^[\p{L}\p{M}\d .'-]+$/u.test(t)) return undefined;
  return /फोन|ಫೋನ್/.test(t) ? "new phone" : t;
};

type On = (...patterns: string[]) => (string | undefined)[] | null;
const MONTHLY = /month|\bemi\b|महीन|माह|मासिक|ईएमआई|ತಿಂಗಳ|ಮಾಸಿಕ|ಇಎಂಐ/i;

/** "Can I buy a new phone on EMI of ₹8,900 a month?", "Can I spend ₹20,000 on a new phone?" */
function afford(on: On, q: string, prev: Turn | null): Call | null {
  const call = (item: string | undefined, amount: string | undefined, monthly: boolean): Call | null => {
    const what = thing(item);
    return item !== undefined && !what ? null : { name: "affordability_check", args: { item: what, amount: rupees(amount), ...(monthly ? { monthly } : {}) } };
  };
  let m: (string | undefined)[] | null;

  // the answer to "How much is the phone, or what's the EMI?"
  if (prev?.tool === "affordability_check") {
    const price = /phone|price|cost|फोन|कीमत|ಫೋನ್|ಬೆಲೆ/i.test(q);
    if (
      (m = on(
        "(?:(?:it'?s|it is|it costs|about|around|the (?:phone|price|emi) is|(?:an |the )?emi (?:of|is)) )*AMT(?: ?(?:a|per|every|each|/) ?month| monthly)?(?: emi)?",
        "(?:(?:हर महीने|प्रति माह|फोन|कीमत|EMI|ईएमआई) )*AMT(?: (?:प्रति |हर )?(?:महीने|महीना|माह))?(?: (?:का|की|के))?(?: (?:EMI|ईएमआई))?(?: है)?",
        "(?:(?:ತಿಂಗಳಿಗೆ|ಪ್ರತಿ ತಿಂಗಳು|ಫೋನ್|ಬೆಲೆ|EMI|ಇಎಂಐ) )*AMT(?: (?:ತಿಂಗಳಿಗೆ|ಪ್ರತಿ ತಿಂಗಳು))?(?: (?:EMI|ಇಎಂಐ))?",
      ))
    )
      return call(prev.args.item as string | undefined, m[1], MONTHLY.test(q) || (!price && !!prev.args.emi));
  }

  // English
  const CAN = "(?:can|could|should) i (?:safely )?";
  const BUY = "(?:buy|get|purchase|take|afford)";
  const ITEM = "(?:a |an |the |this |that |my )?(.+?)";
  const PER = "(?: ?(?:a|per|every|each|/) ?month| monthly)";
  const NOW = "(?: right now| now| today)?";
  if ((m = on(`${CAN}${BUY} ${ITEM} (?:on|with|for|through) (?:an? |monthly )?emi(?:,? (?:of|at|for|with))? AMT${PER}?${NOW}`, `${CAN}${BUY} ${ITEM} (?:on|with|for|at) (?:an? )?AMT${PER}? emi${NOW}`, `${CAN}${BUY} ${ITEM} (?:for|at|with) AMT${PER}${NOW}`))) return call(m[1], m[2], true);
  if ((m = on(`${CAN}(?:spend|pay|afford) AMT${PER} (?:on|for) ${ITEM}${NOW}`, `${CAN}(?:take|get|afford|pay) (?:an? )?emi of AMT${PER}?(?: (?:on|for) ${ITEM})?${NOW}`))) return call(m[2], m[1], true);
  if ((m = on(`${CAN}${BUY} ${ITEM} (?:on|with|through) (?:an? )?emi${NOW}`))) return call(m[1], undefined, true);
  if ((m = on(`${CAN}(?:spend|pay) AMT (?:on|for) (?:(?:a|an|this|that) |(?=new ))(.+?)${NOW}`, `${CAN}(?:buy|purchase) (?:an? )?AMT (.+?)${NOW}`))) return call(m[2], m[1], false);
  if ((m = on(`${CAN}${BUY} ${ITEM} (?:for|at|worth|costing) AMT${NOW}`))) return call(m[1], m[2], false);
  if ((m = on(`${CAN}(?:buy|purchase|afford) (?:(?:a|an|this|that) |(?=new ))(.+?)${NOW}`))) return call(m[1], undefined, false);

  // Hindi
  const HI = "(?:क्या )?(?:मैं )?(?:एक )?";
  const HI_PER = "(?: (?:प्रति|हर) (?:माह|महीने|महीना)| महीने| महीना| मासिक)";
  const HI_EMI = "(?:EMI|ईएमआई) (?:पर|में|से)";
  const HI_FIRST = "(?:(?:हर|प्रति) (?:महीने|माह) )?";
  const HI_BUY = "(?:खरीद|ले) सक(?:ता|ती|ते) ह(?:ूँ|ूं)";
  const HI_SPEND = "खर्च कर सक(?:ता|ती|ते) ह(?:ूँ|ूं)";
  if ((m = on(`${HI}${HI_FIRST}AMT${HI_PER}?(?: की| के| का| वाली)? ${HI_EMI} (?:एक )?(.+?) ${HI_BUY}`))) return call(m[2], m[1], true);
  if ((m = on(`${HI}(.+?) ${HI_FIRST}AMT${HI_PER}?(?: की| के| का| वाली)? ${HI_EMI} ${HI_BUY}`))) return call(m[1], m[2], true);
  if ((m = on(`${HI}${HI_EMI} (?:एक )?(.+?) ${HI_BUY}`, `${HI}(.+?) ${HI_EMI} ${HI_BUY}`))) return call(m[1], undefined, true);
  if ((m = on(`${HI}AMT (?:का|की|के|में|वाला) (?:एक )?(.+?) ${HI_BUY}`, `${HI}AMT (?:एक )?((?:नया|नए|नये|नई) .+?) पर ${HI_SPEND}`))) return call(m[2], m[1], false);
  if ((m = on(`${HI}((?:नया|नए|नये|नई) .+?) (?:पर|के लिए) AMT ${HI_SPEND}`, `${HI}(.+?) AMT में ${HI_BUY}`))) return call(m[1], m[2], false);
  if ((m = on(`${HI}(.+?) ${HI_BUY}`))) return call(m[1], undefined, false);

  // Kannada
  const KN = "(?:ನಾನು )?(?:ಒಂದು )?";
  const KN_FIRST = "(?:(?:ನಾನು )?(?:ತಿಂಗಳಿಗೆ|ಪ್ರತಿ ತಿಂಗಳು|ಮಾಸಿಕ) )?";
  const KN_PER = "(?: (?:ತಿಂಗಳಿಗೆ|ಪ್ರತಿ ತಿಂಗಳು|ತಿಂಗಳ))";
  const KN_EMI = "(?:EMI|ಇಎಂಐ) ?(?:ಯಲ್ಲಿ|ನಲ್ಲಿ|ಮೇಲೆ|ಮೂಲಕ|ಗೆ)";
  const KN_OF = "(?: ?(?:ಗಳ|ಯ|ನ))?";
  const KN_BUY = "(?:ಖರೀದಿಸ|ಖರೀದಿ ಮಾಡ|ಕೊಂಡುಕೊಳ್ಳ|ಕೊಳ್ಳ|ತೆಗೆದುಕೊಳ್ಳ|ತಗೊಳ್ಳ)ಬಹುದ(?:ೇ|ಾ)";
  const KN_SPEND = "ಖರ್ಚು ಮಾಡಬಹುದ(?:ೇ|ಾ)";
  if ((m = on(`${KN}${KN_FIRST}AMT${KN_OF}${KN_PER}? ${KN_EMI} (?:ನಾನು )?(?:ಒಂದು )?(.+?) ${KN_BUY}`))) return call(m[2], m[1], true);
  if ((m = on(`${KN}(.+?) ${KN_FIRST}AMT${KN_OF}${KN_PER}? ${KN_EMI} ${KN_BUY}`))) return call(m[1], m[2], true);
  if ((m = on(`${KN}${KN_EMI} (?:ಒಂದು )?(.+?) ${KN_BUY}`, `${KN}(.+?) ${KN_EMI} ${KN_BUY}`))) return call(m[1], undefined, true);
  if ((m = on(`${KN}AMT ?(?:ಗಳಿಗೆ|ಗೆ|ಯ|ಗಳ)? (?:ಒಂದು )?(.+?) ${KN_BUY}`, `${KN}AMT (ಹೊಸ .+?) ?(?:ಗೆ|ಗಾಗಿ|ಮೇಲೆ|ಕ್ಕೆ) ${KN_SPEND}`))) return call(m[2], m[1], false);
  if ((m = on(`${KN}(ಹೊಸ .+?) ?(?:ಗೆ|ಗಾಗಿ|ಮೇಲೆ|ಕ್ಕೆ) (?:ನಾನು )?AMT ${KN_SPEND}`))) return call(m[1], m[2], false);
  if ((m = on(`${KN}(.+?) ${KN_BUY}`))) return call(m[1], undefined, false);
  return null;
}

/** Names in "me, Ananya and Vikram". Null if any part is not a plain name. */
function people(view: SimView, s: string): string[] | null {
  const parts = s.split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*/i).filter((x) => x && !/^(me|myself|i|us)$/i.test(x));
  const names = parts.flatMap((x) => person(view, x) ?? []);
  return names.length && names.length === parts.length ? names : null;
}

/**
 * The tool call for a common sentence, or null.
 * `loose` is for when the language model cannot be reached: an unknown shop is then answered
 * with "I couldn't find any payments to ..." instead of being passed on.
 */
export function parseAsk(text: string, view: SimView, prev: Turn | null = null, loose = false): Call | null {
  const q = text
    .normalize("NFC")
    .replace(/[\u200b-\u200d\u093c“”"]/g, "")
    .replace(/’/g, "'")
    .replace(/[?!।.]+\s*$/u, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:(?:hey|hi|ok|okay|safedebit|please|कृपया|ದಯವಿಟ್ಟು),? )+/iu, "")
    .replace(/,? (?:please|प्लीज)$/iu, "")
    .replace(/\be\.? ?m\.? ?i\b\.?/gi, "EMI")
    .replace(/^(?:can|could|would) you (?:please )?/i, "");
  /** Groups of the first pattern that matches the whole sentence. */
  const on = (...patterns: string[]): (string | undefined)[] | null => {
    for (const p of patterns) {
      const m = q.match(new RegExp(`^${p.replaceAll("AMT", AMT)}$`, "iu"));
      if (m) return m;
    }
    return null;
  };
  let m: (string | undefined)[] | null;

  // ----- things to do -----
  const send = (who: string | undefined, amount?: string, note?: string): Call | null => {
    const recipient = person(view, who);
    const why = note === undefined ? undefined : indic(note) ? lookUp(NOTE, note) : name(note);
    return recipient && (note === undefined || why) ? { name: "sendMoney", args: { recipient, amount: rupees(amount), note: why } } : null;
  };
  const WANT = "(?:i (?:want|need|would like) to |i'd like to |let me )?";
  if ((m = on(`${WANT}(?:send|pay|transfer|give) AMT to (.+?)(?: for (.+))?`))) return send(m[2], m[1], m[3]);
  if ((m = on(`${WANT}(?:send|pay|transfer|give) AMT for (.+?) to (.+)`))) return send(m[3], m[1], m[2]);
  if ((m = on(`${WANT}(?:send|transfer) money to (.+?)(?: for (.+))?`))) return send(m[1], undefined, m[2]);
  if ((m = on(`${WANT}(?:send|pay|give) (.+?) AMT(?: for (.+))?`))) return send(m[1], m[2], m[3]);
  if ((m = on("(.+?) को (?:(.+?) के लिए )?AMT (?:भेजो|भेज दो|भेजें|भेजिए|भेजना है|दे दो)"))) return send(m[1], m[3], m[2]);
  if ((m = on("(.+?) ?(?:ಅವರಿಗೆ|ಗೆ) (?:(.+?) ?(?:ಕ್ಕೆ|ಗಾಗಿ|ಗೆ) )?AMT (?:ಕಳುಹಿಸಿ|ಕಳಿಸಿ|ಕಳುಹಿಸು|ಕಳಿಸು)"))) return send(m[1], m[3], m[2]);

  if ((m = on(`${WANT}pay (?:my |the )?(.+?)(?: now)?`, "(?:मेरा |मेरी )?(.+?) का बिल (?:भरो|भर दो|चुकाओ)", "(?:ನನ್ನ )?(.+?) ಬಿಲ್ (?:ಪಾವತಿಸಿ|ಕಟ್ಟಿ)"))) {
    const what = m[1]!.replace(/^(बिजली|ವಿದ್ಯುತ್|ಕರೆಂಟ್)$/, "electricity");
    if (EXTRA.test(what)) return null;
    const bill = matchBiller(view, what);
    if (bill.status === "one" || (bill.why === "many" && /bill|emi|premium|insurance|loan|sip/i.test(what))) return { name: "payBill", args: { biller: what } };
    return matchContact(view, what).status === "one" ? { name: "sendMoney", args: { recipient: what } } : null;
  }

  const split = (total: string | undefined, note: string | undefined, who: string): Call | null => {
    const others = people(view, who);
    const why = note?.replace(/^(?:a|an|the|my) /i, "").replace(/ ?bill$/i, "").trim();
    return others && (!why || name(why)) ? { name: "splitBill", args: { total: rupees(total), people: others, note: why || undefined } } : null;
  };
  if ((m = on(`${WANT}split (?:a |an |the |my )?AMT(?: (.+?))? (?:between|among|with) (.+)`))) return split(m[1], m[2], m[3]!);
  if ((m = on(`${WANT}split (.+?) of AMT (?:between|among|with) (.+)`))) return split(m[2], m[1], m[3]!);
  if ((m = on(`${WANT}split (.+?) (?:between|among|with) (.+)`))) return split(undefined, m[1], m[2]!);

  const goal = (amount: string | undefined, what: string | undefined, months?: string, month?: string, year?: string): Call | null => {
    const label = what?.replace(/^(?:a|an|the|my) /i, "").trim();
    const no = month ? monthNo(month) : undefined;
    if ((label && !name(label)) || no === 0) return null;
    const pretty = label && indic(label) ? toLatin(label).replace(/^Gova\b/, "Goa") : label;
    return { name: "createGoal", args: { target: rupees(amount), name: pretty, months: months ? Number(months) : undefined, month: no, year: year ? Number(year) : undefined } };
  };
  const SAVE = "(?:i (?:want|need|would like) to |i'd like to |help me )?save";
  const DUE = "(?: in (\\d{1,3}) months?| by (?:the end of )?([a-z]+)(?: (\\d{4}))?)?";
  if ((m = on(`${SAVE} AMT (?:for|towards) (.+?)${DUE}`, `(?:create|set|make|start|add) (?:a |an )?(?:new )?(?:savings? )?goal of AMT(?: (?:for|towards) (.+?))?${DUE}`))) return goal(m[1], m[2], m[3], m[4], m[5]);
  if ((m = on(`${SAVE} AMT${DUE} (?:for|towards) (.+?)`))) return goal(m[1], m[5], m[2], m[3], m[4]);
  if ((m = on("(?:मुझे )?(?:(\\d{1,3}) महीने में )?(.+?) के लिए AMT (?:बचाने हैं|बचाना है)", "(?:ನನಗೆ |ನಾನು )?(?:(\\d{1,3}) ತಿಂಗಳಲ್ಲಿ )?(.+?) ?ಗಾಗಿ AMT (?:ಉಳಿಸಬೇಕು|ಉಳಿಸಬೇಕಿದೆ)"))) return goal(m[3], m[2], m[1]);

  // ----- "can I buy this?" -----
  const buy = afford(on, q, prev);
  if (buy) return buy;

  // ----- dues, the reserve, safe to spend -----
  const spend = (amount: string | undefined, weekend: boolean): Call => ({ name: "canISpend", args: { amount: rupees(amount), ...(weekend ? { byDate: sunday(view) } : {}) } });
  if ((m = on("can i (?:safely )?(?:spend|afford)(?: to spend)? AMT(?: (?:on|for) ([a-z ]+?))??(?: (today|tonight|now|this weekend))?"))) {
    return m[2] && /\b(this|next|tomorrow|every|week|month|until|after|before)\b/i.test(m[2]) ? null : spend(m[1], /weekend/i.test(m[3] ?? ""));
  }
  if ((m = on("क्या मैं (इस वीकेंड |आज )?AMT खर्च कर सक(?:ता|ती) हूँ", "(ಈ ವಾರಾಂತ್ಯ |ಇಂದು )?(?:ನಾನು )?AMT ಖರ್ಚು ಮಾಡಬಹುದ(?:ೇ|ಾ)"))) return spend(m[2], /वीकेंड|ವಾರಾಂತ್ಯ/.test(m[1] ?? ""));

  // "will it bounce?" is left out on purpose: the answer would start with the wrong "Yes"
  if ((m = on("will (?:my |the )?(.+?) (?:go through|pass|be paid|get paid|clear)(?: this month| on time)?", "क्या (?:इस महीने )?मेरी (.+?) (?:इस महीने )?कट जाएगी", "(?:ಈ ತಿಂಗಳು )?ನನ್ನ (.+?) ಪಾವತಿಯಾಗುತ್ತದೆಯ(?:ೇ|ಾ)"))) {
    const what = m[1]!.replace(/ (?:payment|autopay|debit)$/i, "").replace(/^(ईएमआई|ಇಎಂಐ)$/, "EMI");
    const type = /^(?:loan )?emi$|^loan$/i.test(what) ? "EMI" : /^sip$/i.test(what) ? "SIP" : undefined;
    if (type) return { name: "willDuePass", args: { due: type } };
    const b = matchBiller(view, what);
    return b.status === "one" && view.upcoming.some((u) => u.mandate.id === b.item.mandateId) ? { name: "willDuePass", args: { due: b.item.name } } : null;
  }
  if (
    on(
      "how much (?:money )?(?:is|have you|are you|do you have|has been)(?: being)? (?:kept|keeping|keep|set)(?: safe| aside)?(?: (?:for|in) (?:my )?(?:dues|bills|autopays?|emis?|payments|reserve))?",
      "(?:how much is in|what is|what's|show) (?:my |the )?(?:safedebit )?reserve",
      "मेरी किस्तों के लिए कितना पैसा (?:सुरक्षित|अलग रखा) है",
      "ನನ್ನ ಪಾವತಿಗಳಿಗೆ ಎಷ್ಟು ಹಣ ಮೀಸಲಿದೆ",
    )
  )
    return { name: "reserveStatus", args: {} };
  if (on("(?:what are|what's|what is|when is|when are|show|show me|list) (?:my |the )?(?:next|upcoming) (?:dues?|bills?|autopays?)")) return { name: "nextDues", args: {} };
  if (on("(?:show|show me|list|what are) (?:my )?(?:recent|latest|last) (?:payments|transactions)", "who did i pay (?:recently|last)")) return { name: "showPayments", args: {} };

  // ----- past spending -----
  if ((m = on("where (?:did|do|have) i (?:spend|spent) (?:the )?most(?: (?:money|of my money))?(?: (.+))?"))) {
    const p = m[1] ? period(view, m[1]) : undefined;
    return m[1] && !p ? null : { name: "topMerchants", args: p ? { period: p } : {} };
  }
  if ((m = on("(?:how much|what) (?:money )?(?:did i|have i|i) (?:spend|spent|pay|paid|send|sent)(?: in total)?(?: (.+))?"))) {
    const rest = m[1] ?? "";
    const p = period(view, rest);
    if (!rest || p) return { name: "spendByCategory", args: { category: "all", ...(p ? { period: p } : {}) } };
    const of = rest.match(/^(?:on|at|to|with|for) (.+)$/i);
    const s = of && subjectAndPeriod(view, of[1]);
    return s?.subject ? spending(view, s.subject, s.period, loose) : null;
  }
  if ((m = on("(?:मैंने )?(.+? )?(?:मैंने )?(\\S+) (?:पर|पे|में) कितना (?:पैसा )?खर्च(?: हुआ| किया| हुए| किए)?(?: है)?", "(?:ನಾನು )?(.+? )?(\\S+?) ?(?:ಗೆ|ಗಾಗಿ|ಮೇಲೆ|ಕ್ಕೆ) (?:ನಾನು )?ಎಷ್ಟು (?:ಹಣ )?ಖರ್ಚ\\S*(?: \\S+)?"))) {
    const p = m[1] ? period(view, m[1]) : undefined;
    return m[1] && !p ? null : spending(view, m[2]!, p, loose);
  }

  // ----- follow-ups: only after a spending question, and only with what changed -----
  if (!prev) return null;
  if ((m = on("(?:and )?(?:is|was) (?:that|this|it) (?:more|less|higher|lower) than (.+)"))) {
    const p = period(view, m[1]!);
    const a = prev.args.period ?? prev.args.periodA ?? "this_month";
    return p && p !== a && prev.tool !== "topMerchants" ? { name: "compareSpending", args: { periodA: a, periodB: p } } : null;
  }
  const lead = /^(?:(?:and )?(?:what|how) about|and|और|ಮತ್ತು) /iu;
  const rest = q.replace(lead, "").replace(/^(?:for|on) /i, "").replace(/ (?:में|का)$/u, "");
  const s = subjectAndPeriod(view, rest);
  if (!s.subject && s.period) return { name: prev.tool === "compareSpending" ? "spendByCategory" : prev.tool, args: { period: s.period } };
  return lead.test(q) && s.subject ? spending(view, s.subject, s.period, loose) : null;
}
