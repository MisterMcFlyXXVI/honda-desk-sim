export const STAGES = ['DISCOVERY', 'WALKAROUND', 'PRICE MATCH', 'F&I', 'DELIVERY'] as const;
export type StageId = (typeof STAGES)[number];

export interface StageInfo {
  id: StageId;
  /** Short label for the step pill. */
  label: string;
  /** One-line goal shown in the drawer. */
  goal: string;
  /** Placeholder customer line until real scripted content exists. */
  customerLine: string;
}

export const STAGE_INFO: Record<StageId, StageInfo> = {
  DISCOVERY: {
    id: 'DISCOVERY',
    label: 'Discovery',
    goal: 'Learn needs, budget, trade, and timeline before you show a single car.',
    customerLine: '"Hi, I\'m just looking at a few options today."',
  },
  WALKAROUND: {
    id: 'WALKAROUND',
    label: 'Walkaround',
    goal: 'Tie features to the needs you uncovered. Answer questions honestly.',
    customerLine: '"Is the hybrid system really worth the extra money?"',
  },
  'PRICE MATCH': {
    id: 'PRICE MATCH',
    label: 'Price Match',
    goal: 'No haggling. Match only a verified written quote for the same year, model, trim and equipment.',
    customerLine: '"The dealer down the road quoted me less."',
  },
  'F&I': {
    id: 'F&I',
    label: 'F&I',
    goal: 'Present the menu: APR, term, and warranty/protection products.',
    customerLine: '"What does the extended warranty actually cover?"',
  },
  DELIVERY: {
    id: 'DELIVERY',
    label: 'Delivery',
    goal: 'Hand over keys, set up the car, and earn the survey.',
    customerLine: '"How do I connect my phone?"',
  },
};

export function stageIndex(id: StageId): number {
  return STAGES.indexOf(id);
}
