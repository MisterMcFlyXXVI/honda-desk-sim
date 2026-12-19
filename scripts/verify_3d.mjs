// Visual verification of the playable build at iPhone 390x844 (mobile + touch, SwiftShader GL).
// Usage: npm run build && (npm run preview &) && npm run verify:3d -- [--url http://localhost:4173] [--out tmp/verify] [--scale 1|2]
// Writes PNGs to tmp/verify/, prints a report, exits 1 on console/WebGL errors, a blank canvas or broken layout.
import { arg, distinctColors, launch, layoutProblems, mkout, open } from './lib/browser.mjs';

const base = arg('url', 'http://localhost:4173');
const out = mkout(arg('out', 'tmp/verify'));
const { browser, page, problems } = await launch({ scale: Number(arg('scale', '1')) });
const report = [];
const q = (o) => `${base}/?${Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
const CR_V = '2027-cr-v-trailsport-hybrid';

async function carShot(file, vehicle, params, preset) {
  await open(page, q({ vehicle, ...params }), vehicle);
  if (preset) {
    await page.getByRole('button', { name: preset }).click();
    await page.waitForTimeout(1800);
  }
  const n = await distinctColors(page);
  if (n < 6) problems.push(`${file}: canvas looks blank (distinct colors ${n})`);
  problems.push(...(await layoutProblems(page, file)));
  await page.screenshot({ path: `${out}/${file}.png` });
  report.push(`${file}.png  vehicle=${vehicle}  distinct colors=${n}`);
}

// 1-2: 2027 CR-V TrailSport Hybrid in Ash Green Metallic (G-545M).
await carShot('01-crv-trailsport-ash-green-hero', CR_V, { paint: 'G-545M', camera: 'hero' });
await carShot('02-crv-trailsport-ash-green-wheels', CR_V, { paint: 'G-545M', camera: 'wheels' });
// 3: Civic Sedan Sport-L. 4: Passport TrailSport.
await carShot('03-civic-sedan-sport-l-hero', '2027-civic-sedan-sport-l', { camera: 'hero' });
await carShot('04-passport-trailsport-hero', '2027-passport-trailsport', { camera: 'hero' });

// Wave 2 models mapped to existing GLB fallbacks (coupe/sedan -> civic, SUV/van -> crv, 3-row/truck -> passport).
const WAVE2 = [
  ['09-wave2-prelude-coupe-hero', '2027-prelude-hybrid'],
  ['10-wave2-hr-v-ex-l-awd-hero', '2027-hr-v-ex-l-awd'],
  ['11-wave2-odyssey-elite-hero', '2027-odyssey-elite'],
  ['12-wave2-ridgeline-trailsport-hero', '2026-ridgeline-trailsport'],
  ['13-wave2-pilot-trailsport-elite-hero', '2027-pilot-trailsport-elite'],
  ['14-wave2-accord-touring-hybrid-hero', '2027-accord-touring-hybrid'],
];
for (const [file, vehicle] of WAVE2) await carShot(file, vehicle, { camera: 'hero' });

// 5: Walkaround multiple-choice pop-up in the drawer. 6: Price Match worksheet card (two seeds: different quotes).
await open(page, q({ seed: 3, stage: 'WALKAROUND', vehicle: CR_V, paint: 'G-545M' }), CR_V);
const choices = await page.locator('[data-testid="walkaround-popup"] .choice').count();
if (choices !== 4) problems.push(`walkaround: expected 4 choices, found ${choices}`);
problems.push(...(await layoutProblems(page, 'walkaround')));
await page.screenshot({ path: `${out}/05-walkaround-popup.png` });
report.push(`05-walkaround-popup.png  choices=${choices}`);
await page.locator('.choice').first().click(); // answered state with feedback toast
await page.screenshot({ path: `${out}/05b-walkaround-answered.png` });

for (const seed of [3, 4]) {
  await open(page, q({ seed, stage: 'PRICE MATCH', vehicle: CR_V, paint: 'G-545M' }), CR_V);
  const rows = await page.locator('[data-testid="worksheet"] .ws-row').count();
  if (rows < 6) problems.push(`price match seed ${seed}: worksheet has ${rows} rows`);
  problems.push(...(await layoutProblems(page, `price-match-${seed}`)));
  await page.screenshot({ path: `${out}/06-price-match-seed${seed}.png` });
  report.push(`06-price-match-seed${seed}.png  worksheet rows=${rows}`);
}

// 7-8: Discovery (4 cards) and F&I menu.
await open(page, q({ seed: 3 }));
await page.locator('.cand').first().click();
await page.screenshot({ path: `${out}/07-discovery.png` });
await open(page, q({ seed: 3, stage: 'F&I', vehicle: CR_V }), CR_V);
await page.screenshot({ path: `${out}/08-fi-menu.png` });
problems.push(...(await layoutProblems(page, 'f&i')));

await browser.close();
console.log(report.join('\n'));
if (problems.length) {
  console.error('PROBLEMS:\n' + problems.join('\n'));
  process.exit(1);
}
console.log(`OK: ${out}/ (no console errors, canvases rendered, layout within 390x844)`);
