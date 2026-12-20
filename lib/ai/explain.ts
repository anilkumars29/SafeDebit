// Which AI (if any) is behind something on the screen, and why it said so.
// Display only: it reads a finished run and changes nothing. Every number comes from a model's own
// output or the history that model read. Anything not produced by a model is a rule and says so.

import { recentHistory } from "../engine/forecast";
import { addDays, diffDays, ordinal, type ISODate } from "../sim/dates";
import type { OnRun, SimView } from "../sim";
import type { WorldRun } from "../sim/types";
import type { SdEvent, SdEventType } from "../engine/risk";
import type { Offer } from "../engine/simulateOn";
import { inr, shortDate } from "../format";
import { kindLabel, type DetectedCommitment } from "./detectCommitments";
import { forecastIncome, incomeProfile } from "./forecastIncome";
import { failuresIn90 } from "./riskModel";
import { PACE, type PaceFacts } from "./spendingPace";

export type AiMark = {
  /** what the AI did; the chip reads "AI" + this */
  label: string;
  /** which model, in plain words */
  model: string;
  /** the model's own figure, or null when it doesn't give one */
  confidence: string | null;
  signals: string[];
};
export type Marks = { ai: AiMark[]; rules: string[] };
export const NONE: Marks = { ai: [], rules: [] };

export const MODELS = {
  detector: "Regular payment detector: our own model, trained on simulated payment histories",
  risk: "Failure risk model: our own model, trained on simulated AutoPay results",
  forecast: "Bill and income forecasts: learned from this user's own history and our training users",
  pace: "Spending pattern model: learns this user's normal month from their own history",
  language: "Language model: gpt-oss-120b, running on Groq",
  sarvamStt: "Speech to text: Sarvam Saarika v2.5",
  whisper: "Speech to text: Whisper large-v3, running on Groq",
  voice: "Text to speech: Sarvam Bulbul",
} as const;

export const pct = (p: number) => (p > 0.99 ? "over 99%" : p < 0.01 ? "under 1%" : `${Math.round(p * 100)}%`);
const isOn = (run: WorldRun | OnRun): run is OnRun => "mode" in run;
/** The AI forecaster made this run's predictions (not the rules, and not the world without SafeDebit). */
export const aiRan = (run: WorldRun | OnRun): run is OnRun => isOn(run) && run.forecaster === "ai";

// ---------------------------------------------------------------------------
// One mark per model
// ---------------------------------------------------------------------------
export function detectorMark(c: DetectedCommitment): AiMark {
  const [, , variation, dayStd, , , share] = c.features;
  const days = Math.round(dayStd);
  return {
    label: `detected ${kindLabel(c.kind)}`,
    model: MODELS.detector,
    confidence: `${pct(c.confidence)} sure this is a regular payment`,
    signals: [
      c.reason,
      variation < 0.005 ? "The amount is the same every month" : `The amount usually changes by about ${Math.round(variation * 100)}%`,
      days < 1 ? "It is paid on almost the same day each month" : `The day usually moves by about ${days} day${days === 1 ? "" : "s"}`,
      ...(share >= 0.01 ? [`It is about ${Math.round(share * 100)}% of monthly income`] : []),
    ].slice(0, 3),
  };
}

/** The income forecast the engine used that day, in words. */
function income(run: OnRun, date: ISODate) {
  const history = recentHistory(run.transactions, date, 400);
  const profile = incomeProfile(history, date);
  const next = forecastIncome(profile, history, date, addDays(date, 45)).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (!next) return { signal: null, confidence: null };
  const late = next.note === "salary overdue" && profile.kind === "salary";
  return {
    signal: late
      ? `Salary usually lands on ${profile.payDay ? `the ${ordinal(profile.payDay)}` : "the last day of the month"} but hasn't arrived; now expected around ${shortDate(next.date)}`
      : `Next income expected around ${shortDate(next.date)}`,
    confidence: profile.kind === "salary" && !late ? `${pct(next.confidence)} likely that salary comes on time` : null,
  };
}

