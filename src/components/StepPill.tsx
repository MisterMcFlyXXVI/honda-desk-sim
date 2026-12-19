import { STAGES, STAGE_INFO, type StageId, stageIndex } from '../data/stages';

export function StepPill({ stage }: { stage: StageId }) {
  return (
    <div className="step-pill" aria-label={`Step ${stageIndex(stage) + 1} of ${STAGES.length}: ${STAGE_INFO[stage].label}`}>
      <span className="step-num">
        {stageIndex(stage) + 1}/{STAGES.length}
      </span>
      <span className="step-name">{stage}</span>
    </div>
  );
}
