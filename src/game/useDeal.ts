import { useReducer } from 'react';
import type { StageId } from '../data/stages';
import type { TabId } from '../data/tabs';
import { findVehicle } from '../data/catalog';
import type { UpgradeId } from '../data/upgrades';
import type { CameraPresetId } from '../three/cameraPresets';
import { generateShift, NEED_TEXT, satisfies } from './customers';
import { evaluateFi, unitAge, vscEligible, type FiResult, type ProductId, type Term, type TierId } from './finance';
import { buyUpgrade, defaultProfile, has, loadProfile, patienceFactor, payoutFor, queueMiss, STREAK_CAP, streakLabel, takeDueReviews, tradeUp, type Payout, type Profile } from './progression';
import { gradeStamp, makeQuote, quoteDefects, type Quote, type QuoteAction, type SuspectLine } from './quotes';
import { walkaroundQuestions } from './questions';
import { mulberry32 } from './rng';
import { advanceClock, DAILY_QUOTA, PATIENCE_DRAIN_PER_SECOND, SHIFT_END_MIN, SHIFT_START_MIN } from './shift-clock';
import type { Candidate, Customer, HudPop, Mood, Question } from './types';

export type SfxKind = 'chime' | 'buzz' | 'tick' | 'cash' | 'stampGood' | 'stampBad';

export interface Feedback {
  ok: boolean;
  text: string;
}

export interface FiState {
  vscAnswer: boolean | null;
  tier: TierId | null;
  term: Term | null;
  products: ProductId[];
  result: FiResult | null;
}

export interface StampResult {
  choice: QuoteAction;
  ok: boolean;
  /** Commission delta: spiff (positive) or penalty (negative). */
  delta: number;
  label: string;
}

export interface CurrentDeal {
  customer: Customer;
  /** Candidate ids already tried and rejected in Discovery. */
  disabled: string[];
  picked: string | null;
  questions: Question[];
  qIndex: number;
  answer: number | null;
  quote: Quote;
  /** Suspect lines flagged on the competing quote sheet. */
  flagged: SuspectLine[];
  choice: QuoteAction | null;
  stamp: StampResult | null;
  /** Spiffs earned on the quote sheet, paid out at delivery. */
  spiff: number;
  mood: Mood;
  dealPrice: number;
  fi: FiState;
  payout: Payout | null;
  walked: boolean;
  /** Commission clawed back for mistakes (quote errors). */
  penalty: number;
  sheetOpen: boolean;
}

export interface Shift {
  seed: number;
  customers: Customer[];
  index: number;
  commission: number;
  delivered: number;
  walked: number;
  startCsi: number;
  /** Cars needed for the daily quota. */
  quota: number;
}

export interface DealState {
  tab: TabId;
  cameraPreset: CameraPresetId;
  profile: Profile;
  phase: 'LOBBY' | 'DEAL' | 'SUMMARY';
  shift: Shift | null;
  cur: CurrentDeal | null;
  stage: StageId;
  /** Running Customer Satisfaction Index for the shift, 0-100. */
  csi: number;
  /** Streak multiplier level: 1x, 2x, 3x, 4 = FLOOR SHARK. */
  streak: number;
  /** Current customer's patience, 0-100. */
  patience: number;
  /** Compressed Saturday shift clock, minutes past midnight (9:00 AM -> 6:00 PM). */
  clockMin: number;
  /** Floating HUD toasts (last few). */
  pops: HudPop[];
  popSeq: number;
  fxSeq: number;
  sfx: { id: number; kind: SfxKind } | null;
  /** Candidate shown on the turntable before it is confirmed (Discovery) or a debug override. */
  previewId: string | null;
  /** Paint code for the turntable car; falls back to the first paint option of that vehicle. */
  paintCode: string;
  feedback: Feedback | null;
}

