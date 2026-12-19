# honda-catalog.json / used-breakpoints.json: provenance and conventions

Validate with `node scripts/validate-catalog.mjs` (also `npm run validate:catalog`).

## Sources
- **Wave 2 additions (2026-2027 HR-V / Accord / Pilot / Odyssey / Civic Type R / Prelude Hybrid and the paused 2026 Civic Si, Prologue EV, Ridgeline)**: MSRPs given in the Wave 2 brief and destination charges ($1,450 HR-V, $1,295 Accord) are tagged `pricing_status: "confirmed"`; all other MSRPs are training estimates tagged `pricing_status: "estimated"` (with `destination_charge` where known). Specs follow Honda's published trim tables; re-check any `estimated` price against the Honda Info Center before treating it as fact.
- **Verified (Honda Info Center, hondainfocenter.com dealer Feature Guides)**: engine, horsepower, torque, transmission, drivetrain, EPA mpg, towing, tires, wheels, roof rails, Honda Sensing lists, tech, interior, paint names/codes/trim availability, and every trim-to-trim / year-to-year delta. Deltas are computed from Honda's own tables.
- **Press-sourced (not Honda-direct)**: `msrp_estimate` (Honda's consumer sites returned 403 to automated fetches and were not circumvented). The 2027 CR-V Sport Touring Hybrid (42,950) is dealer-reported/inferred. 2026 Civic deltas vs 2025 come partly from press (Info Center 2025 Civic spec pages are empty).
- `msrp_estimate` is **before destination** (about $1,295 Civic, $1,595 Passport; CR-V figures reported inconsistently).

## Not official Honda data
- **Paint `hex`**: Honda publishes no hex. Values are the median pixel colour sampled from Honda's swatch images; blacks read light (NH-731P is #3c3c3c). B-588P/B-642P and NH-877P/NH-912P share swatch art, so those hexes are low confidence. Verify against a physical swatch before flipping `verified` in `src/data/paints.ts`.
- **`metallic` / `roughness`** are render heuristics: metallic name 0.6/0.30, pearl 0.35/0.25, solid 0.0/0.30.
- Premium colours add $455 (not in schema). Passport Platinum White Pearl is published as NH-833P (CR-V/Civic: NH-883P); kept as published, possibly a Honda typo.

## Conventions
- `horsepower` for hybrids = total system output; `torque_lb_ft` = traction-motor torque (Honda publishes no combined figure).
- `towing_lbs` = 0 for Civic (Honda publishes no tow rating).
- CR-V `drivetrain`/mpg describe the base configuration (FWD); AWD mpg is in `tech_highlights`. AWD-standard trims use AWD mpg.
- `status`: 2027 trims with only price/naming changes = `carryover`; new or substantively changed = `active`; 2026 entries normally = `active`, except the three models that do not continue into 2027: 2026 Civic Si = `paused_after_2026`, 2026 Prologue EV and 2026 Ridgeline = `discontinued_after_2026`. "Lot Reality" customers ask for those 2027 models and must be pivoted to 2026 stock or a 2027 alternative.
- "Prior trim" ladder (same model/year/body): CR-V LX, EX, EX-L, Sport Hybrid, Sport-L Hybrid, TrailSport Hybrid, Sport Touring Hybrid; Civic Sedan LX, Sport, (Sport-L 2027), Sport Hybrid, Sport Touring Hybrid; Civic Hatchback Sport, (Sport-L 2027), Sport Hybrid, Sport Touring Hybrid; Passport RTL, TrailSport, TrailSport Elite.
- `roof_rails` is boolean. `badges` is mostly empty and `exhaust`/`lower_garnish` read "None listed" where Honda's tables list nothing.
- Driver Attention Monitor is in the 2025/2026 CR-V tables but not listed in the 2027 CR-V table.
- A "~" prefix in `delta_from_prior_year` marks wheel/name-only changes (ignored for `status`).

## Gaps
- No Civic Hatchback LX exists in 2026 or 2027.
- Passport 2026 includes RTL Blackout (dropped for 2027); 2027 RTL Towing, TrailSport Blackout and TrailSport Elite Blackout are included.
- `used-breakpoints.json` tags each fact `honda_info_center`, `press` or `not_verified`; unverified items are listed per model in `not_verified`. Wave 2 adds 2015-2025 breakpoints for HR-V, Accord, Pilot and Odyssey.
- Wave 2 `body_style` values map to existing GLBs until dedicated Sketchfab models are fetched (sedan/hatchback/coupe -> civic_sedan_2027, subcompact/compact/midsize/ev-suv and minivan -> crv_2027, 3row-suv and truck -> passport_2027).