/** AutoPays that failed in the 90 days the risk model read (it scores before the day's own AutoPays run). */
function failures(run: OnRun, date: ISODate) {
  const n = failuresIn90(
    run.transactions.filter((t) => t.date < date || t.category !== "mandate"),
    date,
  );
  return `${n || "No"} AutoPay failure${n === 1 ? "" : "s"} in the last 90 days`;
}

const TYPE: Record<string, string> = { EMI: "EMI", SIP: "SIP", insurance: "insurance premium", utility: "bill", subscription: "subscription" };
const statusOf = (run: OnRun, date: ISODate, key?: string) => run.daily[date]?.statuses.find((s) => s.key === key);
const keep = (xs: (string | null | undefined | false)[]) => xs.filter((x): x is string => !!x).slice(0, 3);

/** The risk model's score for one due on one day. Undefined when it gave none (a paused due is not scored). */
export function riskOf(run: OnRun, date: ISODate, key?: string): number | undefined {
  const s = statusOf(run, date, key);
  return aiRan(run) && s && s.status !== "paused" ? s.risk : undefined;
}

export function riskMark(run: OnRun, date: ISODate, key: string): AiMark | null {
  const s = statusOf(run, date, key);
  const risk = riskOf(run, date, key);
  if (!s || risk === undefined) return null;
  return {
    label: `${s.riskLevel} risk · ${pct(risk)}`,
    model: MODELS.risk,
    confidence: `${pct(risk)} chance it fails if nothing is done`,
    signals: keep([s.shortfall > 0 ? `${inr(s.shortfall)} of the ${inr(s.amount)} is not covered yet` : `The ${inr(s.amount)} is covered by money kept aside or expected income`, income(run, date).signal, failures(run, date)]),
  };
}

function shortfallMark(run: OnRun, date: ISODate, payload: Record<string, unknown>, label = "predicted a shortfall"): AiMark {
  const payee = payload.handPaid as string | undefined;
  if (payee) {
    const c = run.detectedCommitments.find((x) => x.counterparty === payee);
    return { label, model: `${MODELS.forecast}. ${MODELS.detector}`, confidence: c ? `${pct(c.confidence)} sure this is a regular payment` : null, signals: keep([c?.reason, income(run, date).signal]) };
  }
  const key = payload.dueKey as string | undefined;
  const s = statusOf(run, date, key);
  const risk = (payload.risk as number | undefined) ?? riskOf(run, date, key);
  const short = (payload.shortfall as number | undefined) ?? s?.shortfall;
  return {
    label,
    model: risk === undefined ? MODELS.forecast : `${MODELS.risk}. ${MODELS.forecast}`,
    confidence: risk === undefined ? null : `${pct(risk)} chance it fails if nothing is done`,
    signals: keep([s && `${inr(s.amount)} ${TYPE[s.type]} to ${s.payee} on ${shortDate(s.date)}${short ? `, ${inr(short)} short` : ""}`, income(run, date).signal, failures(run, date)]),
  };
}

export function paceMark(p: PaceFacts): AiMark {
  return {
    label: "noticed faster spending",
    model: MODELS.pace,
    confidence: null,
    signals: [
      `${inr(p.spent)} spent in ${p.day} days; by this day you usually spend about ${inr(p.median)}`,
      `That is ${p.ratio.toFixed(1)} times your usual, from your last ${p.cycles} income cycles`,
      `It speaks up only above ${PACE.minRatio} times your usual`,
    ],
  };
}

