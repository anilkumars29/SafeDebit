import { beforeAll, describe, expect, it } from "vitest";
import { isValidAction, toActions, type UserAction } from "./actions/types";
import { categorize, isSpending, type Category } from "./ai/categorize";
import { categorizeContext, insightsFor } from "./ai/insights";
import { keepSubject, periodRange } from "./ask/spending";
import { keepsNumbers, runTool, safeToSpend } from "./ask/tools";
import { deadlineFrom, monthlyNeeded, streakOf } from "./goals/plan";
import { amountIsSaid, amountsIn, checkPayment, contactsOf, goalDraft, matchBiller, matchContact, splitShares, toIntent } from "./pay/resolve";
import { addMonths, currentMonthIST, dateIn } from "./sim/dates";
import { runScenario, runScenarioOn, scenarioRef, SCENARIOS, simulate, type DecisionValue, type ScenarioId, type SimView } from "./sim";
import { friendsOf, storyMoments, storyOutcome } from "./sim/story";
import { actionText, changeText, checkText, planText } from "./voice/phase7";
import { LANGS, voiceLinesFor } from "./voice/templates";

const YM = "2026-12";
const taps: Record<string, DecisionValue> = {};
beforeAll(() => {
  for (const o of runScenarioOn("hero_demo", YM).offers) taps[o.key] = o.kind === "autopay" ? "decline" : "accept";
});
const hero = (n: number, actions: UserAction[] = []) => simulate(scenarioRef("hero_demo", YM), dateIn(YM, n), "on", { decisions: taps, decisionMode: "ask", actions });
const at = (id: ScenarioId, n: number, actions: UserAction[] = [], mode: "on" | "off" = "on") => simulate(scenarioRef(id, YM), dateIn(YM, n), mode, { actions });
const pay = (n: number, amount: number, allowKept = 0, key = "p1"): UserAction => ({ key, date: dateIn(YM, n), kind: "payment", payload: { to: "Ananya K", vpa: "ananya.k@okhdfcbank", amount, note: "Dinner", allowKept } });
const goal = (n: number, target = 30000, deadline = "2027-06-30"): UserAction => ({ key: "g1", date: dateIn(YM, n), kind: "goal_create", payload: { goalId: "goa", name: "Goa trip", target, deadline } });
const topUp = (n: number, amount: number, cycle: string, key = "t1"): UserAction => ({ key, date: dateIn(YM, n), kind: "goal_topup", payload: { goalId: "goa", amount, cycle } });

describe("categories", () => {
  // the simulator's own label is the answer key; the categoriser never sees it
  const KEY: Partial<Record<string, Category>> = { food: "Food and dining", groceries: "Groceries", travel: "Travel and transport", shopping: "Shopping", rent: "Housing (rent)", salary: "Income", payout: "Income" };
  const TYPE = { EMI: "EMIs and loans", SIP: "Investments (SIP)", insurance: "Insurance", utility: "Utilities", subscription: "Entertainment" } as const;

  it("every scenario user's transactions land in the right category", () => {
    let total = 0;
    let right = 0;
    const odd = new Set<string>();
    for (const s of SCENARIOS) {
      const v = at(s.id, 31);
      const ctx = categorizeContext(v);
      const types = new Map(v.run.spec.mandates.map((m) => [m.id, m.type]));
      for (const t of v.transactions) {
        const want = t.category === "mandate" && types.has(t.mandateId!) ? TYPE[types.get(t.mandateId!)!] : KEY[t.category];
        if (!want) continue;
        total++;
        const got = categorize(t, ctx);
        if (got === want) right++;
        else odd.add(`${t.counterparty}: ${got}`);
      }
    }
    expect(total).toBeGreaterThan(5000);
    expect(right / total).toBeGreaterThan(0.95);
    // the only differences are ones a person would also call differently from the simulator's "shopping"
    for (const o of odd) expect(o).toMatch(/Recharge: Utilities|Pharmacy: Health/);
  });

  it("rent needs the AI's detection; a correction is used for that payee everywhere", () => {
    const rent = hero(21).transactions.find((t) => t.counterparty === "Lakshmamma K")!;
    expect(categorize(rent, categorizeContext(hero(21)))).toBe("Housing (rent)");
    expect(categorize(rent, categorizeContext(simulate(scenarioRef("hero_demo", YM), dateIn(YM, 21), "on", { forecaster: "rules" })))).toBe("Personal transfers");
    const v = hero(21, [{ key: "c", date: dateIn(YM, 20), kind: "category_fix", payload: { counterparty: "Toit Brewpub", category: "Entertainment" } }]);
    const toit = v.transactions.filter((t) => t.counterparty === "Toit Brewpub");
    expect(toit.length).toBeGreaterThan(0);
    for (const t of toit) expect(categorize(t, categorizeContext(v))).toBe("Entertainment");
    expect(v.balance).toBe(hero(21).balance); // labels never change money
  });
});

