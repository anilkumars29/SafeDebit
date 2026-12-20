"use client";

import { useState } from "react";
import type { Offer, SdEvent, SimView } from "@/lib/sim";
import { inr, shortDate } from "@/lib/format";
import { unlockAudio } from "@/lib/audio";
import { friendsOf } from "@/lib/sim/story";
import OfferCard from "../OfferCard";
import PaceCard from "../PaceCard";
import { PurchaseCard } from "../Afford";
import type { Lang } from "@/lib/voice/templates";
import { SavingsOffer } from "../Goals";
import { eventMarks } from "@/lib/ai/explain";
import { Chips, useGlow } from "../../ai/chips";
import type { ActionResult, UserAction } from "@/lib/actions/types";
import { Icon, SectionTitle, Sheet, Skeleton } from "../ui";
import type { Tab } from "../PhoneApp";

const TYPE_LABEL: Record<string, string> = { EMI: "EMI", SIP: "SIP", insurance: "Insurance", utility: "Bill", subscription: "Subscription" };

type Props = {
  view: SimView | null;
  lang: Lang;
  /** hero story: the purchase the user asks about (Afford Check) */
  purchase?: Offer;
  onAfford: () => void;
  offers: { offer: Offer; waiting: boolean }[];
  onDecide: (offer: Offer, value: "accept" | "decline") => Promise<void>;
  go: (t: Tab) => void;
  onAsk: () => void;
  voiceOn: boolean;
  pace?: SdEvent;
  onPaceSeen: () => void;
  onShowSpending: (from: string) => void;
  onPay: () => void;
  act: (a: UserAction) => Promise<ActionResult>;
};

