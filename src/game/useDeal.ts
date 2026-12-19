import { useReducer } from 'react';
import { STAGES, type StageId, stageIndex } from '../data/stages';
import type { TabId } from '../data/tabs';
import { CATALOG, findVehicle } from '../data/catalog';
import type { CameraPresetId } from '../three/cameraPresets';

export interface DealState {
  tab: TabId;
  stage: StageId;
  /** Customer Satisfaction Index, 0-100. */
  csi: number;
  /** Streak multiplier, 1.0 and up. */
  streak: number;
  /** Commission banked this shift, in whole dollars. */
  commission: number;
  /** Catalog id of the vehicle on the turntable (src/data/honda-catalog.json). */
  vehicleId: string;
  /** Honda paint code of the selected color; always one of the vehicle's paint_options. */
  paintCode: string;
  cameraPreset: CameraPresetId;
}

export type DealAction =
  | { type: 'SET_TAB'; tab: TabId }
  | { type: 'SET_STAGE'; stage: StageId }
  | { type: 'SET_VEHICLE'; vehicleId: string }
  | { type: 'SET_PAINT'; paintCode: string }
  | { type: 'SET_CAMERA'; preset: CameraPresetId }
  | { type: 'ADVANCE' }
  | { type: 'BACK' }
  | { type: 'TEST_WIN' }
  | { type: 'TEST_MISS' }
  | { type: 'RESET' };

const DEFAULT_VEHICLE = findVehicle('2027-cr-v-trailsport-hybrid') ?? CATALOG[0];

export const initialDeal: DealState = {
  tab: 'Showroom',
  stage: 'DISCOVERY',
  csi: 90,
  streak: 1,
  commission: 0,
  vehicleId: DEFAULT_VEHICLE?.id ?? '',
  paintCode: DEFAULT_VEHICLE?.visuals.paint_options[0]?.code ?? '',
  cameraPreset: 'hero',
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function reducer(s: DealState, a: DealAction): DealState {
  switch (a.type) {
    case 'SET_TAB':
      return { ...s, tab: a.tab };
    case 'SET_STAGE':
      return { ...s, stage: a.stage };
    case 'SET_VEHICLE': {
      const v = findVehicle(a.vehicleId);
      if (!v) return s;
      const keep = v.visuals.paint_options.some((p) => p.code === s.paintCode);
      return { ...s, vehicleId: v.id, paintCode: keep ? s.paintCode : (v.visuals.paint_options[0]?.code ?? s.paintCode) };
    }
    case 'SET_PAINT':
      return findVehicle(s.vehicleId)?.visuals.paint_options.some((p) => p.code === a.paintCode)
        ? { ...s, paintCode: a.paintCode }
        : s;
    case 'SET_CAMERA':
      return { ...s, cameraPreset: a.preset };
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
