/** Static store data. Prices are training-game numbers, not real money. Effects are applied in src/game/progression.ts. */
export type UpgradeId = 'monitors' | 'espresso' | 'plaque';
export interface DeskUpgrade {
  id: UpgradeId;
  name: string;
  cost: number;
  effect: string;
}
export const DESK_UPGRADES: readonly DeskUpgrade[] = [
  { id: 'monitors', name: 'Dual Monitors', cost: 800, effect: 'Unlocks the Spec Sheet button on the Walkaround.' },
  { id: 'espresso', name: 'Espresso Machine', cost: 400, effect: 'Customer patience drains 30% slower.' },
  { id: 'plaque', name: 'Top Producer Plaque', cost: 1500, effect: '+10% commission on every delivery.' },
];

/** Personal car trade-up ladder for My Garage (all are catalog ids the showroom can draw). */
export interface GarageCar {
  vehicleId: string;
  cost: number;
}
export const GARAGE_LADDER: readonly GarageCar[] = [
  { vehicleId: '2027-civic-sedan-lx', cost: 0 },
  { vehicleId: '2027-civic-sedan-sport-hybrid', cost: 1200 },
  { vehicleId: '2027-cr-v-sport-hybrid', cost: 2500 },
  { vehicleId: '2027-passport-trailsport', cost: 5000 },
];
