import { useReducer } from 'react';
import { STAGES, type StageId, stageIndex } from '../data/stages';
import type { TabId } from '../data/tabs';

export interface DealState {
  tab: TabId;
  stage: StageId;
  /** Customer Satisfaction Index, 0-100. */
  csi: number;
  /** Streak multiplier, 1.0 and up. */
  streak: number;
  /** Commission banked this shift, in whole dollars. */
  commission: number;
}

export type DealAction =
  | { type: 'SET_TAB'; tab: TabId }
  | { type: 'SET_STAGE'; stage: StageId }
  | { type: 'ADVANCE' }
  | { type: 'BACK' }
  | { type: 'TEST_WIN' }
  | { type: 'TEST_MISS' }
  | { type: 'RESET' };

export const initialDeal: DealState = {
  tab: 'Showroom',
  stage: 'DISCOVERY',
  csi: 90,
  streak: 1,
  commission: 0,
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function reducer(s: DealState, a: DealAction): DealState {
  switch (a.type) {
    case 'SET_TAB':
      return { ...s, tab: a.tab };
    case 'SET_STAGE':
      return { ...s, stage: a.stage };
    case 'ADVANCE': {
      const next = STAGES[stageIndex(s.stage) + 1];
      return next ? { ...s, stage: next } : s;
    }
    case 'BACK': {
      const prev = STAGES[stageIndex(s.stage) - 1];
      return prev ? { ...s, stage: prev } : s;
    }
    // Placeholder scoring so the HUD can be exercised before real game rules exist.
    case 'TEST_WIN':
      return {
        ...s,
        csi: clamp(s.csi + 2, 0, 100),
        streak: Math.round((s.streak + 0.25) * 100) / 100,
        commission: s.commission + Math.round(100 * s.streak),
      };
    case 'TEST_MISS':
      return { ...s, csi: clamp(s.csi - 5, 0, 100), streak: 1 };
    case 'RESET':
      return initialDeal;
  }
}

export function useDeal() {
  return useReducer(reducer, initialDeal);
}
