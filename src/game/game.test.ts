import { describe, expect, it } from 'vitest';
import { CATALOG, findVehicle, type Vehicle } from '../data/catalog';
import { USED_FACTS } from '../data/used-facts';
import breakpoints from '../data/used-breakpoints.json';
import { fits, generateShift, SHOWABLE, USED_YEARS } from './customers';
import { evaluateFi, factoryCoverage, monthlyMaxFor, outTheDoor, payment, tierFor, unitAge, vscEligible } from './finance';
import { csiMultiplier, defaultProfile, payoutFor, queueMiss, STREAK_CAP, streakLabel, streakMultiplier, takeDueReviews } from './progression';
import { newVehicleQuestions } from './questions';
import { classifyQuote, gradeStamp, makeQuote, quoteDefects, SUSPECT_LINES, totalOut, type Quote } from './quotes';
import { avatarIndexFor, AVATAR_COUNT, AVATAR_PALETTE, initialsFor, MOOD_FACE, MOOD_LINE, MOODS, moodFor } from './mood';
import { advanceClock, DAILY_QUOTA, formatClock, MINUTES_PER_SECOND, patienceBand, SHIFT_END_MIN, SHIFT_START_MIN, shiftProgress } from './shift-clock';
import { mulberry32 } from './rng';
import { createInitial, reducer, type DealAction, type DealState } from './useDeal';
import { carFileFor, togglesFor, wheelPackFor } from '../three/catalogModel';

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);

