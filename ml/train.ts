// npm run train -> fits the AI parts on TRAIN users, MONTHS 1-6, writes lib/ai/model.json
import { writeFileSync } from "node:fs";
import path from "node:path";
import { addDays, dateIn, diffDays, monthOf } from "../lib/sim/dates";
import { DETECTOR_FEATURES } from "../lib/ai/detectCommitments";
import { forecastDueAmount } from "../lib/ai/forecastDues";
import { MODEL, type AIModel } from "../lib/ai/model";
import { RISK_FEATURES } from "../lib/ai/riskModel";
import { mean, median, mode, predictLogReg, quantile } from "../lib/ai/stats";
import { confusion, detectorSamples, fitLogReg, loadCohort, monthIdx, riskSamples, scores, startOfMonth, TRAIN_MONTHS } from "./lib";
import { noisyTransactions } from "./noisy";

// --only=detector refits just the commitment detector and keeps every other part of model.json
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.slice(7);

const t0 = Date.now();
const users = loadCohort();
const train = users.filter((u) => u.split === "train");
console.log(`Cohort: ${users.length} users -> ${train.length} train / ${users.length - train.length} test (test users never used here)`);
console.log(`Training window: months 1-${TRAIN_MONTHS} only\n`);

const model: AIModel = structuredClone(MODEL);
model.version = ONLY ? MODEL.version + 1 : 1;
model.trainedAt = new Date().toISOString();
model.trainedOn = `${train.length} train users, months 1-${TRAIN_MONTHS} (${train[0].months[0]} to ${train[0].months[TRAIN_MONTHS - 1]})`;
if (ONLY) model.trainedOn += `; detector refit ${model.trainedAt.slice(0, 10)} with messy copies of TRAIN users`;

// ---- 1. hand-paid commitment detector -------------------------------------
{
  // clean history plus a messy copy of each TRAIN user (different seed from the test-set check;
  // test users are never touched), so the detector learns to tolerate real-world mess
  const samples = train.flatMap((u) => {
    const messy = { ...u, txs: noisyTransactions(u, "train-augment-v1").filter((t) => t.date < startOfMonth(u, TRAIN_MONTHS + 1)) };
    return [
      ...detectorSamples(u, startOfMonth(u, 5)),
      ...detectorSamples(u, startOfMonth(u, TRAIN_MONTHS + 1)),
      ...detectorSamples(messy, startOfMonth(u, TRAIN_MONTHS + 1)),
    ];
  });
  const lr = fitLogReg(DETECTOR_FEATURES, samples.map((s) => s.x), samples.map((s) => s.y), { iters: 4000, lr: 0.3 });
  model.detector = { ...lr, askThreshold: 0.5, autoInclude: 0.85 };
  const p = samples.map((s) => predictLogReg(lr, s.x) >= 0.5);
  console.log(`Detector: ${samples.length} candidate groups (${samples.filter((s) => s.y).length} real)  train`, scores(confusion(p, samples.map((s) => s.y))));
  console.log("  weights", Object.fromEntries(DETECTOR_FEATURES.map((f, i) => [f, lr.w[i]])));
}

// ---- 2. due amounts: electricity season + P90 multiplier ---------------------
if (!ONLY) {
  const ratios: number[][] = Array.from({ length: 12 }, () => []);
  for (const u of train) {
    for (const m of u.mandates.filter((x) => x.amount.kind === "variable" && /electric|power/i.test(x.payee))) {
      const ex = u.execs.filter((e) => e.mandateId === m.id && e.attempt === 1 && monthIdx(u, e.dueDate) <= TRAIN_MONTHS);
      const avg = mean(ex.map((e) => e.amount));
      for (const e of ex) ratios[Number(e.dueDate.slice(5, 7)) - 1].push(e.amount / avg);
    }
  }
  const learned = ratios.map((r) => (r.length >= 5 ? Math.round(mean(r) * 1000) / 1000 : NaN));
  // months never seen in training take the nearest learned month (circular)
  const season = learned.map((v, i) => {
    if (!Number.isNaN(v)) return v;
    for (let k = 1; k < 12; k++) for (const j of [(i - k + 12) % 12, (i + k) % 12]) if (!Number.isNaN(learned[j])) return learned[j];
    return 1;
  });
  model.dues.electricitySeason = season;

  const tmp: AIModel = { ...model, dues: { electricitySeason: season, p90Multiplier: 1 } };
  const resid: number[] = [];
  for (const u of train) {
    for (const m of u.mandates.filter((x) => x.amount.kind === "variable")) {
      for (const e of u.execs.filter((x) => x.mandateId === m.id && x.attempt === 1 && monthIdx(u, x.dueDate) >= 2 && monthIdx(u, x.dueDate) <= TRAIN_MONTHS)) {
        const f = forecastDueAmount(m, u.txs.filter((t) => t.date < e.dueDate), monthOf(e.dueDate), tmp);
        if (f.p50 > 0) resid.push(e.amount / f.p50);
      }
    }
  }
  model.dues.p90Multiplier = Math.max(1.05, Math.round(quantile(resid, 0.9) * 1000) / 1000);
  console.log(`\nDues: electricity season (Jan..Dec, learned months marked *):`, season.map((v, i) => `${v.toFixed(2)}${Number.isNaN(learned[i]) ? "" : "*"}`).join(" "));
  console.log(`  P90 multiplier ${model.dues.p90Multiplier} from ${resid.length} training bills`);
}

