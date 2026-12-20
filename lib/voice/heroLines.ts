// Every line the hero story speaks when it is played as in DEMO.md, worked out by running the story.
// Used to pre-generate the audio, and by a test that fails if a line has no audio file.

import type { DecisionValue } from "../sim";
import { runScenarioOn, scenarioRef, simulate } from "../sim";
import { dateIn, type YearMonth } from "../sim/dates";
import { friendsOf, storyMoments } from "../sim/story";
import type { UserAction } from "../actions/types";
import { deadlineFrom } from "../goals/plan";
import { checkPayment, matchContact } from "../pay/resolve";
import { checkText } from "./phase7";
import { LANGS, voiceLinesFor, type Lang } from "./templates";

export type HeroLine = { moment: string; lang: Lang; text: string };

export function heroLines(ym: YearMonth): HeroLine[] {
  const ref = scenarioRef("hero_demo", ym);
  const out = new Map<string, HeroLine>();
  const add = (moment: string, lang: Lang, text: string) => {
    const k = `${lang}|${text}`;
    if (!out.has(k)) out.set(k, { moment, lang, text });
  };
  // the taps of the script: yes to the rent, accept the bridge, cancel the phone EMI
  const taps: Record<string, DecisionValue> = {};
  for (const o of runScenarioOn("hero_demo", ym).offers) taps[o.key] = o.kind === "autopay" ? "decline" : "accept";

  const moments = storyMoments("hero_demo", ym);
  const day = (n: number) => moments.find((m) => m.n === n)!.date;
  const said = (moment: string, date: string, decisions: Record<string, DecisionValue>, actions: UserAction[] = []) => {
    const view = simulate(ref, date, "on", { forecaster: "ai", decisionMode: "ask", decisions, actions });
    for (const lang of LANGS) for (const l of voiceLinesFor(view, lang)) add(moment, lang, l.text);
    return view;
  };

  // before and after each tap: a card that is still waiting must not change what was prepared
  const before: Record<string, DecisionValue> = {};
  for (const m of [...moments.filter((x) => x.n <= 8), { n: "end", date: dateIn(ym, 31) }]) {
    said(String(m.n), m.date, { ...before });
    const today = new Set(simulate(ref, m.date, "on", { forecaster: "ai", decisionMode: "ask", decisions: { ...before } }).safedebit?.waitingFor.map((o) => o.key));
    for (const k of today) if (taps[k]) before[k] = taps[k];
    said(String(m.n), m.date, { ...before });
  }

  // 9: the safety check is read aloud, then the confirmation
  const nine = simulate(ref, day(9), "on", { forecaster: "ai", decisionMode: "ask", decisions: taps });
  for (const amount of [800, 6500]) for (const lang of LANGS) add(amount === 800 ? "9" : "9 (stronger version)", lang, checkText(checkPayment(nine, amount), lang, true).text);
  const friend = matchContact(nine, friendsOf(nine.run, day(9))[0]);
  const pay: UserAction[] = friend.status === "one" ? [{ key: "p", date: day(9), kind: "payment", payload: { to: friend.item.name, vpa: friend.item.vpa, amount: 800, note: "Dinner", allowKept: 0 } }] : [];
  said("9", day(9), taps, pay);

  // 10: the goal, then the first top-up (a different amount if moment 9 was skipped)
  const goal: UserAction = { key: "g", date: day(10), kind: "goal_create", payload: { goalId: "goa", name: "Goa trip", target: 30000, deadline: deadlineFrom(day(10), { month: 6 })! } };
  for (const [name, earlier] of [["10", pay], ["10 (moment 9 skipped)", []]] as [string, UserAction[]][]) {
    const card = said(name, day(10), taps, [...earlier, goal]).safedebit!.savings[0];
    if (card) said(name, day(10), taps, [...earlier, goal, { key: "t", date: day(10), kind: "goal_topup", payload: { goalId: "goa", amount: card.amount, cycle: card.cycle } }]);
  }
  return [...out.values()];
}
