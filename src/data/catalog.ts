import raw from './honda-catalog.json';

/** Typed view of src/data/honda-catalog.json (schema enforced by scripts/validate-catalog.mjs). */
export interface PaintOption {
  name: string;
  code: string;
  /** sRGB hex sampled from Honda's swatch art (not an official value; see honda-catalog.NOTES.md). */
  hex: string;
  metallic: number;
  roughness: number;
}

export interface Vehicle {
  id: string;
  year: 2026 | 2027;
  model: string;
  trim: string;
  status: 'active' | 'carryover' | 'paused_after_2026' | 'discontinued_after_2026';
  body_style: string;
  msrp_estimate: number;
  /** Wave 2 pricing provenance: "confirmed" = provided/checked figure, "estimated" = training estimate. */
  pricing_status?: 'estimated' | 'confirmed';
  /** Destination charge in whole dollars when known. */
  destination_charge?: number;
  powertrain: {
    engine: string;
    horsepower: number;
    torque_lb_ft: number;
    transmission: string;
    drivetrain: string;
    mpg_city_hwy_comb: [number, number, number];
    towing_lbs: number;
  };
  visuals: {
    wheel_style: string;
    tire_type: string;
    roof_rails: boolean;
    lower_garnish: string;
    exhaust: string;
    badges: string[];
    paint_options: PaintOption[];
    interior: { upholstery: string; accent_color: string; screen_inches: number };
  };
  features: {
    honda_sensing: string[];
    tech_highlights: string[];
    key_upgrades_over_prior_trim: string[];
    delta_from_prior_year: string;
  };
}

export const CATALOG = raw as unknown as readonly Vehicle[];

export function findVehicle(id: string): Vehicle | undefined {
  return CATALOG.find((v) => v.id === id);
}
