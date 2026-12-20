import { describe, expect, it, vi } from "vitest";
import { amountIsSaid, matchContact, toIntent } from "../pay/resolve";
import { withKeys } from "../server/keys";
import { SCENARIOS, simulate } from "../sim";
import { LANGS } from "../voice/templates";
import { parseAsk, toLatin } from "./parse";
import { keepSubject, type Turn } from "./spending";
import { keepsNumbers, runTool } from "./tools";
import { HELP, understand } from "./understand";

const view = simulate("hero_demo@2026-12", "2026-12-21", "on", { decisionMode: "auto" });
const swiggy: Turn = { tool: "transactionsFor", args: { query: "Swiggy", period: "last_month" } };

// [sentence, tool, the arguments that matter, previous question]
const CASES: [string, string, Record<string, unknown>, Turn?][] = [
  ["Send ₹800 to Vikram for dinner", "sendMoney", { recipient: "Vikram", amount: 800, note: "dinner" }],
  ["Send ₹6,500 to Vikram", "sendMoney", { recipient: "Vikram", amount: 6500 }],
  ["please send Rs. 2,400 to Ananya K.", "sendMoney", { recipient: "Ananya K", amount: 2400 }],
  ["Pay Vikram 5k", "sendMoney", { recipient: "Vikram", amount: 5000 }],
  ["Can you transfer 500 rupees for lunch to Pooja?", "sendMoney", { recipient: "Pooja", amount: 500, note: "lunch" }],
  ["Send money to Pooja", "sendMoney", { recipient: "Pooja" }],
  ["Pay Vikram", "sendMoney", { recipient: "Vikram" }],
  ["Send ₹200 to Rohit", "sendMoney", { recipient: "Rohit", amount: 200 }],
  ["विक्रम को डिनर के लिए 500 रुपये भेजो", "sendMoney", { recipient: "Vikram N", amount: 500, note: "Dinner" }],
  ["पूजा को 500 रुपये भेजो", "sendMoney", { recipient: "Pooja R", amount: 500 }],
  ["ವಿಕ್ರಮ್ ಗೆ ಊಟಕ್ಕೆ 500 ರೂಪಾಯಿ ಕಳುಹಿಸಿ", "sendMoney", { recipient: "Vikram N", amount: 500, note: "Food" }],
  ["Vikram ಗೆ ಊಟಕ್ಕೆ 500 ರೂಪಾಯಿ ಕಳುಹಿಸಿ", "sendMoney", { recipient: "Vikram", amount: 500 }],
  ["Pay my electricity bill", "payBill", { biller: "electricity bill" }],
  ["Pay my EMI now", "payBill", { biller: "EMI" }],
  ["Split ₹2,400 dinner between me, Ananya and Rohit", "splitBill", { total: 2400, people: ["Ananya", "Rohit"], note: "dinner" }],
  ["Split the dinner bill of 2400 with Ananya and Vikram", "splitBill", { total: 2400, people: ["Ananya", "Vikram"], note: "dinner" }],
  ["Split the bill with Ananya", "splitBill", { people: ["Ananya"] }],
  ["I want to save ₹30,000 for a Goa trip by June", "createGoal", { target: 30000, name: "Goa trip", month: 6 }],
  ["I want to save 30k for a Goa trip in 6 months", "createGoal", { target: 30000, name: "Goa trip", months: 6 }],
  ["Create a goal of ₹50,000 for a laptop by March 2027", "createGoal", { target: 50000, name: "laptop", month: 3, year: 2027 }],
  ["6 महीने में गोवा ट्रिप के लिए 30 हज़ार रुपये बचाने हैं", "createGoal", { target: 30000, months: 6, name: "Goa Trip" }],
  ["Can I spend ₹3,000 on shopping this weekend?", "canISpend", { amount: 3000, byDate: "2026-12-27" }],
  ["can i afford 2000 today", "canISpend", { amount: 2000 }],
  ["क्या मैं इस वीकेंड 3,000 रुपये खर्च कर सकता हूँ?", "canISpend", { amount: 3000, byDate: "2026-12-27" }],
  ["ಈ ವಾರಾಂತ್ಯ ನಾನು 3,000 ರೂಪಾಯಿ ಖರ್ಚು ಮಾಡಬಹುದೇ?", "canISpend", { amount: 3000, byDate: "2026-12-27" }],
  ["Will my EMI go through this month?", "willDuePass", { due: "EMI" }],
  ["क्या इस महीने मेरी EMI कट जाएगी?", "willDuePass", { due: "EMI" }],
  ["ಈ ತಿಂಗಳು ನನ್ನ EMI ಪಾವತಿಯಾಗುತ್ತದೆಯೇ?", "willDuePass", { due: "EMI" }],
  ["Will my insurance premium be paid?", "willDuePass", { due: "Suraksha Health Insurance" }],
  ["How much is kept safe for my dues?", "reserveStatus", {}],
  ["मेरी किस्तों के लिए कितना पैसा सुरक्षित है?", "reserveStatus", {}],
  ["ನನ್ನ ಪಾವತಿಗಳಿಗೆ ಎಷ್ಟು ಹಣ ಮೀಸಲಿದೆ?", "reserveStatus", {}],
  ["what are my next dues", "nextDues", {}],
  ["Show my recent payments", "showPayments", {}],
  ["Where did I spend the most this month?", "topMerchants", { period: "this_month" }],
  ["How much did I spend on Swiggy last month?", "transactionsFor", { query: "Swiggy", period: "last_month" }],
  ["How much have I spent on food delivery this month?", "spendByCategory", { category: "food delivery", period: "this_month" }],
  ["How much did I spend on groceries in November?", "spendByCategory", { category: "groceries", period: "2026-11" }],
  ["How much did I spend last month?", "spendByCategory", { category: "all", period: "last_month" }],
  ["How much did I send to Vikram last month?", "transactionsFor", { query: "Vikram", period: "last_month" }],
  ["पिछले महीने किराने पर कितना खर्च हुआ?", "spendByCategory", { category: "Groceries", period: "last_month" }],
  ["ಕಳೆದ ತಿಂಗಳು ಸ್ವಿಗ್ಗಿಗೆ ಎಷ್ಟು ಖರ್ಚಾಯಿತು?", "transactionsFor", { query: "Swiggy", period: "last_month" }],
  ["ಕಳೆದ ತಿಂಗಳು Swiggy ಗೆ ಎಷ್ಟು ಖರ್ಚಾಯಿತು?", "transactionsFor", { query: "Swiggy", period: "last_month" }],
  ["What about this month?", "transactionsFor", { query: "Swiggy", period: "this_month" }, swiggy],
  ["And Zomato?", "transactionsFor", { query: "Zomato", period: "last_month" }, swiggy],
  ["what about groceries this month", "spendByCategory", { category: "groceries", period: "this_month" }, swiggy],
  ["और इस महीने?", "transactionsFor", { query: "Swiggy", period: "this_month" }, swiggy],
  ["ಈ ತಿಂಗಳು?", "transactionsFor", { query: "Swiggy", period: "this_month" }, swiggy],
  ["Is that more than this month?", "compareSpending", { category: "Swiggy", periodA: "last_month", periodB: "this_month" }, swiggy],
];

