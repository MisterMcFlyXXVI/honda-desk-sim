import { CATALOG, findVehicle, type Vehicle } from '../data/catalog';
import { USED_FACTS } from '../data/used-facts';
import { comb, SHOWABLE } from './customers';
import type { LotReality } from './lot-reality';
import { shuffle, type Rng } from './rng';
import type { Candidate, Question } from './types';

const FAKE_SENSING = ['Autonomous Level-4 Self-Driving Mode', 'Infrared Night Vision Assist', 'Hands-Free Automated Valet Parking', 'Rear-Seat Collision Autopilot'];

function make(r: Rng, id: string, kind: string, prompt: string, correct: string, wrong: string[], explain: string): Question {
  const all = shuffle(r, [correct, ...wrong.slice(0, 3)]);
  return { id, kind, prompt, choices: all, correct: all.indexOf(correct), explain };
}

const uniqNums = (r: Rng, correct: number, offsets: number[], min = 1): number[] => {
  const set = new Set<number>();
  for (const o of shuffle(r, offsets)) {
    const v = correct + o;
    if (v !== correct && v >= min) set.add(v);
    if (set.size === 3) break;
  }
  return [...set];
};

const deltaItems = (v: Vehicle) => v.features.delta_from_prior_year.split('; ').map((s) => s.trim()).filter((s) => s.length > 0 && s.length <= 110);

/** Features that a trim ladder already carries: every upgrade of a trim at or below this MSRP in the same model/year/body. */
function inheritedUpgrades(v: Vehicle): Set<string> {
  const s = new Set<string>();
  for (const o of CATALOG)
    if (o.model === v.model && o.year === v.year && o.body_style === v.body_style && o.msrp_estimate <= v.msrp_estimate) for (const u of o.features.key_upgrades_over_prior_trim) s.add(u);
  return s;
}

/** All question builders for a new catalog vehicle. Every correct answer is read from the catalog. */
export function newVehicleQuestions(r: Rng, v: Vehicle): Question[] {
  const name = `${v.year} ${v.model} ${v.trim}`;
  const out: Question[] = [];
  const p = v.powertrain;
  out.push(make(r, `${v.id}:hp`, 'horsepower', `How much horsepower does the ${name} make?`, `${p.horsepower} hp`, uniqNums(r, p.horsepower, [-40, -25, -10, 10, 20, 35]).map((n) => `${n} hp`), `Catalog rating: ${p.horsepower} hp / ${p.torque_lb_ft} lb-ft.`));
  const tows = [0, 1000, 1500, 3500, 5000];
  out.push(
    make(r, `${v.id}:tow`, 'towing', `What is the maximum towing capacity of the ${name}?`, p.towing_lbs === 0 ? 'Not rated for towing' : `${p.towing_lbs.toLocaleString('en-US')} lb`, tows.filter((t) => t !== p.towing_lbs).map((t) => (t === 0 ? 'Not rated for towing' : `${t.toLocaleString('en-US')} lb`)), `Catalog towing rating: ${p.towing_lbs.toLocaleString('en-US')} lb.`),
  );
  const c = comb(v);
  out.push(make(r, `${v.id}:mpg`, 'mpg', `What is the combined EPA mpg of the ${name}?`, `${c} mpg`, uniqNums(r, c, [-8, -5, -3, 3, 6, 9]).map((n) => `${n} mpg`), `EPA city/hwy/comb: ${p.mpg_city_hwy_comb.join('/')}.`));
  const sensing = v.features.honda_sensing;
  if (sensing.length > 0) {
    const item = sensing[Math.floor(r() * sensing.length)] as string;
    out.push(make(r, `${v.id}:sensing`, 'honda_sensing', `Which of these is part of Honda Sensing on the ${name}?`, item, shuffle(r, FAKE_SENSING).slice(0, 3), `Honda Sensing on this trim: ${sensing.length} features including ${item}.`));
  }
  const ups = v.features.key_upgrades_over_prior_trim;
  if (ups.length > 0) {
    const have = inheritedUpgrades(v);
    const pool = new Set<string>();
    for (const o of CATALOG) if (o.model === v.model && o.year === v.year && o.body_style === v.body_style && o.msrp_estimate > v.msrp_estimate) for (const u of o.features.key_upgrades_over_prior_trim) if (!have.has(u) && !v.features.honda_sensing.includes(u)) pool.add(u);
    const wrong = shuffle(r, [...pool]).slice(0, 3);
    if (wrong.length === 3) {
      const item = ups[Math.floor(r() * ups.length)] as string;
      out.push(make(r, `${v.id}:upgrade`, 'key_upgrades', `Which of these does the ${name} add over the next trim down?`, item, wrong, `New on the ${v.trim}: ${ups.length} upgrades, including ${item}.`));
    }
  }
  if (v.year === 2027) {
    const mine = deltaItems(v);
    if (mine.length > 0) {
      const item = mine[Math.floor(r() * mine.length)] as string;
      const others = new Set<string>();
      for (const o of SHOWABLE) if (o.id !== v.id && o.model !== v.model) for (const d of deltaItems(o)) if (!mine.includes(d)) others.add(d);
      const wrong = shuffle(r, [...others]).slice(0, 3);
      if (wrong.length === 3) out.push(make(r, `${v.id}:delta`, 'delta_from_prior_year', `Which change is true for the ${name} versus its 2026 version?`, item, wrong, `2027 vs 2026: ${v.features.delta_from_prior_year}`));
    }
  }
  return out;
}

export function usedQuestions(r: Rng, c: Candidate): Question[] {
  return USED_FACTS.filter((f) => f.model === c.model && f.year === c.year).map((f, i) => make(r, `used:${f.model}:${f.year}:${i}`, 'used_fact', f.prompt, f.correct, f.wrong.slice(), f.explain));
}

/** "Lot Reality" question: identify the paused/discontinued 2027 model and pivot cleanly. */
export function lotRealityQuestion(r: Rng, lr: LotReality): Question {
  return make(r, `lot-reality:${lr.requestedModel}`, 'lot_reality', lr.prompt, lr.correct, lr.wrong.slice(), lr.explain);
}

/** Questions for a customer's unit. `want` of them, optionally led by due review questions (and a Lot Reality question). */
export function walkaroundQuestions(r: Rng, unit: Candidate, want: number, reviews: Question[], lotReality?: LotReality): Question[] {
  const pool = unit.kind === 'new' ? newVehicleQuestions(r, findVehicle(unit.id) as Vehicle) : usedQuestions(r, unit);
  const lot = lotReality ? [lotRealityQuestion(r, lotReality)] : [];
  const lead = [...lot, ...reviews.slice(0, 2).map((q) => ({ ...q, review: true }))];
  const fresh = shuffle(r, pool).filter((q) => !lead.some((x) => x.id === q.id));
  return [...lead, ...fresh.slice(0, Math.max(want, 1))].slice(0, Math.max(want, lead.length));
}
