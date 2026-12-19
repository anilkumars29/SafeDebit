import "server-only";

const MODEL = "openai/gpt-oss-120b";

type Msg = { role: "system" | "user" | "assistant" | "tool"; content: string; tool_call_id?: string; tool_calls?: unknown[] };

async function chat(body: Record<string, unknown>) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error("GROQ_API_KEY is not set");
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, temperature: 0, ...body }),
  });
  if (!r.ok) throw new Error(`Groq ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()) as { choices: { message: { content: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[] };
}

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
  { type: "function", function: { name: "reserveStatus", description: "How much SafeDebit is keeping safe for dues and how much is promised this month.", parameters: { type: "object", properties: {} } } },
];

/** Step 1: understand the question and pick ONE tool (no math). */
export async function pickTool(question: string, today: string): Promise<{ name: string; args: Record<string, unknown> }> {
  const res = await chat({
    messages: [
      {
        role: "system",
        content: `You route questions for SafeDebit, an AutoPay safety feature in a payments app. Today is ${new Date(`${today}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" })} ${today}. The question may be in English, Kannada or Hindi. Call exactly one tool. Never calculate money yourself. "This weekend" means the coming Saturday-Sunday (use the Sunday as byDate; if today is Saturday or Sunday, this weekend is today's).`,
      },
      { role: "user", content: question },
    ] satisfies Msg[],
    tools: TOOL_SPECS,
    tool_choice: "required",
  });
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
          "Do not add, round, convert or calculate any number. Do not give financial advice beyond the facts.",
      },
      { role: "user", content: `Question: ${question}\nFacts: ${JSON.stringify(facts)}\nA correct plain answer (for meaning only): ${reference}` },
    ] satisfies Msg[],
  });
  return (res.choices[0].message.content ?? "").trim();
}