export type DealAction =
  | { type: 'SET_TAB'; tab: TabId }
  | { type: 'SET_CAMERA'; preset: CameraPresetId }
  | { type: 'SET_PAINT'; paintCode: string }
  | { type: 'PREVIEW'; id: string | null }
  | { type: 'START_SHIFT'; seed: number; forceVehicleId?: string; jump?: StageId }
  | { type: 'PICK'; id: string; fast?: boolean }
  | { type: 'ANSWER'; index: number; fast?: boolean }
  | { type: 'NEXT_QUESTION' }
  | { type: 'TOGGLE_SHEET' }
  | { type: 'FLAG_LINE'; line: SuspectLine }
  | { type: 'STAMP'; choice: QuoteAction; fast?: boolean }
  | { type: 'QUOTE'; choice: QuoteAction; fast?: boolean }
  | { type: 'TO_FI' }
  | { type: 'FI_VSC'; answer: boolean }
  | { type: 'FI_TIER'; tier: TierId }
  | { type: 'FI_TERM'; term: Term }
  | { type: 'FI_PRODUCT'; id: ProductId }
  | { type: 'FI_SUBMIT'; fast?: boolean }
  | { type: 'TO_DELIVERY' }
  | { type: 'NEXT_CUSTOMER' }
  | { type: 'TO_LOBBY' }
  | { type: 'TICK'; seconds: number }
  | { type: 'BUY'; id: UpgradeId }
  | { type: 'TRADE_UP' }
  | { type: 'GARAGE_PAINT'; code: string }
  | { type: 'RESET_PROGRESS' };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export interface InitOptions {
  profile?: Profile;
  vehicle?: string;
  paint?: string;
  camera?: CameraPresetId;
  seed?: number;
  stage?: StageId;
}

export function createInitial(o: InitOptions = {}): DealState {
  const base: DealState = {
    tab: 'Showroom',
    cameraPreset: o.camera ?? 'hero',
    profile: o.profile ?? defaultProfile(),
    phase: 'LOBBY',
    shift: null,
    cur: null,
    stage: 'DISCOVERY',
    csi: 90,
    streak: 1,
    patience: 100,
    clockMin: SHIFT_START_MIN,
    pops: [],
    popSeq: 0,
    fxSeq: 0,
    sfx: null,
    previewId: o.vehicle && findVehicle(o.vehicle) ? o.vehicle : null,
    paintCode: o.paint ?? '',
    feedback: null,
  };
  if (o.seed === undefined) return base;
  const started = reducer(base, { type: 'START_SHIFT', seed: o.seed, forceVehicleId: o.vehicle, jump: o.stage });
  // Dev hook: an explicit ?paint= wins over the customer's stocked color.
  return o.paint ? { ...started, paintCode: o.paint } : started;
}

function buildDeal(s: DealState, customers: Customer[], index: number, seed: number): CurrentDeal {
  const customer = customers[index] as Customer;
  const r = mulberry32(seed * 1009 + index * 31 + 7);
  const { due } = takeDueReviews(s.profile);
  const t = customer.target;
  return {
    customer,
    disabled: [],
    picked: null,
    questions: walkaroundQuestions(r, t, 3, due, customer.lotReality),
    qIndex: 0,
    answer: null,
    quote: makeQuote(r, t),
    flagged: [],
    choice: null,
    stamp: null,
    spiff: 0,
    mood: 'Calm',
    dealPrice: t.price,
    fi: { vscAnswer: null, tier: null, term: null, products: [], result: null },
    payout: null,
    walked: false,
    penalty: 0,
    sheetOpen: false,
  };
}

/** Consume the reviews that buildDeal just injected. */
function startCustomer(s: DealState, shift: Shift): DealState {
  const { profile } = takeDueReviews(s.profile);
  const cur = buildDeal(s, shift.customers, shift.index, shift.seed);
  return { ...s, profile, shift, cur, stage: 'DISCOVERY', patience: 100, feedback: null, previewId: null, paintCode: '', pops: [], phase: 'DEAL', tab: 'Showroom' };
}

const upCur = (s: DealState, patch: Partial<CurrentDeal>): DealState => (s.cur ? { ...s, cur: { ...s.cur, ...patch } } : s);

interface PopSpec {
  text: string;
  kind: HudPop['kind'];
}

interface OutcomeOpts {
  ok: boolean;
  csi: number;
  drain: number;
  text: string;
  resetStreak?: boolean;
  /** Fast, accurate action bumps the combo multiplier by one level. */
  fast?: boolean;
  pops?: PopSpec[];
  sfx?: SfxKind;
}

