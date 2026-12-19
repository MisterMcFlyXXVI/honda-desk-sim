import type { CreditTier, Customer } from './types';

/** Everything here is a TRAINING ESTIMATE (not Honda Financial Services rates, not real taxes/fees). */
export const TERMS = [36, 48, 60, 72] as const;
export type Term = (typeof TERMS)[number];

export type TierId = 'T1' | 'T2' | 'T3' | 'T4';
export interface Tier {
  id: TierId;
  label: string;
  credit: CreditTier;
  scoreRange: string;
  min: number;
  /** Illustrative new-vehicle APR %. Used vehicles add USED_APR_ADDER. */
  apr: number;
}
export const TIERS: readonly Tier[] = [
  { id: 'T1', label: 'Tier 1', credit: 'A', scoreRange: '740+', min: 740, apr: 4.9 },
  { id: 'T2', label: 'Tier 2', credit: 'B', scoreRange: '700-739', min: 700, apr: 6.4 },
  { id: 'T3', label: 'Tier 3', credit: 'C', scoreRange: '640-699', min: 640, apr: 8.9 },
  { id: 'T4', label: 'Tier 4', credit: 'D', scoreRange: 'under 640', min: 0, apr: 12.9 },
];
export const USED_APR_ADDER = 1.0;
/** Estimate: 6% MD titling tax + $500 tags/doc fees. */
export const TAX_RATE = 0.06;
export const FEES = 500;

export function tierFor(score: number): Tier {
  return (TIERS.find((t) => score >= t.min) ?? TIERS[TIERS.length - 1]) as Tier;
}
export const tierById = (id: TierId): Tier => TIERS.find((t) => t.id === id) as Tier;
export const creditFromScore = (score: number): CreditTier => tierFor(score).credit;

export function aprFor(tier: Tier, used: boolean): number {
  return Math.round((tier.apr + (used ? USED_APR_ADDER : 0)) * 100) / 100;
}

/** Standard amortized monthly payment, rounded to cents. */
export function payment(principal: number, aprPct: number, months: number): number {
  if (principal <= 0) return 0;
  const r = aprPct / 100 / 12;
  const p = r === 0 ? principal / months : (principal * r) / (1 - Math.pow(1 + r, -months));
  return Math.round(p * 100) / 100;
}

export const outTheDoor = (price: number): number => Math.round(price * (1 + TAX_RATE) + FEES);

export type ProductId = 'VSC' | 'GAP' | 'TW';
export interface Product {
  id: ProductId;
  name: string;
  blurb: string;
  newPrice: number;
  usedPrice: number;
}
export const PRODUCTS: readonly Product[] = [
  { id: 'VSC', name: 'Honda Care VSC', blurb: 'Vehicle service contract. Eligible only under 3 yr / 36,000 mi.', newPrice: 1795, usedPrice: 1395 },
  { id: 'GAP', name: 'GAP', blurb: 'Covers the loan balance above book value after a total loss.', newPrice: 695, usedPrice: 695 },
  { id: 'TW', name: 'Tire & Wheel', blurb: 'Road-hazard tire and wheel repair/replacement.', newPrice: 795, usedPrice: 795 },
];
export const productPrice = (p: Product, used: boolean): number => (used ? p.usedPrice : p.newPrice);

export const VSC_MAX_YEARS = 3;
export const VSC_MAX_MILES = 36000;
/** Training model-year basis: age = 2027 - model year. */
export const CURRENT_MY = 2027;

export interface UnitAge {
  ageYears: number;
  miles: number;
}
export const unitAge = (kind: 'new' | 'used', year: number, miles: number): UnitAge => ({ ageYears: kind === 'new' ? 0 : CURRENT_MY - year, miles });
export const vscEligible = (u: UnitAge): boolean => u.ageYears <= VSC_MAX_YEARS && u.miles <= VSC_MAX_MILES;

export interface Coverage {
  label: string;
  monthsLeft: number;
  milesLeft: number;
}
/** Factory 3 yr/36k bumper-to-bumper and 5 yr/60k powertrain remaining, from age and mileage. */
export function factoryCoverage(u: UnitAge): [Coverage, Coverage] {
  const mk = (label: string, years: number, miles: number): Coverage => ({
    label,
    monthsLeft: Math.max(0, years * 12 - u.ageYears * 12),
    milesLeft: Math.max(0, miles - u.miles),
  });
  return [mk('Bumper-to-bumper 3 yr/36k', 3, 36000), mk('Powertrain 5 yr/60k', 5, 60000)];
}
export const coverageActive = (c: Coverage): boolean => c.monthsLeft > 0 && c.milesLeft > 0;

/** monthlyMax = payment on a 60-month loan at the customer's correct tier, plus 10% headroom (rounded up to $5). */
export function monthlyMaxFor(price: number, cashDown: number, credit: CreditTier, used: boolean): number {
  const tier = TIERS.find((t) => t.credit === credit) as Tier;
  const financed = Math.max(0, outTheDoor(price) - cashDown);
  return Math.ceil((payment(financed, aprFor(tier, used), 60) * 1.1) / 5) * 5;
}

export interface FiInput {
  price: number;
  used: boolean;
  tier: TierId;
  term: Term;
  products: ProductId[];
  /** What the player decided about Honda Care VSC eligibility. */
  vscOffered: boolean;
  unit: UnitAge;
}
export interface FiResult {
  correctTier: TierId;
  tierOk: boolean;
  apr: number;
  financed: number;
  monthly: number;
  withinBudget: boolean;
  /** Sold a VSC on a unit that is not eligible. */
  vscMisSold: boolean;
  productCount: number;
  csiDelta: number;
  resetStreak: boolean;
  notes: string[];
}

export function evaluateFi(c: Pick<Customer, 'credit' | 'cashDown' | 'monthlyMax'>, i: FiInput): FiResult {
  const correct = TIERS.find((t) => t.credit === c.credit) as Tier;
  const chosen = tierById(i.tier);
  const apr = aprFor(chosen, i.used);
  const prodTotal = i.products.reduce((s, id) => s + productPrice(PRODUCTS.find((p) => p.id === id) as Product, i.used), 0);
  const financed = Math.max(0, outTheDoor(i.price) + prodTotal - c.cashDown);
  const monthly = payment(financed, apr, i.term);
  const tierOk = chosen.id === correct.id;
  const withinBudget = monthly <= c.monthlyMax;
  const vscMisSold = i.products.includes('VSC') && !vscEligible(i.unit);
  const notes: string[] = [];
  let csiDelta = 0;
  let resetStreak = false;
  if (!tierOk) {
    csiDelta -= 8;
    resetStreak = true;
    notes.push(`Wrong APR tier: a ${c.credit}-credit customer is ${correct.label} (${correct.apr + (i.used ? USED_APR_ADDER : 0)}%).`);
  }
  if (!withinBudget) {
    csiDelta -= 6;
    resetStreak = true;
    notes.push(`Payment is over the customer's $${c.monthlyMax}/mo limit.`);
  }
  if (vscMisSold) {
    csiDelta -= 8;
    resetStreak = true;
    notes.push('Honda Care VSC is not eligible on this unit (needs under 3 yr / 36,000 mi).');
  }
  if (tierOk && withinBudget && !vscMisSold) {
    csiDelta += 3;
    notes.push('Right tier, payment fits the budget.');
  }
  return { correctTier: correct.id, tierOk, apr, financed, monthly, withinBudget, vscMisSold, productCount: i.products.length, csiDelta, resetStreak, notes };
}
