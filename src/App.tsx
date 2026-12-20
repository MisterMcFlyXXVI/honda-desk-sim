import { useDeal } from './game/useDeal';
import { displayFor } from './game/display';
import { useEffect, useRef } from 'react';
import { saveProfile } from './game/progression';
import type { InitOptions } from './game/useDeal';
import { STAGES } from './data/stages';
import { CAMERA_PRESETS, type CameraPresetId } from './three/cameraPresets';
import { ShowroomCanvas } from './components/ShowroomCanvas';
import { DealHud } from './components/DealHud';
import { ActionDrawer } from './components/ActionDrawer';
import { TabBar } from './components/TabBar';
import { playSound, useMuted } from './components/sfx';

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
  const [muted, setMuted] = useMuted();
  const { vehicle, paint } = displayFor(deal);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const lastSfx = useRef(0);

  useEffect(() => {
    saveProfile(deal.profile);
  }, [deal.profile]);

  // Compressed shift clock: 9:00 AM -> 6:00 PM over ~5 real minutes, patience drains while the customer waits.
  useEffect(() => {
    if (deal.phase !== 'DEAL') return;
    const id = window.setInterval(() => dispatch({ type: 'TICK', seconds: 0.25 }), 250);
    return () => window.clearInterval(id);
  }, [deal.phase]);

  // Play each reducer sound cue once.
  useEffect(() => {
    if (!deal.sfx || deal.sfx.id === lastSfx.current) return;
    lastSfx.current = deal.sfx.id;
    if (!muted) playSound(deal.sfx.kind, muted);
  }, [deal.sfx, muted]);

  // Patience warning tick while the bar is in the red zone.
  const lowPatience = deal.phase === 'DEAL' && !!deal.cur && !deal.cur.walked && deal.patience <= 25;
  useEffect(() => {
    if (!lowPatience) return;
    const id = window.setInterval(() => playSound('tick', mutedRef.current), 1400);
    return () => window.clearInterval(id);
  }, [lowPatience]);

  return (
    <div className="app">
      <ShowroomCanvas
        vehicle={vehicle}
        paint={paint}
        preset={deal.cameraPreset}
        onPreset={(preset) => dispatch({ type: 'SET_CAMERA', preset })}
      />
      <DealHud deal={deal} muted={muted} onToggleMute={setMuted} />
      <section className="bottom">
        <ActionDrawer deal={deal} dispatch={dispatch} />
        <TabBar active={deal.tab} onChange={(tab) => dispatch({ type: 'SET_TAB', tab })} />
      </section>
    </div>
  );
}
