import * as THREE from 'three';

export const CAMERA_PRESETS = ['hero', 'front', 'wheels', 'rear'] as const;
export type CameraPresetId = (typeof CAMERA_PRESETS)[number];

export const PRESET_LABEL: Record<CameraPresetId, string> = {
  hero: 'Hero 3/4',
  front: 'Front DRL',
  wheels: 'Wheels/Profile',
  rear: 'Rear/Hatch',
};

export interface CarBounds {
  /** Extents in meters: x = width, y = height, z = length. */
  size: THREE.Vector3;
  /** World-space min/max of the car on the turntable. */
  box: THREE.Box3;
}

export interface CameraGoal {
  target: THREE.Vector3;
  /** Azimuth from +Z (front) toward +X (the car's left), radians. */
  theta: number;
  /** Polar angle from +Y, radians. */
  phi: number;
  radius: number;
}

interface PresetDef {
  az: number;
  el: number;
  /** Fraction of car height the camera looks at. */
  focusY: number;
  /** Fraction of car length the target is shifted forward from the center (+) or back (-). */
  focusZ: number;
  /** Visible half-extents as fractions of the car, perpendicular to the view direction. */
  halfW: (size: THREE.Vector3, az: number) => number;
  halfH: (size: THREE.Vector3) => number;
  margin: number;
}

const rad = THREE.MathUtils.degToRad;
const planExtent = (s: THREE.Vector3, az: number) => (s.x * Math.abs(Math.cos(az)) + s.z * Math.abs(Math.sin(az))) / 2;

const DEFS: Record<CameraPresetId, PresetDef> = {
  hero: { az: 36, el: 11, focusY: 0.34, focusZ: 0, halfW: planExtent, halfH: (s) => s.y * 0.58, margin: 1.08 },
  front: { az: 7, el: 3, focusY: 0.40, focusZ: 0.5, halfW: (s) => s.x * 0.42, halfH: (s) => s.y * 0.26, margin: 1.05 },
  wheels: { az: 90, el: 2, focusY: 0.30, focusZ: 0, halfW: (s) => s.z * 0.5, halfH: (s) => s.y * 0.5, margin: 1.06 },
  rear: { az: 148, el: 13, focusY: 0.34, focusZ: 0, halfW: planExtent, halfH: (s) => s.y * 0.58, margin: 1.08 },
};

/** Where the camera should sit for a preset so the car fills the canvas without clipping. */
export function presetGoal(id: CameraPresetId, b: CarBounds, vfovDeg: number, aspect: number): CameraGoal {
  const d = DEFS[id];
  const az = rad(d.az);
  const el = rad(d.el);
  const center = b.box.getCenter(new THREE.Vector3());
  const target = new THREE.Vector3(
    center.x,
    b.box.min.y + b.size.y * d.focusY,
    center.z + b.size.z * d.focusZ * (id === 'front' ? 1 : 0),
  );
  const tanV = Math.tan(rad(vfovDeg) / 2);
  const needV = d.halfH(b.size) / tanV;
  const needH = d.halfW(b.size, az) / (tanV * aspect);
  // Near surfaces are closer to the lens than the target: add part of the car's depth along the view.
  const depth = (b.size.x * Math.abs(Math.sin(az)) + b.size.z * Math.abs(Math.cos(az))) * 0.5;
  const radius = Math.max(needV, needH) * d.margin + depth * (id === 'front' ? 0.9 : 0.3);
  return { target, theta: az, phi: Math.PI / 2 - el, radius };
}
