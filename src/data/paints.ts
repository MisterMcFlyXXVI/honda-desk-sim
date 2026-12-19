/**
 * Paint registry. `hex` is an sRGB hex value (what a designer / spec sheet gives you).
 * Never pre-convert to linear: THREE.Color does the sRGB -> linear conversion for us.
 *
 * `verified: false` means the hex is a stand-in and MUST be replaced with a value
 * checked against official Honda paint-code swatches before shipping.
 */
export interface PaintSpec {
  /** Honda paint code, e.g. "NH-731P". */
  code: string;
  name: string;
  hex: `#${string}`;
  pearl: boolean;
  verified: boolean;
}

export const PAINTS: readonly PaintSpec[] = [
  { code: 'NH-731P', name: 'Crystal Black Pearl', hex: '#0c0d10', pearl: true, verified: false },
  { code: 'NH-883P', name: 'Platinum White Pearl', hex: '#ecebe6', pearl: true, verified: false },
  { code: 'R-81', name: 'Rallye Red', hex: '#b3121b', pearl: false, verified: false },
];

export const DEFAULT_PAINT: PaintSpec = PAINTS[2] ?? {
  code: 'R-81',
  name: 'Rallye Red',
  hex: '#b3121b',
  pearl: false,
  verified: false,
};
