"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { SimView } from "@/lib/sim";
import { friendsOf } from "@/lib/sim/story";
import { MAX_ACTION, type ActionResult, type UserAction } from "@/lib/actions/types";
import { checkPayment, contactsOf, goalDraft, matchBiller, matchContact, splitShares, type AffordIntent, type Biller, type Contact, type Intent, type Match, type PayIntent } from "@/lib/pay/resolve";
import { actionText, checkText } from "@/lib/voice/phase7";
import { speak } from "@/lib/voice/client";
import { inr, shortDate } from "@/lib/format";
import type { Lang } from "@/lib/voice/templates";
import { AskBar, useAsk, useMic } from "./useAsk";
import { Icon, Sheet } from "./ui";
import { requestMarks, type AskAi, type Marks } from "@/lib/ai/explain";
import { Chips, useGlow } from "../ai/chips";

/** Shown on screen on purpose, so nobody types a real PIN. It is checked here and never sent or stored. */
const DEMO_PIN = "1234";

type Act = (a: UserAction) => Promise<ActionResult>;
type Props = { view: SimView; lang: Lang; voiceOn: boolean; intent: PayIntent | null; /** which AI heard or understood `intent`, when it came from a sentence */ ai?: AskAi; /** "Can I buy this?" has its own sheet */ onAfford: (i: AffordIntent, text: string, ai?: AskAi) => void; onClose: () => void; act: Act };

/** Example requests with people this user really pays. */
const examples = (view: SimView) => {
  const [a, b] = friendsOf(view.run, view.simDate);
  return [...(a ? [`Send ₹500 to ${a} for dinner`] : []), "Pay my electricity bill", ...(b ? [`Split ₹2,400 dinner between me, ${a} and ${b}`] : []), "I want to save ₹30,000 for a Goa trip by June"];
};
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const primary = "w-full rounded-2xl bg-sky py-3.5 font-bold text-white active:scale-[0.99] disabled:opacity-40";
const secondary = "w-full rounded-2xl bg-mist py-3.5 font-bold text-navy active:scale-[0.99] disabled:opacity-40";

/**
 * Pay, split or save by voice. The language model only supplied `intent`; from here on
 * everything is matched, checked and confirmed on screen before anything is saved.
 * Mounted fresh for every request (key), so state never leaks between two payments.
 */
export default function PayFlow({ view, lang, voiceOn, intent: first, ai: firstAi, onAfford, onClose, act }: Props) {
  const [intent, setIntent] = useState<PayIntent | null>(first);
  const [ai, setAi] = useState(firstAi);
  const [heard, setHeard] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const common = { view, lang, voiceOn, act, onDone: setDone };
  const title = done ? "Done" : !intent ? "Pay by voice" : { send: "Send money", bill: "Pay a bill", split: "Split a bill", goal: "New savings goal" }[intent.kind];
  return (
    <Sheet open onClose={onClose} title={title}>
      {intent && !done && <Understood view={view} intent={intent} ai={ai} />}
      {heard && !done && <p className="mb-3 rounded-xl bg-page px-3 py-2 text-xs text-muted">You said: “{heard}”</p>}
      {done ? (
        <div className="text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-ok/15 text-[#128a55]">
            <Icon name="shield" className="h-8 w-8" />
          </span>
          <p className="mt-3 text-base font-semibold text-navy">{done}</p>
          <p className="mt-1 text-xs text-muted">Simulated. No real money moved.</p>
          <button onClick={onClose} className={`mt-4 ${primary}`}>
            OK
          </button>
        </div>
      ) : !intent ? (
        <Listen
          view={view}
          lang={lang}
          voiceOn={voiceOn}
          onIntent={(i, t, by) => {
            if (i.kind === "affordability_check") return onAfford(i, t, by);
            setAi(by);
            setHeard(t);
            setIntent(i);
          }}
        />
      ) : intent.kind === "send" ? (
        <Send intent={intent} {...common} />
      ) : intent.kind === "bill" ? (
        <Bill intent={intent} {...common} />
      ) : intent.kind === "split" ? (
        <Split intent={intent} {...common} />
      ) : (
        <NewGoal intent={intent} {...common} />
      )}
    </Sheet>
  );
}