describe('rng', () => {
  it('is deterministic per seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });
});

describe('shift generator', () => {
  it('builds 3-5 solvable customers with exactly one fitting vehicle', () => {
    for (const seed of SEEDS) {
      const shift = generateShift(seed);
      expect(shift.length).toBeGreaterThanOrEqual(3);
      expect(shift.length).toBeLessThanOrEqual(5);
      for (const c of shift) {
        expect(c.candidates).toHaveLength(4);
        expect(new Set(c.candidates.map((x) => x.id)).size).toBe(4);
        expect(c.candidates.filter((x) => fits(x, c)).map((x) => x.id)).toEqual([c.target.id]);
        expect(c.monthlyMax).toBeGreaterThan(0);
        if (c.type === 'new') expect([2026, 2027]).toContain(c.target.year);
        else expect(USED_YEARS[c.target.model as 'CR-V']).toContain(c.target.year);
      }
    }
  });
  it('is reproducible and can be forced to a vehicle', () => {
    expect(generateShift(7)).toEqual(generateShift(7));
    expect(generateShift(7, { forceVehicleId: '2027-cr-v-trailsport-hybrid' })[0]?.target.id).toBe('2027-cr-v-trailsport-hybrid');
  });
  it('produces both new and used customers across seeds', () => {
    const types = new Set(SEEDS.flatMap((s) => generateShift(s).map((c) => c.type)));
    expect(types).toEqual(new Set(['new', 'used']));
  });
});

describe('walkaround questions', () => {
  const r = mulberry32(5);
  it('every new-vehicle question has 4 distinct choices and the right answer from the catalog', () => {
    for (const v of SHOWABLE) {
      for (let i = 0; i < 20; i++) {
        for (const q of newVehicleQuestions(r, v)) {
          expect(q.choices).toHaveLength(4);
          expect(new Set(q.choices).size).toBe(4);
          const right = q.choices[q.correct] as string;
          if (q.kind === 'horsepower') expect(right).toBe(`${v.powertrain.horsepower} hp`);
          if (q.kind === 'mpg') expect(right).toBe(`${v.powertrain.mpg_city_hwy_comb[2]} mpg`);
          if (q.kind === 'towing') expect(right).toBe(v.powertrain.towing_lbs === 0 ? 'Not rated for towing' : `${v.powertrain.towing_lbs.toLocaleString('en-US')} lb`);
          if (q.kind === 'honda_sensing') {
            expect(v.features.honda_sensing).toContain(right);
            for (const w of q.choices.filter((c) => c !== right)) expect(v.features.honda_sensing).not.toContain(w);
          }
          if (q.kind === 'key_upgrades') {
            expect(v.features.key_upgrades_over_prior_trim).toContain(right);
            for (const w of q.choices.filter((c) => c !== right)) expect(v.features.key_upgrades_over_prior_trim).not.toContain(w);
          }
          if (q.kind === 'delta_from_prior_year') {
            expect(v.features.delta_from_prior_year).toContain(right);
            for (const w of q.choices.filter((c) => c !== right)) expect(v.features.delta_from_prior_year).not.toContain(w);
          }
        }
      }
    }
  });
  it('covers all six question kinds somewhere in the 2027 lineup', () => {
    const kinds = new Set<string>();
    for (const v of SHOWABLE.filter((x) => x.year === 2027)) for (let i = 0; i < 10; i++) for (const q of newVehicleQuestions(r, v)) kinds.add(q.kind);
    expect(kinds).toEqual(new Set(['horsepower', 'towing', 'mpg', 'honda_sensing', 'key_upgrades', 'delta_from_prior_year']));
  });
});

describe('used facts', () => {
  type Bp = { year: number; detail: string; verification: string };
  const bps = (model: string) => (breakpoints.models.find((m) => m.model === model)?.breakpoints ?? []) as Bp[];
  it('are backed by honda_info_center breakpoints for the same model and year', () => {
    for (const f of USED_FACTS) {
      const text = bps(f.model).filter((b) => b.year === f.year && b.verification === 'honda_info_center').map((b) => b.detail).join(' ');
      for (const ev of f.evidence) expect(text, `${f.model} ${f.year}: ${f.prompt}`).toContain(ev);
      expect(new Set([f.correct, ...f.wrong]).size).toBe(4);
    }
  });
  it('exist (3+) for every used inventory year', () => {
    for (const [model, years] of Object.entries(USED_YEARS)) for (const y of years) expect(USED_FACTS.filter((f) => f.model === model && f.year === y).length).toBeGreaterThanOrEqual(3);
  });
});

describe('Wave 2 catalog', () => {
  it('flags pricing status on every trim and covers the full lineup', () => {
    for (const v of CATALOG) expect(['estimated', 'confirmed'], v.id).toContain(v.pricing_status);
    for (const model of ['HR-V', 'Accord', 'Pilot', 'Odyssey', 'CR-V']) expect(CATALOG.some((v) => v.model === model && v.year === 2026)).toBe(true);
    for (const model of ['HR-V', 'Accord', 'Pilot', 'Odyssey', 'Prelude', 'CR-V']) expect(CATALOG.some((v) => v.model === model && v.year === 2027)).toBe(true);
    expect(CATALOG.filter((v) => v.model === 'Pilot' && v.year === 2027)).toHaveLength(9);
    expect(CATALOG.filter((v) => v.model === 'Odyssey' && v.year === 2027)).toHaveLength(4);
    expect(CATALOG.filter((v) => v.model === 'HR-V' && v.year === 2027)).toHaveLength(6);
    expect(CATALOG.filter((v) => v.model === 'Accord' && v.year === 2027)).toHaveLength(8);
    expect(CATALOG.some((v) => v.id === '2027-civic-type-r')).toBe(true);
    expect(CATALOG.some((v) => v.id === '2027-passport-rtl-blackout')).toBe(false);
    expect(CATALOG.some((v) => v.id === '2026-passport-rtl-blackout')).toBe(true);
    expect(findVehicle('2027-prelude-hybrid')?.msrp_estimate).toBe(42400);
    expect(findVehicle('2027-prelude-hybrid')?.powertrain.mpg_city_hwy_comb.slice(0, 2)).toEqual([46, 41]);
    expect(findVehicle('2027-civic-type-r')?.msrp_estimate).toBe(48695);
    expect(findVehicle('2027-hr-v-lx-fwd')?.destination_charge).toBe(1450);
    expect(findVehicle('2027-hr-v-lx-awd')?.msrp_estimate).toBe(28100);
    expect(findVehicle('2027-accord-lx-hybrid')?.destination_charge).toBe(1295);
  });
  it('marks 2026 Civic Si, Prologue and Ridgeline as paused/discontinued after 2026', () => {
    expect(findVehicle('2026-civic-si')?.status).toBe('paused_after_2026');
    expect(findVehicle('2026-prologue-ex')?.status).toBe('discontinued_after_2026');
    expect(findVehicle('2026-ridgeline-sport')?.status).toBe('discontinued_after_2026');
    expect(CATALOG.some((v) => v.year === 2027 && (v.model === 'Prologue' || v.model === 'Ridgeline' || v.trim === 'Si'))).toBe(false);
  });
});

describe('used breakpoint coverage', () => {
  type Bp = { year: number; topic: string; detail: string; verification: string };
  it('adds 2015-2025 generation and honda_info_center breakpoints for HR-V, Accord, Pilot and Odyssey', () => {
    for (const model of ['HR-V', 'Accord', 'Pilot', 'Odyssey']) {
      const m = breakpoints.models.find((x) => x.model === model);
      expect(m, model).toBeDefined();
      expect(m?.generations.length ?? 0).toBeGreaterThan(0);
      const bps = (m?.breakpoints ?? []) as Bp[];
      expect(bps.some((b) => b.topic.includes('generation')), `${model} generation`).toBe(true);
      expect(bps.some((b) => b.verification === 'honda_info_center' && /hp|V6|CVT|automatic|hybrid/i.test(b.detail)), `${model} powertrain`).toBe(true);
      expect(bps.some((b) => b.verification === 'honda_info_center' && /Honda Sensing/i.test(b.detail)), `${model} sensing`).toBe(true);
      expect(bps.some((b) => /wireless (Apple )?CarPlay/i.test(b.detail)), `${model} wireless CarPlay`).toBe(true);
      expect(bps.some((b) => b.year >= 2015 && b.year <= 2025 && b.verification === 'honda_info_center')).toBe(true);
    }
  });
});

describe('Lot Reality', () => {
  const hits = SEEDS.flatMap((seed) => generateShift(seed).flatMap((c) => (c.lotReality ? [{ seed, c }] : [])));
  it('spawns occasional customers for all three paused/discontinued 2027 models', () => {
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThan(SEEDS.length * 5 * 0.6);
    expect(new Set(hits.map((h) => h.c.lotReality?.requestedModel))).toEqual(new Set(['Civic Si', 'Prologue', 'Ridgeline']));
    for (const { c } of hits) {
      const lr = c.lotReality!;
      expect(lr.requestedYear).toBe(2027);
      expect(c.line).toContain(`2027 ${lr.requestedModel}`);
      expect([2026, 2027]).toContain(c.target.year);
      expect(lr.pivotIds).toContain(c.target.id);
      expect(c.candidates.filter((x) => fits(x, c)).map((x) => x.id)).toEqual([c.target.id]);
      const expected = lr.requestedModel === 'Civic Si' ? 'paused_after_2026' : 'discontinued_after_2026';
      expect(lr.status).toBe(expected);
    }
  });
  it('requires identifying the paused/discontinued model and keeps CSI flat when answered right', () => {
    const seed = hits.map((h) => h.seed).find((s) => generateShift(s)[0]?.lotReality);
    expect(seed).toBeDefined();
    const start = createInitial({ seed: seed!, stage: 'WALKAROUND' });
    const q = start.cur!.questions[0]!;
    expect(q.kind).toBe('lot_reality');
    const right = reducer(start, { type: 'ANSWER', index: q.correct });
    expect(right.csi).toBe(start.csi);
    expect(right.streak).toBeGreaterThanOrEqual(start.streak);
    expect(right.patience).toBe(start.patience);
    const wrong = reducer(start, { type: 'ANSWER', index: (q.correct + 1) % 4 });
    expect(wrong.csi).toBe(start.csi - 5);
    expect(wrong.profile.review.map((r) => r.q.id)).toContain(q.id);
  });
});

describe('3D catalog fallback mapping', () => {
  it('maps every Wave 2 body style to an existing GLB mesh without returning null', () => {
    const files = new Set(['crv_2027.glb', 'civic_sedan_2027.glb', 'passport_2027.glb']);
    const wheels = new Set(['wheel_17_steel', 'wheel_18_silver', 'wheel_18_shark_gray_at', 'wheel_18_black', 'wheel_19_machined']);
    for (const v of CATALOG) {
      const f = carFileFor(v);
      expect(f, v.id).not.toBeNull();
      expect(files.has(f as string), v.id).toBe(true);
      expect(wheels.has(wheelPackFor(v).id), v.id).toBe(true);
      expect(typeof togglesFor(v).skid_garnish).toBe('boolean');
    }
  });
  it('uses Wave 2 Sketchfab models when imported.json lists them, else the fallback mesh', () => {
    const imported = { 'hrv_2027.glb': {}, 'accord_2027.glb': {}, 'pilot_2027.glb': {}, 'odyssey_2027.glb': {} };
    const byId = new Map(CATALOG.map((v) => [v.id, v]));
    expect(carFileFor(byId.get('2027-hr-v-lx-fwd')!, imported)).toBe('hrv_2027.glb');
    expect(carFileFor(byId.get('2027-accord-lx')!, imported)).toBe('accord_2027.glb');
    expect(carFileFor(byId.get('2027-pilot-sport')!, imported)).toBe('pilot_2027.glb');
    expect(carFileFor(byId.get('2027-odyssey-ex-l')!, imported)).toBe('odyssey_2027.glb');
    expect(carFileFor(byId.get('2027-hr-v-lx-fwd')!, {})).toBe('crv_2027.glb');
    expect(carFileFor(byId.get('2027-accord-lx')!, {})).toBe('civic_sedan_2027.glb');
    expect(carFileFor(byId.get('2027-pilot-sport')!, {})).toBe('passport_2027.glb');
    expect(carFileFor(byId.get('2027-odyssey-ex-l')!, {})).toBe('crv_2027.glb');
  });
});

describe('competing quotes', () => {
  it('classification matches generation; legit quotes are cheaper, baits never match', () => {
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      for (const c of generateShift(seed)) {
        const q = makeQuote(mulberry32(seed), c.target);
        seen.add(q.kind);
        expect(q.correct).toBe(classifyQuote(c.target, q));
        if (q.kind === 'legit') {
          expect(q.correct).toBe('MATCH');
          expect(totalOut(q)).toBeLessThan(c.target.price);
          expect(quoteDefects(c.target, q)).toEqual([]);
          expect(q.vin).not.toBe(c.target.vin);
        } else expect(q.correct).toBe('HOLD');
        if (q.kind === 'bait-fees') expect(totalOut(q)).toBeGreaterThanOrEqual(c.target.price);
      }
    }
    expect(seen).toEqual(new Set(['legit', 'bait-year', 'bait-trim', 'bait-fees', 'bait-verbal', 'bait-equipment']));
  });
  it('a different VIN is never a hold: same year/model/trim/equipment on a signed, lower quote matches', () => {
    const c = generateShift(3)[0]!;
    const q = makeQuote(mulberry32(1), c.target, 'legit');
    expect(q.vin).not.toBe(c.target.vin);
    expect(quoteDefects(c.target, q)).toEqual([]);
    expect(classifyQuote(c.target, q)).toBe('MATCH');
    expect(classifyQuote(c.target, { ...q, vin: 'X' + q.vin.slice(1) })).toBe('MATCH');
    expect(classifyQuote(c.target, { ...q, doc: 'verbal' })).toBe('HOLD');
    expect(classifyQuote(c.target, { ...q, doc: 'screenshot' })).toBe('HOLD');
    expect(classifyQuote(c.target, { ...q, price: c.target.price })).toBe('HOLD');
    expect(classifyQuote(c.target, { ...q, year: c.target.year - 1 })).toBe('HOLD');
    expect(classifyQuote(c.target, { ...q, trim: `${c.target.trim} Lower` })).toBe('HOLD');
    expect(classifyQuote(c.target, { ...q, options: q.options.slice(1) })).toBe('HOLD');
    expect(quoteDefects(c.target, { ...q, year: c.target.year - 1 })).toEqual(['year']);
    expect(quoteDefects(c.target, { ...q, options: q.options.slice(1) })).toEqual(['equipment']);
    expect(quoteDefects(c.target, { ...q, fees: [{ label: 'Dealer prep', amount: 995 }] })).toEqual(['fees']);
    expect(quoteDefects(c.target, { ...q, doc: 'verbal' })).toEqual(['doc']);
    expect(classifyQuote(c.target, { ...q, fees: [{ label: 'Dealer prep', amount: 995 }] })).toBe('HOLD');
  });
  it('used units can match a written quote for the same year, model and comparable mileage with no fees', () => {
    const used = SEEDS.flatMap((seed) => generateShift(seed)).find((c) => c.type === 'used')!;
    const q = makeQuote(mulberry32(2), used.target, 'legit');
    expect(q.doc).toBe('written-signed');
    expect(q.fees).toEqual([]);
    expect(q.vin).not.toBe(used.target.vin);
    expect(q.year).toBe(used.target.year);
    expect(q.model).toBe(used.target.model);
    expect(totalOut(q)).toBeLessThan(used.target.price);
    expect(quoteDefects(used.target, q)).toEqual([]);
    expect(classifyQuote(used.target, q)).toBe('MATCH');
    // A much higher-mileage used quote is a real equipment/condition trap.
    const highMiles = { ...q, options: q.options.map((o) => (o.startsWith('Mileage:') ? 'Mileage: 250,000' : o)) };
    expect(quoteDefects(used.target, highMiles)).toEqual(['equipment']);
    expect(classifyQuote(used.target, highMiles)).toBe('HOLD');
    expect(classifyQuote(used.target, { ...q, year: used.target.year - 1 })).toBe('HOLD');
    expect(classifyQuote(used.target, { ...q, doc: 'verbal' })).toBe('HOLD');
  });
});

