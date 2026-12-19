// AIForecaster: same Forecaster interface as RuleForecaster, built from the four
// AI parts. Every output is a prediction with a confidence; the deterministic
// Phase 3 engine still makes every money move.

import { addDays, addMonths, dateIn, diffDays, monthOf, type ISODate } from "../sim/dates";
import { recentHistory, type Forecast, type ForecastContext, type ForecastDue, type Forecaster, type ForecastPolicy } from "../engine/forecast";
import { detectCommitments, monthlyIncomeOf, type DetectedCommitment } from "./detectCommitments";
import { forecastCommitmentAmount, forecastDueAmount } from "./forecastDues";
import { forecastIncome, incomeProfile, type IncomeProfile } from "./forecastIncome";
import { MODEL, type AIModel } from "./model";
import { riskFeatures, riskScore, type RiskContext } from "./riskModel";

export class AIForecaster implements Forecaster {
  readonly name = "ai";
  readonly riskThreshold: number;

  constructor(
    private readonly model: AIModel = MODEL,
    /** policy overrides, for experiments (e.g. { earmarkHandPaid: false }) */
    private readonly overrides: Partial<ForecastPolicy> & { riskGate?: boolean; lateCoverSalaried?: number } = {},
  ) {
    this.riskThreshold = overrides.riskGate === false ? 0 : model.risk.threshold;
  }

  profile(ctx: ForecastContext, asOf: ISODate): IncomeProfile {
    return incomeProfile(recentHistory(ctx.transactions, asOf, 200), asOf, this.model);
  }

  forecast(ctx: ForecastContext, asOf: ISODate, horizonDays = 45): Forecast {
    const until = addDays(asOf, horizonDays);
    const history = recentHistory(ctx.transactions, asOf, 400);
    const profile = incomeProfile(history, asOf, this.model);
    const income = forecastIncome(profile, history, asOf, until).map((p) => ({ date: p.date, amount: p.amount, confidence: p.confidence, p25: p.p25, p50: p.p50, note: p.note }));

    const dues: ForecastDue[] = [];
    for (const m of ctx.mandates) {
      for (let ym = monthOf(asOf); ym <= monthOf(until); ym = addMonths(ym, 1)) {
        if (m.startMonth && ym < m.startMonth) continue;
        if (m.frequency === "yearly" && Number(ym.slice(5)) !== m.dueMonth) continue;
        const date = dateIn(ym, m.dueDay);
        if (date < asOf || date > until) continue;
        const f = forecastDueAmount(m, history, ym, this.model);
        dues.push({
          date,
          amount: f.p50,
          p90: f.p90,
          payee: m.payee,
          type: m.type,
          priority: m.priority,
          confidence: m.amount.kind === "fixed" ? 0.97 : 0.85,
          recurrence: m.frequency,
          mandateId: m.id,
          source: "declared",
        });
      }
    }
    for (const c of ctx.commitments ?? []) {
      const f = forecastCommitmentAmount(c);
      for (let ym = monthOf(asOf); ym <= monthOf(until); ym = addMonths(ym, 1)) {
        const paidThisMonth = history.some((t) => monthOf(t.date) === ym && t.counterparty === c.counterparty && t.channel === "upi_person" && t.status === "success");
        if (paidThisMonth) continue;
        // conservative: expect it on the earliest usual day (or today if that day has passed)
        let date = dateIn(ym, c.dayFrom);
        if (date < asOf && ym === monthOf(asOf) && dateIn(ym, c.dayTo + 3) >= asOf) date = asOf;
        if (date < asOf || date > until) continue;
        dues.push({ date, amount: f.p50, p90: f.p90, payee: c.counterparty, type: "hand_paid", priority: 0, confidence: c.confidence, recurrence: "monthly", source: "detected" });
      }
    }
    dues.sort((a, b) => a.date.localeCompare(b.date) || a.priority - b.priority);
    return { asOf, dues, income, policy: this.policy(profile) };
  }

  /** Reserve sizing policy, from the income forecast. */
  policy(p: IncomeProfile): ForecastPolicy {
    const thin = p.kind === "daily" || p.kind === "weekly" || p.cv > 0.5;
    const lateCoverDays = p.kind === "salary" ? (p.pLate >= 0.15 ? Math.ceil(p.lateLagP90) : (this.overrides.lateCoverSalaried ?? 2)) : thin ? 3 : 7;
    const { riskGate: _g, lateCoverSalaried: _l, ...over } = this.overrides;
    void _g;
    void _l;
    return {
      lateCoverDays,
      // EMI and insurance keep the full late-income cover: a first-time late salary or a
      // bad week can't be predicted from history, and these are the dues that must not bounce
      lateCoverDaysCritical: Math.max(lateCoverDays, 7),
      bufferPct: 0.02,
      livingFloor: thin ? 3000 : 2000,
      thinIncome: thin,
      topUpShareOfCredit: 1,
      initialHoldShare: thin ? 0.5 : 1,
      handPaidLookaheadDays: 0, // 5-10 days cut rent failures further but put EMIs at risk (see phase4 report)
      earmarkHandPaid: true,
      lastResortSweep: true,
      ...over,
    };
  }

  detectCommitments(ctx: ForecastContext, asOf: ISODate): DetectedCommitment[] {
    return detectCommitments(ctx.transactions.filter((t) => t.date < asOf), ctx.mandates, asOf, { model: this.model });
  }

  scoreRisk(ctx: RiskContext): number {
    return riskScore(riskFeatures(ctx), diffDays(ctx.dueDate, ctx.asOf), this.model);
  }

  monthlyIncome(ctx: ForecastContext, asOf: ISODate) {
    return monthlyIncomeOf(ctx.transactions, asOf);
  }
}
