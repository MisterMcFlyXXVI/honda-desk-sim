/** Seeded, deterministic randomness so a shift can be replayed from its seed (and tested). */
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(r: Rng, a: readonly T[]): T {
  return a[Math.floor(r() * a.length)] as T;
}

/** Inclusive integer in [lo, hi]. */
export function int(r: Rng, lo: number, hi: number): number {
  return lo + Math.floor(r() * (hi - lo + 1));
}

export function shuffle<T>(r: Rng, a: readonly T[]): T[] {
  const out = a.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const t = out[i] as T;
    out[i] = out[j] as T;
    out[j] = t;
  }
  return out;
}

export function sample<T>(r: Rng, a: readonly T[], n: number): T[] {
  return shuffle(r, a).slice(0, n);
}

const VIN_CHARS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';
/** 17-character training VIN (no I/O/Q). Not a real Honda VIN. */
export function fakeVin(r: Rng, prefix = '5FN'): string {
  let s = prefix;
  while (s.length < 17) s += VIN_CHARS[Math.floor(r() * VIN_CHARS.length)];
  return s;
}