/** Amounts that rest on what the AI expects to come in and go out (cover, reserve size, money kept for rent). */
export function forecastMark(view: SimView): AiMark | null {
  if (!view.safedebit?.active || !aiRan(view.run)) return null;
  const i = income(view.run, view.simDate);
  const rent = view.safedebit.commitments.find((c) => c.nextDate);
  const bill = view.upcoming.find((u) => u.estimated && u.status);
  return {
    label: "forecast",
    model: MODELS.forecast,
    confidence: i.confidence,
    signals: keep([i.signal, rent && `${inr(rent.amount)} ${kindLabel(rent.kind)} expected around ${shortDate(rent.nextDate!)}`, bill && `${bill.mandate.payee} bill expected at about ${inr(bill.amount)}`]),
  };
}

// ---------------------------------------------------------------------------
// Events, offers, requests
// ---------------------------------------------------------------------------
/** What plain code did. Events that only record the user's own choice have no entry. */
const RULES: Partial<Record<SdEventType, string>> = {
  reserve_topped_up: "reserve maths",
  bridge_offered: "bridge eligibility",
  bridge_not_eligible: "bridge eligibility",
  bridge_repaid: "bridge repayment",
  sip_pause_suggested: "least-damage plan",
  date_move_suggested: "least-damage plan",
  autopay_check_result: "safe EMI maths",
  mandate_paid_from_reserve: "payment order",
  mandate_failed: "payment order",
};
/** The only events a model has a part in. */
export const AI_EVENTS: readonly SdEventType[] = ["commitment_detected", "shortfall_predicted", "bridge_offered", "sip_pause_suggested", "date_move_suggested", "spending_pace"];

export function eventMarks(e: SdEvent, run: WorldRun | OnRun): Marks {
  const rules = RULES[e.type] ? [RULES[e.type]!] : [];
  if (!aiRan(run) || !AI_EVENTS.includes(e.type)) return { ai: [], rules: e.type === "shortfall_predicted" ? ["fixed forecast"] : rules };
  const p = e.payload ?? {};
  switch (e.type) {
    case "commitment_detected":
      return { ai: [detectorMark(p.commitment as DetectedCommitment)], rules };
    case "spending_pace":
      return { ai: [paceMark(p.pace as PaceFacts)], rules };
    case "shortfall_predicted":
      return { ai: [shortfallMark(run, e.date, p)], rules: e.stage === "held_in_bank" ? ["reserve maths"] : e.stage === "no_fix" ? ["least-damage plan"] : [] };
    default:
      return { ai: [shortfallMark(run, e.date, p, "predicted the shortfall")], rules };
  }
}

export function offerMarks(o: Offer, run: WorldRun | OnRun): Marks {
  if (o.kind === "autopay") return { ai: [], rules: [RULES.autopay_check_result!] };
  if (o.kind === "confirm_commitment") return aiRan(run) && o.commitment ? { ai: [detectorMark(o.commitment)], rules: [] } : NONE;
  const type = ({ bridge: "bridge_offered", sip_pause: "sip_pause_suggested", date_move: "date_move_suggested" } as const)[o.kind];
  const source = aiRan(run) ? run.sdEvents.find((e) => e.decisionKey === o.key && e.type === type) : undefined;
  return eventMarks(source ?? { date: o.date, type, message: o.message, payload: { dueKey: o.dueKey } }, run);
}

/** How a request reached the app, as reported by the server. */
export type AskAi = { heard: "sarvam" | "whisper" | null; by: "code" | "model" | "nobody"; phrased: boolean };
const FORECAST_TOOLS = ["canISpend", "nextDues", "willDuePass", "reserveStatus"];
const REQUEST: Record<string, string> = { send: "Send money", bill: "Pay a bill", split: "Split a bill", goal: "Start a savings goal" };

