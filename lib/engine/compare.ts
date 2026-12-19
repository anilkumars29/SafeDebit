// OFF vs ON comparison metrics over a date window.
import type { ISODate } from "../sim/dates";
import type { MandateExecution, WorldRun } from "../sim/types";
import { repaidOnTime } from "./bridge";
import type { OnRun } from "./simulateOn";

export type WorldMetrics = {
  firstAttempts: number;
  failedFirstAttempts: number;
  failedEmiOrInsurance: number;
  failedDebits: number; // incl. retries
  bounceCharges: number; // rupees actually debited
  bridgesUsed: number;
  bridgesRepaidOnTime: number;
  bridgeFees: number;
  spendHeldBack: number;
  /** part of spendHeldBack that protected detected rent / hand-paid commitments */
  spendHeldBackForRent: number;
  handPaidFailed: number;
};

const inWindow = (d: ISODate, from: ISODate, to: ISODate) => d >= from && d <= to;

export function metrics(run: WorldRun | OnRun, from: ISODate, to: ISODate): WorldMetrics {
  const ex = run.executions.filter((e) => inWindow(e.date, from, to));
  const first = ex.filter((e) => e.attempt === 1);
  const on = "mode" in run ? run : null;
  const bridges = on ? on.bridges.filter((b) => b.usedOn && inWindow(b.usedOn, from, to)) : [];
  const handPayees = new Set(run.spec.handPaid.map((h) => h.payee));
  return {
    firstAttempts: first.length,
    failedFirstAttempts: first.filter((e) => e.status === "failed").length,
    failedEmiOrInsurance: first.filter((e) => e.status === "failed" && (e.type === "EMI" || e.type === "insurance")).length,
    failedDebits: ex.filter((e) => e.status === "failed").length,
    bounceCharges: run.transactions.filter((t) => t.category === "bounce_charge" && t.status === "success" && inWindow(t.date, from, to)).reduce((s, t) => s + t.amount, 0),
    bridgesUsed: bridges.length,
    bridgesRepaidOnTime: bridges.filter((b) => repaidOnTime(b)).length,
    bridgeFees: bridges.reduce((s, b) => s + b.fee, 0),
    spendHeldBack: on ? Object.entries(on.spendHeldBack).filter(([d]) => inWindow(d, from, to)).reduce((s, [, v]) => s + v, 0) : 0,
    spendHeldBackForRent: on ? Object.entries(on.spendHeldBackForRent ?? {}).filter(([d]) => inWindow(d, from, to)).reduce((s, [, v]) => s + v, 0) : 0,
    handPaidFailed: run.transactions.filter((t) => t.status === "failed" && t.channel === "upi_person" && handPayees.has(t.counterparty) && inWindow(t.date, from, to)).length,
  };
}

export type AvoidedBy = { reserve: number; plan: number; bridge: number; stillFailed: number };

/** For each first-attempt failure in OFF, what happened to the same due in ON. */
export function attributeAvoided(off: WorldRun, on: OnRun, from: ISODate, to: ISODate): AvoidedBy {
  const out: AvoidedBy = { reserve: 0, plan: 0, bridge: 0, stillFailed: 0 };
  const onFirst = new Map<string, MandateExecution>();
  for (const e of on.executions) if (e.attempt === 1) onFirst.set(`${e.mandateId}@${e.dueDate}`, e);
  const planKeys = new Set(on.offers.filter((o) => (o.kind === "sip_pause" || o.kind === "date_move") && o.decision === "accept").map((o) => o.dueKey));
  for (const e of off.executions) {
    if (e.attempt !== 1 || e.status !== "failed" || !inWindow(e.date, from, to)) continue;
    const key = `${e.mandateId}@${e.dueDate}`;
    const o = onFirst.get(key);
    if (planKeys.has(key) && (!o || o.status === "success")) out.plan++;
    else if (!o || o.status === "failed") out.stillFailed++;
    else if ((o.funding?.bridge ?? 0) > 0) out.bridge++;
    else if (planKeys.size && on.offers.some((x) => x.kind === "sip_pause" && x.decision === "accept" && x.date <= o.date && x.dueDate && x.dueDate <= o.date)) out.plan++;
    else out.reserve++;
  }
  return out;
}
