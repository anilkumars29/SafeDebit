"use client";

import { useMemo } from "react";
import type { SimView } from "@/lib/sim";
import { forecastMark } from "@/lib/ai/explain";
import { insightsFor } from "@/lib/ai/insights";
import { changeText } from "@/lib/voice/phase7";
import { inr, shortDate } from "@/lib/format";
import { SectionTitle } from "./ui";
import { Chips, useGlow } from "../ai/chips";

/** This income cycle by category, next to the user's own usual by the same day of the cycle. */
export default function InsightsCard({ view }: { view: SimView }) {
  const data = useMemo(() => insightsFor(view), [view]);
  const forecast = data && forecastMark(view);
  const glow = useGlow(`insights|${view.scenario.id}`, !!forecast);
  if (!data)
    return (
      <div className="card p-4">
        <SectionTitle>Insights</SectionTitle>
        <p className="text-sm text-muted">Insights start after your first income arrives.</p>
      </div>
    );
  const top = data.categories.slice(0, 6);
  const max = Math.max(1, ...top.flatMap((c) => [c.spent, c.usual ?? 0]));
  const hasUsual = top.some((c) => c.usual !== null);
  return (
    <div className={`card p-4 ${glow}`}>
      <SectionTitle>Insights</SectionTitle>
      {/* the categories and the "usual" are plain sums; only what is still to come is predicted */}
      <Chips marks={{ ai: forecast ? [forecast] : [], rules: ["spending categories"] }} />
      <div className="mb-3 rounded-xl bg-ok/10 p-3">
        <p className="text-[11px] text-[#128a55]">Safe to spend until payday{data.nextIncome ? ` (about ${shortDate(data.nextIncome)})` : ""}</p>
        <p className="text-xl font-extrabold text-navy">{inr(data.safeToSpend)}</p>
      </div>

      {data.changes.length > 0 && (
        <ul className="mb-4 space-y-2">
          {data.changes.map((c) => (
            <li key={c.label} className="rounded-xl bg-page px-3 py-2 text-sm text-ink">
              {changeText(c, "en").text}
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs text-muted">
        Since your income on {shortDate(data.cycleStart)} · day {data.day} · {inr(data.total)} in total
      </p>
      {top.length === 0 && <p className="mt-2 text-sm text-muted">Nothing spent yet this cycle.</p>}
      <ul className="mt-3 space-y-3">
        {top.map((c) => (
          <li key={c.category}>
            <p className="flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate font-semibold text-ink">{c.category}</span>
              <span className="shrink-0 font-bold text-navy">{inr(c.spent)}</span>
            </p>
            <div className="relative mt-1 h-2 rounded-full bg-page">
              <div className="h-full rounded-full bg-sky" style={{ width: `${(c.spent / max) * 100}%` }} />
              {c.usual !== null && <span className="absolute -top-1 h-4 w-[3px] -translate-x-1/2 rounded bg-navy ring-1 ring-white" style={{ left: `${(c.usual / max) * 100}%` }} />}
            </div>
            <p className="mt-1 text-[11px] text-muted">
              {c.usual !== null ? `Usually ${inr(c.usual)} by now · ` : ""}
              {c.count} payment{c.count === 1 ? "" : "s"}
            </p>
          </li>
        ))}
      </ul>
      {hasUsual && (
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted">
          <span className="inline-block h-3 w-[3px] rounded bg-navy" /> Your usual by this day of the cycle, from your own past months
        </p>
      )}
    </div>
  );
}
