/** Compressed Saturday shift clock: 9:00 AM to 6:00 PM over a 5-minute real-time shift. */
export const SHIFT_START_MIN = 9 * 60;
export const SHIFT_END_MIN = 18 * 60;
export const SHIFT_REAL_SECONDS = 300;
export const MINUTES_PER_SECOND = (SHIFT_END_MIN - SHIFT_START_MIN) / SHIFT_REAL_SECONDS;
/** Patience points lost per real second while a customer waits. */
export const PATIENCE_DRAIN_PER_SECOND = 0.75;
/** Cars that must be delivered to make the daily quota. */
export const DAILY_QUOTA = 3;

export const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** Advance the clock by real seconds, capped at closing time. */
export const advanceClock = (clockMin: number, seconds: number): number => Math.min(SHIFT_END_MIN, clockMin + Math.max(0, seconds) * MINUTES_PER_SECOND);

/** "9:05 AM" / "12:00 PM" / "6:00 PM" from minutes past midnight. */
export function formatClock(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  const h24 = Math.floor(m / 60) % 24;
  const mm = m % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${suffix}`;
}

/** 0 at 9:00 AM, 1 at 6:00 PM. */
export const shiftProgress = (clockMin: number): number => clamp01((clockMin - SHIFT_START_MIN) / (SHIFT_END_MIN - SHIFT_START_MIN));

/** Time left as a short "2h 15m" / "45m" label. */
export function timeLeftLabel(clockMin: number): string {
  const left = Math.max(0, Math.round(SHIFT_END_MIN - clockMin));
  const h = Math.floor(left / 60);
  const m = left % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

export type PatienceBand = 'ok' | 'warn' | 'danger';
/** Green above 55, amber 26-55, red at 25 or below (with shake in the UI). */
export const patienceBand = (patience: number): PatienceBand => (patience <= 25 ? 'danger' : patience <= 55 ? 'warn' : 'ok');

export const quotaMet = (delivered: number, quota = DAILY_QUOTA): boolean => delivered >= quota;
