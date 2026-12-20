// "God view" of a scenario run for the control panel: per-day markers and balances.
import { eachDay, type ISODate } from "./dates";
import type { OnRun, ScenarioRun } from "./index";
import type { WorldRun } from "./types";
import { goalsAt } from "../goals/plan";
import { actionText } from "../voice/phase7";

export type DayMarker =
  | { kind: "income"; label: string; amount: number }
  | { kind: "mandate"; label: string; amount: number; ok: boolean; retry: boolean; bridged?: boolean }
  | { kind: "hand_paid"; label: string; amount: number; ok: boolean }
  | { kind: "refund"; label: string; amount: number }
  | { kind: "event"; label: string }
  | { kind: "topup"; label: string; amount: number }
  | { kind: "alert"; label: string }
  | { kind: "bridge"; label: string }
  | { kind: "plan"; label: string }
  | { kind: "pace"; label: string }
  | { kind: "user"; label: string };

export type TimelineDay = {
  date: ISODate;
  day: number;
  close: number;
  reserve?: number;
  markers: DayMarker[];
  /** ON + ask mode: beyond the day the simulation is waiting on */
  locked: boolean;
};

export function buildTimeline(sr: ScenarioRun, world: WorldRun | OnRun = sr.run): TimelineDay[] {
  const { horizon } = sr;
  const on = "mode" in world ? (world as OnRun) : null;
  const handPayees = new Set(world.spec.handPaid.map((h) => h.payee));
  const byDate = new Map(world.days.map((d) => [d.date, d]));
  const lastDay = world.days[world.days.length - 1].date;

  return eachDay(horizon.start, horizon.end).map((date) => {
    const markers: DayMarker[] = [];
    const rec = byDate.get(date);
    if (!rec) return { date, day: Number(date.slice(8)), close: NaN, markers, locked: date > lastDay };

    const txs = world.transactions.filter((t) => t.date === date);
    const income = txs.filter((t) => t.category === "salary" || t.category === "payout");
    if (income.length) markers.push({ kind: "income", label: income[0].category === "salary" ? "Salary" : "Payout", amount: income.reduce((s, t) => s + t.amount, 0) });
    for (const t of txs) {
      if (t.channel === "upi_person" && handPayees.has(t.counterparty)) markers.push({ kind: "hand_paid", label: `UPI to ${t.counterparty}`, amount: t.amount, ok: t.status === "success" });
      if (t.category === "refund") markers.push({ kind: "refund", label: `Refund from ${t.counterparty} lands`, amount: t.amount });
    }
    for (const e of world.executions.filter((x) => x.date === date)) {
      markers.push({ kind: "mandate", label: `${e.type} · ${e.payee}`, amount: e.amount, ok: e.status === "success", retry: e.attempt === 2, bridged: (e.funding?.bridge ?? 0) > 0 });
    }
    for (const ev of world.events.filter((x) => x.date === date)) markers.push({ kind: "event", label: ev.type.replaceAll("_", " ") });

    if (on) {
      for (const e of on.sdEvents.filter((x) => x.date === date)) {
        if (e.type === "reserve_topped_up") markers.push({ kind: "topup", label: e.message, amount: Number(e.payload?.amount ?? 0) });
        else if (e.type === "shortfall_predicted") markers.push({ kind: "alert", label: e.message });
        else if (e.type.startsWith("bridge_")) markers.push({ kind: "bridge", label: e.message });
        else if (e.type === "sip_pause_suggested" || e.type === "date_move_suggested" || e.type === "autopay_check_result") markers.push({ kind: "plan", label: e.message });
      }
    }
    for (const e of on?.paceEvents ?? []) if (e.date === date) markers.push({ kind: "pace", label: e.message });
    for (const r of world.actions ?? []) {
      if (r.action.date !== date) continue;
      const line = actionText(r, goalsAt(world.actions ?? [], date), "en", false);
      if (line) markers.push({ kind: "user", label: line.text });
    }
    return { date, day: Number(date.slice(8)), close: rec.close, reserve: rec.reserve, markers, locked: false };
  });
}
