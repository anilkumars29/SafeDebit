"use client";

import { useState } from "react";
import type { Offer } from "@/lib/sim";
import { inr, shortDate } from "@/lib/format";

/**
 * Bridge offer (with Key Fact Statement), safe-EMI check, SIP pause or date move.
 * `waiting` = the simulation is paused until the user answers here.
 */
export default function OfferCard({ offer, waiting, onDecide }: { offer: Offer; waiting: boolean; onDecide: (value: "accept" | "decline") => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const decide = async (v: "accept" | "decline") => {
    setBusy(v);
    setErr(null);
    try {
      await onDecide(v);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const confirm = offer.kind === "confirm_commitment";
  const yes = offer.kind === "autopay" ? "Approve" : confirm ? "Yes" : "Accept";
  const no = offer.kind === "autopay" ? "Cancel" : confirm ? "No" : "Decline";
  const title = {
    bridge: "Bridge offer",
    autopay: "Safe EMI check",
    sip_pause: "Suggestion: pause SIP",
    date_move: "Suggestion: move date",
    confirm_commitment: "We found a regular payment",
  }[offer.kind];
  const tone =
    offer.kind === "bridge" ? "border-indigo-200 bg-indigo-50" : offer.kind === "autopay" || confirm ? "border-sky/40 bg-mist" : "border-pink-200 bg-pink-50";

  return (
    <section className={`rounded-3xl border p-4 ${tone}`}>
      <p className="text-xs font-bold uppercase tracking-wide text-navy/60">{title}</p>
      <p className="mt-1 text-sm font-medium text-navy">{offer.message}</p>

      {offer.kfs && (
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 rounded-2xl bg-white p-3 text-xs">
          <dt className="col-span-2 mb-1 font-bold text-navy">Key Fact Statement</dt>
          <dt className="text-slate-500">Amount</dt>
          <dd className="text-right font-semibold text-navy">{inr(offer.kfs.amount)}</dd>
          <dt className="text-slate-500">Fee (flat)</dt>
          <dd className="text-right font-semibold text-navy">{inr(offer.kfs.fee)}</dd>
          <dt className="text-slate-500">Total repayable</dt>
          <dd className="text-right font-bold text-navy">{inr(offer.kfs.totalRepayable)}</dd>
          <dt className="text-slate-500">Repayment</dt>
          <dd className="text-right font-semibold text-navy">from next income, ~{shortDate(offer.kfs.repaymentDate)}</dd>
          <dt className="text-slate-500">Lender</dt>
          <dd className="text-right text-navy">{offer.kfs.lender}</dd>
          <dd className="col-span-2 mt-1 text-[11px] text-slate-500">{offer.kfs.disbursal}</dd>
        </dl>
      )}

      {offer.affordability && (
        <div className="mt-3 rounded-2xl bg-white p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className={`rounded-full px-2.5 py-0.5 font-bold uppercase text-white ${offer.affordability.verdict === "safe" ? "bg-emerald-600" : offer.affordability.verdict === "stretch" ? "bg-amber-500" : "bg-red-600"}`}>
              {offer.affordability.verdict}
            </span>
            <span className="text-slate-500">{Math.round(offer.affordability.incomeShare * 100)}% of income</span>
          </div>
          <p className="mt-2 text-lg font-bold text-navy">
            Safe EMI: up to {inr(offer.affordability.safeEmi)}
            <span className="text-xs font-normal text-slate-500"> / month (asked {inr(offer.affordability.requested)})</span>
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
            {offer.affordability.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      {offer.commitment && (
        <div className="mt-3 flex items-center justify-between rounded-2xl bg-white p-3 text-xs">
          <span>
            <span className="block font-bold text-navy">{inr(offer.commitment.typicalAmount)} / month</span>
            <span className="text-slate-500">
              usually {offer.commitment.dayFrom === offer.commitment.dayTo ? `on day ${offer.commitment.dayFrom}` : `days ${offer.commitment.dayFrom}–${offer.commitment.dayTo}`} · no AutoPay
            </span>
          </span>
          <span className="rounded-full bg-mist px-2.5 py-1 font-bold text-navy">{Math.round(offer.commitment.confidence * 100)}% sure</span>
        </div>
      )}

      {offer.decision && !waiting ? (
        <p className="mt-3 text-xs font-semibold text-navy/70">
          {confirm
            ? offer.decision === "accept"
              ? "✓ Yes: SafeDebit keeps this aside each month"
              : "✕ No: ignored"
            : offer.decision === "accept"
              ? `✓ ${offer.kind === "autopay" ? "Approved" : "Accepted"}`
              : `✕ ${offer.kind === "autopay" ? "Cancelled" : "Declined"}`}
          {offer.auto ? " automatically (demo setting)" : ""}
        </p>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button onClick={() => decide("decline")} disabled={!!busy} className="rounded-2xl bg-white py-3 text-sm font-bold text-navy shadow-sm active:scale-[0.98] disabled:opacity-50">
            {busy === "decline" ? "…" : no}
          </button>
          <button onClick={() => decide("accept")} disabled={!!busy} className="rounded-2xl bg-sky py-3 text-sm font-bold text-white shadow-sm active:scale-[0.98] disabled:opacity-50">
            {busy === "accept" ? "…" : yes}
          </button>
        </div>
      )}
      {err && <p className="mt-2 text-xs text-red-700">{err}</p>}
    </section>
  );
}