describe('finance', () => {
  it('amortizes correctly', () => {
    expect(payment(20000, 6, 60)).toBeCloseTo(386.66, 2);
    expect(payment(12000, 0, 48)).toBe(250);
  });
  it('maps credit scores to tiers', () => {
    expect(tierFor(780).id).toBe('T1');
    expect(tierFor(710).id).toBe('T2');
    expect(tierFor(650).id).toBe('T3');
    expect(tierFor(600).id).toBe('T4');
  });
  it('Honda Care VSC: under 3 yr and 36,000 mi only', () => {
    expect(vscEligible({ ageYears: 3, miles: 36000 })).toBe(true);
    expect(vscEligible({ ageYears: 3, miles: 36001 })).toBe(false);
    expect(vscEligible({ ageYears: 4, miles: 10000 })).toBe(false);
    expect(vscEligible(unitAge('new', 2027, 0))).toBe(true);
    expect(vscEligible(unitAge('used', 2020, 20000))).toBe(false);
  });
  it('factory coverage remaining', () => {
    const [bb, pt] = factoryCoverage({ ageYears: 2, miles: 30000 });
    expect(bb).toMatchObject({ monthsLeft: 12, milesLeft: 6000 });
    expect(pt).toMatchObject({ monthsLeft: 36, milesLeft: 30000 });
    expect(factoryCoverage({ ageYears: 4, miles: 40000 })[0].monthsLeft).toBe(0);
  });
  it('scores tier, budget and VSC mistakes', () => {
    const c = { credit: 'B' as const, cashDown: 2000, monthlyMax: monthlyMaxFor(30000, 2000, 'B', false) };
    const base = { price: 30000, used: false, term: 60 as const, products: [] as never[], vscOffered: false, unit: { ageYears: 0, miles: 0 } };
    expect(evaluateFi(c, { ...base, tier: 'T2' })).toMatchObject({ tierOk: true, withinBudget: true, csiDelta: 3 });
    expect(evaluateFi(c, { ...base, tier: 'T3' })).toMatchObject({ tierOk: false, csiDelta: -8, resetStreak: true });
    expect(evaluateFi(c, { ...base, tier: 'T2', term: 36 }).withinBudget).toBe(false);
    expect(evaluateFi(c, { ...base, tier: 'T2', products: ['VSC'], unit: { ageYears: 7, miles: 80000 } }).vscMisSold).toBe(true);
    expect(outTheDoor(30000)).toBe(32300);
  });
});

