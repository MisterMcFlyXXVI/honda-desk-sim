import { useEffect, useRef, useState } from 'react';
import { ShowroomScene } from '../three/ShowroomScene';
import { CAMERA_PRESETS, PRESET_LABEL, type CameraPresetId } from '../three/cameraPresets';
import type { PaintOption, Vehicle } from '../data/catalog';

interface Props {
  vehicle: Vehicle;
  paint: PaintOption;
  preset: CameraPresetId;
  onPreset: (p: CameraPresetId) => void;
}

/** Top 45% of the screen. Owns the WebGL context for the whole session (never unmounted by tab changes). */
export function ShowroomCanvas({ vehicle, paint, preset, onPreset }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ShowroomScene | null>(null);
  const [failed, setFailed] = useState(false);
  // Latest selection, so the mount effect can load it without re-running when props change.
  const latest = useRef({ vehicle, paint, preset });
  latest.current = { vehicle, paint, preset };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    try {
      const s = new ShowroomScene(el);
      scene.current = s;
      s.setCameraPreset(latest.current.preset);
      void s.setVehicle({ vehicle: latest.current.vehicle, paint: latest.current.paint });
    } catch (err) {
      console.error('WebGL init failed', err);
      setFailed(true);
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  // Vehicle change reloads parts/wheels/toggles; paint-only change just recolors.
  useEffect(() => {
    void scene.current?.setVehicle({ vehicle, paint: latest.current.paint });
  }, [vehicle]);
  useEffect(() => {
    scene.current?.setPaint(paint);
  }, [paint]);
  useEffect(() => {
    scene.current?.setCameraPreset(preset);
  }, [preset]);

  return (
    <div className="canvas-wrap" ref={host} data-testid="showroom-canvas">
      {failed && <p className="canvas-fail">3D view unavailable on this device.</p>}
      <div className="cam-presets" role="group" aria-label="Camera presets">
        {CAMERA_PRESETS.map((id) => (
          <button key={id} className={id === preset ? 'on' : ''} aria-pressed={id === preset} onClick={() => onPreset(id)}>
            {PRESET_LABEL[id]}
          </button>
        ))}
      </div>
    </div>
  );
}
