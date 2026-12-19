import { CATALOG, findVehicle } from '../data/catalog';
import { fakeVin, int, pick, shuffle, type Rng } from './rng';
import type { Candidate } from './types';

export type QuoteKind = 'legit' | 'bait-year' | 'bait-trim' | 'bait-fees' | 'bait-verbal' | 'bait-vin';
export type QuoteAction = 'MATCH' | 'HOLD';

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

/** The rule from CLAUDE.md, independent of how the quote was generated. */
export function classifyQuote(ours: Candidate, q: Quote): QuoteAction {
  const identical =
    q.vin === ours.vin &&
    q.year === ours.year &&
    q.model === ours.model &&
    q.trim === ours.trim &&
    q.options.length === ours.options.length &&
    q.options.every((o, i) => o === ours.options[i]);
  return identical && q.doc === 'written-signed' && totalOut(q) < ours.price ? 'MATCH' : 'HOLD';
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

/** Build one competing-dealer quote for our unit. New units get a legit match ~50%; used units can never be an identical VIN. */
export function makeQuote(r: Rng, ours: Candidate, forceKind?: QuoteKind): Quote {
  const baits: QuoteKind[] = ours.kind === 'new' ? ['bait-year', 'bait-trim', 'bait-fees', 'bait-verbal', 'bait-vin'] : ['bait-year', 'bait-fees', 'bait-verbal', 'bait-vin'];
  const kind: QuoteKind = forceKind ?? (ours.kind === 'new' && r() < 0.5 ? 'legit' : pick(r, baits));
  const q = base(r, ours, kind);
  const cut = int(r, 4, 14) * 100;
  switch (kind) {
    case 'legit':
      q.price = ours.price - cut;
      q.correct = 'MATCH';
      q.why = 'Identical VIN, year, trim and options on a signed written quote, and the total is lower: price match.';
      break;
    case 'bait-year':
      q.year = ours.kind === 'new' ? (ours.year === 2027 ? 2026 : 2027) : ours.year - 1;
      q.vin = fakeVin(r);
      q.price = ours.price - cut * 2;
      q.why = `Different model year (${q.year} vs ${ours.year}) and a different VIN: not the identical vehicle.`;
      break;
    case 'bait-trim': {
      const alt = otherTrim(ours);
      if (!alt) return makeQuote(r, ours, 'bait-fees');
      q.trim = alt.trim;
      q.options = alt.options;
      q.vin = fakeVin(r);
      q.price = ours.price - alt.delta;
      q.why = `Their quote is the ${alt.trim}, a lower trim with different options. Not the identical trim.`;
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
    case 'bait-vin':
      q.vin = fakeVin(r);
      q.price = ours.price - cut;
      q.why = 'Same year/trim/options but a different VIN: a different car, not the identical unit.';
      break;
  }
  q.correct = classifyQuote(ours, q);
  return q;
}
