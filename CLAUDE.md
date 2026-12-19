# Honda Desk Sim

Mobile-first PWA training simulator for a **fixed-price, no-haggle Honda dealership in Maryland**. One salesperson handles the customer start to finish:

`DISCOVERY -> WALKAROUND -> PRICE MATCH -> F&I -> DELIVERY`

**Business rules the game must respect**
- No four-square, no haggling, no negotiating up/down.
- We ONLY price match a **verified, written competing quote for the identical VIN / trim / options**. Anything else is declined politely.
- F&I presents a menu (APR, term, warranties/protection). Delivery ends with the CSI survey.

## Stack
React 19 + Vite + TypeScript (strict) + **vanilla Three.js** (no react-three-fiber: lighter bundle, simpler debugging). The `ShowroomScene` class owns the WebGL context; React only mounts/unmounts it.

## Commands
- `npm run dev` - dev server (`--host`, test on a phone over LAN)
- `npm run build` - `tsc --noEmit` then `vite build`. **Must pass with zero TS errors before any commit.**
- `npm run preview` - serve `dist/` on :4173
- `npm run bake` - regenerate every GLB in `public/models/` (needs Python 3.13 and `pip install -r scripts/bpy/requirements.txt`).
- `npm run validate:catalog` - schema check for `src/data/honda-catalog.json` / `used-breakpoints.json`.
- `npm run shot` - Playwright screenshots at 390x844 (see "Visual verification")

## Layout: iPhone 390x844 portrait (mobile-first)
`.app` is a 3-row grid, capped at 390x844 and centered on larger screens:
1. **Top 45%** - 3D sunlit showroom/lot canvas (`ShowroomCanvas`). Mounted for the whole session; tab changes never recreate the WebGL context.
2. **Middle Deal HUD bar** (fixed 56px) - `CSI %`, `Streak Multiplier`, `Commission Banked`, and the `Step Pill` (`n/5 STAGE`).
   The canvas has four camera-preset chips pinned to its bottom edge (`Hero 3/4`, `Front DRL`, `Wheels/Profile`, `Rear/Hatch`); one-finger drag orbits, pinch zooms, no pan.
3. **Bottom ~50%** - thumb-friendly action drawer (stage rail, content, primary actions) with the tab bar (`Showroom`, `My Desk`, `My Garage`) pinned at the very bottom.

Rules: touch targets >= 44px tall; primary action buttons live in the lower half; respect `env(safe-area-inset-*)`; no hover-only UI; no horizontal page scroll; use `100dvh`, never `100vh`.

## Folders
- `src/data/` static game data (stages, tabs, paints). No logic.
- `src/game/` state and rules (`useDeal` reducer). No DOM, no Three.js.
- `src/components/` React UI.
- `src/three/` Three.js scene, GLB helpers, naming contract.
- `scripts/bpy/` Blender (bpy) scripts that produce/export the GLBs.
- `public/models/` generated `.glb` files (see "GLB assets and naming conventions").

## sRGB color management (strict) - official Honda paint codes must look right
Three.js already does linear-light PBR; the bugs come from converting twice (or never).
1. `THREE.ColorManagement.enabled = true` and `renderer.outputColorSpace = THREE.SRGBColorSpace`. Do not disable either.
2. **Give colors to Three as sRGB hex** (`new THREE.Color('#b3121b')`, `material.color.set(hex)`). It converts to linear internally. **Never** call `convertSRGBToLinear()` / `convertLinearToSRGB()` by hand, never pre-linearize values in `src/data/paints.ts`, and never use `color.setRGB(r, g, b)` for a spec-sheet color without passing `THREE.SRGBColorSpace` as the 4th arg.
3. **Color textures** (`map`, `emissiveMap`, `sheenColorMap`, paint flake color): `texture.colorSpace = THREE.SRGBColorSpace`. **Data textures** (normal, roughness, metalness, AO, clearcoat): leave `NoColorSpace`. GLTFLoader sets these correctly - do not override them after load.
4. **Tone mapping must preserve base color:** use `THREE.NeutralToneMapping` (Khronos PBR Neutral) or `NoToneMapping`. **Never ACES, Filmic, Cineon, or AgX** - they shift hue/saturation of paint.
5. Do not add CSS filters, `mix-blend-mode`, or opacity over the canvas. No post-processing pass without an explicit output sRGB step at the end.
6. In Blender, export with sRGB base color; keep one shared paint material (`MAT_Paint`) so code can recolor it. Do not bake lighting into base color. The one exception is **vertex AO**: it is baked into the `COLOR_0` attribute (1.0 on open surfaces, darker only in creases, under the car and in wheel arches), never into the material's base color factor, so exposed paint keeps its exact catalog hex.
7. Paint hexes in `src/data/paints.ts` carry `verified: boolean`. Treat `false` as a placeholder; verify against the official swatch for the paint code before flipping it.

## GLB assets and naming conventions
Everything in `public/models/` is **generated** by `scripts/bpy/bake_honda_fleet.py` (headless Blender via the pip `bpy` module, pinned in `scripts/bpy/requirements.txt`). Never hand-edit a GLB: change the script, run `npm run bake` (Python 3.13 + `pip install -r scripts/bpy/requirements.txt`), and commit the result. CI (`.github/workflows/bake-models.yml`) re-bakes on changes under `scripts/bpy/` and commits changed GLBs. Output is deterministic, so unchanged inputs give byte-identical files.

