import type { Metadata } from "next";
import results from "../../data/results/phase4_ai.json";
import pace from "../../data/results/phase6_pace.json";

export const metadata: Metadata = { title: "SafeDebit · Results" };

type World = {
  firstAttemptFailureRate: string;
  bounceChargesPaid: number;
  handPaidTransfersFailed: number;
  newFailuresOnlyInOn: number | null;
  avgReserveHeld: number | null;
  avgActuallyNeeded: number | null;
  emiOrInsuranceFailures: number;
};
type RiskRow = { daysBefore: number; model: { precision: number; recall: number; falseAlarmRate: number }; baseline: { precision: number; recall: number; falseAlarmRate: number } };
type Score = { precision: number; recall: number };

const R = results as unknown as {
  threeWorlds: { allUsers: { users: number; worlds: Record<"OFF" | "ON (rules)" | "ON (AI)", World> } };
  risk: { table: RiskRow[]; threshold: number };
  detector: { askThreshold: Score };
  detectorNoisy: { askThreshold: Score };
  detectorBeforePhase5?: { clean: Score; messy: Score };
};

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

export default function JudgePage() {
  const { users, worlds } = R.threeWorlds.allUsers;
  const off = worlds.OFF;
  const rules = worlds["ON (rules)"];
  const ai = worlds["ON (AI)"];
  const before = R.detectorBeforePhase5;

  return (
    <div className="min-h-dvh bg-[#F5F7FA] px-10 py-8 text-[#1A1A1A]">
      <header className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#00BAF2] text-2xl font-extrabold text-white">SD</div>
          <div>
            <h1 className="text-4xl font-extrabold text-[#002E6E]">SafeDebit: never let an AutoPay bounce</h1>
            <p className="text-lg text-[#6B7280]">Prototype for Paytm Build for India</p>
          </div>
        </div>
        <a href="/panel" className="rounded-full bg-[#002E6E] px-5 py-2 text-base font-semibold text-white">
          ← Control panel
        </a>
      </header>

      {/* 1. Headline */}
      <section className="mb-8 grid grid-cols-2 gap-6">
        <div className="rounded-3xl bg-white p-8 shadow-sm">
          <p className="text-xl font-semibold uppercase tracking-wide text-[#6B7280]">AutoPays that fail on the first attempt</p>
          <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-1">
            <span className="text-6xl font-extrabold text-[#EB5757]">{off.firstAttemptFailureRate}</span>
            <span className="pb-3 text-4xl text-[#6B7280]">→</span>
            <span className="text-6xl font-extrabold text-[#21C17A]">{ai.firstAttemptFailureRate}</span>
          </div>
          <p className="mt-2 text-xl text-[#6B7280]">without SafeDebit → with SafeDebit (AI)</p>
        </div>
        <div className="rounded-3xl bg-white p-8 shadow-sm">
          <p className="text-xl font-semibold uppercase tracking-wide text-[#6B7280]">Bounce charges paid</p>
          <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-1">
            <span className="text-6xl font-extrabold text-[#EB5757]">{inr(off.bounceChargesPaid)}</span>
            <span className="pb-3 text-4xl text-[#6B7280]">→</span>
            <span className="text-6xl font-extrabold text-[#21C17A]">{inr(ai.bounceChargesPaid)}</span>
          </div>
          <p className="mt-2 text-xl text-[#6B7280]">across {users} simulated users, 8 months each</p>
        </div>
      </section>

      <div className="grid grid-cols-5 gap-6">
        {/* 2. Why AI */}
        <section className="col-span-3 rounded-3xl bg-white p-8 shadow-sm">
          <h2 className="mb-5 text-3xl font-bold text-[#002E6E]">Why AI, not just rules</h2>
          <table className="w-full text-2xl">
            <thead>
              <tr className="text-left text-lg uppercase tracking-wide text-[#6B7280]">
                <th className="pb-3 font-semibold" />
                <th className="pb-3 font-semibold">Without</th>
                <th className="pb-3 font-semibold">Rules</th>
                <th className="pb-3 font-semibold text-[#00BAF2]">AI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-4">Failed rent &amp; hand-paid transfers</td>
                <td className="py-4">{off.handPaidTransfersFailed}</td>
                <td className="py-4">{rules.handPaidTransfersFailed}</td>
                <td className="py-4 font-extrabold text-[#21C17A]">{ai.handPaidTransfersFailed}</td>
              </tr>
              <tr>
                <td className="py-4">New failures caused by SafeDebit</td>
                <td className="py-4 text-[#6B7280]">–</td>
                <td className="py-4">{rules.newFailuresOnlyInOn}</td>
                <td className="py-4 font-extrabold text-[#21C17A]">{ai.newFailuresOnlyInOn}</td>
              </tr>
              <tr>
                <td className="py-4">
                  Average reserve held
                  <span className="block text-lg text-[#6B7280]">actually needed: {inr(ai.avgActuallyNeeded ?? 0)}</span>
                </td>
                <td className="py-4 text-[#6B7280]">–</td>
                <td className="py-4">{inr(rules.avgReserveHeld ?? 0)}</td>
                <td className="py-4 font-extrabold text-[#21C17A]">{inr(ai.avgReserveHeld ?? 0)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-4 text-lg text-[#6B7280]">The AI finds rent paid by hand from the payment pattern, so it keeps that money safe too. Rules can&apos;t see it.</p>
        </section>

        {/* 4. Detector */}
        <section className="col-span-2 rounded-3xl bg-white p-8 shadow-sm">
          <h2 className="mb-5 text-3xl font-bold text-[#002E6E]">Rent detector</h2>
          <p className="mb-4 text-lg text-[#6B7280]">60 test users never used in training. Messy: amounts drift, UPI ID changes, split, skipped and late months.</p>
          <table className="w-full text-2xl">
            <thead>
              <tr className="text-left text-lg uppercase tracking-wide text-[#6B7280]">
                <th className="pb-3 font-semibold" />
                <th className="pb-3 font-semibold">Precision</th>
                <th className="pb-3 font-semibold">Recall</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-4">Clean data</td>
                <td className="py-4 font-bold">{pct(R.detector.askThreshold.precision)}</td>
                <td className="py-4 font-bold">{pct(R.detector.askThreshold.recall)}</td>
              </tr>
              <tr>
                <td className="py-4">Messy data</td>
                <td className="py-4 font-bold">{pct(R.detectorNoisy.askThreshold.precision)}</td>
                <td className="py-4 font-bold text-[#00BAF2]">{pct(R.detectorNoisy.askThreshold.recall)}</td>
              </tr>
            </tbody>
          </table>
          {before && <p className="mt-4 text-lg text-[#6B7280]">Messy-data recall was {pct(before.messy.recall)} before grouping by payee name and tolerating one missing or late month.</p>}
        </section>

        {/* 3. Risk model */}
        <section className="col-span-5 rounded-3xl bg-white p-8 shadow-sm">
          <h2 className="mb-5 text-3xl font-bold text-[#002E6E]">Spotting a failure before it happens</h2>
          <div className="grid grid-cols-3 gap-6">
            {R.risk.table.map((r) => {
              const hi = r.daysBefore === 3;
              return (
                <div key={r.daysBefore} className={`rounded-2xl p-6 ${hi ? "bg-[#00BAF2] text-white ring-4 ring-[#00BAF2]/30" : "bg-[#F5F7FA]"}`}>
                  <p className={`text-2xl font-bold ${hi ? "" : "text-[#002E6E]"}`}>
                    {r.daysBefore} day{r.daysBefore > 1 ? "s" : ""} before {hi && <span className="ml-2 rounded-full bg-white/25 px-3 py-0.5 text-base">enough time to act</span>}
                  </p>
                  <table className="mt-4 w-full text-xl">
                    <thead>
                      <tr className={`text-left text-base ${hi ? "text-white/80" : "text-[#6B7280]"}`}>
                        <th className="pb-2 font-semibold" />
                        <th className="pb-2 font-semibold">AI model</th>
                        <th className="pb-2 font-semibold">Balance check</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(
                        [
                          ["Catches (recall)", "recall"],
                          ["Right when it flags", "precision"],
                          ["False alarms", "falseAlarmRate"],
                        ] as const
                      ).map(([label, k]) => (
                        <tr key={k}>
                          <td className="py-1.5">{label}</td>
                          <td className="py-1.5 font-extrabold">{pct(r.model[k])}</td>
                          <td className="py-1.5">{pct(r.baseline[k])}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-lg text-[#6B7280]">
            Balance check = &quot;flag it if today&apos;s balance is below the due&quot;. The model is tuned to catch more failures early, at the cost of more false alarms; an alert costs a notification, a missed failure costs a bounce charge.
          </p>
        </section>
      </div>

      {/* 5. Spending heads-up */}
      <section className="mt-6 rounded-3xl bg-white p-8 shadow-sm">
        <h2 className="mb-2 text-3xl font-bold text-[#002E6E]">Spending heads-up: personal pattern vs fixed rule</h2>
        <p className="mb-4 text-lg text-[#6B7280]">
          Test users, {pace.personal.troubledMonths + pace.personal.fineMonths} user-months. Fixed rule = &quot;alert when shopping, food and travel pass {pace.fixedRule.incomeShare * 100}% of income before day {pace.fixedRule.beforeDay}&quot;.
        </p>
        <table className="w-full text-2xl">
          <thead>
            <tr className="text-left text-lg uppercase tracking-wide text-[#6B7280]">
              <th className="pb-3 font-semibold" />
              <th className="pb-3 font-semibold text-[#00BAF2]">Personal pattern (AI)</th>
              <th className="pb-3 font-semibold">Fixed rule</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="py-3">Warned before a shortfall or very low balance</td>
              <td className="py-3 font-extrabold">
                {pace.personal.warnedInTime} of {pace.personal.troubledMonths} ({pct(pace.personal.recall)})
              </td>
              <td className="py-3">
                {pace.fixed.warnedInTime} of {pace.fixed.troubledMonths} ({pct(pace.fixed.recall)})
              </td>
            </tr>
            <tr>
              <td className="py-3">Warned in a month that was fine</td>
              <td className="py-3 font-extrabold">
                {pace.personal.warnedButFine} of {pace.personal.fineMonths} ({pct(pace.personal.falseAlarmRate)})
              </td>
              <td className="py-3">
                {pace.fixed.warnedButFine} of {pace.fixed.fineMonths} ({pct(pace.fixed.falseAlarmRate)})
              </td>
            </tr>
          </tbody>
        </table>
        <p className="mt-4 text-lg text-[#6B7280]">It warns in time more often, at the cost of a few extra messages. It still misses most troubled months, so it is a friendly extra; the reserve is the safety net. It never blocks a spend.</p>
      </section>

      <p className="mt-8 rounded-2xl bg-[#FFB400]/15 px-6 py-4 text-center text-2xl font-semibold text-[#002E6E]">
        All results on simulated users. Real-world performance to be proven in the 45-day pilot.
      </p>
    </div>
  );
}
