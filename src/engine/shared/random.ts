export type RandomSource = () => number;

export const systemRandom: RandomSource = () => Math.random();
let activeRandom = systemRandom;

export function random(): number {
  return activeRandom();
}

/** Selects the source for a synchronous operation. Nested operations restore their caller's source. */
export function withRandomSource<T>(source: RandomSource, run: () => T): T {
  const previous = activeRandom;
  activeRandom = source;
  try {
    return run();
  } finally {
    activeRandom = previous;
  }
}

/** Stable seed for reconstructing an event independently of the simulation stream. */
export function seedFromString(identity: string): number {
  let seed = 2166136261;
  for (let i = 0; i < identity.length; i++) seed = Math.imul(seed ^ identity.charCodeAt(i), 16777619);
  return seed;
}

/** The seeded stream used by the CLI. */
export function seededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleInPlace<T>(values: T[]): T[] {
  for (let index = values.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [values[index], values[other]] = [values[other], values[index]];
  }
  return values;
}

export function shuffledCopy<T>(values: readonly T[]): T[] {
  return shuffleInPlace([...values]);
}

export function randomSortCopy<T>(values: readonly T[]): T[] {
  return [...values].sort(() => random() - 0.5);
}

/** Uniform integer in [min, max] (inclusive). */
export function randInt(min: number, max: number): number {
  return Math.floor(random() * (max - min + 1)) + min;
}

/** Standard normal sample (Box-Muller). */
export function gaussian(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = random();
  while (v === 0) v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Picks a value with probability proportional to its weight; null when all weights are zero. */
export function weightedPick<T>(entries: [T, number][]): T | null {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  if (total <= 0) return null;

  let draw = random() * total;
  for (const [value, weight] of entries) {
    if (draw < weight) return value;
    draw -= weight;
  }
  return entries.at(-1)?.[0] ?? null;
}

/** Weighted selection from an existing array without building a parallel list of entries. */
export function weightedPickBy<T>(values: readonly T[], weightOf: (value: T) => number): T | null {
  let total = 0;
  for (const value of values) total += weightOf(value);
  if (total <= 0) return null;

  let draw = random() * total;
  for (const value of values) {
    const weight = weightOf(value);
    if (draw < weight) return value;
    draw -= weight;
  }
  return values.at(-1) ?? null;
}

export function pickRandom<T>(values: readonly T[]): T {
  return values[Math.floor(random() * values.length)];
}

/** Normal sample with the given mean and standard deviation. */
export function gauss(mean = 0, std = 1): number {
  return gaussian() * std + mean;
}

export function uniform(min: number, max: number): number {
  return random() * (max - min) + min;
}

/** Normal sample redrawn until it falls in [low, high]; clamps the mean if no draw fits. */
export function truncatedNormal(mean: number, sd: number, low: number, high: number): number {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const value = gauss(mean, sd);
    if (value >= low && value <= high) return value;
  }
  return Math.max(low, Math.min(mean, high));
}
