// Sentence -> tool call, in an order that never depends on the language model being available:
// 1. plain-code patterns  2. the language model  3. patterns again, less strict  4. a helpful reply

import type { SimView } from "../sim";
import type { Lang } from "../voice/templates";
import { parseAsk, type Call } from "./parse";
import type { Turn } from "./spending";

export type Understood = { call: Call; by: "code" | "model" } | { call: null; by: "nobody" };

export async function understand(text: string, view: SimView, prev: Turn | null, model: () => Promise<Call>): Promise<Understood> {
  const sure = parseAsk(text, view, prev);
  if (sure) return { call: sure, by: "code" };
  try {
    return { call: await model(), by: "model" };
  } catch (e) {
    console.warn("[ask] language model unavailable:", e instanceof Error ? e.message : "unknown error");
    const guess = parseAsk(text, view, prev, true);
    return guess ? { call: guess, by: "code" } : { call: null, by: "nobody" };
  }
}

/** Shown instead of an error when the model is busy and the sentence is an unusual one. */
export const HELP: Record<Lang, string> = {
  en: "I didn't follow that. Try “How much did I spend on Swiggy last month?”, “Can I spend ₹3,000?” or “Send ₹500 to” and a name.",
  hi: "मैं यह समझ नहीं पाया। ऐसे पूछकर देखें: “पिछले महीने Swiggy पर कितना खर्च हुआ?” या “क्या मैं 3,000 रुपये खर्च कर सकता हूँ?”",
  kn: "ಅದು ನನಗೆ ಅರ್ಥವಾಗಲಿಲ್ಲ. ಹೀಗೆ ಕೇಳಿ ನೋಡಿ: “ಕಳೆದ ತಿಂಗಳು Swiggy ಗೆ ಎಷ್ಟು ಖರ್ಚಾಯಿತು?” ಅಥವಾ “ನಾನು 3,000 ರೂಪಾಯಿ ಖರ್ಚು ಮಾಡಬಹುದೇ?”",
};
