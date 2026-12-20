import { CATALOG, findVehicle } from '../data/catalog';
import { fakeVin, int, pick, shuffle, type Rng } from './rng';
import type { Candidate } from './types';

export type QuoteKind = 'legit' | 'bait-year' | 'bait-trim' | 'bait-fees' | 'bait-verbal' | 'bait-equipment';
export type QuoteAction = 'MATCH' | 'HOLD';
/** Lines on the competing quote sheet that can hide a real discrepancy. VIN is not one: two dealers sell different units. */
export type SuspectLine = 'year' | 'trim' | 'equipment' | 'fees' | 'doc';
export const SUSPECT_LINES: readonly SuspectLine[] = ['year', 'trim', 'equipment', 'fees', 'doc'];

export interface Quote {
  id: string;
  dealer: string;
  kind: QuoteKind;
  vin: string;
  year: number;
  model: string;
  trim: string;
  options: string[];
  price: number;
  fees: { label: string; amount: number }[];
  /** How the customer got it. */
  doc: 'written-signed' | 'screenshot' | 'verbal';
  correct: QuoteAction;
  why: string;
}

const DEALERS = ['Beltway Honda', 'Chesapeake Motors', 'Patapsco Honda', 'Old Line Honda Outlet', 'Harbor City Honda', 'Frederick Pike Honda'];
const FEE_POOL: [string, number][] = [
  ['Dealer prep', 995],
  ['Market adjustment', 1195],
  ['VIN etch + nitrogen', 499],
  ['Protection package (addendum)', 899],
];

export const totalOut = (q: Pick<Quote, 'price' | 'fees'>): number => q.price + q.fees.reduce((s, f) => s + f.amount, 0);

/** Same build: options and packages match (for used units the options carry paint and mileage/condition). */
const sameEquipment = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((o) => b.includes(o));

/**
 * Price-match rule, independent of how the quote was generated:
 * - Written and signed only (verbal or screenshot quotes are held).
 * - Same year, model and trim; same drivetrain and options/packages (used units: paint + comparable mileage/condition).
 * - No dealer fees/add-ons on the sheet.
 * - Lower out-the-door total than our fixed price.
 * A different VIN is normal across two dealerships and is never a reason to hold.
 */
export function classifyQuote(ours: Candidate, q: Quote): QuoteAction {
  return quoteDefects(ours, q).length === 0 && totalOut(q) < ours.price ? 'MATCH' : 'HOLD';
}

/** Which lines on the competing quote really differ from our fixed-price unit. Empty for a clean quote. VIN is never a defect. */
export function quoteDefects(ours: Candidate, q: Quote): SuspectLine[] {
  const out: SuspectLine[] = [];
  if (q.year !== ours.year) out.push('year');
  if (q.model !== ours.model || q.trim !== ours.trim) out.push('trim');
  if (!sameEquipment(q.options, ours.options)) out.push('equipment');
  if (q.fees.length > 0) out.push('fees');
  if (q.doc !== 'written-signed') out.push('doc');
  return out;
}

export interface StampGrade {
  ok: boolean;
  /** Commission spiff on a clean, correct stamp (training numbers). */
  spiff: number;
  /** Commission penalty on a wrong stamp (training numbers). */
  penalty: number;
  reason: string;
}

/** Grade a stamped decision against the flagged lines. HOLD needs every suspect line flagged and no clean line flagged. */
export function gradeStamp(ours: Candidate, q: Quote, choice: QuoteAction, flagged: readonly SuspectLine[]): StampGrade {
  const defects = quoteDefects(ours, q);
  const unflagged = defects.filter((d) => !flagged.includes(d));
  const falseFlags = flagged.filter((f) => !defects.includes(f));
  const exact = unflagged.length === 0 && falseFlags.length === 0 && new Set(flagged).size === flagged.length;
  const right = choice === q.correct;
  if (right && exact) {
    return {
      ok: true,
      spiff: choice === 'MATCH' ? 250 : 150,
      penalty: 0,
      reason: choice === 'MATCH' ? 'Clean quote, clean stamp. MATCHED. +$250 spiff.' : 'Discrepancies flagged. HELD FIXED PRICE. +$150 spiff.',
    };
  }
  if (!right) {
    if (choice === 'MATCH') {
      return { ok: false, spiff: 0, penalty: 150, reason: `Bad match: -$150 gross. ${q.why}` };
    }
    return { ok: false, spiff: 0, penalty: 100, reason: `You held a quote you could match: -$100 gross. ${q.why}` };
  }
  if (unflagged.length > 0) {
    return { ok: false, spiff: 0, penalty: 0, reason: `Right stamp, sloppy sheet: you missed the ${unflagged.join(' / ')} line. No spiff.` };
  }
  return { ok: false, spiff: 0, penalty: 0, reason: `You flagged a clean ${falseFlags.join(' / ')} line. No spiff.` };
}

