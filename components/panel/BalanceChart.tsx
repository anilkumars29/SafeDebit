"use client";

import { useMemo, useState } from "react";
import { inr, shortDate } from "@/lib/format";
import type { TimelineDay } from "@/lib/sim/timeline";

const W = 640;
const H = 190;
const PAD = { l: 52, r: 12, t: 12, b: 24 };

/** Bank balance across the demo month. Single series (no legend); failures in status red with labels in the tooltip. */
export default function BalanceChart({ days, current, onPick }: { days: TimelineDay[]; current: string; onPick: (date: string) => void }) {
  const [hover, setHover] = useState<number | null>(null);

  const { x, y, path, ticks } = useMemo(() => {
    const max = Math.max(1000, ...days.map((d) => d.close));
    const niceMax = Math.ceil(max / 10000) * 10000;
    const x = (i: number) => PAD.l + (i * (W - PAD.l - PAD.r)) / Math.max(1, days.length - 1);
    const y = (v: number) => PAD.t + (1 - v / niceMax) * (H - PAD.t - PAD.b);
    const path = days.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.close).toFixed(1)}`).join("");
    const ticks = [0, niceMax / 2, niceMax];
    return { x, y, path, ticks };
  }, [days]);

  const ci = days.findIndex((d) => d.date === current);
  const hi = hover ?? null;
  const hd = hi !== null ? days[hi] : null;

  const indexAt = (clientX: number, rect: DOMRect) => {
    const px = ((clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (days.length - 1));
    return Math.max(0, Math.min(days.length - 1, i));
  };

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full cursor-crosshair select-none"
        role="img"
        aria-label="Bank balance by day"
        onMouseMove={(e) => setHover(indexAt(e.clientX, e.currentTarget.getBoundingClientRect()))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => onPick(days[indexAt(e.clientX, e.currentTarget.getBoundingClientRect())].date)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth={1} />
            <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#64748b">
              {t >= 1000 ? `₹${t / 1000}k` : "₹0"}
            </text>
          </g>
        ))}
        {days.map((d, i) =>
          d.day === 1 || d.day % 5 === 0 ? (
            <text key={d.date} x={x(i)} y={H - 6} textAnchor="middle" fontSize={11} fill="#64748b">
              {d.day}
            </text>
          ) : null,
        )}

        {ci >= 0 && <line x1={x(ci)} x2={x(ci)} y1={PAD.t} y2={H - PAD.b} stroke="#002E6E" strokeWidth={1.5} strokeDasharray="3 3" />}
        <path d={path} fill="none" stroke="#00BAF2" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

        {days.map((d, i) =>
          d.markers.some((m) => m.kind === "mandate" && !m.ok) ? (
            <circle key={d.date} cx={x(i)} cy={y(d.close)} r={5} fill="#DC2626" stroke="#fff" strokeWidth={2} />
          ) : null,
        )}
        {ci >= 0 && <circle cx={x(ci)} cy={y(days[ci].close)} r={5} fill="#002E6E" stroke="#fff" strokeWidth={2} />}
        {hd && hi !== null && (
          <>
            <line x1={x(hi)} x2={x(hi)} y1={PAD.t} y2={H - PAD.b} stroke="#94a3b8" strokeWidth={1} />
            <circle cx={x(hi)} cy={y(hd.close)} r={4} fill="#00BAF2" stroke="#fff" strokeWidth={2} />
          </>
        )}
      </svg>

      {hd && hi !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 w-56 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg"
          style={{ left: `clamp(0px, calc(${(x(hi) / W) * 100}% - 112px), calc(100% - 224px))` }}
        >
          <p className="font-semibold text-slate-500">{shortDate(hd.date)}</p>
          <p className="text-base font-bold text-navy">{inr(hd.close)}</p>
          {hd.markers
            .filter((m) => m.kind === "mandate")
            .map((m, k) =>
              m.kind === "mandate" ? (
                <p key={k} className={m.ok ? "text-emerald-700" : "font-semibold text-red-700"}>
                  {m.ok ? "✓" : "✕"} {m.label} {inr(m.amount)}
                  {m.retry ? " (retry)" : ""}
                </p>
              ) : null,
            )}
        </div>
      )}
    </div>
  );
}