describe('progression', () => {
  it('pays by CSI band, streak, spiff and plaque', () => {
    expect([csiMultiplier(60), csiMultiplier(70), csiMultiplier(90), csiMultiplier(97)]).toEqual([0.5, 1, 1.25, 1.5]);
    expect([streakLabel(1), streakLabel(2), streakLabel(3), streakLabel(4), streakLabel(9)]).toEqual(['x1', 'x2', 'x3', 'FLOOR SHARK', 'FLOOR SHARK']);
    expect([streakMultiplier(1), streakMultiplier(3), streakMultiplier(9)]).toEqual([1, 3, STREAK_CAP]);
    expect(payoutFor({ used: false, products: 2, csi: 90, streak: 1.5, plaque: false, penalty: 0 }).total).toBe(Math.round(400 * 1.25 * 1.5));
    expect(payoutFor({ used: false, products: 0, csi: 90, streak: 9, plaque: true, penalty: 0 }).total).toBe(Math.round(250 * 1.25 * STREAK_CAP * 1.1));
    const withSpiff = payoutFor({ used: false, products: 1, csi: 90, streak: 2, plaque: false, penalty: 100, spiff: 250 });
    expect(withSpiff.spiff).toBe(250);
    expect(withSpiff.total).toBe(Math.round(325 * 1.25 * 2) + 250 - 100);
    expect(payoutFor({ used: true, products: 0, csi: 50, streak: 1, plaque: false, penalty: 500 }).total).toBe(0);
  });
  it('re-queues a missed question two customers later', () => {
    const q = { id: 'x', kind: 'k', prompt: 'p', choices: ['a', 'b', 'c', 'd'], correct: 0, explain: '' };
    let p = queueMiss(defaultProfile(), q);
    expect(takeDueReviews(p).due).toHaveLength(0);
    p = { ...p, seen: 1 };
    expect(takeDueReviews(p).due).toHaveLength(0);
    p = { ...p, seen: 2 };
    const t = takeDueReviews(p);
    expect(t.due.map((x) => x.id)).toEqual(['x']);
    expect(t.profile.review).toHaveLength(0);
  });
});