/** Apply a scored action: CSI, streak, patience, pops, sound, feedback. Walks the customer out when patience hits 0. */
function outcome(s: DealState, o: OutcomeOpts): DealState {
  const stats = { ...s.profile.stats, correct: s.profile.stats.correct + (o.ok ? 1 : 0), wrong: s.profile.stats.wrong + (o.ok ? 0 : 1) };
  const okStreak = o.ok && !o.resetStreak;
  const streak = okStreak ? (o.fast ? Math.min(STREAK_CAP, s.streak + 1) : s.streak) : 1;
  let popSeq = s.popSeq;
  let pops = s.pops;
  for (const p of o.pops ?? []) {
    popSeq += 1;
    const pop: HudPop = { id: popSeq, text: p.text, kind: p.kind };
    pops = [...pops, pop].slice(-3);
  }
  if (okStreak && o.fast && streak > s.streak) {
    popSeq += 1;
    const spop: HudPop = { id: popSeq, text: `STREAK ${streakLabel(streak)}`, kind: 'streak' };
    pops = [...pops, spop].slice(-3);
  }
  const fxSeq = s.fxSeq + 1;
  const patience = s.patience - o.drain * patienceFactor(s.profile);
  const mood: Mood = o.ok ? 'Impressed' : patience <= 40 ? 'Impatient' : 'Calm';
  let next: DealState = {
    ...s,
    csi: clamp(s.csi + o.csi, 0, 100),
    streak,
    patience,
    profile: { ...s.profile, stats },
    cur: s.cur ? { ...s.cur, mood } : s.cur,
    pops,
    popSeq,
    fxSeq,
    sfx: { id: fxSeq, kind: o.sfx ?? (o.ok ? 'chime' : 'buzz') },
    feedback: { ok: o.ok, text: o.text },
  };
  if (next.patience <= 0 && next.cur && !next.cur.walked) next = walkOut(next);
  return next;
}

function walkOut(s: DealState): DealState {
  if (!s.cur || !s.shift) return s;
  const shift = { ...s.shift, walked: s.shift.walked + 1 };
  const popSeq = s.popSeq + 1;
  const fxSeq = s.fxSeq + 1;
  const outPop: HudPop = { id: popSeq, text: '-15 CSI', kind: 'bad' };
  return {
    ...s,
    patience: 0,
    csi: clamp(s.csi - 15, 0, 100),
    streak: 1,
    shift,
    cur: { ...s.cur, walked: true, mood: 'Walking' },
    profile: { ...s.profile, seen: s.profile.seen + 1, stats: { ...s.profile.stats, walked: s.profile.stats.walked + 1 } },
    pops: [...s.pops, outPop].slice(-3),
    popSeq,
    fxSeq,
    sfx: { id: fxSeq, kind: 'buzz' },
    feedback: { ok: false, text: `${s.cur.customer.name} ran out of patience and walked. CSI -15.` },
  };
}

/** Finishing a stage costs a little patience (the customer's time). */
const advance = (s: DealState, stage: StageId): DealState => {
  const next: DealState = { ...s, stage, feedback: null, patience: s.patience - 4 * patienceFactor(s.profile) };
  return next.patience <= 0 && next.cur && !next.cur.walked ? walkOut(next) : next;
};

/** Grade and slam a stamp on the competing quote sheet. */
function applyStamp(s: DealState, choice: QuoteAction, fast?: boolean): DealState {
  const cur = s.cur;
  if (!cur || s.stage !== 'PRICE MATCH' || cur.choice !== null || cur.walked) return s;
  const q = cur.quote;
  const ours = cur.customer.target;
  const grade = gradeStamp(ours, q, choice, cur.flagged);
  const matched = grade.ok && choice === 'MATCH';
  const delta = grade.ok ? grade.spiff : grade.penalty > 0 ? -grade.penalty : 0;
  const label = choice === 'MATCH' ? 'MATCH PRICE' : 'HOLD FIXED PRICE';
  const stamp: StampResult = { choice, ok: grade.ok, delta, label };
  const next = upCur(s, {
    choice,
    dealPrice: matched ? q.price : cur.dealPrice,
    penalty: cur.penalty + grade.penalty,
    spiff: cur.spiff + grade.spiff,
    stamp,
  });
  const pop: PopSpec = grade.ok
    ? { text: `+$${grade.spiff} SPIFF`, kind: 'spiff' }
    : grade.penalty > 0
      ? { text: `-$${grade.penalty} GROSS`, kind: 'bad' }
      : { text: 'NO SPIFF', kind: 'bad' };
  return outcome(next, {
    ok: grade.ok,
    csi: grade.ok ? 4 : grade.penalty > 0 ? -10 : -5,
    drain: grade.ok ? 0 : 20,
    text: grade.reason,
    fast,
    pops: [pop],
    sfx: grade.ok ? 'stampGood' : 'stampBad',
  });
}

