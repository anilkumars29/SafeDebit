"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { SimView } from "@/lib/sim";
import { setSimFlags } from "@/lib/supabase/sim";
import { disableVoice, unlockAudio } from "@/lib/audio";
import { currentPush, disablePush, enablePush, pushSupport, speak } from "@/lib/voice/client";
import { LANG_NAME, LANGS, testLine, type Lang } from "@/lib/voice/templates";
import type { ToastData } from "../Toast";
import { LABELS, useAiLabels } from "../../ai/chips";
import { Icon, Sheet, Toggle, setPref, usePref } from "../ui";

type Props = { view: SimView | null; lang: Lang; scenarioKey: string | null; voiceOn: boolean; showToast: (t: ToastData) => void };

function Row({ icon, title, sub, children }: { icon: string; title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-3.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-mist text-navy">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        {sub && <span className="block text-xs text-muted">{sub}</span>}
      </span>
      {children}
    </div>
  );
}

export default function SettingsTab({ view, lang, scenarioKey, voiceOn, showToast }: Props) {
  const [push, setPush] = useState<"unknown" | "on" | "off">("unknown");
  const [busy, setBusy] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const consent = usePref("sd_consent");
  const labels = useAiLabels();
  const support = typeof window === "undefined" ? "unsupported" : pushSupport();

  useEffect(() => {
    currentPush()
      .then((s) => setPush(s ? "on" : "off"))
      .catch(() => setPush("off"));
  }, []);

  const run = async (key: string, fn: () => Promise<void>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) showToast({ id: `${key}-${Date.now()}`, tone: "success", title: ok, body: "" });
    } catch (e) {
      showToast({ id: `${key}-err-${Date.now()}`, title: "Couldn't do that", body: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  const on = view?.mode === "on";

  return (
    <div className="space-y-4">
      <div className="card px-4">
        <Row icon="shield" title="SafeDebit" sub={on ? "Keeping money aside for your AutoPays" : "Off: AutoPays debit your bank directly"}>
          <Toggle label="SafeDebit" on={on} disabled={!view || busy === "sd"} onChange={(v) => run("sd", () => setSimFlags({ safedebit_on: v }), v ? "SafeDebit is on" : "SafeDebit is off")} />
        </Row>
      </div>

      <div className="card px-4">
        <Row icon="globe" title="Language" sub="Voice alerts and Ask SafeDebit">
          <span />
        </Row>
        <div className="-mt-1 grid grid-cols-3 gap-2 pb-4">
          {LANGS.map((l) => (
            <button
              key={l}
              onClick={() => scenarioKey && setPref(`sd_lang:${scenarioKey}`, l)}
              className={`rounded-xl py-2.5 text-sm font-bold ${lang === l ? "bg-sky text-white" : "bg-page text-navy"}`}
              aria-pressed={lang === l}
            >
              {LANG_NAME[l]}
            </button>
          ))}
        </div>
        <div className="border-t border-slate-100" />
        <Row icon="speaker" title="Voice alerts" sub={voiceOn ? `On · speaks in ${LANG_NAME[lang]}` : "Off: tap to let SafeDebit speak"}>
          <Toggle
            label="Voice alerts"
            on={voiceOn}
            onChange={(v) => {
              if (v) unlockAudio().then((ok) => !ok && showToast({ id: "voice-err", title: "Couldn't turn on sound", body: "Check the silent switch and try again." }));
              else disableVoice();
            }}
          />
        </Row>
        <button
          disabled={busy === "test"}
          onClick={() =>
            run("test", async () => {
              if (!voiceOn) await unlockAudio();
              await speak(testLine(view, lang), lang, testLine(view, "en"));
            })
          }
          className="mb-4 w-full rounded-xl bg-mist py-2.5 text-sm font-bold text-navy disabled:opacity-50"
        >
          {busy === "test" ? "Speaking…" : `Test voice alert (${LANG_NAME[lang]})`}
        </button>
      </div>

      <div className="card px-4">
        <Row
          icon="bell"
          title="Notifications"
          sub={support === "install" ? "Add SafeDebit to your Home Screen first (Share > Add to Home Screen)" : support === "unsupported" ? "Not supported on this browser" : push === "on" ? "On: alerts arrive even when the app is closed" : "Off"}
        >
          <Toggle
            label="Notifications"
            on={push === "on"}
            disabled={support !== "ok" || busy === "push"}
            onChange={(v) =>
              run(
                "push",
                async () => {
                  if (v) await enablePush(lang);
                  else await disablePush();
                  setPush(v ? "on" : "off");
                },
                v ? "Notifications on" : "Notifications off",
              )
            }
          />
        </Row>
        {push !== "on" && support === "ok" && (
          <button onClick={() => run("push", async () => { await enablePush(lang); setPush("on"); }, "Notifications on")} className="mb-4 w-full rounded-xl bg-sky py-2.5 text-sm font-bold text-white">
            Enable notifications
          </button>
        )}
      </div>

      <div className="card px-4">
        <Row icon="shield" title="Show AI labels" sub="Marks what AI did and what plain rules did">
          <Toggle label="Show AI labels" on={labels} onChange={(v) => setPref(LABELS, v ? null : "off")} />
        </Row>
        <div className="border-t border-slate-100" />
        <Row icon="doc" title="What SafeDebit reads and moves" sub={consent === "yes" ? "You agreed on this device" : "Read before you rely on it"}>
          <button onClick={() => setConsentOpen(true)} className="rounded-xl bg-mist px-3 py-2 text-xs font-bold text-navy">
            Open
          </button>
        </Row>
      </div>

      <Sheet open={consentOpen} onClose={() => setConsentOpen(false)} title="Your consent, in plain words">
        <div className="space-y-3 text-sm text-ink">
          <p><b>What SafeDebit reads:</b> your AutoPays (EMIs, SIPs, insurance, bills, subscriptions), your bank transactions for the last few months, and when your income usually arrives.</p>
          <p><b>What it works out:</b> what you owe soon, whether your money will last until then, and regular payments you make by hand, like rent. It asks you before using any of these.</p>
          <p><b>What it moves:</b> when your income arrives, it moves just enough into a SafeDebit reserve in your Paytm Wallet to pay upcoming AutoPays. It always leaves at least ₹2,000 in your bank. Your AutoPays are paid from that reserve.</p>
          <p><b>What it never does without you:</b> take a loan. A small Postpaid bridge is offered only with a Key Fact Statement, and you must tap Accept. It pays the biller directly and is repaid from your next income.</p>
          <p><b>You stay in control:</b> switch SafeDebit off any time in Settings, and the reserve goes back to your bank.</p>
          <p className="text-xs text-muted">Prototype for Paytm Build for India: simulated data only, no real accounts.</p>
        </div>
        <button
          onClick={() => {
            setPref("sd_consent", "yes");
            setConsentOpen(false);
          }}
          className="mt-4 w-full rounded-2xl bg-sky py-3 font-bold text-white"
        >
          I understand and agree
        </button>
      </Sheet>
    </div>
  );
}