describe('Saturday shift clock & pacing', () => {
  it('compresses 9:00 AM to 6:00 PM and maps patience bands', () => {
    expect(formatClock(SHIFT_START_MIN)).toBe('9:00 AM');
    expect(formatClock(12 * 60)).toBe('12:00 PM');
    expect(formatClock(SHIFT_END_MIN)).toBe('6:00 PM');
    expect(shiftProgress(SHIFT_START_MIN)).toBe(0);
    expect(shiftProgress(SHIFT_END_MIN)).toBe(1);
    expect(advanceClock(SHIFT_START_MIN, 10)).toBeCloseTo(SHIFT_START_MIN + 10 * MINUTES_PER_SECOND, 6);
    expect(MINUTES_PER_SECOND).toBeCloseTo(1.8, 6);
    expect(DAILY_QUOTA).toBe(3);
    expect([patienceBand(80), patienceBand(50), patienceBand(20)]).toEqual(['ok', 'warn', 'danger']);
  });
  it('TICK advances the clock, drains patience, and closes the shift at 6 PM', () => {
    let s = createInitial({ seed: 3 });
    expect(s.clockMin).toBe(SHIFT_START_MIN);
    s = reducer(s, { type: 'TICK', seconds: 10 });
    expect(s.clockMin).toBeGreaterThan(SHIFT_START_MIN);
    expect(s.patience).toBeLessThan(100);
    expect(s.patience).toBeGreaterThan(0);
    expect(s.phase).toBe('DEAL');
    const late = { ...createInitial({ seed: 3 }), clockMin: SHIFT_END_MIN - 1 };
    const closed = reducer(late, { type: 'TICK', seconds: 2 });
    expect(closed.phase).toBe('SUMMARY');
    expect(closed.clockMin).toBe(SHIFT_END_MIN);
    expect(closed.cur).toBeNull();
  });
  it('turns the customer Impatient when patience drops and Walking when it hits zero', () => {
    let low = { ...createInitial({ seed: 3 }), patience: 30 };
    low = reducer(low, { type: 'TICK', seconds: 1 });
    expect(low.cur!.mood).toBe('Impatient');
    expect(moodFor(low.cur!, low.patience)).toBe('Impatient');
    let walk = { ...createInitial({ seed: 3 }), patience: 1 };
    walk = reducer(walk, { type: 'TICK', seconds: 2 });
    expect(walk.cur!.walked).toBe(true);
    expect(walk.cur!.mood).toBe('Walking');
    expect(walk.pops.some((p) => p.text === '-15 CSI')).toBe(true);
    expect(walk.sfx?.kind).toBe('buzz');
  });
});

describe('streak combo multiplier', () => {
  it('climbs x1 -> x2 -> x3 -> FLOOR SHARK on fast correct answers and shatters on a wrong answer', () => {
    let s = createInitial({ seed: 3, stage: 'WALKAROUND' });
    const total = s.cur!.questions.length;
    expect(total).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < total; i++) {
      const q = s.cur!.questions[s.cur!.qIndex]!;
      s = reducer(s, { type: 'ANSWER', index: q.correct, fast: true });
      expect(s.streak).toBe(Math.min(STREAK_CAP, i + 2));
      expect(s.pops.some((p) => p.kind === 'streak')).toBe(true);
      s = reducer(s, { type: 'NEXT_QUESTION' });
    }
    expect(s.streak).toBe(STREAK_CAP);
    expect(streakLabel(s.streak)).toBe('FLOOR SHARK');

    let t = createInitial({ seed: 3, stage: 'WALKAROUND' });
    const q0 = t.cur!.questions[0]!;
    t = reducer(t, { type: 'ANSWER', index: q0.correct });
    expect(t.streak).toBe(1);
    t = reducer(t, { type: 'NEXT_QUESTION' });
    const q1 = t.cur!.questions[t.cur!.qIndex]!;
    t = reducer(t, { type: 'ANSWER', index: (q1.correct + 1) % 4, fast: true });
    expect(t.streak).toBe(1);
    expect(t.pops.some((p) => p.text === '-5 CSI')).toBe(true);
  });
});