export default function HomeTab({ view, lang, purchase, onAfford, offers, onDecide, go, onAsk, voiceOn, pace, onPaceSeen, onShowSpending, onPay, act }: Props) {
  const [notInPrototype, setNotInPrototype] = useState<string | null>(null);
  if (!view) return <HomeSkeleton />;
  const sd = view.mode === "on" ? view.safedebit : undefined;
  const alert = sd?.eventsToday.filter((e) => e.type === "shortfall_predicted" || e.type === "bridge_not_eligible").at(-1);
  const next = view.upcoming.find((u) => u.status !== "paused");

  const tiles: { label: string; icon: string; action: () => void; safedebit?: boolean }[] = [
    { label: "SafeDebit", icon: "shield", action: () => go("safedebit"), safedebit: true },
    { label: "Ask SafeDebit", icon: "mic", action: onAsk, safedebit: true },
    { label: "Upcoming dues", icon: "calendar", action: () => go("safedebit"), safedebit: true },
    { label: "History", icon: "clock", action: () => go("history"), safedebit: true },
    { label: "Scan & Pay", icon: "scan", action: () => setNotInPrototype("Scan & Pay") },
    { label: "To Mobile", icon: "phone", action: () => setNotInPrototype("To Mobile") },
    { label: "Recharge", icon: "bolt", action: () => setNotInPrototype("Recharge") },
    { label: "Pay Bills", icon: "receipt", action: () => setNotInPrototype("Pay Bills") },
  ];

  return (
    <div className="space-y-4">
      {view.failuresToday.map((f) => (
        <div key={f.id} role="alert" className="animate-toast rounded-2xl bg-bad px-4 py-3 text-white shadow-md">
          <p className="text-sm font-bold">
            AutoPay failed: {TYPE_LABEL[f.type] ?? f.type} to {f.payee}
            {f.attempt === 2 ? " (retry)" : ""}
          </p>
          <p className="text-xs opacity-90">
            {inr(f.amount)} needed, {inr(f.balanceBefore)} available · ₹500 bounce charge
          </p>
        </div>
      ))}

      {alert && <ShortfallAlert key={alert.message} event={alert} run={view.run} />}

      {offers.map(({ offer, waiting }) => (
        <OfferCard key={offer.key} offer={offer} run={view.run} waiting={waiting} onDecide={(v) => onDecide(offer, v)} />
      ))}

      {purchase && <PurchaseCard offer={purchase} lang={lang} onAsk={onAfford} />}

      {pace && <PaceCard event={pace} onSeen={onPaceSeen} onShowSpending={onShowSpending} />}

      {sd?.savings.map((c) => <SavingsOffer key={`${c.goalId}-${c.cycle}`} card={c} view={view} date={view.simDate} act={act} />)}

      {/* SafeDebit hero card */}
      {sd?.active ? (
        <button onClick={() => go("safedebit")} className="card block w-full overflow-hidden text-left">
          <div className="bg-gradient-to-br from-sky to-[#0091d5] p-5 text-white">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Icon name="shield" className="h-5 w-5" /> SafeDebit
              </span>
              <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">Protected</span>
            </div>
            <p className="mt-3 text-xs text-white/80">Kept safe for your dues</p>
            <p className="text-[32px] font-extrabold leading-tight">{inr(sd.reserve)}</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/25">
              <div className="h-full rounded-full bg-white" style={{ width: `${Math.min(100, sd.target ? (sd.reserve / sd.target) * 100 : 100)}%` }} />
            </div>
            <p className="mt-1.5 text-[11px] text-white/80">Target for upcoming dues {inr(sd.target)}</p>
          </div>
          <div className="grid grid-cols-2 divide-x divide-slate-100 text-sm">
            <div className="p-3.5">
              <p className="text-[11px] text-muted">Promised this month</p>
              <p className="font-bold text-navy">{inr(sd.promisedThisMonth)}</p>
            </div>
            <div className="p-3.5">
              <p className="text-[11px] text-muted">Next due</p>
              <p className="truncate font-bold text-navy">{next ? `${inr(next.amount)} · ${shortDate(next.date)}` : "None"}</p>
            </div>
          </div>
        </button>
      ) : (
        <div className="card p-5">
          <p className="flex items-center gap-2 font-bold text-navy">
            <Icon name="shield" className="h-5 w-5 text-sky" /> SafeDebit is {view.mode === "on" ? `starting on ${shortDate(sd!.optInDate)}` : "off"}
          </p>
          <p className="mt-1 text-sm text-muted">Your AutoPays debit your bank directly and can bounce if the balance is short.</p>
          <button onClick={() => go("settings")} className="mt-3 rounded-xl bg-sky px-4 py-2 text-sm font-bold text-white">
            Open settings
          </button>
        </div>
      )}

      {/* Bank balance */}
      <div className="card flex items-center justify-between p-4">
        <div>
          <p className="text-[11px] text-muted">Bank balance · linked account</p>
          <p className={`text-2xl font-extrabold ${view.balance < 1000 ? "text-bad" : "text-navy"}`}>{inr(view.balance)}</p>
        </div>
        <button onClick={() => go("history")} className="flex items-center gap-1 rounded-xl bg-mist px-3 py-2 text-xs font-bold text-navy">
          History <Icon name="chevron" className="h-4 w-4" />
        </button>
      </div>

      <button onClick={onPay} className="card flex w-full items-center gap-3 p-4 text-left">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sky text-white shadow">
          <Icon name="mic" className="h-6 w-6" />
        </span>
        <span className="flex-1">
          <span className="block text-sm font-bold text-navy">Pay by voice</span>
          <span className="text-xs text-muted">“Send ₹500 to {friendsOf(view.run, view.simDate)[0] ?? "a friend"} for dinner”</span>
        </span>
        <Icon name="chevron" className="h-4 w-4 text-muted" />
      </button>

      {!voiceOn && (
        <button onClick={() => unlockAudio()} className="card flex w-full items-center gap-3 p-4 text-left">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-mist text-sky">
            <Icon name="speaker" className="h-5 w-5" />
          </span>
          <span className="flex-1">
            <span className="block text-sm font-bold text-navy">Turn on voice alerts</span>
            <span className="text-xs text-muted">One tap lets SafeDebit speak to you</span>
          </span>
        </button>
      )}

      {/* Quick tiles */}
      <div className="card p-4">
        <SectionTitle>Quick actions</SectionTitle>
        <div className="grid grid-cols-4 gap-y-4">
          {tiles.map((t) => (
            <button key={t.label} onClick={t.action} className="flex flex-col items-center gap-1.5">
              <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${t.safedebit ? "bg-sky text-white" : "bg-mist text-navy"}`}>
                <Icon name={t.icon} className="h-6 w-6" />
              </span>
              <span className="text-center text-[11px] leading-tight text-ink">{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      <Sheet open={!!notInPrototype} onClose={() => setNotInPrototype(null)} title={notInPrototype ?? ""}>
        <p className="text-sm text-muted">Not part of this prototype. SafeDebit focuses on keeping your AutoPays safe; payments and recharges live in the main app.</p>
        <button onClick={() => setNotInPrototype(null)} className="mt-4 w-full rounded-2xl bg-sky py-3 font-bold text-white">
          OK
        </button>
      </Sheet>
    </div>
  );
}

function ShortfallAlert({ event, run }: { event: SdEvent; run: SimView["run"] }) {
  const marks = eventMarks(event, run);
  const glow = useGlow(`alert|${event.date}|${event.message}`, marks.ai.length > 0);
  return (
    <div role="status" className={`rounded-2xl border border-warn/40 bg-warn/15 px-4 py-3 text-sm text-ink ${glow}`}>
      <Chips marks={marks} />
      <p className="font-semibold">{event.message}</p>
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-48 w-full rounded-2xl" />
      <Skeleton className="h-20 w-full rounded-2xl" />
      <Skeleton className="h-40 w-full rounded-2xl" />
    </div>
  );
}
