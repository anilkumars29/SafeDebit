"use client";

import { useMemo, useState } from "react";
import { inr, shortDate } from "@/lib/format";
import type { TimelineDay } from "@/lib/sim/timeline";

const W = 640;
const H = 190;
const PAD = { l: 52, r: 12, t: 12, b: 24 };
const BANK = "#00BAF2";
const RESERVE = "#002E6E";

/** Bank balance (and, with SafeDebit ON, the reserve) across the demo month. Failures in status red, labelled in the tooltip. */
export default function BalanceChart({ days, current, onPick, showReserve }: { days: TimelineDay[]; current: string; onPick: (date: string) => void; showReserve: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const known = days.filter((d) => !Number.isNaN(d.close));

  const { x, y, bankPath, reservePath, ticks } = useMemo(() => {
    const max = Math.max(1000, ...known.map((d) => Math.max(d.close, showReserve ? (d.reserve ?? 0) : 0)));
    const niceMax = Math.ceil(max / 10000) * 10000;
    const x = (i: number) => PAD.l + (i * (W - PAD.l - PAD.r)) / Math.max(1, days.length - 1);
    const y = (v: number) => PAD.t + (1 - v / niceMax) * (H - PAD.t - PAD.b);
    const path = (get: (d: TimelineDay) => number | undefined) => {
      let out = "";
      let pen = false;
      days.forEach((d, i) => {
        const v = get(d);
        if (v === undefined || Number.isNaN(v)) {
          pen = false;
          return;
        }
        out += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
        pen = true;
      });
      return out;
    };
    return { x, y, bankPath: path((d) => d.close), reservePath: showReserve ? path((d) => d.reserve) : "", ticks: [0, niceMax / 2, niceMax] };
  }, [days, known, showReserve]);

  const ci = days.findIndex((d) => d.date === current);
  const hd = hover !== null ? days[hover] : null;
  const lastKnown = known.length ? days.indexOf(known[known.length - 1]) : -1;

  const indexAt = (clientX: number, rect: DOMRect) => {
    const px = ((clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (days.length - 1));
    return Math.max(0, Math.min(days.length - 1, i));
  };

  return (
    <div className="relative">
      {showReserve && (
        <div className="mb-1 flex gap-4 text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded" style={{ background: BANK }} /> Bank balance
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded border-t-2 border-dashed" style={{ borderColor: RESERVE }} /> SafeDebit reserve
          </span>
        </div>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full cursor-crosshair select-none"
        role="img"
        aria-label="Bank balance by day"
        onMouseMove={(e) => setHover(indexAt(e.clientX, e.currentTarget.getBoundingClientRect()))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          const d = days[indexAt(e.clientX, e.currentTarget.getBoundingClientRect())];
          if (!d.locked) onPick(d.date);
        }}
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
        {lastKnown >= 0 && lastKnown < days.length - 1 && (
          <rect x={x(lastKnown)} y={PAD.t} width={W - PAD.r - x(lastKnown)} height={H - PAD.t - PAD.b} fill="#f1f5f9" />
        )}

        {ci >= 0 && <line x1={x(ci)} x2={x(ci)} y1={PAD.t} y2={H - PAD.b} stroke={RESERVE} strokeWidth={1.5} strokeDasharray="3 3" />}
        {reservePath && <path d={reservePath} fill="none" stroke={RESERVE} strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" />}
        <path d={bankPath} fill="none" stroke={BANK} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

        {days.map((d, i) =>
          d.markers.some((m) => m.kind === "mandate" && !m.ok) ? <circle key={d.date} cx={x(i)} cy={y(d.close)} r={5} fill="#DC2626" stroke="#fff" strokeWidth={2} /> : null,
        )}
        {ci >= 0 && !Number.isNaN(days[ci].close) && <circle cx={x(ci)} cy={y(days[ci].close)} r={5} fill={RESERVE} stroke="#fff" strokeWidth={2} />}
        {hd && hover !== null && !Number.isNaN(hd.close) && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="#94a3b8" strokeWidth={1} />
            <circle cx={x(hover)} cy={y(hd.close)} r={4} fill={BANK} stroke="#fff" strokeWidth={2} />
          </>
        )}
      </svg>

      {hd && hover !== null && (
        <div
          className="pointer-events-none absolute top-6 z-10 w-60 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg"
          style={{ left: `clamp(0px, calc(${(x(hover) / W) * 100}% - 120px), calc(100% - 240px))` }}
        >
          <p className="font-semibold text-slate-500">{shortDate(hd.date)}</p>
          {Number.isNaN(hd.close) ? (
            <p className="text-slate-500">Not simulated yet: waiting for a decision on the phone</p>
          ) : (
            <>
              <p className="text-base font-bold text-navy">Bank {inr(hd.close)}</p>
              {showReserve && hd.reserve !== undefined && <p className="font-semibold text-navy">Reserve {inr(hd.reserve)}</p>}
            </>
          )}
          {hd.markers.map((m, k) =>
            m.kind === "mandate" ? (
              <p key={k} className={m.ok ? "text-emerald-700" : "font-semibold text-red-700"}>
                {m.ok ? "✓" : "✕"} {m.label} {inr(m.amount)}
                {m.retry ? " (retry)" : ""}
                {m.bridged ? " · bridge" : ""}
              </p>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}