function closeShift(s: DealState): DealState {
  if (!s.shift) return s;
  const shift = s.shift;
  const stats = { ...s.profile.stats, shifts: s.profile.stats.shifts + 1, best: Math.max(s.profile.stats.best, shift.commission) };
  return {
    ...s,
    clockMin: SHIFT_END_MIN,
    phase: 'SUMMARY',
    cur: null,
    stage: 'DISCOVERY',
    feedback: null,
    previewId: null,
    profile: { ...s.profile, stats },
  };
}

export function reducer(s: DealState, a: DealAction): DealState {
  switch (a.type) {
    case 'SET_TAB':
      return { ...s, tab: a.tab };
    case 'SET_CAMERA':
      return { ...s, cameraPreset: a.preset };
    case 'SET_PAINT':
      return { ...s, paintCode: a.paintCode };
    case 'PREVIEW':
      return { ...s, previewId: a.id };
    case 'START_SHIFT': {
      const customers = generateShift(a.seed, a.forceVehicleId ? { forceVehicleId: a.forceVehicleId } : {});
      const shift: Shift = { seed: a.seed, customers, index: 0, commission: 0, delivered: 0, walked: 0, startCsi: 90, quota: DAILY_QUOTA };
      let next = startCustomer({ ...s, csi: 90, streak: 1, clockMin: SHIFT_START_MIN, pops: [], sfx: null, feedback: null }, shift);
      if (a.jump && a.jump !== 'DISCOVERY' && next.cur) {
        const t = next.cur.customer.target;
        next = { ...next, stage: a.jump, cur: { ...next.cur, picked: t.id } };
      }
      return next;
    }
    case 'PICK': {
      const cur = s.cur;
      if (!cur || s.stage !== 'DISCOVERY' || cur.walked || cur.disabled.includes(a.id)) return s;
      const cand = cur.customer.candidates.find((c) => c.id === a.id);
      if (!cand) return s;
      if (a.id === cur.customer.target.id) {
        const next = outcome(upCur(s, { picked: a.id }), { ok: true, csi: 3, drain: 0, fast: a.fast, text: 'Boom. Perfect fit: budget and every need.', pops: [{ text: '+3 CSI', kind: 'good' }] });
        return advance({ ...next, previewId: null }, 'WALKAROUND');
      }
      const why = describeMiss(cand, cur.customer);
      return outcome(upCur(s, { disabled: [...cur.disabled, a.id] }), { ok: false, csi: -6, drain: 18, text: `Nope. ${why}`, pops: [{ text: '-6 CSI', kind: 'bad' }] });
    }
    case 'ANSWER': {
      const cur = s.cur;
      if (!cur || s.stage !== 'WALKAROUND' || cur.answer !== null || cur.walked) return s;
      const q = cur.questions[cur.qIndex];
      if (!q) return s;
      const ok = a.index === q.correct;
      let next = upCur(s, { answer: a.index });
      if (!ok) next = { ...next, profile: queueMiss(next.profile, q) };
      // A right Lot Reality answer keeps CSI flat (no loss); it still counts as a correct answer.
      const csi = ok ? (q.kind === 'lot_reality' ? 0 : 2) : -5;
      return outcome(next, {
        ok,
        csi,
        drain: ok ? 0 : 12,
        fast: a.fast,
        text: ok ? `Nailed it. ${q.explain}` : `Ouch. ${q.explain} This one comes back in 2 customers.`,
        pops: [{ text: csi > 0 ? `+${csi} CSI` : ok ? 'CLEAN PIVOT' : '-5 CSI', kind: ok ? 'good' : 'bad' }],
      });
    }
    case 'NEXT_QUESTION': {
      const cur = s.cur;
      if (!cur || cur.answer === null || cur.walked) return s;
      if (cur.qIndex + 1 < cur.questions.length) return { ...upCur(s, { qIndex: cur.qIndex + 1, answer: null }), feedback: null };
      return advance(upCur(s, { answer: null }), 'PRICE MATCH');
    }
    case 'TOGGLE_SHEET':
      if (!s.cur || !has(s.profile, 'monitors')) return s;
      return s.cur.sheetOpen ? upCur(s, { sheetOpen: false }) : { ...upCur(s, { sheetOpen: true }), patience: s.patience - 3 * patienceFactor(s.profile) };
    case 'FLAG_LINE': {
      const cur = s.cur;
      if (!cur || s.stage !== 'PRICE MATCH' || cur.choice !== null || cur.walked) return s;
      const flagged = cur.flagged.includes(a.line) ? cur.flagged.filter((x) => x !== a.line) : [...cur.flagged, a.line];
      return upCur(s, { flagged });
    }
    case 'STAMP':
      return applyStamp(s, a.choice, a.fast);
    case 'QUOTE': {
      // Legacy direct stamp: auto-flags every defect so old scripts and tests keep working.
      const cur = s.cur;
      if (!cur || s.stage !== 'PRICE MATCH' || cur.choice !== null || cur.walked) return s;
      const auto = upCur(s, { flagged: quoteDefects(cur.customer.target, cur.quote) });
      return applyStamp(auto, a.choice, a.fast);
    }
    case 'TO_FI':
      return s.cur?.choice && !s.cur.walked ? advance(s, 'F&I') : s;
    case 'FI_VSC':
      return s.cur && !s.cur.fi.result ? upCur(s, { fi: { ...s.cur.fi, vscAnswer: a.answer, products: a.answer ? s.cur.fi.products : s.cur.fi.products.filter((p) => p !== 'VSC') } }) : s;
    case 'FI_TIER':
      return s.cur && !s.cur.fi.result ? upCur(s, { fi: { ...s.cur.fi, tier: a.tier } }) : s;
    case 'FI_TERM':
      return s.cur && !s.cur.fi.result ? upCur(s, { fi: { ...s.cur.fi, term: a.term } }) : s;
    case 'FI_PRODUCT': {
      const cur = s.cur;
      if (!cur || cur.fi.result) return s;
      if (a.id === 'VSC' && !cur.fi.vscAnswer) return s;
      const has2 = cur.fi.products.includes(a.id);
      return upCur(s, { fi: { ...cur.fi, products: has2 ? cur.fi.products.filter((p) => p !== a.id) : [...cur.fi.products, a.id] } });
    }
    case 'FI_SUBMIT': {
      const cur = s.cur;
      if (!cur || s.stage !== 'F&I' || cur.fi.result || cur.walked) return s;
      const { vscAnswer, tier, term, products } = cur.fi;
      if (vscAnswer === null || !tier || !term) return s;
      const t = cur.customer.target;
      const unit = unitAge(t.kind, t.year, t.mileage);
      const res = evaluateFi(cur.customer, { price: cur.dealPrice, used: t.kind === 'used', tier, term, products, vscOffered: vscAnswer, unit });
      const answerOk = vscAnswer === vscEligible(unit);
      const csi = res.csiDelta + (answerOk ? 2 : -5);
      const notes = [...res.notes, answerOk ? 'VSC eligibility call was right.' : `Eligibility call was wrong: Honda Care VSC is ${vscEligible(unit) ? '' : 'not '}available on this unit.`];
      const ok = res.csiDelta >= 0 && answerOk;
      const next = upCur(s, { fi: { ...cur.fi, result: res } });
      return outcome(next, {
        ok,
        csi,
        drain: ok ? 0 : 15,
        resetStreak: res.resetStreak || !answerOk,
        fast: a.fast,
        text: `$${res.monthly.toFixed(0)}/mo at ${res.apr}% for ${term} mo. ${notes.join(' ')}`,
        pops: [{ text: csi > 0 ? `+${csi} CSI` : `${csi} CSI`, kind: ok ? 'good' : 'bad' }],
      });
    }
    case 'TO_DELIVERY': {
      const cur = s.cur;
      if (!cur?.fi.result || !s.shift || cur.walked) return s;
      const payout = payoutFor({ used: cur.customer.type === 'used', products: cur.fi.products.length, csi: s.csi, streak: s.streak, plaque: has(s.profile, 'plaque'), penalty: cur.penalty, spiff: cur.spiff });
      const shift = { ...s.shift, commission: s.shift.commission + payout.total, delivered: s.shift.delivered + 1 };
      const profile: Profile = { ...s.profile, bank: s.profile.bank + payout.total, seen: s.profile.seen + 1, stats: { ...s.profile.stats, delivered: s.profile.stats.delivered + 1 } };
      const base = s.patience > 4 * patienceFactor(s.profile) ? advance(s, 'DELIVERY') : { ...s, stage: 'DELIVERY' as StageId };
      const popSeq = s.popSeq + 1;
      const fxSeq = s.fxSeq + 1;
      const payPop: HudPop = { id: popSeq, text: `+$${payout.total} PAYOUT`, kind: 'cash' };
      return {
        ...base,
        patience: s.patience,
        shift,
        profile,
        cur: { ...cur, payout, mood: 'Impressed' },
        feedback: { ok: true, text: `Keys handed over. ${cur.customer.name.split(' ')[0]} grins for the survey.` },
        pops: [...s.pops, payPop].slice(-3),
        popSeq,
        fxSeq,
        sfx: { id: fxSeq, kind: 'cash' },
      };
    }
    case 'NEXT_CUSTOMER': {
      const shift = s.shift;
      if (!shift) return s;
      if (shift.index + 1 < shift.customers.length) return startCustomer(s, { ...shift, index: shift.index + 1 });
      const stats = { ...s.profile.stats, shifts: s.profile.stats.shifts + 1, best: Math.max(s.profile.stats.best, shift.commission) };
      return { ...s, phase: 'SUMMARY', profile: { ...s.profile, stats }, feedback: null };
    }
    case 'TO_LOBBY':
      return { ...s, phase: 'LOBBY', shift: null, cur: null, stage: 'DISCOVERY', feedback: null, previewId: null, paintCode: '', patience: 100, clockMin: SHIFT_START_MIN, pops: [], sfx: null };
    case 'TICK': {
      if (s.phase !== 'DEAL' || !s.shift || s.stage === 'DELIVERY') return s;
      const clockMin = advanceClock(s.clockMin, a.seconds);
      let next: DealState = { ...s, clockMin };
      if (next.cur && !next.cur.walked) {
        const patience = s.patience - Math.max(0, a.seconds) * PATIENCE_DRAIN_PER_SECOND * patienceFactor(s.profile);
        next = { ...next, patience };
        if (next.patience < 40 && next.cur && next.cur.mood !== 'Impatient') next = upCur(next, { mood: 'Impatient' });
        if (next.patience <= 0) next = walkOut(next);
      }
      if (clockMin >= SHIFT_END_MIN) return closeShift(next);
      return next;
    }
    case 'BUY':
      return { ...s, profile: buyUpgrade(s.profile, a.id) };
    case 'TRADE_UP':
      return { ...s, profile: tradeUp(s.profile) };
    case 'GARAGE_PAINT':
      return { ...s, profile: { ...s.profile, garagePaint: a.code } };
    case 'RESET_PROGRESS':
      return { ...s, profile: defaultProfile(), phase: 'LOBBY', shift: null, cur: null, stage: 'DISCOVERY', feedback: null, clockMin: SHIFT_START_MIN, pops: [], sfx: null };
  }
}

/** Why a Discovery card is wrong, in plain words for the feedback toast. */
export function describeMiss(c: Candidate, cust: Pick<Customer, 'budget' | 'needs'>): string {
  const bits: string[] = [];
  if (c.price > cust.budget) bits.push(`$${c.price.toLocaleString('en-US')} is over the $${cust.budget.toLocaleString('en-US')} budget`);
  for (const n of cust.needs) if (!satisfies(n, c)) bits.push(`they ${NEED_TEXT[n]} (this one does not)`);
  return bits.length ? `${bits.join('; ')}.` : 'it does not fit.';
}

export function useDeal(init?: InitOptions) {
  return useReducer(reducer, init, (i) => createInitial({ profile: loadProfile(), ...i }));
}
