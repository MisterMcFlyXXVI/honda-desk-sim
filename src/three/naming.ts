import * as THREE from 'three';

/**
 * GLB node / material naming contract. See CLAUDE.md ("GLB naming conventions").
 * `scripts/bpy/bake_honda_fleet.py` produces these names and validates them after export.
 */
export const PART = {
  bodyPaint: 'body_paint',
  glass: 'glass',
  mirrors: 'mirrors',
  roofRails: 'roof_rails',
  skidGarnish: 'skid_garnish',
  exhaust: 'exhaust',
  headlightsDrl: 'headlights_drl',
  badges: 'badges',
} as const;

/** Shared paint material: `MAT_Paint` in the procedural bake, `body_paint` in optimized Sketchfab imports. */
export const MAT_PAINT_NAMES: readonly string[] = ['MAT_Paint', 'body_paint'];
export const MAT_GLASS = 'MAT_Glass';
export const MOUNTS = ['FL', 'FR', 'RL', 'RR'] as const;
export type MountId = (typeof MOUNTS)[number];

export interface PaintFinish {
  /** sRGB hex. Passed to THREE.Color as-is; three converts to linear. Never pre-linearize. */
  hex: string;
  metallic: number;
  roughness: number;
}

function eachMaterial(root: THREE.Object3D, fn: (m: THREE.Material) => void): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) fn(m);
  });
}

/** Recolor every mesh that uses the shared paint material (body, mirrors, ...). The baked clearcoat stays. */
export function applyPaint(root: THREE.Object3D, paint: PaintFinish): void {
  const color = new THREE.Color(paint.hex);
  eachMaterial(root, (m) => {
    if (!MAT_PAINT_NAMES.includes(m.name) || !(m instanceof THREE.MeshStandardMaterial)) return;
    m.color.copy(color);
    m.metalness = paint.metallic;
    m.roughness = paint.roughness;
  });
}

/** Show/hide a named child (roof_rails, skid_garnish, exhaust, ...). Returns false if the GLB lacks it. */
export function setPart(root: THREE.Object3D, name: string, visible: boolean): boolean {
  const node = root.getObjectByName(name);
  if (!node) return false;
  node.visible = visible;
  return true;
}

export function getMount(root: THREE.Object3D, id: MountId): THREE.Object3D | undefined {
  return root.getObjectByName(`mount_${id}`);
}
