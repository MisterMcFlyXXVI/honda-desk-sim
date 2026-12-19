import type { Vehicle } from '../data/catalog';

/** Pure catalog -> asset mapping. No Three.js here so it is trivially testable. */

export type WheelPackId =
  | 'wheel_17_steel'
  | 'wheel_18_silver'
  | 'wheel_18_shark_gray_at'
  | 'wheel_18_black'
  | 'wheel_19_machined';

/** GLB for this vehicle's silhouette, or null when no model exists (e.g. Civic Hatchback). 2026 reuses the 2027 shape. */
export function carFileFor(v: Vehicle): string | null {
  if (v.model === 'CR-V') return 'crv_2027.glb';
  if (v.model === 'Civic' && v.body_style === 'sedan') return 'civic_sedan_2027.glb';
  if (v.model === 'Passport') return 'passport_2027.glb';
  return null;
}

/**
 * Closest swappable wheel pack for the catalog `wheel_style` string. `exact` is false when the pack only
 * approximates the real wheel (e.g. Civic 16-in covers use the 17-in steel pack; no 16-in pack exists).
 */
export function wheelPackFor(v: Vehicle): { id: WheelPackId; exact: boolean } {
  const s = v.visuals.wheel_style.toLowerCase();
  const inches = Number(/(\d{2})\s*-?\s*in/.exec(s)?.[1] ?? 0);
  const allTerrain = /all-terrain/i.test(v.visuals.tire_type);
  if (/steel|covers/.test(s)) return { id: 'wheel_17_steel', exact: inches === 17 };
  if (inches === 19) return { id: 'wheel_19_machined', exact: /machine/.test(s) };
  // The only shark-gray pack is the all-terrain one; road-tire trims fall back to the black pack.
  if (/shark gray/.test(s)) return allTerrain ? { id: 'wheel_18_shark_gray_at', exact: true } : { id: 'wheel_18_black', exact: false };
  if (/black/.test(s)) return { id: 'wheel_18_black', exact: !/machine/.test(s) };
  if (/silver/.test(s)) return { id: 'wheel_18_silver', exact: true };
  return { id: 'wheel_18_silver', exact: false };
}

export interface PartToggles {
  roof_rails: boolean;
  skid_garnish: boolean;
  exhaust: boolean;
}

/** Trim-dependent parts. Everything else (glass, mirrors, DRLs, badges) is always visible. */
export function togglesFor(v: Vehicle): PartToggles {
  return {
    roof_rails: v.visuals.roof_rails,
    skid_garnish: /skid/i.test(v.visuals.lower_garnish),
    exhaust: !/^none/i.test(v.visuals.exhaust),
  };
}

export function vehicleLabel(v: Vehicle): string {
  return `${v.year} ${v.model}${v.body_style === 'hatchback' ? ' Hatchback' : ''} ${v.trim}`;
}