describe("understanding without the language model", () => {
  it.each(CASES)("%s", (text, tool, args, prev) => {
    const call = parseAsk(text, view, prev);
    expect(call?.name).toBe(tool);
    const turn = keepSubject(prev, { tool: call!.name, args: call!.args });
    expect(turn.args).toMatchObject(args);
    // the same safeguards as for the model: amounts are the user's own words, answers hold engine numbers only
    if (toIntent(tool, turn.args)) {
      const amount = (turn.args.amount ?? turn.args.total ?? turn.args.target) as number | undefined;
      expect(amount).toBe(args.amount ?? args.total ?? args.target);
      expect(amountIsSaid(amount, text)).toBe(true);
      return;
    }
    const r = runTool(view, turn.tool, turn.args);
    expect(r.tool).toBe(tool);
    for (const l of LANGS) expect(keepsNumbers(r.fallback[l], r)).toBe(true);
    expect(keepsNumbers(`${r.fallback.en} ₹4,321`, r)).toBe(false);
  });

  it.each([
    "Don't send ₹500 to Vikram",
    "Send ₹500 to Vikram tomorrow",
    "Send ₹500 to Vikram and ₹300 to Pooja",
    "Send ₹500 to Vikram every month",
    "Send ₹500 to Vikram if my salary comes",
    "Should I send ₹500 to Vikram?",
    "Did I send ₹500 to Vikram?",
    "Pay ₹500",
    "Pay my gym bill",
    "Will my EMI bounce?",
    "Will my gym membership go through?",
    "Can I spend ₹3,000 next month?",
    "How much did I spend on Swiggy and Zomato last month?",
    "How much did I spend on Xyzzy last month?",
    "I want to save ₹30,000 by working harder",
    "I want to save ₹30,000 for a car by tomorrow",
    "What about this month?", // nothing to follow up on
    "hello",
    "",
  ])("leaves to the model: %s", (text) => expect(parseAsk(text, view)).toBeNull());

  it("an EMI question is answered for every user, also when no EMI is coming up", () => {
    let none = 0;
    for (const s of SCENARIOS) {
      const v = simulate(`${s.id}@2026-12`, "2026-12-02", "on");
      const c = parseAsk("Will my EMI go through this month?", v)!;
      const r = runTool(v, c.name, c.args);
      const due = v.upcoming.some((u) => u.mandate.type === "EMI");
      if (!due) none++;
      expect(r.fallback.en.includes("no EMI due"), s.id).toBe(!due);
      for (const l of LANGS) expect(keepsNumbers(r.fallback[l], r)).toBe(true);
    }
    expect(none).toBeGreaterThan(0);
  });

  it("small talk after a spending question is not a follow-up", () => {
    for (const t of ["thanks", "show me something nice", "what about my future"]) expect(parseAsk(t, view, swiggy), t).toBeNull();
  });

  it("names in Kannada and Hindi letters find the right person, and an unknown one is still asked about", () => {
    expect(["विक्रम", "ವಿಕ್ರಮ್", "ಅನನ್ಯ", "अनन्या", "रोहित"].map(toLatin)).toEqual(["Vikram", "Vikram", "Ananya", "Ananya", "Rohit"]);
    expect(parseAsk("रोहित को 500 रुपये भेजो", view)!.args.recipient).toBe("Rohit");
    expect(matchContact(view, "Rohit").status).toBe("ask");
  });
});

