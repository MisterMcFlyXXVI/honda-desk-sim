import { CATALOG, findVehicle, type Vehicle } from '../data/catalog';
import { USED_FACTS } from '../data/used-facts';
import { CURRENT_MY, monthlyMaxFor } from './finance';
import { pickLotReality, type LotReality } from './lot-reality';
import { AVATAR_COUNT } from './mood';
import { fakeVin, int, mulberry32, pick, sample, shuffle, type Rng } from './rng';
import type { Candidate, CreditTier, Customer, Need, UsedModel } from './types';

/** Every catalog vehicle is showable: Wave 2 models use mapped GLB fallbacks in src/three/catalogModel.ts. */
export const isShowable = (v: Vehicle): boolean => Boolean(v.id);
export const SHOWABLE: readonly Vehicle[] = CATALOG.filter(isShowable);

export const NEED_TEXT: Record<Need, string> = {
  towing: 'need to tow a trailer',
  efficiency: 'want great fuel economy (35+ mpg combined)',
  family: 'need SUV room for the family',
  leather: 'want leather seats',
  awd: 'need all-wheel drive',
  hybrid: 'want a hybrid',
  lowmiles: 'want under 40,000 miles',
  recent: 'want a 2024 or newer model',
  sedan: 'prefer a sedan over an SUV',
};
const NEW_NEEDS: Need[] = ['towing', 'efficiency', 'family', 'leather', 'awd', 'hybrid', 'sedan'];
const USED_NEEDS: Need[] = ['towing', 'efficiency', 'family', 'lowmiles', 'recent', 'sedan'];

const NAMES = ['Maria Alvarez', 'Devon Brooks', 'Priya Nair', 'Tom Kowalski', 'Keisha Grant', 'Luis Ortega', 'Hannah Weiss', 'Marcus Bell', 'Sofia Rossi', 'Jamal Carter', 'Erin Doyle', 'Wei Chen', 'Nadia Haddad', 'Pete Sullivan'];

/** Used inventory exists only for model years with verified facts in used-breakpoints.json (see USED_FACTS). */
export const USED_YEARS: Record<UsedModel, number[]> = { 'CR-V': [2020, 2022, 2024, 2025], Civic: [2023, 2024, 2025], Passport: [2020, 2022, 2024, 2025] };
const USED_STAND_IN: Record<UsedModel, string> = { 'CR-V': '2027-cr-v-ex', Civic: '2027-civic-sedan-sport', Passport: '2027-passport-rtl' };
const USED_BASE: Record<UsedModel, number> = { 'CR-V': 31000, Civic: 25000, Passport: 42000 };

const usd = (n: number) => `$${n.toLocaleString('en-US')}`;
const roundUp = (n: number, step: number) => Math.ceil(n / step) * step;

export const comb = (v: Vehicle) => v.powertrain.mpg_city_hwy_comb[2];
const driveShort = (v: Vehicle) => v.powertrain.drivetrain.split(' (')[0] ?? v.powertrain.drivetrain;

/** Does this unit satisfy a customer need? New units use catalog data; used units use model/year/mileage. */
export function satisfies(need: Need, c: Candidate): boolean {
  const v = c.kind === 'new' ? findVehicle(c.id) : undefined;
  switch (need) {
    case 'towing':
      return v ? v.powertrain.towing_lbs >= 3500 : c.model === 'Passport';
    case 'efficiency':
      return v ? comb(v) >= 35 : c.model === 'Civic';
    case 'family':
      return c.model !== 'Civic';
    case 'sedan':
      return c.model === 'Civic';
    case 'leather':
      return v ? /leather/i.test(v.visuals.interior.upholstery) : false;
    case 'awd':
      return v ? v.powertrain.drivetrain.startsWith('AWD') : false;
    case 'hybrid':
      return v ? /hyb/i.test(v.powertrain.engine) : false;
    case 'lowmiles':
      return c.kind === 'used' && c.mileage <= 40000;
    case 'recent':
      return c.kind === 'used' && c.year >= 2024;
  }
}

export function fits(c: Candidate, cust: Pick<Customer, 'budget' | 'needs'>): boolean {
  return c.price <= cust.budget && cust.needs.every((n) => satisfies(n, c));
}

