import { pick, type Rng } from './rng';

/**
 * "Lot Reality" customers ask for a 2027 Honda model that does not exist because the model was
 * paused or discontinued after 2026. The player must identify that fact and pivot to remaining
 * 2026 stock or a 2027 alternative. Pure data + selection; no DOM or storage.
 */
export type LotRealityStatus = 'paused_after_2026' | 'discontinued_after_2026';
export type LotRealityModel = 'Civic Si' | 'Prologue' | 'Ridgeline';

export interface LotReality {
  requestedYear: 2027;
  requestedModel: LotRealityModel;
  status: LotRealityStatus;
  statusLabel: string;
  prompt: string;
  correct: string;
  wrong: [string, string, string];
  explain: string;
  /** Catalog ids that are valid pivots: remaining 2026 stock and 2027 alternatives. */
  pivotIds: string[];
}

export const LOT_REALITY_SCENARIOS: readonly LotReality[] = [
  {
    requestedYear: 2027,
    requestedModel: 'Civic Si',
    status: 'paused_after_2026',
    statusLabel: 'Paused after 2026',
    prompt: 'A customer asks for a 2027 Civic Si. What is the right move?',
    correct: 'Explain that Civic Si is paused after 2026, then pivot to a remaining 2026 Si or a 2027 Civic Type R or Prelude Hybrid',
    wrong: [
      'Promise a 2027 Civic Si order for next month',
      'Say the Civic Si is gone forever and refuse to show any alternative',
      'Show a 2027 Civic Sedan LX as if it were a Civic Si',
    ],
    explain: 'Honda paused Civic Si after 2026: there is no 2027 Civic Si. Pivot cleanly to a remaining 2026 Si or a 2027 alternative such as the Civic Type R or Prelude Hybrid.',
    pivotIds: ['2026-civic-si', '2027-civic-type-r', '2027-prelude-hybrid'],
  },
  {
    requestedYear: 2027,
    requestedModel: 'Prologue',
    status: 'discontinued_after_2026',
    statusLabel: 'Discontinued after 2026',
    prompt: 'A customer asks for a 2027 Prologue. What is the right move?',
    correct: 'Explain that Prologue is discontinued after 2026, then pivot to a remaining 2026 Prologue or a 2027 CR-V or HR-V alternative',
    wrong: [
      'Promise a 2027 Prologue order for next month',
      'Say the Prologue never existed and change the subject',
      'Show a 2027 Accord as if it were a Prologue',
    ],
    explain: 'The Prologue EV was discontinued after 2026: there is no 2027 Prologue. Pivot cleanly to a remaining 2026 Prologue or a 2027 SUV alternative such as the CR-V Hybrid or HR-V.',
    pivotIds: ['2026-prologue-ex', '2026-prologue-touring', '2027-cr-v-sport-touring-hybrid', '2027-hr-v-ex-l-awd'],
  },
  {
    requestedYear: 2027,
    requestedModel: 'Ridgeline',
    status: 'discontinued_after_2026',
    statusLabel: 'Discontinued after 2026',
    prompt: 'A customer asks for a 2027 Ridgeline. What is the right move?',
    correct: 'Explain that Ridgeline is discontinued after 2026, then pivot to a remaining 2026 Ridgeline or a 2027 Passport or Pilot alternative',
    wrong: [
      'Promise a 2027 Ridgeline order for next month',
      'Say Honda stopped making trucks and end the conversation',
      'Show a 2027 HR-V as if it were a Ridgeline',
    ],
    explain: 'The Ridgeline was discontinued after 2026: there is no 2027 Ridgeline. Pivot cleanly to a remaining 2026 Ridgeline or a 2027 truck-like alternative such as the Passport or Pilot.',
    pivotIds: ['2026-ridgeline-sport', '2026-ridgeline-rtl', '2027-passport-trailsport', '2027-passport-rtl-towing'],
  },
];

export const pickLotReality = (r: Rng): LotReality => pick(r, LOT_REALITY_SCENARIOS);