/** Which AI heard or understood the request, and what plain code does with it. */
function Understood({ view, intent, ai }: { view: SimView; intent: Intent; ai?: AskAi }) {
  const marks = requestMarks(ai, { intent: intent.kind }, view);
  const glow = useGlow(`request|${useId()}`, marks.ai.length > 0);
  return (
    <div className={`mx-1 mb-3 mt-2 rounded-2xl p-1.5 ${glow}`}>
      <Chips marks={marks} className="" />
    </div>
  );
}

function Listen({ view, lang, voiceOn, onIntent }: { view: SimView; lang: Lang; voiceOn: boolean; onIntent: (i: Intent, transcript: string, ai?: AskAi) => void }) {
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<{ q: string; a: string; marks: Marks } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ask = useAsk(lang);
  const send = async (p: { text?: string; audio?: string }) => {
    setBusy(true);
    setErr(null);
    setReply(null);
    try {
      const r = await ask(p);
      if (r.kind === "intent") return onIntent(r.intent, r.transcript, r.ai);
      setReply({ q: r.transcript, a: r.answer, marks: requestMarks(r.ai, { tool: r.tool }, view) });
      if (voiceOn) speak(r.answer, r.lang, r.english);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const mic = useMic((audio) => send({ audio }), setErr);
  return (
    <>
      <p className="text-sm text-muted">Tap the mic and say who and how much, in English, ಕನ್ನಡ or हिन्दी. You always confirm before anything is paid.</p>
      {reply ? (
        <div className="mt-3 rounded-2xl bg-page p-3 text-sm">
          <Chips marks={reply.marks} />
          <p className="text-xs text-muted">“{reply.q}”</p>
          <p className="mt-1 text-ink">{reply.a}</p>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {examples(view).map((s) => (
            <button key={s} disabled={busy} onClick={() => send({ text: s })} className="rounded-full bg-mist px-3 py-1.5 text-left text-xs font-medium text-navy disabled:opacity-40">
              {s}
            </button>
          ))}
        </div>
      )}
      {busy && <p className="mt-3 text-xs text-muted">Understanding your request…</p>}
      {err && <p className="mt-3 text-sm text-bad">{err}</p>}
      <AskBar mic={mic} busy={busy} onText={(text) => send({ text })} placeholder="Or type it" />
      {mic.sheet}
    </>
  );
}

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------
type Common = { view: SimView; lang: Lang; voiceOn: boolean; act: Act; onDone: (text: string) => void };

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="space-y-2 rounded-2xl bg-page p-4 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-start justify-between gap-4">
          <dt className="shrink-0 text-muted">{k}</dt>
          <dd className="text-right font-semibold text-navy">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function AskAmount({ label, onSet, max = MAX_ACTION }: { label: string; onSet: (n: number) => void; max?: number }) {
  const [text, setText] = useState("");
  const n = Number(text.replace(/[^\d]/g, ""));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (n > 0 && n <= max) onSet(n);
      }}
    >
      <label className="block text-sm font-semibold text-navy">
        {label}
        <input autoFocus inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} placeholder="₹" className="mt-2 h-14 w-full rounded-2xl border border-slate-200 bg-page px-4 text-2xl font-bold text-navy outline-none focus:border-sky" />
      </label>
      {n > max && <p className="mt-2 text-xs text-bad">Up to {inr(max)} in this demo.</p>}
      <button disabled={!n || n > max} className={`mt-4 ${primary}`}>
        Continue
      </button>
    </form>
  );
}

