import { DESK_UPGRADES, GARAGE_LADDER, type UpgradeId } from '../data/upgrades';
import { findVehicle } from '../data/catalog';
import type { Question } from './types';

export interface ReviewItem {
  q: Question;
  /** Becomes due when `profile.seen` reaches this number. */
  due: number;
}

export interface Profile {
  v: 1;
  /** Lifetime commission, spendable in My Desk / My Garage. */
  bank: number;
  owned: UpgradeId[];
  garageIndex: number;
  garagePaint: string;
  /** Customers finished or lost; drives the spaced-repetition clock. */
  seen: number;
  review: ReviewItem[];
  stats: { shifts: number; delivered: number; walked: number; correct: number; wrong: number; best: number };
}

export const REVIEW_GAP = 2;

export const defaultProfile = (): Profile => ({
  v: 1,
  bank: 0,
  owned: [],
  garageIndex: 0,
  garagePaint: '',
  seen: 0,
  review: [],
  stats: { shifts: 0, delivered: 0, walked: 0, correct: 0, wrong: 0, best: 0 },
});

export const has = (p: Profile, id: UpgradeId): boolean => p.owned.includes(id);

/** Patience loss multiplier (Espresso Machine = 0.7). */
export const patienceFactor = (p: Profile): number => (has(p, 'espresso') ? 0.7 : 1);

export const csiMultiplier = (csi: number): number => (csi >= 95 ? 1.5 : csi >= 85 ? 1.25 : csi >= 70 ? 1 : 0.5);
export const csiBand = (csi: number): string => (csi >= 95 ? 'Elite' : csi >= 85 ? 'Great' : csi >= 70 ? 'Solid' : 'At risk');

export const BASE_NEW = 250;
export const BASE_USED = 200;
export const PER_PRODUCT = 75;
export const PLAQUE_BONUS = 1.1;
/** 1x, 2x, 3x, and 4 = FLOOR SHARK. */
export const STREAK_CAP = 4;

/** Display label for the combo multiplier: 1x, 2x, 3x or FLOOR SHARK. */
export const streakLabel = (streak: number): string => {
  const lvl = Math.min(STREAK_CAP, Math.max(1, Math.floor(streak)));
  return lvl >= STREAK_CAP ? 'FLOOR SHARK' : `x${lvl}`;
};
export const streakMultiplier = (streak: number): number => Math.min(STREAK_CAP, Math.max(1, streak));

export interface Payout {
  base: number;
  products: number;
  spiff: number;
  csiMult: number;
  streakMult: number;
  plaque: number;
  total: number;
}

/** Commission on one delivery (training numbers). */
export function payoutFor(i: { used: boolean; products: number; csi: number; streak: number; plaque: boolean; penalty: number; spiff?: number }): Payout {
  const base = i.used ? BASE_USED : BASE_NEW;
  const products = i.products * PER_PRODUCT;
  const spiff = i.spiff ?? 0;
  const csiMult = csiMultiplier(i.csi);
  const streakMult = streakMultiplier(i.streak);
  const plaque = i.plaque ? PLAQUE_BONUS : 1;
  const total = Math.max(0, Math.round((base + products) * csiMult * streakMult * plaque) + spiff - i.penalty);
  return { base, products, spiff, csiMult, streakMult, plaque, total };
}

export const nextGarage = (p: Profile) => GARAGE_LADDER[p.garageIndex + 1];

export function garageVehicleId(p: Profile): string {
  return GARAGE_LADDER[Math.min(p.garageIndex, GARAGE_LADDER.length - 1)]?.vehicleId ?? '';
}
export function garagePaintCode(p: Profile): string {
  const v = findVehicle(garageVehicleId(p));
  return v?.visuals.paint_options.find((o) => o.code === p.garagePaint)?.code ?? v?.visuals.paint_options[0]?.code ?? '';
}

export function buyUpgrade(p: Profile, id: UpgradeId): Profile {
  const u = DESK_UPGRADES.find((d) => d.id === id);
  if (!u || has(p, id) || p.bank < u.cost) return p;
  return { ...p, bank: p.bank - u.cost, owned: [...p.owned, id] };
}

export function tradeUp(p: Profile): Profile {
  const n = nextGarage(p);
  if (!n || p.bank < n.cost) return p;
  return { ...p, bank: p.bank - n.cost, garageIndex: p.garageIndex + 1, garagePaint: '' };
}

/** Questions due now (and removed from the queue). */
export function takeDueReviews(p: Profile): { due: Question[]; profile: Profile } {
  const due = p.review.filter((r) => r.due <= p.seen);
  return { due: due.map((r) => r.q), profile: due.length ? { ...p, review: p.review.filter((r) => r.due > p.seen) } : p };
}

export function queueMiss(p: Profile, q: Question): Profile {
  const clean: Question = { ...q, review: undefined };
  return { ...p, review: [...p.review.filter((r) => r.q.id !== q.id), { q: clean, due: p.seen + REVIEW_GAP }] };
}

const KEY = 'honda-desk-sim.profile.v1';

export function loadProfile(): Profile {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    if (!raw) return defaultProfile();
    const d = JSON.parse(raw) as Partial<Profile>;
    if (d.v !== 1) return defaultProfile();
    const base = defaultProfile();
    return { ...base, ...d, stats: { ...base.stats, ...(d.stats ?? {}) }, owned: Array.isArray(d.owned) ? d.owned : [], review: Array.isArray(d.review) ? d.review : [] };
  } catch {
    return defaultProfile();
  }
}

export function saveProfile(p: Profile): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or blocked: progress just won't persist */
  }
}
