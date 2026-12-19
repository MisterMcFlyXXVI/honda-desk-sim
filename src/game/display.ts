import { CATALOG, findVehicle, type PaintOption, type Vehicle } from '../data/catalog';
import { garagePaintCode, garageVehicleId } from './progression';
import type { DealState } from './useDeal';

export const DEFAULT_VEHICLE_ID = '2027-cr-v-trailsport-hybrid';

/** Which catalog vehicle + paint the turntable should show for the current state. */
export function displayFor(d: DealState): { vehicle: Vehicle; paint: PaintOption } {
  let vehicleId = DEFAULT_VEHICLE_ID;
  let paintCode = d.paintCode;
  if (d.tab === 'My Garage') {
    vehicleId = garageVehicleId(d.profile);
    paintCode = garagePaintCode(d.profile);
  } else if (d.cur && d.phase === 'DEAL') {
    const cands = d.cur.customer.candidates;
    const shown = (d.previewId && cands.find((c) => c.id === d.previewId)) || (d.cur.picked ? cands.find((c) => c.id === d.cur?.picked) : undefined);
    if (shown) {
      vehicleId = shown.standInId;
      paintCode = paintCode || shown.paintCode;
    }
  } else if (d.previewId && findVehicle(d.previewId)) {
    vehicleId = d.previewId;
  }
  const vehicle = findVehicle(vehicleId) ?? (CATALOG[0] as Vehicle);
  const paint = vehicle.visuals.paint_options.find((p) => p.code === paintCode) ?? (vehicle.visuals.paint_options[0] as PaintOption);
  return { vehicle, paint };
}
