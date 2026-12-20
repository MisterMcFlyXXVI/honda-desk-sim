import type { Dispatch } from 'react';
import { findVehicle } from '../data/catalog';
import { DESK_UPGRADES, GARAGE_LADDER } from '../data/upgrades';
import { garagePaintCode, garageVehicleId, has, nextGarage, streakLabel } from '../game/progression';
import type { DealAction, DealState } from '../game/useDeal';
import { vehicleLabel } from '../three/catalogModel';
import { usd } from './StagePanels';

interface P {
  deal: DealState;
  dispatch: Dispatch<DealAction>;
}

export function Lobby({ deal, dispatch }: P) {
  const st = deal.profile.stats;
  return (
    <>
      <div className="card" data-testid="lobby">
        <h2>Saturday Shift · 9 AM to 6 PM</h2>
        <p className="goal">Sell 3 cars before closing. Work fast and clean to build your streak to FLOOR SHARK. Fixed price: no haggling.</p>
        <ul className="specs">
          <li>3-5 customers: Discovery, Walkaround, Price Match sheet, F&amp;I, Delivery.</li>
          <li>Shifts {st.shifts} · Delivered {st.delivered} · Walked {st.walked}</li>
          <li>Best shift {usd(st.best)} · Answers {st.correct} right / {st.wrong} wrong</li>
          {deal.profile.review.length > 0 && <li>{deal.profile.review.length} missed question(s) queued for review</li>}
        </ul>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={() => dispatch({ type: 'START_SHIFT', seed: (Date.now() & 0x7fffffff) >>> 0 })}>
          Clock in
        </button>
      </div>
    </>
  );
}

export function Summary({ deal, dispatch }: P) {
  const s = deal.shift;
  if (!s) return null;
  return (
    <>
      <div className="card" data-testid="summary">
        <h2>Shift complete</h2>
        <ul className="specs">
          <li>Quota {s.delivered}/{s.quota} · {s.delivered >= s.quota ? 'QUOTA MET' : 'QUOTA MISSED'}</li>
          <li>Delivered {s.delivered} · Walked {s.walked}</li>
          <li>Final CSI {deal.csi}% · Streak {streakLabel(deal.streak)}</li>
          <li className="total-line">Commission this shift {usd(s.commission)}</li>
          <li>Bank {usd(deal.profile.bank)}: spend it on My Desk and My Garage.</li>
        </ul>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={() => dispatch({ type: 'TO_LOBBY' })}>
          Back to lobby
        </button>
      </div>
    </>
  );
}

export function Desk({ deal, dispatch }: P) {
  return (
    <div className="card" data-testid="desk">
      <h2>My Desk</h2>
      <p className="goal">Bank {usd(deal.profile.bank)}</p>
      {DESK_UPGRADES.map((u) => {
        const owned = has(deal.profile, u.id);
        const can = deal.profile.bank >= u.cost;
        return (
          <div className="store-row" key={u.id}>
            <div>
              <b>{u.name}</b>
              <div className="dim sm">{u.effect}</div>
            </div>
            <button className={`btn ${owned ? 'ghost' : 'primary'}`} disabled={owned || !can} onClick={() => dispatch({ type: 'BUY', id: u.id })}>
              {owned ? 'Owned' : usd(u.cost)}
            </button>
          </div>
        );
      })}
      <button className="btn ghost" onClick={() => dispatch({ type: 'RESET_PROGRESS' })}>
        Reset progress
      </button>
    </div>
  );
}

export function Garage({ deal, dispatch }: P) {
  const p = deal.profile;
  const v = findVehicle(garageVehicleId(p));
  if (!v) return null;
  const code = garagePaintCode(p);
  const next = nextGarage(p);
  const nv = next && findVehicle(next.vehicleId);
  return (
    <div className="card" data-testid="garage">
      <h2>My Garage</h2>
      <p className="goal">
        {vehicleLabel(v)} · Bank {usd(p.bank)}
      </p>
      <div className="stat-label sw-title">Paint: {v.visuals.paint_options.find((o) => o.code === code)?.name} ({code})</div>
      <div className="swatches" role="radiogroup" aria-label="Paint">
        {v.visuals.paint_options.map((o) => (
          <button key={o.code} role="radio" aria-checked={o.code === code} aria-label={`${o.name} ${o.code}`} className={o.code === code ? 'sw on' : 'sw'} style={{ background: o.hex }} onClick={() => dispatch({ type: 'GARAGE_PAINT', code: o.code })} />
        ))}
      </div>
      {next && nv ? (
        <div className="store-row">
          <div>
            <b>Trade up: {vehicleLabel(nv)}</b>
            <div className="dim sm">{GARAGE_LADDER.length - 1 - p.garageIndex} more step(s) on the ladder</div>
          </div>
          <button className="btn primary" disabled={p.bank < next.cost} onClick={() => dispatch({ type: 'TRADE_UP' })}>
            {usd(next.cost)}
          </button>
        </div>
      ) : (
        <p className="dim sm">Top of the ladder. Nice ride.</p>
      )}
    </div>
  );
}
