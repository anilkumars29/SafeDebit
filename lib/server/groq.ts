import "server-only";
import { CATEGORIES } from "../ai/categorize";
import { addDays, weekday } from "../sim/dates";
import { PERIODS, type Turn } from "../ask/spending";
import type { Lang } from "../voice/templates";
import { withKeys } from "./keys";

const MODEL = "openai/gpt-oss-120b";

type Msg = { role: "system" | "user" | "assistant" | "tool"; content: string; tool_call_id?: string; tool_calls?: unknown[] };

/**
 * GROQ_API_KEY first, then GROQ_API_KEY_2 if it is set. Groq counts its limits per organisation,
 * so a second key only helps if it belongs to another one.
 * `patient`: wait out a short limit. Phrasing is not patient, because an exact answer is already there.
 */
async function chat(body: Record<string, unknown>, patient = false) {
  const r = await withKeys(
    [process.env.GROQ_API_KEY, process.env.GROQ_API_KEY_2],
    (key) =>
      fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ model: MODEL, temperature: 0, ...body }),
        signal: AbortSignal.timeout(8000),
      }),
    { waitUpTo: patient ? 6000 : 0 },
  );
  return (await r.json()) as { choices: { message: { content: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[] };
}

/** Speech to text in the given language. */
export async function whisper(audio: Buffer, mime: string, lang: Lang): Promise<string> {
  const r = await withKeys([process.env.GROQ_API_KEY, process.env.GROQ_API_KEY_2], (key) => {
    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array(audio)], { type: mime }), mime.includes("wav") ? "q.wav" : "q.m4a");
    fd.append("model", "whisper-large-v3");
    fd.append("language", lang);
    fd.append("temperature", "0");
    return fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd, signal: AbortSignal.timeout(10_000) });
  });
  return ((await r.json()) as { text: string }).text;
}

const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []) => ({ type: "function", function: { name, description, parameters: { type: "object", properties, required } } });

/** Questions about past spending. Subject and period are left out when the user didn't say them. Kept short: every call sends all of it. */
function spendingSpecs() {
  const period = { type: "string" };
  return [
    fn("spendByCategory", "How much was spent on a subject in a period.", { category: { type: "string" }, period }),
    fn("compareSpending", "Compare a subject between two periods.", { category: { type: "string" }, periodA: period, periodB: period }),
    fn("topMerchants", "Where the user spent the most.", { period }),
    fn("transactionsFor", "Payments to one merchant or person: how much, how many, latest.", { query: { type: "string" }, period }),
    fn("showPayments", "List the user's recent payments.", {}),
  ];
}

/** Things to do. The app always shows a confirmation screen; these only describe the request. */
function actionSpecs() {
  const [text, rupees] = [{ type: "string" }, { type: "number" }];
  return [
    fn("sendMoney", "Send money to a person now.", { recipient: text, amount: rupees, note: text }),
    fn("payBill", "Pay a bill, EMI or premium now.", { biller: { type: "string", description: "in English, e.g. electricity" } }),
    fn("splitBill", "Split a bill with other people.", { total: rupees, people: { type: "array", items: text, description: "the others, not the user" }, note: text }),
    fn("affordability_check", "Can the user afford to buy a thing?", { item: text, amount: rupees, monthly: { type: "boolean", description: "true if amount is an EMI" } }),
    fn("createGoal", "Save money for something.", { name: { type: "string", description: "short, in English" }, target: rupees, months: { type: "number", description: "if 'in N months'" }, month: { type: "number", description: "deadline month 1-12 if named" }, year: { type: "number" } }),
  ];
}

const RULES =
  `Periods: ${PERIODS.join(", ")}, or YYYY-MM (a cycle runs from salary to salary). ` +
  `Spending subjects: a merchant or app as said, "food delivery", "all", or ${CATEGORIES.filter((c) => c !== "Income").join(", ")}. ` +
  "Use sendMoney, payBill, splitBill, createGoal only when the user asks to do it now, not for questions. " +
  "Write names in Latin letters exactly as said; never guess or complete one. Leave out any detail the user did not say.";

export const TOOL_SPECS = [
  {
    type: "function",
    function: {
      name: "canISpend",
      description: "Whether the user can spend an amount without putting any upcoming AutoPay or kept-aside payment at risk.",
      parameters: {
        type: "object",
        properties: {
          amount: { type: "number", description: "Rupees the user wants to spend, as a plain number (convert words like 'three thousand' to 3000)" },
          byDate: { type: "string", description: "Optional YYYY-MM-DD the spending happens by (e.g. this weekend)" },
        },
        required: ["amount"],
      },
    },
  },
  { type: "function", function: { name: "nextDues", description: "The user's next upcoming AutoPay dues.", parameters: { type: "object", properties: {} } } },
  {
    type: "function",
    function: {
      name: "willDuePass",
      description: "Whether a specific upcoming AutoPay (EMI, SIP, insurance, bill, or a payee name) will go through.",
      parameters: { type: "object", properties: { due: { type: "string", description: "EMI, SIP, insurance, bill, subscription, or part of the payee name" } } },
    },
  },
  ...spendingSpecs(),
  ...actionSpecs(),
  { type: "function", function: { name: "reserveStatus", description: "How much SafeDebit is keeping safe for dues and how much is promised this month.", parameters: { type: "object", properties: {} } } },
];

/** Step 1: understand the question and pick ONE tool (no math). */
export async function pickTool(question: string, today: string, prev?: Turn | null): Promise<{ name: string; args: Record<string, unknown> }> {
  const res = await chat({
    messages: [
      {
        role: "system",
        content: `You route requests for SafeDebit, an AutoPay safety and money assistant in a payments app. Today is ${new Date(`${today}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" })} ${today}. The question may be in English, Kannada or Hindi. Call exactly one tool. Never calculate money yourself. For "this weekend" use byDate ${addDays(today, (7 - weekday(today)) % 7)}. ${RULES}`,
      },
      ...(prev ? [{ role: "system" as const, content: `The user's previous question was answered with ${prev.tool} ${JSON.stringify(prev.args)}. If the new message is a follow-up ("what about this month?"), call the same kind of tool and fill in only what changed.` }] : []),
      { role: "user", content: question },
    ] satisfies Msg[],
    tools: TOOL_SPECS,
    tool_choice: "required",
  }, true);
  const call = res.choices[0].message.tool_calls?.[0];
  if (!call) return { name: "reserveStatus", args: {} };
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(call.function.arguments || "{}");
  } catch {}
  return { name: call.function.name, args };
}

const LANG_NAME = { en: "English", kn: "Kannada", hi: "Hindi" } as const;

/** Step 2: phrase the tool's answer in the user's language, copying numbers exactly. */
export async function phrase(question: string, lang: keyof typeof LANG_NAME, facts: Record<string, string>, reference: string): Promise<string> {
  const res = await chat({
    messages: [
      {
        role: "system",
        content:
          `You are SafeDebit's voice. Answer in ${LANG_NAME[lang]} in at most two short sentences, warm and simple. ` +
          "Use ONLY the facts given. Copy every rupee amount and date exactly as written in the facts (same digits and commas, with ₹). " +
          "Never write any other number, not even in words. Do not add, round, convert or calculate any number. Do not give financial advice beyond the facts.",
      },
      { role: "user", content: `Question: ${question}\nFacts: ${JSON.stringify(facts)}\nA correct plain answer (for meaning only): ${reference}` },
    ] satisfies Msg[],
  });
  return (res.choices[0].message.content ?? "").trim();
}
