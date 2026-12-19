import { useEffect, useRef, useState } from 'react';
import { ShowroomScene } from '../three/ShowroomScene';
import { DEFAULT_PAINT } from '../data/paints';

/** Top 45% of the screen. Owns the WebGL context for the whole session (never unmounted by tab changes). */
export function ShowroomCanvas() {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let scene: ShowroomScene | undefined;
    try {
      scene = new ShowroomScene(el, DEFAULT_PAINT.hex);
    } catch (err) {
      console.error('WebGL init failed', err);
      setFailed(true);
    }
    return () => scene?.dispose();
  }, []);

  return (
    <div className="canvas-wrap" ref={host} data-testid="showroom-canvas">
      {failed && <p className="canvas-fail">3D view unavailable on this device.</p>}
    </div>
  );
}
