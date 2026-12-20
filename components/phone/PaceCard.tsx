import type { SdEvent } from "@/lib/sim";
import type { PaceFacts } from "@/lib/ai/spendingPace";
import { paceMark } from "@/lib/ai/explain";
import { shortDate } from "@/lib/format";
import { Chips, useGlow } from "../ai/chips";

/** Spending heads-up. Information only: neither button limits or blocks anything. */
export default function PaceCard({ event, onSeen, onShowSpending }: { event: SdEvent; onSeen: () => void; onShowSpending: (from: string) => void }) {
  const facts = event.payload!.pace as PaceFacts;
  const { cycleStart } = facts;
  const glow = useGlow(`pace|${event.date}|${facts.spent}`, true);
  return (
    <section className={`rounded-2xl border border-sky/40 bg-white p-4 shadow-sm ${glow}`}>
      <Chips marks={{ ai: [paceMark(facts)], rules: [] }} />
      <p className="flex justify-between text-xs font-bold uppercase tracking-wide text-navy/60">
        Spending heads-up <span className="font-semibold normal-case tracking-normal text-muted">{shortDate(event.date)}</span>
      </p>
      <p className="mt-1 text-sm font-medium text-navy">{event.message}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button onClick={onSeen} className="rounded-2xl bg-mist py-3 text-sm font-bold text-navy active:scale-[0.98]">
          Got it
        </button>
        <button onClick={() => onShowSpending(cycleStart)} className="rounded-2xl bg-sky py-3 text-sm font-bold text-white shadow-sm active:scale-[0.98]">
          Show my spending
        </button>
      </div>
    </section>
  );
}
