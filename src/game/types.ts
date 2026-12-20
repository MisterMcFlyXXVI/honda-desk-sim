import type { LotReality } from './lot-reality';
import type { Rng } from './rng';

export type Need = 'towing' | 'efficiency' | 'family' | 'leather' | 'awd' | 'hybrid' | 'lowmiles' | 'recent' | 'sedan';
export type CreditTier = 'A' | 'B' | 'C' | 'D';
export type UsedModel = 'CR-V' | 'Civic' | 'Passport';

/** Customer mood shown on the avatar badge. */
export type Mood = 'Calm' | 'Impatient' | 'Impressed' | 'Walking';

/** Floating HUD toast pop. */
export interface HudPop {
  id: number;
  text: string;
  kind: 'good' | 'bad' | 'spiff' | 'streak' | 'cash';
}

/** One unit on the lot: a new catalog vehicle or a used Honda. */
export interface Candidate {
  id: string;
  kind: 'new' | 'used';
  year: number;
  model: string;
  trim: string;
  /** Short card title, e.g. "2027 CR-V EX-L". */
  label: string;
  /** Card subtitle, e.g. "AWD · 1,000 lb tow" or "41,200 mi". */
  sub: string;
  /** Fixed price, whole dollars (new = catalog MSRP; used = training estimate). */
  price: number;
  mileage: number;
  vin: string;
  options: string[];
  /** Catalog vehicle drawn on the turntable (for used units: the closest current model). */
  standInId: string;
  paintCode: string;
}

export interface Customer {
  id: string;
  name: string;
  /** Deterministic avatar palette index (0-5). */
  avatar: number;
  type: 'new' | 'used';
  needs: Need[];
  budget: number;
  credit: CreditTier;
  creditScore: number;
  cashDown: number;
  /** Highest monthly payment they will accept (training estimate). */
  monthlyMax: number;
  target: Candidate;
  /** Target + 3 distractors, shuffled. Exactly one fits budget + needs. */
  candidates: Candidate[];
  line: string;
  /** Present on occasional "Lot Reality" customers asking for a paused/discontinued 2027 model. */
  lotReality?: LotReality;
}

export interface Question {
  id: string;
  kind: string;
  prompt: string;
  choices: string[];
  correct: number;
  explain: string;
  /** Set when this is a previously missed question coming back. */
  review?: boolean;
}

export type RngFactory = (seed: number) => Rng;