function base(r: Rng, ours: Candidate, kind: QuoteKind): Quote {
  return {
    id: `q-${ours.id}-${kind}`,
    dealer: pick(r, DEALERS),
    kind,
    vin: ours.vin,
    year: ours.year,
    model: ours.model,
    trim: ours.trim,
    options: ours.options.slice(),
    price: ours.price,
    fees: [],
    doc: 'written-signed',
    correct: 'HOLD',
    why: '',
  };
}

function otherTrim(ours: Candidate): { trim: string; options: string[]; delta: number } | null {
  const mine = findVehicle(ours.id);
  if (!mine) return null;
  const alt = CATALOG.filter((v) => v.model === mine.model && v.year === mine.year && v.body_style === mine.body_style && v.trim !== mine.trim && v.msrp_estimate < mine.msrp_estimate)
    .sort((a, b) => b.msrp_estimate - a.msrp_estimate)[0];
  if (!alt) return null;
  return { trim: alt.trim, options: [`Paint: ${ours.options[0]?.replace('Paint: ', '') ?? ''}`, `Drivetrain: ${alt.powertrain.drivetrain.split(' (')[0]}`, `Wheels: ${alt.visuals.wheel_style}`], delta: mine.msrp_estimate - alt.msrp_estimate };
}

/**
 * Build one competing-dealer quote for our unit. New and used units get a legit match ~50%; every quote is for a
 * different physical unit, so the VIN normally differs. Baits use only real traps: wrong year, lower trim,
 * equipment/mileage mismatch, hidden fees, or an unverifiable (verbal/screenshot) document.
 */
export function makeQuote(r: Rng, ours: Candidate, forceKind?: QuoteKind): Quote {
  const baits: QuoteKind[] = ours.kind === 'new'
    ? ['bait-year', 'bait-trim', 'bait-fees', 'bait-verbal', 'bait-equipment']
    : ['bait-year', 'bait-fees', 'bait-verbal', 'bait-equipment'];
  const kind: QuoteKind = forceKind ?? (r() < 0.5 ? 'legit' : pick(r, baits));
  const q = base(r, ours, kind);
  const cut = int(r, 4, 14) * 100;
  switch (kind) {
    case 'legit':
      q.vin = fakeVin(r);
      q.price = ours.price - cut;
      q.why = ours.kind === 'new'
        ? 'Same year, model, trim, drivetrain and options on a signed written quote, and the total is lower. The VIN differs because it is a different unit at another dealer: price match.'
        : 'Same year, model and comparable mileage on a signed written quote, with no fees, and the total is lower: price match.';
      break;
    case 'bait-year':
      q.year = ours.kind === 'new' ? (ours.year === 2027 ? 2026 : 2027) : ours.year - 1;
      q.vin = fakeVin(r);
      q.price = ours.price - cut * 2;
      q.why = `Different model year (${q.year} vs ${ours.year}): not the same vehicle.`;
      break;
    case 'bait-trim': {
      const alt = otherTrim(ours);
      if (!alt) return makeQuote(r, ours, 'bait-fees');
      q.trim = alt.trim;
      q.options = alt.options;
      q.vin = fakeVin(r);
      q.price = ours.price - alt.delta;
      q.why = `Their quote is the ${alt.trim}, a lower trim with different options. Not the same trim.`;
      break;
    }
    case 'bait-fees': {
      const fees = shuffle(r, FEE_POOL).slice(0, 2).map(([label, amount]) => ({ label, amount }));
      const sum = fees.reduce((s, f) => s + f.amount, 0);
      q.fees = fees;
      q.price = ours.price - Math.min(cut, sum - 300);
      q.why = 'Advertised price looks lower, but dealer-added fees push their total above our fixed price.';
      break;
    }
    case 'bait-verbal':
      q.doc = r() < 0.5 ? 'verbal' : 'screenshot';
      q.price = ours.price - cut;
      q.why = q.doc === 'verbal' ? 'Verbal only: no written, signed quote, so nothing to verify.' : 'An unsigned text screenshot is not a verified written quote.';
      break;
    case 'bait-equipment': {
      q.vin = fakeVin(r);
      q.price = ours.price - cut;
      if (ours.kind === 'new') {
        q.options = ours.options.map((o) => (o.startsWith('Drivetrain:') ? `Drivetrain: ${o.includes('AWD') ? 'FWD' : 'AWD'}` : o));
        q.why = 'Same year and trim, but the drivetrain/equipment on their quote does not match our unit.';
      } else {
        const miles = ours.mileage + 30000;
        q.options = ours.options.map((o) => (o.startsWith('Mileage:') ? `Mileage: ${miles.toLocaleString('en-US')}` : o));
        q.why = `Same year and model, but their quote is for a much higher-mileage unit (${miles.toLocaleString('en-US')} vs ${ours.mileage.toLocaleString('en-US')} mi). Not comparable condition.`;
      }
      break;
    }
  }
  q.correct = classifyQuote(ours, q);
  return q;
}
