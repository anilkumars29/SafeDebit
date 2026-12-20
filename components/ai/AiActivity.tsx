"use client";

import { dayNo, type AiAction } from "@/lib/ai/explain";
import { Sparkle } from "./chips";

/** Panel strip: is the AI on, what did it just do, and how often this month. `off` = why no AI is running. */
export default function AiActivity({ actions, today, start, off }: { actions: AiAction[]; today: string; start: string; off: string | null }) {
  const now = off ? [] : actions.filter((a) => a.date === today);
  const last = off ? [] : actions.slice(-4).reverse();
  return (
    <section aria-label="AI activity" className={`flex items-center gap-5 rounded-3xl p-4 shadow-sm ${off ? "bg-slate-100" : "bg-white"}`}>
      <span
        key={`${today}|${now.length}`}
        data-ai={off ? "off" : now.length ? "lit" : "idle"}
        className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-white ${off ? "bg-slate-400" : now.length ? "ai-badge ai-icon-lit" : "ai-badge opacity-50"}`}
      >
        <Sparkle className="h-8 w-8" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">AI activity</h2>
        {off ? (
          <p className="text-lg font-bold text-slate-600">{off}</p>
        ) : last.length === 0 ? (
          <p className="text-sm text-slate-500">AI is on. Nothing to report yet.</p>
        ) : (
          <ul className="mt-1 space-y-0.5 text-sm">
            {last.map((a) => (
              <li key={a.key} className={`truncate ${a.date === today ? "font-semibold text-[#4c1d95]" : "text-slate-500"}`}>
                Day {dayNo(a.date, start)} · {a.who} · {a.text}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="shrink-0 text-right">
        <p className={`text-3xl font-extrabold ${off ? "text-slate-400" : "text-[#4c1d95]"}`}>{off ? 0 : actions.length}</p>
        <p className="text-xs text-slate-500">AI actions this month</p>
      </div>
    </section>
  );
}