function Choose<T extends { name: string }>({ match, query, sub, onPick, extra }: { match: Extract<Match<T>, { status: "ask" }>; query?: string; sub: (t: T) => string; onPick: (t: T) => void; extra?: ReactNode }) {
  const title = match.why === "many" ? `Which “${query}” do you mean?` : match.why === "missing" ? "Who is it for?" : `I'm not sure who “${query}” is. Is it one of these?`;
  return (
    <div>
      <p className="text-sm font-semibold text-navy">{title}</p>
      <p className="mt-0.5 text-xs text-muted">Only people and companies you have paid before are shown.</p>
      <ul className="mt-3 space-y-2">
        {match.options.map((o) => (
          <li key={o.name}>
            <button onClick={() => onPick(o)} className="flex w-full items-center justify-between rounded-2xl bg-page px-4 py-3 text-left">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-ink">{o.name}</span>
                <span className="text-[11px] text-muted">{sub(o)}</span>
              </span>
              <Icon name="chevron" className="h-4 w-4 shrink-0 text-muted" />
            </button>
          </li>
        ))}
      </ul>
      {match.options.length === 0 && <p className="text-sm text-muted">Nobody found.</p>}
      {extra}
    </div>
  );
}
const contactSub = (c: Contact) => `${c.vpa ?? "UPI"} · paid ${c.times} time${c.times === 1 ? "" : "s"}`;

/** Any contact at all, when none of the suggestions is right. */
function useContactPick(view: SimView, query: string | undefined) {
  const [picked, setPicked] = useState<Contact | null>(null);
  const [all, setAll] = useState(false);
  const match = matchContact(view, query);
  if (picked) return { contact: picked, ui: null };
  if (match.status === "one") return { contact: match.item, ui: null };
  const everyone = contactsOf(view);
  const shown = all ? { ...match, options: everyone } : match;
  const more = !all && match.options.length < everyone.length && (
    <button onClick={() => setAll(true)} className="mt-3 w-full text-center text-sm font-bold text-sky">
      Show everyone I have paid
    </button>
  );
  return { contact: null, ui: <Choose match={shown} query={query} sub={contactSub} onPick={setPicked} extra={more} /> };
}

