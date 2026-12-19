import type { Dispatch } from 'react';
import { STAGES, STAGE_INFO, stageIndex } from '../data/stages';
import type { DealAction, DealState } from '../game/useDeal';
import { CATALOG, findVehicle } from '../data/catalog';
import { carFileFor, togglesFor, vehicleLabel, wheelPackFor } from '../three/catalogModel';

/** Only vehicles with a baked silhouette can be shown on the turntable. */
const SHOWABLE = CATALOG.filter((v) => carFileFor(v) !== null);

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

function GaragePanel({ deal, dispatch }: Props) {
  const v = findVehicle(deal.vehicleId);
  if (!v) return null;
  const wheel = wheelPackFor(v);
  const parts = togglesFor(v);
  const on = (b: boolean) => (b ? 'on' : 'off');
  return (
    <>
      <div className="card">
        <h2>My Garage</h2>
        <label className="field">
          <span className="stat-label">Vehicle</span>
          <select value={v.id} onChange={(e) => dispatch({ type: 'SET_VEHICLE', vehicleId: e.target.value })}>
            {SHOWABLE.map((o) => (
              <option key={o.id} value={o.id}>
                {vehicleLabel(o)}
              </option>
            ))}
          </select>
        </label>
        <div className="stat-label sw-title">
          Paint: {v.visuals.paint_options.find((p) => p.code === deal.paintCode)?.name} ({deal.paintCode})
        </div>
        <div className="swatches" role="radiogroup" aria-label="Paint">
          {v.visuals.paint_options.map((p) => (
            <button
              key={p.code}
              role="radio"
              aria-checked={p.code === deal.paintCode}
              aria-label={`${p.name} ${p.code}`}
              className={p.code === deal.paintCode ? 'sw on' : 'sw'}
              style={{ background: p.hex }}
              onClick={() => dispatch({ type: 'SET_PAINT', paintCode: p.code })}
            />
          ))}
        </div>
        <ul className="specs">
          <li>
            Wheels: {v.visuals.wheel_style} <em>{wheel.exact ? '' : '(closest pack)'}</em>
          </li>
          <li>
            Roof rails {on(parts.roof_rails)} · Skid garnish {on(parts.skid_garnish)} · Exhaust finisher {on(parts.exhaust)}
          </li>
        </ul>
      </div>
      <button className="btn ghost" onClick={() => dispatch({ type: 'RESET' })}>
        Reset session
      </button>
    </>
  );
}

export function ActionDrawer({ deal, dispatch }: Props) {
  return (
    <main className="drawer" data-testid="action-drawer">
      {deal.tab === 'Showroom' && <ShowroomPanel deal={deal} dispatch={dispatch} />}
      {deal.tab === 'My Desk' && (
        <Placeholder title="My Desk" body="Pipeline, price-match quote inbox, and CSI history will live here." dispatch={dispatch} />
      )}
      {deal.tab === 'My Garage' && <GaragePanel deal={deal} dispatch={dispatch} />}
    </main>
  );
}
