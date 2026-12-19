// Small numeric helpers shared by training (ml/) and inference (lib/ai).

export const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
export const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);

export function quantile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const idx = (s.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

export const median = (xs: number[]) => quantile(xs, 0.5);

export function std(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1));
}

/** coefficient of variation (0 when the mean is 0) */
export const cv = (xs: number[]) => {
  const m = mean(xs);
  return m ? std(xs) / m : 0;
};

export function mode(xs: number[]): number {
  const c = new Map<number, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  let best = xs[xs.length - 1];
  let n = 0;
  for (const [k, v] of c) if (v > n || (v === n && k === xs[xs.length - 1])) [best, n] = [k, v];
  return best;
}

export const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
export const clip = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Logistic regression with standardised inputs, as exported to model.json */
export type LogReg = { features: string[]; mean: number[]; std: number[]; w: number[]; b: number };

export function predictLogReg(m: LogReg, x: number[]): number {
  let z = m.b;
  for (let i = 0; i < x.length; i++) z += m.w[i] * ((x[i] - m.mean[i]) / (m.std[i] || 1));
  return sigmoid(z);
}

/** Deterministic [0,1) hash of a string, used for the train/test split */
export function hashUnit(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 4294967296;
}