export function newCandidate(r: Rng, v: Vehicle): Candidate {
  const paint = pick(r, v.visuals.paint_options);
  return {
    id: v.id,
    kind: 'new',
    year: v.year,
    model: v.model,
    trim: v.trim,
    label: `${v.year} ${v.model} ${v.trim}`,
    sub: `${driveShort(v)} · ${comb(v)} mpg${v.powertrain.towing_lbs >= 3500 ? ` · tows ${v.powertrain.towing_lbs.toLocaleString('en-US')} lb` : ''}`,
    price: v.msrp_estimate,
    mileage: 0,
    vin: fakeVin(r),
    options: [`Paint: ${paint.name} (${paint.code})`, `Drivetrain: ${driveShort(v)}`, `Wheels: ${v.visuals.wheel_style}`],
    standInId: v.id,
    paintCode: paint.code,
  };
}

export function usedCandidate(r: Rng, model: UsedModel, year: number, n: number): Candidate {
  const age = CURRENT_MY - year;
  const mileage = Math.round((age * 12000 * (0.5 + r() * 1.3)) / 100) * 100;
  const price = Math.max(9000, Math.round((USED_BASE[model] * Math.pow(0.95, age) - mileage * 0.04) / 100) * 100);
  const stand = findVehicle(USED_STAND_IN[model]) as Vehicle;
  const paint = pick(r, stand.visuals.paint_options);
  return {
    id: `used-${year}-${model}-${n}`,
    kind: 'used',
    year,
    model,
    trim: '',
    label: `${year} ${model}`,
    sub: `${mileage.toLocaleString('en-US')} mi · ${usd(price)} est.`,
    price,
    mileage,
    vin: fakeVin(r, '1HG'),
    options: [`Paint: ${paint.name} (${paint.code})`, `Mileage: ${mileage.toLocaleString('en-US')}`],
    standInId: stand.id,
    paintCode: paint.code,
  };
}

/** Used models/years that actually have walkaround facts. */
export const usedPool = (r: Rng): Candidate[] => {
  const out: Candidate[] = [];
  let n = 0;
  for (const model of Object.keys(USED_YEARS) as UsedModel[])
    for (const y of USED_YEARS[model]) if (USED_FACTS.some((f) => f.model === model && f.year === y)) out.push(usedCandidate(r, model, y, n++));
  return out;
};

const CREDITS: [CreditTier, number, number, number][] = [['A', 0.35, 740, 820], ['B', 0.3, 700, 739], ['C', 0.25, 640, 699], ['D', 0.1, 560, 639]];
function rollCredit(r: Rng): { tier: CreditTier; score: number } {
  let x = r();
  for (const [tier, w, lo, hi] of CREDITS) {
    if ((x -= w) <= 0) return { tier, score: int(r, lo, hi) };
  }
  return { tier: 'D', score: int(r, 560, 639) };
}

function describe(name: string, needs: Need[], budget: number, kind: 'new' | 'used', score: number): string {
  const first = name.split(' ')[0];
  const wants = needs.map((n) => NEED_TEXT[n]).join(' and ');
  return `"${first} here. ${kind === 'new' ? 'New 2026 or 2027 Honda' : 'Used 2015-2025 Honda'}. I ${wants}. Budget ${usd(budget)}. Credit's around ${score}."`;
}

/** Share of new customers who open with a 2027 model that Honda paused or discontinued after 2026. */
export const LOT_REALITY_RATE = 0.14;

