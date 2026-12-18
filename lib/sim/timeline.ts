// "God view" of a scenario run for the control panel: per-day markers and balances.
import { eachDay, type ISODate } from "./dates";
import type { ScenarioRun } from "./index";

export type DayMarker =
  | { kind: "income"; label: string; amount: number }
  | { kind: "mandate"; label: string; amount: number; ok: boolean; retry: boolean }
  | { kind: "hand_paid"; label: string; amount: number }
  | { kind: "refund"; label: string; amount: number }
  | { kind: "event"; label: string };

export type TimelineDay = { date: ISODate; day: number; close: number; markers: DayMarker[] };

export function buildTimeline(sr: ScenarioRun): TimelineDay[] {
  const { run, horizon } = sr;
  const handPayees = new Set(run.spec.handPaid.map((h) => h.payee));
  const byDate = new Map(run.days.map((d) => [d.date, d]));

  return eachDay(horizon.start, horizon.end).map((date) => {
    const markers: DayMarker[] = [];
    const txs = run.transactions.filter((t) => t.date === date);
    const income = txs.filter((t) => t.category === "salary" || t.category === "payout");
    if (income.length) {
      markers.push({ kind: "income", label: income[0].category === "salary" ? "Salary" : "Payout", amount: income.reduce((s, t) => s + t.amount, 0) });
    }
    for (const t of txs) {
      if (t.channel === "upi_person" && handPayees.has(t.counterparty)) markers.push({ kind: "hand_paid", label: `UPI to ${t.counterparty}`, amount: t.amount });
      if (t.category === "refund") markers.push({ kind: "refund", label: `Refund from ${t.counterparty} lands`, amount: t.amount });
    }
    for (const e of run.executions.filter((x) => x.date === date)) {
      markers.push({ kind: "mandate", label: `${e.type} · ${e.payee}`, amount: e.amount, ok: e.status === "success", retry: e.attempt === 2 });
    }
    for (const ev of run.events.filter((x) => x.date === date)) {
      markers.push({ kind: "event", label: ev.type.replaceAll("_", " ") });
    }
    return { date, day: Number(date.slice(8)), close: byDate.get(date)!.close, markers };
  });
}