describe('interactive Competing Quote Sheet', () => {
  type QState = DealState;
  function findQuoteState(match: (q: Quote) => boolean): QState {
    for (let seed = 1; seed <= 400; seed++) {
      const s = createInitial({ seed, stage: 'PRICE MATCH' });
      if (s.cur && match(s.cur.quote)) return s;
    }
    throw new Error('no matching quote state found');
  }
  it('lists suspect lines, toggles flags, and requires every defect flagged for a clean HOLD', () => {
    expect(SUSPECT_LINES).toEqual(['year', 'trim', 'equipment', 'fees', 'doc']);
    let s = findQuoteState((q) => q.kind === 'bait-fees');
    expect(quoteDefects(s.cur!.customer.target, s.cur!.quote)).toEqual(['fees']);
    s = reducer(s, { type: 'FLAG_LINE', line: 'fees' });
    expect(s.cur!.flagged).toEqual(['fees']);
    s = reducer(s, { type: 'FLAG_LINE', line: 'fees' });
    expect(s.cur!.flagged).toEqual([]);

    const missing = reducer(findQuoteState((q) => q.kind === 'bait-fees'), { type: 'STAMP', choice: 'HOLD', fast: true });
    expect(missing.cur!.stamp).toMatchObject({ ok: false, choice: 'HOLD', delta: 0 });
    expect(missing.cur!.penalty).toBe(0);
    expect(missing.csi).toBe(85);
    expect(missing.streak).toBe(1);
    expect(missing.feedback?.text).toContain('missed');

    let good = findQuoteState((q) => q.kind === 'bait-fees');
    const priceBefore = good.cur!.dealPrice;
    good = reducer(good, { type: 'FLAG_LINE', line: 'fees' });
    good = reducer(good, { type: 'STAMP', choice: 'HOLD', fast: true });
    expect(good.cur!.stamp).toMatchObject({ ok: true, choice: 'HOLD', delta: 150 });
    expect(good.cur!.spiff).toBe(150);
    expect(good.cur!.penalty).toBe(0);
    expect(good.cur!.dealPrice).toBe(priceBefore);
    expect(good.csi).toBe(94);
    expect(good.streak).toBe(2);
    expect(good.sfx?.kind).toBe('stampGood');
    expect(good.pops.map((p) => p.text)).toContain('+$150 SPIFF');
    expect(good.pops.map((p) => p.text)).toContain('STREAK x2');
  });
  it('stamps a clean MATCH green with a spiff and a bad MATCH red with a gross penalty', () => {
    const legit = findQuoteState((q) => q.correct === 'MATCH');
    expect(quoteDefects(legit.cur!.customer.target, legit.cur!.quote)).toEqual([]);
    const green = reducer(legit, { type: 'STAMP', choice: 'MATCH', fast: true });
    expect(green.cur!.stamp).toMatchObject({ ok: true, choice: 'MATCH', delta: 250 });
    expect(green.cur!.spiff).toBe(250);
    expect(green.cur!.dealPrice).toBe(legit.cur!.quote.price);
    expect(green.pops.some((p) => p.text === '+$250 SPIFF' && p.kind === 'spiff')).toBe(true);
    expect(green.csi).toBe(94);
    expect(green.streak).toBe(2);

    const bait = findQuoteState((q) => q.correct === 'HOLD');
    const red = reducer(bait, { type: 'STAMP', choice: 'MATCH' });
    expect(red.cur!.stamp).toMatchObject({ ok: false, choice: 'MATCH', delta: -150 });
    expect(red.cur!.penalty).toBe(150);
    expect(red.cur!.spiff).toBe(0);
    expect(red.cur!.dealPrice).toBe(bait.cur!.customer.target.price);
    expect(red.csi).toBe(80);
    expect(red.streak).toBe(1);
    expect(red.pops.some((p) => p.text === '-$150 GROSS')).toBe(true);
    expect(red.sfx?.kind).toBe('stampBad');
    // Once stamped, the sheet locks.
    expect(reducer(red, { type: 'FLAG_LINE', line: 'year' }).cur!.flagged).toEqual(red.cur!.flagged);
  });
  it('matches a used unit on a signed, lower, no-fee quote even though the VIN differs', () => {
    let used: QState | undefined;
    for (let seed = 1; seed <= 2000 && !used; seed++) {
      const s = createInitial({ seed, stage: 'PRICE MATCH' });
      if (s.cur?.customer.target.kind === 'used' && s.cur.quote.kind === 'legit') used = s;
    }
    expect(used).toBeDefined();
    expect(used!.cur!.quote.correct).toBe('MATCH');
    expect(used!.cur!.quote.vin).not.toBe(used!.cur!.customer.target.vin);
    expect(quoteDefects(used!.cur!.customer.target, used!.cur!.quote)).toEqual([]);
    const green = reducer(used!, { type: 'STAMP', choice: 'MATCH', fast: true });
    expect(green.cur!.stamp).toMatchObject({ ok: true, choice: 'MATCH', delta: 250 });
    expect(green.cur!.spiff).toBe(250);
    expect(green.cur!.dealPrice).toBe(used!.cur!.quote.price);
  });
  it('penalizes false flags on a clean quote and grades the pure helper', () => {
    const clean = findQuoteState((q) => q.correct === 'MATCH');
    const falseFlag = reducer(clean, { type: 'FLAG_LINE', line: 'year' });
    const mis = reducer(falseFlag, { type: 'STAMP', choice: 'MATCH' });
    expect(mis.cur!.stamp).toMatchObject({ ok: false, choice: 'MATCH', delta: 0 });
    expect(mis.cur!.penalty).toBe(0);
    expect(mis.cur!.spiff).toBe(0);
    expect(mis.pops.some((p) => p.text === 'NO SPIFF')).toBe(true);

    const c = generateShift(3)[0]!;
    const legit = makeQuote(mulberry32(1), c.target, 'legit');
    expect(gradeStamp(c.target, legit, 'MATCH', []).ok).toBe(true);
    expect(gradeStamp(c.target, legit, 'HOLD', []).penalty).toBe(100);
  });
});