describe("insights", () => {
  it("adds up to the real transactions of this cycle, and compares with the user's own past", () => {
    for (const s of SCENARIOS) {
      const v = at(s.id, 21);
      const i = insightsFor(v);
      if (!i) continue;
      const spent = v.transactions.filter((t) => isSpending(t) && t.date >= i.cycleStart).reduce((a, t) => a + t.amount, 0);
      expect(i.total).toBe(spent);
      expect(i.categories.reduce((a, c) => a + c.spent, 0)).toBe(spent);
      expect(i.safeToSpend).toBe(safeToSpend(v).safe);
      expect(i.changes.length).toBeLessThanOrEqual(3);
      for (const c of i.changes) {
        expect(c.spent).toBeGreaterThan(c.usual);
        for (const lang of LANGS) {
          const line = changeText(c, lang);
          for (const n of line.numbers) expect(line.text).toContain(n);
          expect(line.text).not.toMatch(/NaN|undefined|\{\w+\}/);
        }
      }
    }
  });
});

describe("Ask SafeDebit: spending", () => {
  it("sums match the transactions, for a merchant, a category and everything", () => {
    const v = hero(21);
    const sum = (f: (t: SimView["transactions"][number]) => boolean) => v.transactions.filter((t) => isSpending(t) && t.date.startsWith("2026-11") && f(t)).reduce((a, t) => a + t.amount, 0).toLocaleString("en-IN");
    expect(runTool(v, "transactionsFor", { query: "swiggy", period: "last_month" }).facts.totalSpent).toBe(sum((t) => t.counterparty === "Swiggy"));
    expect(runTool(v, "spendByCategory", { category: "all", period: "last_month" }).facts.totalSpent).toBe(sum(() => true));
    const ctx = categorizeContext(v);
    expect(runTool(v, "spendByCategory", { category: "Groceries", period: "2026-11" }).facts.totalSpent).toBe(sum((t) => categorize(t, ctx) === "Groceries"));
    expect(runTool(v, "spendByCategory", { category: "Xyzzy Cafe", period: "last_month" }).facts.found).toBe("no");
    expect(periodRange(v, "last_month")).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
  });

  it("a follow-up keeps its subject, and then its period", () => {
    const first = { tool: "transactionsFor", args: { query: "Swiggy", period: "last_month" } };
    const second = keepSubject(first, { tool: "transactionsFor", args: { period: "this_month" } });
    expect(second.args).toEqual({ query: "Swiggy", period: "this_month" });
    // the model may switch tools or send an empty subject: the subject still survives
    expect(keepSubject(first, { tool: "spendByCategory", args: { category: "", period: "this_month" } }).args).toEqual({ category: "Swiggy", period: "this_month" });
    // "and Zomato?" keeps the period
    expect(keepSubject(second, { tool: "transactionsFor", args: { query: "Zomato" } }).args).toEqual({ query: "Zomato", period: "this_month" });
    // "compare with last month"
    expect(keepSubject(second, { tool: "compareSpending", args: { periodB: "last_month" } }).args).toEqual({ category: "Swiggy", periodA: "this_month", periodB: "last_month" });
    // a new subject is never overwritten, and other questions are left alone
    expect(keepSubject(first, { tool: "spendByCategory", args: { category: "Shopping", period: "this_month" } }).args.category).toBe("Shopping");
    expect(keepSubject(first, { tool: "nextDues", args: {} }).args).toEqual({});
    // the answer really is about Swiggy
    expect(runTool(hero(21), second.tool, second.args).fallback.en).toContain("Swiggy");
  });

  it("every answer is complete in three languages, and an invented number is rejected", () => {
    const v = hero(21);
    const asks: [string, Record<string, unknown>][] = [["spendByCategory", { category: "food delivery", period: "this_cycle" }], ["compareSpending", { category: "shopping", periodA: "this_month", periodB: "last_month" }], ["topMerchants", { period: "this_month" }], ["transactionsFor", { query: "Toit", period: "this_month" }], ["showPayments", {}]];
    for (const [tool, args] of asks) {
      const r = runTool(v, tool, args);
      expect(r.tool).toBe(tool);
      for (const lang of LANGS) {
        expect(r.fallback[lang]).not.toMatch(/NaN|undefined/);
        expect(keepsNumbers(r.fallback[lang], r), `${tool} ${lang}`).toBe(true);
      }
      expect(keepsNumbers(`${r.fallback.en} You could save ₹4,321.`, r)).toBe(false);
    }
  });
});

