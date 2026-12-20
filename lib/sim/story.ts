// The hero demo's numbered story moments. Dates and outcomes are READ from finished
// runs, never set here: if the engine or the AI reacted differently, the badges would move.

import { runScenario, runScenarioOn, type OnRun } from "./index";
import { SCENARIO_BY_ID, type ScenarioId } from "./scenarios";
import { addDays, type ISODate, type YearMonth } from "./dates";
import { goalsAt } from "../goals/plan";
import { actionText } from "../voice/phase7";
import type { WorldRun } from "./types";
import type { SdEvent } from "../engine/risk";

export type StoryMoment = { n: number; date: ISODate; title: string };

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Friends this user has paid by UPI before `date`, most often first (first names; regular payees left out). For example sentences. */
export function friendsOf(run: WorldRun, date: ISODate): string[] {
  const hand = new Set(run.spec.handPaid.map((h) => h.payee));
  const times = new Map<string, number>();
  for (const t of run.transactions) if (t.channel === "upi_person" && t.direction === "debit" && t.date < date && !hand.has(t.counterparty)) times.set(t.counterparty, (times.get(t.counterparty) ?? 0) + 1);
  return [...times].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n.split(" ")[0]);
}

const allEvents = (run: OnRun): SdEvent[] => [...run.sdEvents, ...(run.paceEvents ?? [])];
const rentTx = (run: WorldRun, ym: YearMonth) => run.transactions.find((t) => t.counterparty === run.spec.handPaid[0]?.payee && t.date.startsWith(ym));

/**
 * Moments 1-8, dated by the reference run (SafeDebit ON, AI, every offer accepted). Moment 8 is two days.
 * Moments 9 and 10 are optional: the presenter speaks to the phone on the two days after the insurance is paid.
 */
export function storyMoments(id: ScenarioId, ym: YearMonth): StoryMoment[] {
  if (!SCENARIO_BY_ID[id].hero) return [];
  const run = runScenarioOn(id, ym, { forecaster: "ai", decisionMode: "auto" });
  const event = (type: SdEvent["type"]) => allEvents(run).find((e) => e.type === type && e.date.startsWith(ym))?.date;
  const paid = (type: string) => run.executions.find((e) => e.type === type && e.status === "success" && e.date.startsWith(ym))?.date;
  const after = (n: number) => {
    const d = paid("insurance");
    return d && addDays(d, n);
  };
  const found: [number, ISODate | undefined, string][] = [
    [1, event("commitment_detected"), "AI finds the rent she pays by hand"],
    [2, event("bridge_offered"), "Salary is late: a bridge is offered for the EMI"],
    [3, paid("EMI"), "EMI day"],
    [4, rentTx(run, ym)?.date, "Rent day"],
    [5, event("bridge_repaid"), "Salary lands: bridge repaid, reserve refilled"],
    [6, event("autopay_check_result"), "Afford Check: can she buy a phone on EMI?"],
    [7, event("spending_pace"), "Spending heads-up after the shopping weekend"],
    [8, paid("SIP"), "SIP day"],
    [8, paid("insurance"), "Insurance day"],
    [9, after(1), "Optional: pay a friend by voice"],
    [10, after(2), "Optional: a savings goal, dues first"],
  ];
  return found.flatMap(([n, date, title]) => (date ? [{ n, date, title }] : [])).sort((a, b) => a.date.localeCompare(b.date));
}

/** Where "Next moment" goes from `from`: the next story day, then the last day of the month. */
export function nextStoryDate(id: ScenarioId, ym: YearMonth, from: ISODate): ISODate | null {
  const end = runScenario(id, ym).horizon.end;
  return [...storyMoments(id, ym).map((m) => m.date), end].find((d) => d > from) ?? null;
}

/** One line on what actually happened at a moment in the world being shown (OFF, Rules or AI). */
export function storyOutcome(m: StoryMoment, world: WorldRun | OnRun): { ok: boolean; text: string } {
  const on = "mode" in world ? (world as OnRun) : null;
  if (world.days[world.days.length - 1].date < m.date) return { ok: true, text: "Waiting for the phone." };
  const silent = { ok: false, text: on ? "The rule forecaster does not see this." : "No warning without SafeDebit." };
  const event = (type: SdEvent["type"]) => (on ? allEvents(on).find((e) => e.type === type && e.date === m.date)?.message : undefined);
  const say = (text?: string) => (text ? { ok: true, text } : silent);
  const due = (type: string) => {
    const e = world.executions.find((x) => x.type === type && x.date === m.date && x.attempt === 1);
    if (!e) return { ok: false, text: `No ${type} debit on this day.` };
    if (e.status === "failed") return { ok: false, text: `${inr(e.amount)} ${type} bounced. Only ${inr(e.balanceBefore)} was there.` };
    if (!e.funding) return { ok: true, text: `${inr(e.amount)} ${type} paid from the bank.` };
    return { ok: true, text: `${inr(e.amount)} ${type} paid: ${inr(e.funding.reserve)} from the reserve${e.funding.bridge ? ` + ${inr(e.funding.bridge)} bridge` : ""}.` };
  };
  switch (m.n) {
    case 1:
      return say(event("commitment_detected"));
    case 2:
      return say(event("bridge_offered"));
    case 3:
      return due("EMI");
    case 4: {
      const t = rentTx(world, m.date.slice(0, 7));
      return t?.status === "success" ? { ok: true, text: `${inr(t.amount)} rent to ${t.counterparty} went through.` } : { ok: false, text: `${inr(t?.amount ?? 0)} rent transfer FAILED: not enough money in the bank.` };
    }
    case 5:
      return on ? say([event("bridge_repaid"), event("reserve_topped_up")].filter(Boolean).join(" ")) : { ok: true, text: "Salary lands, but nothing is set aside for the dues ahead." };
    case 6:
      return say(event("autopay_check_result"));
    case 7:
      return say(event("spending_pace"));
    case 9:
    case 10: {
      // the last thing the user did that day, or what to say to the phone
      const results = world.actions ?? [];
      const mine = results.filter((r) => r.action.date === m.date && (m.n === 9 ? r.action.kind === "payment" : r.action.kind.startsWith("goal_")));
      const line = mine.map((r) => ({ ok: r.ok, line: actionText(r, goalsAt(results, m.date), "en", false) })).findLast((x) => x.line);
      if (line) return { ok: line.ok, text: line.line!.text };
      if (m.n === 9) return { ok: true, text: `Optional. On the phone, tap Pay by voice and say: “Send ₹800 to ${friendsOf(world, m.date)[0] ?? "a friend"} for dinner”.` };
      return { ok: true, text: on ? "Optional. On the phone, tap Pay by voice and say: “I want to save ₹30,000 for a Goa trip by June”. Then approve the first top-up." : "Savings goals need SafeDebit ON." };
    }
    default:
      return due(m.title.startsWith("SIP") ? "SIP" : "insurance");
  }
}
