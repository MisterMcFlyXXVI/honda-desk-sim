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
- `npm run shot` - Playwright screenshots at 390x844 (see "Visual verification")

## Layout: iPhone 390x844 portrait (mobile-first)
`.app` is a 3-row grid, capped at 390x844 and centered on larger screens:
1. **Top 45%** - 3D sunlit showroom/lot canvas (`ShowroomCanvas`). Mounted for the whole session; tab changes never recreate the WebGL context.
2. **Middle Deal HUD bar** (fixed 56px) - `CSI %`, `Streak Multiplier`, `Commission Banked`, and the `Step Pill` (`n/5 STAGE`).
3. **Bottom ~50%** - thumb-friendly action drawer (stage rail, content, primary actions) with the tab bar (`Showroom`, `My Desk`, `My Garage`) pinned at the very bottom.

Rules: touch targets >= 44px tall; primary action buttons live in the lower half; respect `env(safe-area-inset-*)`; no hover-only UI; no horizontal page scroll; use `100dvh`, never `100vh`.

## Folders
- `src/data/` static game data (stages, tabs, paints). No logic.
- `src/game/` state and rules (`useDeal` reducer). No DOM, no Three.js.
- `src/components/` React UI.
- `src/three/` Three.js scene, GLB helpers, naming contract.
- `scripts/bpy/` Blender (bpy) scripts that produce/export the GLBs.
- `public/models/` exported `.glb` files, named `<year>-<model>-<trim>.glb` (e.g. `2026-civic-sport.glb`).

## sRGB color management (strict) - official Honda paint codes must look right
Three.js already does linear-light PBR; the bugs come from converting twice (or never).
1. `THREE.ColorManagement.enabled = true` and `renderer.outputColorSpace = THREE.SRGBColorSpace`. Do not disable either.
2. **Give colors to Three as sRGB hex** (`new THREE.Color('#b3121b')`, `material.color.set(hex)`). It converts to linear internally. **Never** call `convertSRGBToLinear()` / `convertLinearToSRGB()` by hand, never pre-linearize values in `src/data/paints.ts`, and never use `color.setRGB(r, g, b)` for a spec-sheet color without passing `THREE.SRGBColorSpace` as the 4th arg.
3. **Color textures** (`map`, `emissiveMap`, `sheenColorMap`, paint flake color): `texture.colorSpace = THREE.SRGBColorSpace`. **Data textures** (normal, roughness, metalness, AO, clearcoat): leave `NoColorSpace`. GLTFLoader sets these correctly - do not override them after load.
4. **Tone mapping must preserve base color:** use `THREE.NeutralToneMapping` (Khronos PBR Neutral) or `NoToneMapping`. **Never ACES, Filmic, Cineon, or AgX** - they shift hue/saturation of paint.
5. Do not add CSS filters, `mix-blend-mode`, or opacity over the canvas. No post-processing pass without an explicit output sRGB step at the end.
6. In Blender, export with sRGB base color; keep one shared paint material (`MAT_Paint`) so code can recolor it. Do not bake lighting into base color.
7. Paint hexes in `src/data/paints.ts` carry `verified: boolean`. Treat `false` as a placeholder; verify against the official swatch for the paint code before flipping it.

## GLB naming conventions
Contract implemented in `src/three/naming.ts` (runtime helpers) and mirrored by `src/three/placeholderCar.ts`. glTF conventions: **meters, Y up, car faces +Z, +X is the car's LEFT**, origin on the ground at the center between the axles. Apply transforms before export.

| Thing | Name | Notes |
|---|---|---|
| Painted body mesh | `BODY_<Part>` | `BODY_Hood`, `BODY_Door_FL`, `BODY_Roof`. All use the single shared material `MAT_Paint`. |
| Glass | `GLASS_<Part>` | material `MAT_Glass` |
| Lamps | `LIGHT_<Part>` | emissive material `MAT_Lamp` |
| Wheel set (swappable) | group `WHEEL_SET_<Name>` | `WHEEL_SET_Stock`, `WHEEL_SET_Sport`. Exactly one visible at a time (`setWheelSet`). |
| Wheel in a set | `WHEEL_FL`, `WHEEL_FR`, `WHEEL_RL`, `WHEEL_RR` | child of its set; pivot at hub center, spin axis = X. Tire `MAT_Tire`, rim `MAT_Rim<Set>`. |
| Trim toggle | `TRIM_<Name>` | child nodes under a `TRIMS` group, toggled by `.visible` (`setTrim`). Hidden by default unless factory-standard for the trim level. |
| Materials | `MAT_<Name>` | `MAT_Paint`, `MAT_Glass`, `MAT_Tire`, `MAT_TrimBlack`, ... |

Names are case-sensitive; no spaces, no Blender `.001` suffixes (the exporter script must strip/validate them). Add new prefixes to `naming.ts` and this table together.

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