function PinPad({ label, onOk, busy }: { label: string; onOk: () => void; busy: boolean }) {
  const [pin, setPin] = useState("");
  const [wrong, setWrong] = useState(false);
  const press = (k: string) => {
    if (busy) return;
    setWrong(false);
    if (k === "⌫") return setPin((p) => p.slice(0, -1));
    const next = pin + k;
    if (next.length < 4) return setPin(next);
    setPin("");
    if (next === DEMO_PIN) onOk();
    else setWrong(true);
  };
  return (
    <div className="text-center">
      <p className="text-sm font-semibold text-navy">{label}</p>
      <p className="mt-2 rounded-xl bg-warn/20 px-3 py-2 text-sm font-bold text-[#8a6100]">Demo PIN, not your real UPI PIN. Use {DEMO_PIN}.</p>
      <div className="my-4 flex justify-center gap-4" aria-label={`${pin.length} of 4 digits entered`}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`h-4 w-4 rounded-full border-2 border-navy ${i < pin.length ? "bg-navy" : ""}`} />
        ))}
      </div>
      {wrong && <p className="mb-2 text-sm text-bad">That isn&apos;t the demo PIN. Use {DEMO_PIN}.</p>}
      {busy ? (
        <p className="py-10 text-sm text-muted">Paying…</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((k, i) =>
            k ? (
              <button key={k} onClick={() => press(k)} aria-label={k === "⌫" ? "Delete" : k} className="h-14 rounded-2xl bg-page text-xl font-bold text-navy active:bg-mist">
                {k}
              </button>
            ) : (
              <span key={i} />
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** Save an action once, then report what the simulator really did with it. */
function useAct({ view, act, onDone }: Common) {
  const [key] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (a: Pick<UserAction, "kind" | "payload">, done?: string) => {
    if (busy) return false;
    setBusy(true);
    setErr(null);
    try {
      const r = await act({ ...a, key, date: view.simDate } as UserAction);
      onDone(done ?? actionText(r, view.safedebit?.goals ?? [], "en", false)?.text ?? "Saved.");
      return true;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, err };
}

// ---------------------------------------------------------------------------
// Confirm a payment: details -> (second confirmation) -> demo PIN
// ---------------------------------------------------------------------------
function ConfirmPayment({ to, vpa, amount, note, bill, rows, onAmount, ...c }: Common & { to: string; vpa?: string; amount: number; note?: string; bill?: { mandateId: string; dueDate: string }; rows?: [string, ReactNode][]; onAmount?: (n: number) => void }) {
  const [stage, setStage] = useState<"details" | "second" | "pin">("details");
  /** kept-aside rupees the user has agreed to use; a payment can never use more than this */
  const [agreed, setAgreed] = useState(0);
  const { save, busy, err } = useAct(c);
  const check = checkPayment(c.view, amount);
  const said = checkText(check, "en", false).text;

  // read the safety check aloud once, in the user's language
  const spoken = useRef("");
  const aloud = c.voiceOn ? checkText(check, c.lang, true).text : "";
  const english = checkText(check, "en", true).text;
  useEffect(() => {
    if (!aloud || spoken.current === aloud) return;
    spoken.current = aloud;
    speak(aloud, c.lang, english);
  }, [aloud, english, c.lang]);

  const pay = async () => {
    if (check.kept > agreed || check.verdict === "impossible") {
      // something changed since the user agreed: show the details again
      setAgreed(0);
      return setStage("details");
    }
    const ok = await save({ kind: "payment", payload: { to, vpa, amount, note, bill, allowKept: agreed } });
    if (!ok) setStage("details");
  };

  if (stage === "pin") return <PinPad label={`Pay ${inr(amount)} to ${to}`} onOk={pay} busy={busy} />;

  if (stage === "second")
    return (
      <div>
        <div className="rounded-2xl border border-bad/40 bg-bad/10 p-4 text-sm text-bad">
          <p className="font-bold">Use money you kept aside?</p>
          <p className="mt-1">{said}</p>
          <p className="mt-1">That payment may then fall short.</p>
        </div>
        <button onClick={() => setStage("details")} className={`mt-4 ${primary}`}>
          Go back
        </button>
        <button
          onClick={() => {
            setAgreed(check.kept);
            setStage("pin");
          }}
          className="mt-2 w-full rounded-2xl border border-bad/50 py-3.5 font-bold text-bad"
        >
          Yes, use {inr(check.kept)} kept aside
        </button>
      </div>
    );

  const from = [check.fromBank > 0 && `Bank ${inr(check.fromBank)}`, check.fromReserve > 0 && `SafeDebit reserve ${inr(check.fromReserve)}`].filter(Boolean).join(" + ");
  return (
    <div>
      <p className="mb-3 text-center text-3xl font-extrabold text-navy">{inr(amount)}</p>
      <Rows rows={[["To", to], ...(vpa ? ([["UPI ID", vpa]] as [string, ReactNode][]) : []), ...(rows ?? []), ["Note", note || "None"], ["Paid from", check.verdict === "impossible" ? "Not enough money" : from]]} />
      <p
        role="status"
        className={`mt-3 rounded-2xl px-4 py-3 text-sm font-semibold ${check.verdict === "safe" ? "bg-ok/10 text-[#128a55]" : check.verdict === "uses_kept" ? "bg-warn/20 text-[#8a6100]" : "bg-bad/10 text-bad"}`}
      >
        {said}
      </p>
      {err && <p className="mt-2 text-sm text-bad">{err}</p>}
      <div className="mt-4 space-y-2">
        {check.verdict === "safe" && (
          <button onClick={() => setStage("pin")} className={primary}>
            Pay {inr(amount)}
          </button>
        )}
        {check.verdict !== "safe" && onAmount && check.safe > 0 && (
          <button onClick={() => onAmount(check.safe)} className={primary}>
            Pay only {inr(check.safe)} (safe)
          </button>
        )}
        {check.verdict === "uses_kept" && (
          <button onClick={() => setStage("second")} className={secondary}>
            Pay {inr(amount)} anyway
          </button>
        )}
      </div>
    </div>
  );
}

function Send({ intent, ...c }: Common & { intent: Extract<Intent, { kind: "send" }> }) {
  const [amount, setAmount] = useState(intent.amount);
  const { contact, ui } = useContactPick(c.view, intent.recipient);
  if (!contact) return ui;
  if (!amount) return <AskAmount label={`How much to send to ${contact.name}?`} onSet={setAmount} />;
  return <ConfirmPayment key={amount} {...c} to={contact.name} vpa={contact.vpa} amount={amount} note={intent.note} onAmount={setAmount} />;
}

function Bill({ intent, ...c }: Common & { intent: Extract<Intent, { kind: "bill" }> }) {
  const [picked, setPicked] = useState<Biller | null>(null);
  const match = matchBiller(c.view, intent.biller);
  const biller = picked ?? (match.status === "one" ? match.item : null);
  if (!biller) return match.status === "ask" ? <Choose match={match} query={intent.biller} sub={(b) => (b.due ? `${inr(b.due.amount)} due ${shortDate(b.due.date)}` : "Nothing due in 30 days")} onPick={setPicked} /> : null;
  if (!biller.due) return <p className="rounded-2xl bg-page p-4 text-sm text-ink">Nothing is due to {biller.name} in the next 30 days, so there is nothing to pay now.</p>;
  return (
    <ConfirmPayment
      {...c}
      to={biller.name}
      amount={biller.due.amount}
      note="Paid before the due date"
      bill={{ mandateId: biller.mandateId, dueDate: biller.due.date }}
      rows={[["Due date", shortDate(biller.due.date)], ["AutoPay", "Won't take it again"]]}
    />
  );
}

// ---------------------------------------------------------------------------
// Split a bill
// ---------------------------------------------------------------------------
type Person = { name: string; vpa?: string };

function Split({ intent, ...c }: Common & { intent: Extract<Intent, { kind: "split" }> }) {
  const { view } = c;
  const [total, setTotal] = useState(intent.total);
  const [picked, setPicked] = useState<Record<string, Person>>({});
  const [names, setNames] = useState<string[]>(intent.people ?? []);
  const [chosen, setChosen] = useState<string[]>([]);
  const { save, busy, err } = useAct(c);

  if (!total) return <AskAmount label="What is the total bill?" onSet={setTotal} />;
  if (!names.length) {
    const contacts = contactsOf(view);
    return (
      <div>
        <p className="text-sm font-semibold text-navy">Who is sharing {inr(total)} with you?</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {contacts.map((p) => {
            const on = chosen.includes(p.name);
            return (
              <button key={p.name} aria-pressed={on} onClick={() => setChosen((x) => (on ? x.filter((n) => n !== p.name) : [...x, p.name]))} className={`rounded-full px-3 py-2 text-sm font-semibold ${on ? "bg-navy text-white" : "bg-mist text-navy"}`}>
                {p.name}
              </button>
            );
          })}
        </div>
        <button disabled={!chosen.length} onClick={() => setNames(chosen)} className={`mt-4 ${primary}`}>
          Continue
        </button>
      </div>
    );
  }

  const people: Person[] = [];
  for (const q of names) {
    const m = matchContact(view, q);
    const p = picked[q] ?? (m.status === "one" ? m.item : null);
    if (!p && m.status === "ask")
      return (
        <Choose
          match={m}
          query={q}
          sub={contactSub}
          onPick={(x) => setPicked((all) => ({ ...all, [q]: x }))}
          extra={
            <button onClick={() => setPicked((all) => ({ ...all, [q]: { name: q } }))} className={`mt-3 ${secondary}`}>
              Someone new: keep “{q}”
            </button>
          }
        />
      );
    if (p && !people.some((x) => x.name === p.name)) people.push({ name: p.name, vpa: p.vpa });
  }
  const { each, mine } = splitShares(total, people.length);
  const title = intent.note || "Shared bill";
  if (each < 1) return <p className="text-sm text-bad">{inr(total)} is too small to split between {people.length + 1} people.</p>;
  return (
    <div>
      <p className="mb-3 text-center text-3xl font-extrabold text-navy">{inr(total)}</p>
      <Rows rows={[["For", title], ["Your share", inr(mine)], ...people.map((p): [string, ReactNode] => [`Ask ${p.name}`, inr(each)])]} />
      <p className="mt-3 text-xs text-muted">This asks for money. Nothing leaves your account. Requests are simulated and stay pending in History.</p>
      {err && <p className="mt-2 text-sm text-bad">{err}</p>}
      <button disabled={busy} onClick={() => save({ kind: "split", payload: { title, total, mine, requests: people.map((p) => ({ ...p, amount: each })) } })} className={`mt-4 ${primary}`}>
        Ask {people.length === 1 ? people[0].name : `${people.length} people`} for {inr(each)}{people.length > 1 ? " each" : ""}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Savings goal
// ---------------------------------------------------------------------------
function NewGoal({ intent, ...c }: Common & { intent: Extract<Intent, { kind: "goal" }> }) {
  const [target, setTarget] = useState(intent.target);
  const [deadline, setDeadline] = useState<{ months?: number; month?: number; year?: number }>({ months: intent.months, month: intent.month, year: intent.year });
  const { save, busy, err } = useAct(c);
  const today = c.view.simDate;
  if (!c.view.safedebit?.active) return <p className="rounded-2xl bg-page p-4 text-sm text-ink">Savings goals live in your SafeDebit wallet. Turn SafeDebit on to use them.</p>;
  if (!target) return <AskAmount label={`How much do you want to save${intent.name ? ` for ${intent.name}` : ""}?`} onSet={setTarget} max={10_000_000} />;
  const draft = goalDraft(today, { ...intent, target, months: undefined, month: undefined, year: undefined, ...deadline });
  if (!draft.ok)
    return (
      <div>
        <p className="text-sm font-semibold text-navy">{draft.missing === "target" ? "The smallest goal is ₹100." : "By when?"}</p>
        {draft.missing === "target" ? (
          <button onClick={() => setTarget(undefined)} className={`mt-4 ${primary}`}>
            Change amount
          </button>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[3, 6, 9, 12].map((m) => (
              <button key={m} onClick={() => setDeadline({ months: m })} className={secondary}>
                {m} months
              </button>
            ))}
          </div>
        )}
      </div>
    );
  const g = draft.goal;
  return (
    <div>
      <p className="text-center text-sm text-muted">{g.name}</p>
      <p className="mb-3 text-center text-3xl font-extrabold text-navy">{inr(g.target)}</p>
      <Rows rows={[["By", `${shortDate(g.deadline)} ${g.deadline.slice(0, 4)}`], ["About", `${inr(g.monthly)} a month`]]} />
      <p className="mt-3 rounded-2xl bg-ok/10 px-4 py-3 text-sm text-[#128a55]">Your dues always come first. After each income SafeDebit suggests what is safe to save, and you approve it.</p>
      {err && <p className="mt-2 text-sm text-bad">{err}</p>}
      <button
        disabled={busy}
        onClick={() => save({ kind: "goal_create", payload: { goalId: `goal-${newKey()}`, name: g.name, target: g.target, deadline: g.deadline } }, `Goal set: ${g.name}, ${inr(g.target)}. About ${inr(g.monthly)} a month.`)}
        className={`mt-4 ${primary}`}
      >
        Set this goal
      </button>
      <button onClick={() => setDeadline({})} className={`mt-2 ${secondary}`}>
        Change the date
      </button>
    </div>
  );
}