function buildLotRealityCustomer(r: Rng, index: number, lotReality: LotReality): Customer {
  const pool: Candidate[] = SHOWABLE.map((v) => newCandidate(r, v));
  const pivots = lotReality.pivotIds.map((id) => pool.find((c) => c.id === id)).filter((c): c is Candidate => Boolean(c));
  const target = pick(r, pivots);
  const wantedNeeds = shuffle(r, NEW_NEEDS.filter((n) => satisfies(n, target)));
  const needs = wantedNeeds.slice(0, int(r, 1, 2));
  const budget = roundUp(target.price, 500) + pick(r, [0, 500, 1000, 1500]);
  const cust = { budget, needs };
  const misses = pool.filter((c) => c.id !== target.id && !fits(c, cust));
  const near = misses.filter((c) => Math.abs(c.price - target.price) <= 12000);
  const distractors = sample(r, near.length >= 3 ? near : misses, 3);
  const { tier, score } = rollCredit(r);
  const cashDown = Math.round((target.price * (0.05 + r() * 0.1)) / 100) * 100;
  const name = pick(r, NAMES);
  const avatar = int(r, 0, AVATAR_COUNT - 1);
  const wants = needs.map((n) => NEED_TEXT[n]).join(' and ');
  return {
    id: `c${index}-lot-${lotReality.requestedModel.toLowerCase().replace(/\W+/g, '-')}-${target.id}`,
    name,
    avatar,
    type: 'new',
    needs,
    budget,
    credit: tier,
    creditScore: score,
    cashDown,
    monthlyMax: monthlyMaxFor(target.price, cashDown, tier, false),
    target,
    candidates: shuffle(r, [target, ...distractors]),
    line: `"${name.split(' ')[0]} here. Where is the 2027 ${lotReality.requestedModel}? I ${wants}. Budget ${usd(budget)}, credit around ${score}."`,
    lotReality,
  };
}

export interface BuildOpts {
  forceVehicleId?: string;
  forceType?: 'new' | 'used';
}

export function buildCustomer(r: Rng, index: number, opts: BuildOpts = {}): Customer {
  const forced = opts.forceVehicleId ? findVehicle(opts.forceVehicleId) : undefined;
  if (!forced && !opts.forceType && r() < LOT_REALITY_RATE) {
    return buildLotRealityCustomer(r, index, pickLotReality(r));
  }
  const type: 'new' | 'used' = forced ? 'new' : (opts.forceType ?? (r() < 0.65 ? 'new' : 'used'));
  const pool: Candidate[] = type === 'new' ? SHOWABLE.map((v) => newCandidate(r, v)) : usedPool(r);
  const target = forced ? (pool.find((c) => c.id === forced.id) as Candidate) : pick(r, pool);
  const wantedNeeds = shuffle(r, (type === 'new' ? NEW_NEEDS : USED_NEEDS).filter((n) => satisfies(n, target)));
  const needs = wantedNeeds.slice(0, int(r, 1, 2));
  const budget = roundUp(target.price, 500) + pick(r, [0, 500, 1000, 1500]);
  const cust = { budget, needs };
  const misses = pool.filter((c) => c.id !== target.id && !fits(c, cust));
  // Prefer distractors in a believable price band so the choice is a real discovery question.
  const near = misses.filter((c) => Math.abs(c.price - target.price) <= 12000);
  const distractors = sample(r, near.length >= 3 ? near : misses, 3);
  const { tier, score } = rollCredit(r);
  const cashDown = Math.round((target.price * (0.05 + r() * 0.1)) / 100) * 100;
  const name = pick(r, NAMES);
  const avatar = int(r, 0, AVATAR_COUNT - 1);
  return {
    id: `c${index}-${target.id}`,
    name,
    avatar,
    type,
    needs,
    budget,
    credit: tier,
    creditScore: score,
    cashDown,
    monthlyMax: monthlyMaxFor(target.price, cashDown, tier, type === 'used'),
    target,
    candidates: shuffle(r, [target, ...distractors]),
    line: describe(name, needs, budget, type, score),
  };
}

/** A shift is 3-5 customers, fully determined by `seed`. */
export function generateShift(seed: number, opts: BuildOpts = {}): Customer[] {
  const r = mulberry32(seed);
  const n = int(r, 3, 5);
  const out: Customer[] = [];
  for (let i = 0; i < n; i++) out.push(buildCustomer(r, i, i === 0 ? opts : {}));
  // Names unique within a shift.
  const seen = new Set<string>();
  return out.map((c) => {
    if (!seen.has(c.name)) return seen.add(c.name), c;
    const alt = NAMES.find((x) => !seen.has(x)) as string;
    seen.add(alt);
    return { ...c, name: alt, line: c.line.replace(`${c.name.split(' ')[0]} here`, `${alt.split(' ')[0]} here`) };
  });
}
