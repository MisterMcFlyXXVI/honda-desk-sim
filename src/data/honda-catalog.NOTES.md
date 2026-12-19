# honda-catalog.json / used-breakpoints.json: provenance and conventions

Validate with `node scripts/validate-catalog.mjs` (also `npm run validate:catalog`).

## Sources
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
- `status`: 2027 trims with only price/naming changes = `carryover`; new or substantively changed = `active`; all 2026 entries = `active` (each has a 2027 successor). `paused_after_2026` / `discontinued_after_2026` are unused for the requested trims.
- "Prior trim" ladder (same model/year/body): CR-V LX, EX, EX-L, Sport Hybrid, Sport-L Hybrid, TrailSport Hybrid, Sport Touring Hybrid; Civic Sedan LX, Sport, (Sport-L 2027), Sport Hybrid, Sport Touring Hybrid; Civic Hatchback Sport, (Sport-L 2027), Sport Hybrid, Sport Touring Hybrid; Passport RTL, TrailSport, TrailSport Elite.
- `roof_rails` is boolean. `badges` is mostly empty and `exhaust`/`lower_garnish` read "None listed" where Honda's tables list nothing.
- Driver Attention Monitor is in the 2025/2026 CR-V tables but not listed in the 2027 CR-V table.
- A "~" prefix in `delta_from_prior_year` marks wheel/name-only changes (ignored for `status`).

## Gaps
- No Civic Hatchback LX exists in 2026 or 2027.
- Passport 2027 RTL Towing and Blackout trims (and 2026 RTL Blackout) were not requested and are not included.
- `used-breakpoints.json` tags each fact `honda_info_center`, `press` or `not_verified`; unverified items are listed per model in `not_verified`.
