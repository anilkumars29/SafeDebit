"use client";

import { useMemo } from "react";
import { pastMonths } from "@/lib/ai/pastMonths";
import type { SimView } from "@/lib/sim";
import { Chips } from "../ai/chips";

const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" });

/** Hero story: the history behind the AI's findings. */
export default function PastMonths({ view, demoMonth }: { view: SimView; demoMonth: string }) {
  const { months, rows, payments } = useMemo(() => pastMonths(view, demoMonth), [view, demoMonth]);
  return (
    <section className="rounded-3xl bg-white p-5 shadow-sm">
      <div className="flex items-baseline justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">What the AI learned from · {view.persona.name}&apos;s last 3 months</h2>
        <span className="text-xs text-slate-400">{payments} simulated payments</span>
      </div>
      <table className="mt-2 w-full table-fixed text-left text-sm">
        <thead className="text-xs text-slate-400">
          <tr>
            <th className="w-1/5 py-1 font-semibold" />
            {months.map((m, i) => (
              <th key={m} className={`py-1 font-semibold ${i === 3 ? "text-navy" : ""}`}>
                {monthLabel(m)}
                {i === 3 && " (so far)"}
              </th>
            ))}
            <th className="w-1/4 py-1 font-semibold">Pattern found</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.what} className="border-t border-slate-100 align-top">
              <th scope="row" className="py-2 pr-3 font-semibold">{r.what}</th>
              {r.cells.map((c, i) => (
                <td key={months[i]} className={`py-2 pr-3 ${c === "Not yet" || c === "None" ? "text-slate-400" : i === 3 ? "font-semibold" : "text-slate-600"}`}>
                  {c}
                </td>
              ))}
              <td className="py-2">
                {r.mark && <Chips still marks={{ ai: [r.mark], rules: [] }} className="mb-1" />}
                <span className={r.learned ? "text-slate-700" : "text-slate-400"}>{r.learned ?? "Not seen without the AI"}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