describe("when the language model is busy", () => {
  const busy = async () => Promise.reject(new Error("busy"));

  it("every demo sentence is understood without calling it", async () => {
    const model = vi.fn(busy);
    for (const [text, tool, , prev] of CASES) expect(await understand(text, view, prev ?? null, model)).toMatchObject({ by: "code", call: { name: tool } });
    expect(model).not.toHaveBeenCalled();
  });

  it("an unusual sentence gets an honest answer or a hint, never an error and never a guessed payment", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const shop = await understand("How much did I spend on Xyzzy last month?", view, null, busy);
    expect(runTool(view, shop.call!.name, shop.call!.args).fallback.en).toContain(`couldn't find any payments to "Xyzzy"`);
    for (const t of ["tell me a story about money", "Don't send ₹500 to Vikram", "Send ₹500 to Vikram tomorrow"]) expect(await understand(t, view, null, busy)).toEqual({ call: null, by: "nobody" });
    for (const l of LANGS) expect(HELP[l].length).toBeGreaterThan(20);
    warn.mockRestore();
  });

  it("otherwise the model reads what the patterns don't cover", async () => {
    expect(await understand("shift five hundred over to Vik", view, null, async () => ({ name: "sendMoney", args: {} }))).toMatchObject({ by: "model" });
  });
});

describe("second Groq key", () => {
  const reply = (status: number, after?: string) => new Response("{}", { status, headers: after ? { "retry-after": after } : {} });

  it("takes over when the first is busy, broken or unreachable", async () => {
    const failures = [async () => reply(429, "30"), async () => reply(401), async () => reply(500), async () => Promise.reject(new TypeError("fetch failed"))];
    for (const [i, fail] of failures.entries()) {
      const used: string[] = [];
      const r = await withKeys([`a${i}`, `b${i}`], async (k) => (used.push(k), k === `a${i}` ? fail() : reply(200)));
      expect(r.ok).toBe(true);
      expect(used).toEqual([`a${i}`, `b${i}`]);
    }
  });

  it("a busy key is left alone until its limit has passed", async () => {
    const used: string[] = [];
    const send = async (k: string) => (used.push(k), k === "x1" ? reply(429, "30") : reply(200));
    for (const t of [1, 10_000, 31_000]) await withKeys(["x1", "x2"], send, { now: () => t });
    expect(used).toEqual(["x1", "x2", "x2", "x1", "x2"]);
  });

  it("waits once for a short limit, gives up on a long one, and never shows a key", async () => {
    let t = 0;
    let n = 0;
    const clock = { now: () => t, sleep: async (ms: number) => void (t += ms), waitUpTo: 6000 };
    expect((await withKeys(["w1"], async () => (n++ ? reply(200) : reply(429, "3")), clock)).ok).toBe(true);
    await expect(withKeys(["secret-key"], async () => reply(429, "40"), clock)).rejects.toThrow("Language model unavailable (status 429)");
    await expect(withKeys([undefined, ""], async () => reply(200))).rejects.toThrow("No API key");
  });
});