describe('customer avatars and moods', () => {
  it('assigns distinct avatar indexes and gives every mood a face and micro-copy', () => {
    const seen = new Set<number>();
    for (const seed of SEEDS.slice(0, 30)) {
      for (const c of generateShift(seed)) {
        expect(c.avatar).toBeGreaterThanOrEqual(0);
        expect(c.avatar).toBeLessThan(AVATAR_COUNT);
        seen.add(c.avatar);
      }
    }
    expect(seen.size).toBeGreaterThan(1);
    expect(AVATAR_PALETTE).toHaveLength(AVATAR_COUNT);
    expect(initialsFor('Maria Alvarez')).toBe('MA');
    expect(avatarIndexFor('Maria Alvarez')).toBeLessThan(AVATAR_COUNT);
    expect(MOODS).toEqual(['Calm', 'Impatient', 'Impressed', 'Walking']);
    for (const m of MOODS) {
      expect(MOOD_FACE[m]).toBeTruthy();
      expect(MOOD_LINE[m].length).toBeGreaterThan(5);
    }
    expect(moodFor({ walked: true, mood: 'Impressed' }, 100)).toBe('Walking');
    expect(moodFor({ walked: false, mood: 'Calm' }, 20)).toBe('Impatient');
    expect(moodFor({ walked: false, mood: 'Impressed' }, 90)).toBe('Impressed');
    expect(moodFor({ walked: false, mood: 'Calm' }, 90)).toBe('Calm');
  });
  it('sets Impressed after a good answer and keeps customer lines snappy', () => {
    let s = createInitial({ seed: 3, stage: 'WALKAROUND' });
    const q = s.cur!.questions[0]!;
    s = reducer(s, { type: 'ANSWER', index: q.correct });
    expect(s.cur!.mood).toBe('Impressed');
    for (const seed of SEEDS.slice(0, 20)) {
      for (const c of generateShift(seed)) {
        expect(c.line.length).toBeLessThan(180);
        expect(c.line).toContain('here');
      }
    }
  });
});

/** Plays one customer perfectly by reading the answers out of state. */
function playPerfect(s: DealState): DealState {
  const step = (a: DealAction) => (s = reducer(s, a));
  const cur = () => s.cur!;
  step({ type: 'PICK', id: cur().customer.target.id });
  for (let i = 0; i < cur().questions.length; i++) {
    step({ type: 'ANSWER', index: cur().questions[i]!.correct });
    step({ type: 'NEXT_QUESTION' });
  }
  for (const line of quoteDefects(cur().customer.target, cur().quote)) step({ type: 'FLAG_LINE', line });
  step({ type: 'STAMP', choice: cur().quote.correct, fast: true });
  step({ type: 'TO_FI' });
  const c = cur().customer;
  step({ type: 'FI_VSC', answer: vscEligible(unitAge(c.target.kind, c.target.year, c.target.mileage)) });
  step({ type: 'FI_TIER', tier: tierFor(c.creditScore).id });
  step({ type: 'FI_TERM', term: 60 });
  step({ type: 'FI_SUBMIT' });
  step({ type: 'TO_DELIVERY' });
  return s;
}

