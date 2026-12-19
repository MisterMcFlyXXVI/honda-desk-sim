import * as THREE from 'three';

/**
 * GLB node/material naming contract. See CLAUDE.md ("GLB naming conventions").
 * Blender scripts in scripts/bpy/ and the runtime helpers below both depend on these prefixes.
 */
export const NAME = {
  body: 'BODY_', // BODY_Hood, BODY_Door_FL ... (painted via MAT_Paint)
  glass: 'GLASS_',
  light: 'LIGHT_',
  wheelSet: 'WHEEL_SET_', // WHEEL_SET_Stock, WHEEL_SET_Sport (swappable groups)
  wheel: 'WHEEL_', // WHEEL_FL / WHEEL_FR / WHEEL_RL / WHEEL_RR inside a set
  trim: 'TRIM_', // TRIM_Spoiler ... (toggle by .visible)
  matPaint: 'MAT_Paint',
} as const;

export const WHEEL_POSITIONS = ['FL', 'FR', 'RL', 'RR'] as const;

function collect(root: THREE.Object3D, prefix: string): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o.name.startsWith(prefix)) out.push(o);
  });
  return out;
}

/** Every mesh whose material is the shared paint material gets this color. */
export function applyPaint(root: THREE.Object3D, hex: string): void {
  const color = new THREE.Color(hex); // hex is sRGB; Color converts to linear working space
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m.name === NAME.matPaint && 'color' in m) (m as THREE.MeshStandardMaterial).color.copy(color);
    }
  });
}

export function listWheelSets(root: THREE.Object3D): string[] {
  return collect(root, NAME.wheelSet).map((o) => o.name.slice(NAME.wheelSet.length));
}

/** Show exactly one wheel set. Returns false if the set does not exist. */
export function setWheelSet(root: THREE.Object3D, setName: string): boolean {
  const sets = collect(root, NAME.wheelSet);
  if (!sets.some((s) => s.name === NAME.wheelSet + setName)) return false;
  for (const s of sets) s.visible = s.name === NAME.wheelSet + setName;
  return true;
}

export function listTrims(root: THREE.Object3D): string[] {
  return collect(root, NAME.trim).map((o) => o.name.slice(NAME.trim.length));
}

export function setTrim(root: THREE.Object3D, trimName: string, on: boolean): boolean {
  const node = root.getObjectByName(NAME.trim + trimName);
  if (!node) return false;
  node.visible = on;
  return true;
}