describe("understanding a payment request", () => {
  it("only an exact name is sure; anything else is asked", () => {
    const v = hero(21);
    expect(matchContact(v, "Ananya")).toMatchObject({ status: "one", item: { name: "Ananya K", vpa: "ananya.k@okhdfcbank" } });
    expect(matchContact(v, "ananya k")).toMatchObject({ status: "one" });
    expect(matchContact(v, "K")).toMatchObject({ status: "ask", why: "many" });
    expect(matchContact(v, "Anania")).toMatchObject({ status: "ask", why: "unclear", options: [{ name: "Ananya K" }] });
    expect(matchContact(v, "Rohit")).toMatchObject({ status: "ask", why: "unclear" });
    expect(matchContact(v, undefined)).toMatchObject({ status: "ask", why: "missing" });
    expect(matchContact(v, "landlord")).toMatchObject({ status: "one", item: { name: "Lakshmamma K" } });
    for (const c of contactsOf(v)) expect(v.transactions.some((t) => t.counterparty === c.name && t.direction === "debit" && t.channel === "upi_person")).toBe(true);
    expect(matchBiller(v, "electricity bill")).toMatchObject({ status: "one", item: { name: "BESCOM Electricity", due: { amount: 1200 } } });
  });

  it("an amount the user did not say is not trusted", () => {
    expect(amountsIn("Send ₹2,400 and 5k and 1.5 lakh")).toEqual([2400, 5000, 150000]);
    expect(amountsIn("೫೦೦ ರೂಪಾಯಿ ಮತ್ತು ३० हज़ार")).toEqual([500, 30000]);
    expect(amountIsSaid(500, "Send ₹500 to Ananya")).toBe(true);
    expect(amountIsSaid(5000, "Send ₹500 to Ananya")).toBe(false);
    expect(amountIsSaid(undefined, "Send money to Ananya")).toBe(true);
    expect(toIntent("sendMoney", { recipient: "Ananya", amount: -5 })).toMatchObject({ kind: "send", amount: undefined });
    expect(toIntent("splitBill", { total: 2400, people: ["me", "Ananya", 7] })).toMatchObject({ people: ["Ananya"] });
    expect(toIntent("nextDues", {})).toBeNull();
  });

  it("split shares always add up to the bill", () => {
    expect(splitShares(2400, 2)).toEqual({ each: 800, mine: 800 });
    for (const [total, n] of [[1000, 2], [101, 3], [7, 5]]) {
      const s = splitShares(total, n);
      expect(s.mine + s.each * n).toBe(total);
    }
  });
});

