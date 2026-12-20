"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { voiceMark, type AiMark, type Marks } from "@/lib/ai/explain";
import { speakingNow, watchSpeaking } from "@/lib/voice/client";
import { Sheet, usePref } from "../phone/ui";

/** "Show AI labels": on unless someone turned it off. */
export const LABELS = "sd_ai_labels";
export const useAiLabels = () => usePref(LABELS) !== "off";

export function Sparkle({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M11 2l2.2 6.8L20 11l-6.8 2.2L11 20l-2.2-6.8L2 11l6.8-2.2zM19 15l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" />
    </svg>
  );
}

const PILL = "ai-chip inline-flex max-w-full items-center gap-1.5 rounded-full bg-[#f1edff] py-0.5 pl-0.5 pr-2.5 text-left text-[11px] font-semibold leading-tight text-[#4c1d95]";
const Body = ({ label }: { label: string }) => (
  <>
    <span className="ai-badge inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] font-extrabold text-white">
      <Sparkle /> AI
    </span>
    <span className="min-w-0">{label}</span>
  </>
);

/** Phone: tap for "Why?". */
export function AiChip({ mark }: { mark: AiMark }) {
  const [open, setOpen] = useState(false);
  if (!useAiLabels()) return null;
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label={`AI ${mark.label}. Why?`} className={PILL}>
        <Body label={mark.label} />
      </button>
      {open &&
        createPortal(
          <Sheet open onClose={() => setOpen(false)} title="Why?">
            <WhyBody mark={mark} />
          </Sheet>,
          document.body,
        )}
    </>
  );
}

export function WhyBody({ mark }: { mark: AiMark }) {
  const head = "text-[11px] font-bold uppercase tracking-wide text-muted";
  return (
    <div className="space-y-3 text-sm text-ink">
      <p className="inline-flex items-center gap-2 font-bold text-[#4c1d95]">
        <Body label={mark.label} />
      </p>
      <div>
        <p className={head}>Which AI</p>
        <p>{mark.model}</p>
      </div>
      <div>
        <p className={head}>How sure</p>
        <p>{mark.confidence ?? "This one doesn't give a percentage."}</p>
      </div>
      {mark.signals.length > 0 && (
        <div>
          <p className={head}>What it looked at</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {mark.signals.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function RuleChip({ label }: { label: string }) {
  if (!useAiLabels()) return null;
  return (
    <span className="rule-chip inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold leading-tight text-slate-600">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 shrink-0" aria-hidden>
        <path d="M12 4v16M8 20h8M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z" />
      </svg>
      Rule: {label}
    </span>
  );
}

/** All chips of one card. `still`: no "Why?" sheet (panel: the same facts are in the tooltip). */
export function Chips({ marks, still, className = "mb-2" }: { marks: Marks; still?: boolean; className?: string }) {
  if (!useAiLabels() || !(marks.ai.length + marks.rules.length)) return null;
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {marks.ai.map((m) =>
        still ? (
          <span key={m.label} title={[m.model, m.confidence, ...m.signals].filter(Boolean).join("\n")} className={PILL}>
            <Body label={m.label} />
          </span>
        ) : (
          <AiChip key={m.label} mark={m} />
        ),
      )}
      {marks.rules.map((r) => (
        <RuleChip key={r} label={r} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The "AI detected" moment: a card glows once, the first time it appears
// ---------------------------------------------------------------------------
const seen = new Set<string>();
/** "Restart story": let every card glow again. */
export const resetGlow = () => seen.clear();

/** Class for an AI card. Empty when no model was involved, or it has glowed before. */
export function useGlow(id: string, isAi: boolean): string {
  const labels = useAiLabels();
  const [first] = useState(() => !seen.has(id));
  useEffect(() => {
    if (isAi) seen.add(id);
  }, [id, isAi]);
  return isAi && first && labels ? "ai-glow" : "";
}

/** Shown while a line is being spoken. Only Sarvam's voice is called AI, not the phone's built-in one. */
export function SpeakingChip() {
  return <SpeakingNow className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center" />;
}
/** The same, inside a card or sheet. */
export function SpeakingNow({ className }: { className: string }) {
  const who = useSyncExternalStore(watchSpeaking, speakingNow, () => null);
  if (!who) return null;
  return (
    <div className={className}>
      <div className="pointer-events-auto w-fit rounded-full bg-white p-1 shadow-lg">{who === "ai" ? <AiChip mark={voiceMark} /> : <RuleChip label="the phone's own voice" />}</div>
    </div>
  );
}
