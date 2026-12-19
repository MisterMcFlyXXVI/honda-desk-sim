import type { Dispatch } from 'react';
import { STAGES, STAGE_INFO, stageIndex } from '../data/stages';
import type { DealAction, DealState } from '../game/useDeal';

interface Props {
  deal: DealState;
  dispatch: Dispatch<DealAction>;
}

function StageRail({ deal, dispatch }: Props) {
  const cur = stageIndex(deal.stage);
  return (
    <ol className="rail">
      {STAGES.map((s, i) => (
        <li key={s}>
          <button
            className={i === cur ? 'on' : i < cur ? 'done' : ''}
            onClick={() => dispatch({ type: 'SET_STAGE', stage: s })}
            aria-current={i === cur ? 'step' : undefined}
          >
            {STAGE_INFO[s].label}
          </button>
        </li>
      ))}
    </ol>
  );
}

function ShowroomPanel({ deal, dispatch }: Props) {
  const info = STAGE_INFO[deal.stage];
  const i = stageIndex(deal.stage);
  return (
    <>
      <StageRail deal={deal} dispatch={dispatch} />
      <div className="card">
        <h2>{deal.stage}</h2>
        <p className="goal">{info.goal}</p>
        <p className="quote">{info.customerLine}</p>
      </div>
      <div className="row">
        <button className="btn ghost" onClick={() => dispatch({ type: 'TEST_MISS' })}>
          Misstep
        </button>
        <button className="btn ghost" onClick={() => dispatch({ type: 'TEST_WIN' })}>
          Good move
        </button>
      </div>
      <div className="row">
        <button className="btn" disabled={i === 0} onClick={() => dispatch({ type: 'BACK' })}>
          Back
        </button>
        <button className="btn primary" disabled={i === STAGES.length - 1} onClick={() => dispatch({ type: 'ADVANCE' })}>
          Next step
        </button>
      </div>
    </>
  );
}

function Placeholder({ title, body, dispatch }: { title: string; body: string; dispatch: Dispatch<DealAction> }) {
  return (
    <div className="card">
      <h2>{title}</h2>
      <p className="goal">{body}</p>
      <button className="btn ghost" onClick={() => dispatch({ type: 'RESET' })}>
        Reset session
      </button>
    </div>
  );
}

export function ActionDrawer({ deal, dispatch }: Props) {
  return (
    <main className="drawer" data-testid="action-drawer">
      {deal.tab === 'Showroom' && <ShowroomPanel deal={deal} dispatch={dispatch} />}
      {deal.tab === 'My Desk' && (
        <Placeholder title="My Desk" body="Pipeline, price-match quote inbox, and CSI history will live here." dispatch={dispatch} />
      )}
      {deal.tab === 'My Garage' && (
        <Placeholder title="My Garage" body="Inventory by VIN: paint, wheels, and trim toggles for the 3D showroom." dispatch={dispatch} />
      )}
    </main>
  );
}