describe("a payment that would use kept money", () => {
  it("always warns, is refused without the second confirmation, and never takes more than was agreed", () => {
    let warned = 0;
    for (const s of SCENARIOS)
      for (const n of [4, 12, 21, 28])
        for (const extra of [1, 700, 2500]) {
          const v = at(s.id, n);
          if (!v.safedebit?.active) continue;
          const safe = safeToSpend(v).safe;
          const c = checkPayment(v, safe + extra);
          expect(c.verdict, `${s.id} ${n}`).not.toBe("safe");
          if (safe > 0) expect(checkPayment(v, safe).verdict).toBe("safe");
          if (c.verdict !== "uses_kept") continue;
          warned++;
          expect(c.kept).toBe(extra);
          for (const lang of LANGS) {
            const line = checkText(c, lang, true);
            expect(line.text).not.toMatch(/NaN|undefined|\{\w+\}/);
            for (const x of line.numbers) expect(line.text).toContain(x);
          }
          const blocked = at(s.id, n, [pay(n, safe + extra)]);
          expect(blocked.actionsToday[0]).toMatchObject({ ok: false, reason: "kept_money" });
          expect([blocked.balance, blocked.safedebit!.reserve]).toEqual([v.balance, v.safedebit.reserve]);
          expect(at(s.id, n, [pay(n, safe + extra, extra - 1)]).actionsToday[0].ok).toBe(false);
          const agreed = at(s.id, n, [pay(n, safe + extra, extra)]);
          expect(agreed.actionsToday[0]).toMatchObject({ ok: true, kept: extra, fromReserve: c.fromReserve });
          expect(agreed.balance + agreed.safedebit!.reserve).toBe(v.balance + v.safedebit.reserve - safe - extra);
        }
    expect(warned).toBeGreaterThan(30);
  });

  it("names the due the reserve was kept for", () => {
    const v = hero(16);
    const c = checkPayment(v, v.balance + 1200);
    expect(c).toMatchObject({ verdict: "uses_kept", fromReserve: 1200, reserveFor: { label: "due", type: "insurance", date: "2026-12-20" } });
    expect(checkText(c, "en", false).text).toContain("This would use ₹1,200 kept for your insurance premium on 20 December");
  });

  it("a safe payment changes balance and History, and leaves the reserve alone", () => {
    const [before, after] = [hero(21), hero(21, [pay(21, 800)])];
    expect(after.balance).toBe(before.balance - 800);
    expect(after.safedebit!.reserve).toBe(before.safedebit!.reserve);
    expect(after.transactions.at(-1)).toMatchObject({ counterparty: "Ananya K", amount: 800, direction: "debit" });
    expect(insightsFor(after)!.total).toBe(insightsFor(before)!.total + 800);
    for (const lang of LANGS) expect(voiceLinesFor(after, lang).find((l) => l.event === "user_payment")!.text).toContain("800");
  });

  it("a bill paid early is not taken again by AutoPay", () => {
    const bill = { key: "b", date: dateIn(YM, 8), kind: "payment", payload: { to: "BESCOM Electricity", amount: 991, allowKept: 0, bill: { mandateId: "story-power", dueDate: dateIn(YM, 11) } } } as UserAction;
    const due = hero(8).run.dues.find((d) => d.mandateId === "story-power" && d.date === dateIn(YM, 11))!;
    (bill.payload as { amount: number }).amount = due.amount;
    const v = hero(12, [bill]);
    expect(v.transactions.filter((t) => t.mandateId === "story-power" && t.date.startsWith(YM) && t.status === "success")).toHaveLength(1);
    expect(v.actions[0].ok).toBe(true);
  });
});