describe('deal reducer', () => {
  it('perfect play delivers every customer, keeps CSI high and banks commission', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      let s = createInitial({ seed });
      const n = s.shift!.customers.length;
      for (let i = 0; i < n; i++) {
        s = playPerfect(s);
        expect(s.cur!.walked).toBe(false);
        expect(s.cur!.fi.result!.monthly).toBeLessThanOrEqual(s.cur!.customer.monthlyMax);
        s = reducer(s, { type: 'NEXT_CUSTOMER' });
      }
      expect(s.phase).toBe('SUMMARY');
      expect(s.csi).toBeGreaterThanOrEqual(95);
      expect(s.shift!.delivered).toBe(n);
      expect(s.shift!.delivered).toBeGreaterThanOrEqual(DAILY_QUOTA);
      expect(s.shift!.quota).toBe(DAILY_QUOTA);
      expect(s.profile.bank).toBe(s.shift!.commission);
      expect(s.profile.bank).toBeGreaterThan(0);
    }
  });
  it('wrong discovery pick docks CSI, resets streak and disables the card', () => {
    let s = createInitial({ seed: 11 });
    const wrong = s.cur!.customer.candidates.find((c) => c.id !== s.cur!.customer.target.id)!;
    s = reducer(s, { type: 'PICK', id: wrong.id });
    expect(s.csi).toBe(84);
    expect(s.streak).toBe(1);
    expect(s.stage).toBe('DISCOVERY');
    expect(s.cur!.disabled).toEqual([wrong.id]);
    expect(s.patience).toBe(82);
  });
  it('a missed walkaround answer docks CSI and comes back two customers later with a Review label', () => {
    let s = createInitial({ seed: 21, stage: 'WALKAROUND' });
    const q = s.cur!.questions[0]!;
    s = reducer(s, { type: 'ANSWER', index: (q.correct + 1) % 4 });
    expect(s.csi).toBe(85);
    expect(s.profile.review.map((r) => r.q.id)).toEqual([q.id]);
    // finish the rest of this customer quickly, then two more customers
    let guard = 0;
    while (!s.profile.review.length || s.profile.seen < 2) {
      if (++guard > 40) throw new Error('did not advance');
      if (s.phase === 'SUMMARY') break;
      s = s.cur!.walked ? reducer(s, { type: 'NEXT_CUSTOMER' }) : s.cur!.picked ? s : s;
      if (s.stage === 'DISCOVERY') s = playPerfect(s);
      else if (s.stage === 'WALKAROUND') {
        for (let i = s.cur!.qIndex; i < s.cur!.questions.length; i++) {
          if (s.cur!.answer === null) s = reducer(s, { type: 'ANSWER', index: s.cur!.questions[i]!.correct });
          s = reducer(s, { type: 'NEXT_QUESTION' });
        }
        s = reducer(s, { type: 'QUOTE', choice: s.cur!.quote.correct });
        s = reducer(s, { type: 'TO_FI' });
        const c = s.cur!.customer;
        s = [
          { type: 'FI_VSC', answer: vscEligible(unitAge(c.target.kind, c.target.year, c.target.mileage)) },
          { type: 'FI_TIER', tier: tierFor(c.creditScore).id },
          { type: 'FI_TERM', term: 60 },
          { type: 'FI_SUBMIT' },
          { type: 'TO_DELIVERY' },
        ].reduce((acc, a) => reducer(acc, a as DealAction), s);
      }
      if (s.stage === 'DELIVERY') s = reducer(s, { type: 'NEXT_CUSTOMER' });
      if (s.profile.seen >= 2) break;
    }
    expect(s.profile.seen).toBeGreaterThanOrEqual(2);
    if (s.phase === 'DEAL') expect(s.cur!.questions.some((x) => x.review && x.id === q.id)).toBe(true);
  });
  it('wrong quote decisions cost CSI and commission; patience can end a deal', () => {
    let s = createInitial({ seed: 31, stage: 'PRICE MATCH' });
    const wrong = s.cur!.quote.correct === 'MATCH' ? 'HOLD' : 'MATCH';
    s = reducer(s, { type: 'QUOTE', choice: wrong });
    expect(s.csi).toBe(80);
    expect(s.cur!.penalty).toBe(wrong === 'MATCH' ? 150 : 100);
    let w = createInitial({ seed: 31 });
    w = { ...w, patience: 10 };
    w = reducer(w, { type: 'PICK', id: w.cur!.customer.candidates.find((c) => c.id !== w.cur!.customer.target.id)!.id });
    expect(w.cur!.walked).toBe(true);
    expect(w.csi).toBe(90 - 6 - 15);
    expect(w.profile.seen).toBe(1);
  });
  it('desk upgrades: espresso slows patience loss, monitors unlock the sheet, plaque pays more', () => {
    const rich = { ...defaultProfile(), bank: 5000 };
    let s = createInitial({ seed: 31, profile: rich });
    for (const id of ['espresso', 'monitors', 'plaque'] as const) s = reducer(s, { type: 'BUY', id });
    expect(s.profile.bank).toBe(5000 - 400 - 800 - 1500);
    s = reducer(s, { type: 'START_SHIFT', seed: 31 });
    const wrong = s.cur!.customer.candidates.find((c) => c.id !== s.cur!.customer.target.id)!;
    expect(reducer(s, { type: 'PICK', id: wrong.id }).patience).toBe(100 - 18 * 0.7);
    s = reducer(s, { type: 'PICK', id: s.cur!.customer.target.id });
    expect(reducer(s, { type: 'TOGGLE_SHEET' }).cur!.sheetOpen).toBe(true);
    expect(reducer(createInitial({ seed: 31, stage: 'WALKAROUND' }), { type: 'TOGGLE_SHEET' }).cur!.sheetOpen).toBe(false);
  });
  it('garage trade-ups cost the bank and need funds', () => {
    let s = createInitial({ profile: { ...defaultProfile(), bank: 1000 } });
    expect(reducer(s, { type: 'TRADE_UP' }).profile.garageIndex).toBe(0);
    s = createInitial({ profile: { ...defaultProfile(), bank: 1500 } });
    s = reducer(s, { type: 'TRADE_UP' });
    expect(s.profile).toMatchObject({ garageIndex: 1, bank: 300 });
  });
  it('every showable vehicle exists in the catalog', () => {
    for (const v of SHOWABLE as readonly Vehicle[]) expect(findVehicle(v.id)).toBe(v);
  });
});
