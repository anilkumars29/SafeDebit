// Seeded randomness. Every random draw is keyed by (seed, label) so changing
// one part of a world never reshuffles the rest: fully deterministic.

function hash(str: string): number {
  // FNV-1a 32-bit
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export type Rng = {
  next: () => number; // [0, 1)
  int: (min: number, max: number) => number; // inclusive
  range: (min: number, max: number) => number;
  pick: <T>(arr: readonly T[]) => T;
  weighted: <T extends string>(weights: Partial<Record<T, number>>) => T;
  chance: (p: number) => boolean;
};

export function rng(seed: string, label = ""): Rng {
  let a = hash(`${seed}|${label}`) || 1;
  const next = () => {
    // mulberry32
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r: Rng = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    range: (min, max) => min + next() * (max - min),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    weighted: (weights) => {
      const entries = Object.entries(weights) as [string, number][];
      const total = entries.reduce((s, [, w]) => s + w, 0);
      let x = next() * total;
      for (const [k, w] of entries) {
        x -= w;
        if (x < 0) return k as never;
      }
      return entries[entries.length - 1][0] as never;
    },
    chance: (p) => next() < p,
  };
  return r;
}

export const roundTo = (n: number, step: number) => Math.round(n / step) * step;
