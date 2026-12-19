import { useDeal } from './game/useDeal';
import { displayFor } from './game/display';
import { useEffect } from 'react';
import { saveProfile } from './game/progression';
import type { InitOptions } from './game/useDeal';
import { STAGES } from './data/stages';
import { CAMERA_PRESETS, type CameraPresetId } from './three/cameraPresets';
import { ShowroomCanvas } from './components/ShowroomCanvas';
import { DealHud } from './components/DealHud';
import { ActionDrawer } from './components/ActionDrawer';
import { TabBar } from './components/TabBar';

/** Dev/test hooks: ?vehicle=<id>&paint=<code>&camera=<preset>&seed=<n>&stage=<STAGE> (used by scripts/verify_3d.mjs). */
function initFromUrl(): InitOptions {
  const q = new URLSearchParams(window.location.search);
  const o: InitOptions = {};
  const vehicle = q.get('vehicle');
  const paint = q.get('paint');
  const camera = q.get('camera');
  const seed = q.get('seed');
  const stage = q.get('stage');
  if (vehicle) o.vehicle = vehicle;
  if (paint) o.paint = paint;
  if (camera && (CAMERA_PRESETS as readonly string[]).includes(camera)) o.camera = camera as CameraPresetId;
  if (seed && Number.isFinite(Number(seed))) o.seed = Number(seed);
  const st = STAGES.find((x) => x === stage);
  if (st) o.stage = st;
  return o;
}
const INIT = initFromUrl();

export function App() {
  const [deal, dispatch] = useDeal(INIT);
  const { vehicle, paint } = displayFor(deal);
  useEffect(() => {
    saveProfile(deal.profile);
  }, [deal.profile]);
  return (
    <div className="app">
      <ShowroomCanvas
          vehicle={vehicle}
          paint={paint}
          preset={deal.cameraPreset}
          onPreset={(preset) => dispatch({ type: 'SET_CAMERA', preset })}
      />
      <DealHud deal={deal} />
      <section className="bottom">
        <ActionDrawer deal={deal} dispatch={dispatch} />
        <TabBar active={deal.tab} onChange={(tab) => dispatch({ type: 'SET_TAB', tab })} />
      </section>
    </div>
  );
}