export function requestMarks(ai: AskAi | undefined, what: { intent?: string; tool?: string }, view: SimView | null): Marks {
  const out: Marks = { ai: [], rules: [] };
  const pays = what.intent === "send" || what.intent === "bill";
  if (ai?.heard) out.ai.push({ label: "heard your voice", model: ai.heard === "sarvam" ? MODELS.sarvamStt : MODELS.whisper, confidence: null, signals: ["It only turned your speech into the words shown on screen"] });
  if (ai?.by === "model")
    out.ai.push({
      label: "understood your request",
      model: MODELS.language,
      confidence: null,
      signals: [
        what.intent ? `It understood: ${REQUEST[what.intent] ?? what.intent}` : "It picked which of SafeDebit's own calculations answers the question",
        ...(ai.phrased ? ["It also worded the answer; the numbers were checked against SafeDebit's"] : []),
        "It never decides or moves money",
      ],
    });
  if (what.intent === "affordability_check") {
    // one chip for the question, naming every model that had a part in it
    if (out.ai.length) out.ai = [{ label: "understood your question", model: out.ai.map((m) => m.model).join(". "), confidence: null, signals: [ai?.heard ? "It turned your speech into the words shown on screen" : "It read what you want to buy and the amount from your words", "It doesn't decide the answer: that comes from fixed rules"] }];
    else out.rules.push("known sentence");
    return out;
  }
  if (ai?.by === "code") out.rules.push("known sentence");
  const forecast = view && (pays || (what.tool && FORECAST_TOOLS.includes(what.tool))) ? forecastMark(view) : null;
  if (forecast) out.ai.push(forecast);
  if (pays) out.rules.push("payment safety check");
  else if (what.intent === "goal") out.rules.push("savings maths");
  else if (what.intent === "split") out.rules.push("split maths");
  else if (what.tool && what.tool !== "help") out.rules.push("exact numbers");
  return out;
}

export const voiceMark: AiMark = { label: "voice", model: MODELS.voice, confidence: null, signals: ["It only reads out the sentence on the screen", "The words and numbers are written by SafeDebit, not by the AI"] };

// ---------------------------------------------------------------------------
// The panel's activity feed
// ---------------------------------------------------------------------------
export type AiAction = { key: string; date: ISODate; who: string; text: string };

/** Every time a model raised something, up to and including `until`. One per due per day. */
export function aiActivity(run: WorldRun | OnRun, until: ISODate): AiAction[] {
  if (!aiRan(run)) return [];
  const out = new Map<string, AiAction>();
  const add = (a: AiAction) => {
    if (!out.has(a.key)) out.set(a.key, a);
  };
  for (const e of [...run.sdEvents, ...(run.paceEvents ?? [])]) {
    if (e.date > until) continue;
    const p = e.payload ?? {};
    if (e.type === "commitment_detected") {
      const c = p.commitment as DetectedCommitment;
      add({ key: `${e.date}|found|${c.id}`, date: e.date, who: "AI rent detector", text: `${pct(c.confidence)} confident · found ${inr(c.typicalAmount)} ${kindLabel(c.kind)} to ${c.counterparty}` });
    } else if (e.type === "spending_pace") {
      const f = p.pace as PaceFacts;
      add({ key: `${e.date}|pace`, date: e.date, who: "AI spending pattern", text: `${f.ratio.toFixed(1)} times the usual pace · ${inr(f.spent)} in ${f.day} days` });
    } else if (e.type === "shortfall_predicted" || (e.type === "date_move_suggested" && p.handPaid)) {
      const s = statusOf(run, e.date, p.dueKey as string);
      const risk = (p.risk as number | undefined) ?? riskOf(run, e.date, p.dueKey as string);
      const key = `${e.date}|due|${p.handPaid ?? p.dueKey}`;
      if (s && risk !== undefined) add({ key, date: e.date, who: "AI risk model", text: `${pct(risk)} chance the ${inr(s.amount)} ${TYPE[s.type]} on ${shortDate(s.date)} fails if nothing is done` });
      else add({ key, date: e.date, who: "AI forecast", text: p.handPaid ? `money may be short for the usual payment to ${p.handPaid}` : `predicted a shortfall${s ? ` for ${s.payee}` : ""}` });
    }
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** "Day 2" of the demo month. */
export const dayNo = (date: ISODate, start: ISODate) => diffDays(date, start) + 1;