// ---- 3. income: how often and how late salaries are --------------------------
if (!ONLY) {
  let late = 0;
  let n = 0;
  const lags: number[] = [];
  for (const u of train) {
    const sal = u.txs.filter((t) => t.category === "salary" && monthIdx(u, t.date) <= TRAIN_MONTHS);
    if (sal.length < 3) continue;
    const day = mode(sal.map((t) => (dateIn(monthOf(t.date), 0) === t.date && Number(t.date.slice(8)) >= 28 ? 0 : Number(t.date.slice(8)))));
    for (const t of sal) {
      const lag = diffDays(t.date, dateIn(monthOf(t.date), day));
      if (lag < 0) continue;
      n++;
      if (lag >= 2) {
        late++;
        lags.push(lag);
      }
    }
  }
  const rate = late / Math.max(1, n);
  model.income = {
    latePrior: { late: Math.round(rate * 20 * 100) / 100, onTime: Math.round((1 - rate) * 20 * 100) / 100 },
    lateLagMedian: lags.length ? median(lags) : 4,
    lateLagP90: lags.length ? quantile(lags, 0.9) : 7,
  };
  console.log(`\nIncome: ${late}/${n} training salaries were late (>=2 days) -> prior ${(rate * 100).toFixed(1)}%, lag median ${model.income.lateLagMedian}d, P90 ${model.income.lateLagP90}d`);
}

// ---- 4. failure risk model -----------------------------------------------------
if (!ONLY) {
  const samples = train.flatMap((u) => riskSamples(u, (mi) => mi >= 2 && mi <= TRAIN_MONTHS, model));
  for (const h of ["7", "3", "1"] as const) {
    const s = samples.filter((x) => String(x.h) === h);
    model.risk.horizons[h] = fitLogReg(RISK_FEATURES, s.map((x) => x.x), s.map((x) => x.y), { iters: 3000, lr: 0.3 });
  }
  // threshold: maximise F2 on TRAINING samples (recall weighted 2x)
  let best = { t: 0.5, f2: -1 };
  for (let t = 0.05; t <= 0.951; t += 0.01) {
    const c = confusion(samples.map((x) => predictLogReg(model.risk.horizons[String(x.h) as "7"], x.x) >= t), samples.map((x) => x.y));
    const p = c.tp / Math.max(1, c.tp + c.fp);
    const r = c.tp / Math.max(1, c.tp + c.fn);
    const f2 = (5 * p * r) / Math.max(1e-9, 4 * p + r);
    if (f2 > best.f2) best = { t: Math.round(t * 100) / 100, f2 };
  }
  model.risk.threshold = best.t;
  model.risk.thresholdReason =
    `Chosen on training users only, to maximise F2 (recall counts twice as much as precision; F2 = ${best.f2.toFixed(3)}). ` +
    "A missed failure costs the user a bounce charge and a credit-score mark; a false alarm costs one notification, and a bridge is only offered if the reserve is also short.";
  console.log(`\nRisk: ${samples.length} training samples (${samples.filter((x) => x.y).length} failures) over 7/3/1-day horizons; threshold ${best.t} (max F2 on train)`);
  for (const h of ["7", "3", "1"] as const) console.log(`  ${h}d weights`, Object.fromEntries(RISK_FEATURES.map((f, i) => [f, model.risk.horizons[h].w[i]])));
}

writeFileSync(path.join(process.cwd(), "lib", "ai", "model.json"), JSON.stringify(model, null, 2) + "\n");
console.log(`\nWrote lib/ai/model.json in ${((Date.now() - t0) / 1000).toFixed(1)}s (now run: npm run eval)`);
void addDays;