glTF conventions: meters, Y up, car faces **+Z**, **+X is the car's LEFT**, origin on the ground at the center between the axles.

Files: `crv_2027.glb`, `civic_sedan_2027.glb`, `passport_2027.glb` (2026 trims reuse the 2027 shape; Civic Hatchback has no model yet), `wheel_17_steel.glb`, `wheel_18_silver.glb`, `wheel_18_shark_gray_at.glb`, `wheel_18_black.glb`, `wheel_19_machined.glb`, `showroom_stage.glb`.

| Thing | Name | Notes |
|---|---|---|
| Car root | `car` | `extras`: model, length/width/height, wheelbase, ground_clearance, wheel_radius. |
| Toggleable / swappable child meshes | `body_paint`, `glass`, `mirrors`, `roof_rails`, `skid_garnish` (incl. recovery hooks), `exhaust`, `headlights_drl`, `badges` | Present in every car GLB. Toggle with `.visible` (`setPart`). Also present, never toggled: `interior`, `trim_black`, `underbody`, `taillights`. |
| Wheel mounts | `mount_FL`, `mount_FR`, `mount_RL`, `mount_RR` | Empty nodes at the hub centers; `extras.wheel_radius`. Left side = +X. |
| Wheel pack | root `wheel` with meshes `tire`, `rim` | Modelled for the LEFT side at a reference tire radius of 0.36 m, spin axis X. Runtime clones it into each mount, scaled by `mount.wheel_radius / 0.36`, rotated 180° about Y on the right side. |
| Stage | `floor`, `turntable`, `window_frame`, `sun_patches` | `turntable` top surface is where the car sits. |
| Materials | `MAT_<Name>` | One shared `MAT_Paint` (clearcoat baked in; runtime sets color/metalness/roughness from `honda-catalog.json`), `MAT_Glass` (alpha blend), `MAT_Tire`, `MAT_Rim*`, ... |

Names are case-sensitive; no spaces, no Blender `.001` suffixes (the bake script validates this, plus normals and baked AO, after every export). Add new names to `src/three/naming.ts`, the bake script and this table together. Catalog -> asset mapping (which GLB, which wheel pack, which parts are on) lives in `src/three/catalogModel.ts`; wheel packs that only approximate the real wheel are flagged `exact: false`.

### Real (Sketchfab) car models
Optional replacement of the procedural cars with real models: `export SKETCHFAB_API_TOKEN=...` (sketchfab.com/settings/password), `npm run models:fetch` (writes git-ignored `raw_models/` plus `raw_models/CREDITS.md`), then `npm run models:optimize` (`scripts/bpy/optimize_imported_car.py`: decimate to ~22k tris, real-world scale, nose to +Z, tires on Y=0, paint material renamed `body_paint`, textures <= 1024 px). To do it on GitHub instead of locally, add the repo secret `SKETCHFAB_API_TOKEN` and run the manual workflow `.github/workflows/fetch-and-optimize.yml` (Actions tab -> Run workflow); it commits the results to the branch. Outputs overwrite `public/models/{crv,passport,civic_sedan}_2027.glb`, list themselves in `public/models/imported.json` (the procedural bake then skips them) and copy the credits to `public/models/CREDITS.md`, which must ship with the files (CC-BY attribution). Imported cars keep their own baked wheels and have none of the `mount_*` / `roof_rails` / `skid_garnish` / `exhaust` nodes, so wheel swapping and part toggles are silent no-ops for them; paint swapping works through `body_paint` (`MAT_PAINT_NAMES` in `naming.ts`). Only use licenses that allow redistribution (the fetch script defaults to CC0 / CC-BY / CC-BY-SA).

## Visual verification of 3D changes (required)
Type-checks do not catch a black canvas, wrong colors, or a car out of frame. After ANY change to `src/three/`, lighting, materials, paints, models, or layout CSS:
1. `npm run build && npm run preview` (leave running)
2. `npm run shot` - Playwright renders at **390x844** (mobile + touch) into `screenshots/` (gitignored), exits non-zero on console errors or a blank canvas.
3. **Open the PNGs and actually look at them** (car fully in frame, paint color plausible, HUD not covered, no clipped text). Use `--scale 2` for screenshots a person will review.
- The sandbox's preinstalled Chromium is used automatically (`/opt/pw-browsers/chromium`); override with `CHROMIUM_PATH`. Don't run `playwright install`.
- Headless uses SwiftShader (software GL): fine for layout/color checks, not for performance numbers.
- `ShowroomCanvas` sets `data-ready="true"` after the first rendered frame; wait on that, not on timeouts.

## PWA
`public/manifest.webmanifest`, `public/sw.js` (app-shell cache, registered in production only), icons in `public/icons/` (regenerate PNGs from `icon.svg` with `node scripts/make-icons.mjs`). Bump `CACHE` in `sw.js` when caching behavior changes.

## Code style
Strict TS (no `any`, no unused locals). Dispose Three.js geometries/materials/renderer on unmount. Keep game rules in `src/game/`, never in components.