describe("savings goals", () => {
  it("the monthly amount is plain arithmetic", () => {
    expect(goalDraft("2026-12-22", { kind: "goal", name: "goa trip", target: 30000, month: 6 })).toEqual({ ok: true, goal: { name: "Goa trip", target: 30000, deadline: "2027-06-30", monthly: 5000 } });
    expect(deadlineFrom("2026-12-22", { month: 6, year: 2026 })).toBe("2027-06-30"); // a past year from the model
    expect(goalDraft("2026-12-22", { kind: "goal", target: 30000 })).toMatchObject({ ok: false, missing: "deadline" });
    expect(goalDraft("2026-12-22", { kind: "goal", months: 6 })).toMatchObject({ ok: false, missing: "target" });
    expect(deadlineFrom("2026-12-22", { months: 6 })?.slice(0, 7)).toBe("2027-06");
    expect(monthlyNeeded(30000, 8000, "2027-02-10", "2027-06-30")).toBe(5500); // the example in the brief
    expect(streakOf(["2026-10", "2026-11", "2026-12"], "2026-12")).toBe(3);
    expect(streakOf(["2026-09", "2026-11"], "2026-12")).toBe(1);
  });

  it("suggestions and top-ups never take reserve money, on any user and any day", () => {
    let cards = 0;
    for (const s of SCENARIOS)
      for (const n of [3, 8, 13, 22, 29]) {
        const before = at(s.id, n);
        if (!before.safedebit?.active) continue;
        const v = at(s.id, n, [goal(n, 5_00_000, "2027-03-31")]);
        for (const c of v.safedebit!.savings) {
          cards++;
          expect(v.safedebit!.reserve).toBeGreaterThanOrEqual(v.safedebit!.target);
          expect(c.amount).toBeLessThanOrEqual(safeToSpend(v).safe);
          const after = at(s.id, n, [goal(n, 5_00_000, "2027-03-31"), topUp(n, c.amount, c.cycle)]);
          expect(after.safedebit!.reserve, `${s.id} ${n}`).toBe(v.safedebit!.reserve);
          expect(after.balance).toBe(v.balance - c.amount);
          expect(after.safedebit!.goals[0].saved).toBe(c.amount);
          expect(after.safedebit!.savings).toEqual([]); // once per income cycle
        }
        // asking for more than is safe is refused by the engine itself
        const greedy = at(s.id, n, [goal(n), topUp(n, safeToSpend(before).safe + 100, "x")]);
        expect(greedy.actionsToday[1].ok, `${s.id} ${n}`).toBe(false);
        expect(greedy.safedebit!.reserve).toBe(before.safedebit.reserve);
      }
    expect(cards).toBeGreaterThan(10);
  });

  it("withdrawing puts it back; a bad month works the plan out again and says so", () => {
    const acts = [goal(9), topUp(9, 1000, "2026-12-07")];
    const v = hero(15, acts);
    expect(v.safedebit!.goals[0]).toMatchObject({ saved: 1000, badMonth: "spending" });
    for (const lang of LANGS) expect(planText(v.safedebit!.goals[0], lang, false).text).not.toMatch(/NaN|undefined|\{\w+\}/);
    expect(planText(v.safedebit!.goals[0], "en", false).text).toMatch(/plan was worked out again.*You've saved ₹1,000 of ₹30,000\. To reach it by June 2027, save ₹/);
    const out: UserAction = { key: "w", date: dateIn(YM, 15), kind: "goal_withdraw", payload: { goalId: "goa", amount: 400 } };
    const w = hero(15, [...acts, out]);
    expect(w.balance).toBe(v.balance + 400);
    expect(w.safedebit!.goals[0].saved).toBe(600);
    expect(hero(15, [...acts, { ...out, payload: { goalId: "goa", amount: 5000 } } as UserAction]).actionsToday[0].ok).toBe(false);
  });
});

describe("user actions replay", () => {
  it("the same rows in any order always give the same world", () => {
    const rows = [pay(21, 800), goal(22), topUp(22, 1250, "2026-12-07"), pay(23, 300, 0, "p2")].map((a, i) => ({ id: i + 1, action_key: a.key, sim_date: a.date, kind: a.kind, payload: a.payload }));
    const worlds = [rows, [...rows].reverse(), [rows[2], rows[0], rows[3], rows[1]], rows.map((r) => JSON.parse(JSON.stringify(r)))].map((r) => JSON.stringify(hero(31, toActions(r))));
    expect(new Set(worlds).size).toBe(1);
    expect(hero(31, toActions(rows)).actions.every((r) => r.ok)).toBe(true);
    expect(toActions([...rows, { id: 9, action_key: "x", sim_date: "2026-12-21", kind: "payment", payload: { to: "A", amount: -5, allowKept: 0 } }])).toHaveLength(4);
    expect(isValidAction({ ...pay(21, 800), payload: { to: "A", amount: 1.5, allowKept: 0 } } as UserAction)).toBe(false);
  });

  it("payments also replay with SafeDebit OFF, and past days are untouched", () => {
    const [a, b] = [at(SCENARIOS[0].id, 10, [], "off"), at(SCENARIOS[0].id, 10, [pay(10, 500)], "off")];
    expect(b.balance).toBe(a.balance - 500);
    expect(at(SCENARIOS[0].id, 9, [pay(10, 500)], "off").balance).toBe(at(SCENARIOS[0].id, 9, [], "off").balance);
  });
});

describe("hero moments 9 and 10", () => {
  const NOW = currentMonthIST();
  const MONTHS = [...new Set([NOW, addMonths(NOW, 1), addMonths(NOW, 2), ...Array.from({ length: 24 }, (_, i) => addMonths("2026-01", i))])];

  it("work every month, and leave moments 1-8 exactly as they were", () => {
    for (const ym of MONTHS) {
      const ref = scenarioRef("hero_demo", ym);
      const d = (n: number) => dateIn(ym, n);
      const view = (n: number, actions: UserAction[]) => simulate(ref, d(n), "on", { actions });
      const friend = matchContact(view(21, []), friendsOf(view(21, []).run, d(21))[0]);
      expect(friend.status, ym).toBe("one");
      const to = friend.status === "one" ? friend.item.name : "";
      const p: UserAction = { key: "p", date: d(21), kind: "payment", payload: { to, amount: 800, allowKept: 0 } };
      expect(checkPayment(view(21, []), 800).verdict, ym).toBe("safe");
      const g: UserAction = { key: "g", date: d(22), kind: "goal_create", payload: { goalId: "goa", name: "Goa trip", target: 30000, deadline: deadlineFrom(d(22), { month: 6 })! } };
      const card = view(22, [p, g]).safedebit!.savings[0];
      expect(card?.amount, ym).toBeGreaterThanOrEqual(100);
      const acts = [p, g, { key: "t", date: d(22), kind: "goal_topup", payload: { goalId: "goa", amount: card.amount, cycle: card.cycle } } as UserAction];
      const [plain, played] = [runScenarioOn("hero_demo", ym), runScenarioOn("hero_demo", ym, { actions: acts })];
      const moments = storyMoments("hero_demo", ym);
      expect(moments.filter((m) => m.n >= 9).map((m) => [m.n, m.date])).toEqual([[9, d(21)], [10, d(22)]]);
      for (const m of moments.filter((x) => x.n <= 8)) expect(storyOutcome(m, played), `${ym} ${m.n}`).toEqual(storyOutcome(m, plain));
      for (const m of moments.filter((x) => x.n >= 9)) {
        expect(storyOutcome(m, plain).text).toMatch(/^Optional/);
        expect(storyOutcome(m, played)).toMatchObject({ ok: true });
        expect(storyOutcome(m, played).text).toContain(m.n === 9 ? "₹800 paid to " + to : "moved to Goa trip");
      }
      expect(played.executions.filter((e) => e.status === "failed"), ym).toEqual([]);
    }
  });

  it("every action has a full line in three languages", () => {
    const acts = [pay(21, 800), { key: "s", date: dateIn(YM, 21), kind: "split", payload: { title: "Dinner", total: 2400, mine: 800, requests: [{ name: "Ananya K", amount: 800 }, { name: "Rohit", amount: 800 }] } } as UserAction, goal(22), topUp(22, 1250, "2026-12-07")];
    const v = hero(22, acts);
    expect(v.actions).toHaveLength(4);
    for (const r of v.actions)
      for (const lang of LANGS) {
        const line = actionText(r, v.safedebit!.goals, lang, true)!;
        expect(line.text).not.toMatch(/NaN|undefined|\{\w+\}/);
        for (const n of line.numbers) expect(line.text).toContain(n);
      }
    expect(runScenario("hero_demo", YM, acts).run.actions!.find((r) => r.action.kind === "split")!.ok).toBe(true);
  });
});
