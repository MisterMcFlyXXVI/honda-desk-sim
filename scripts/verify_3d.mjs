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

// 5: Shift HUD: live clock, quota pips, mute toggle, patience bar draining, avatar + mood.
await open(page, q({ seed: 3, vehicle: CR_V, paint: 'G-545M' }), CR_V);
for (const id of ['deal-hud', 'shift-clock', 'quota', 'mute-toggle', 'hud-streak', 'hud-patience', 'patience', 'customer-avatar', 'mood']) {
  if (!(await page.getByTestId(id).count())) problems.push(`hud: missing [data-testid="${id}"]`);
}
const clock0 = Number(await page.getByTestId('shift-clock').getAttribute('data-minutes'));
const pat0 = Number(await page.getByTestId('patience').getAttribute('data-value'));
const mute0 = await page.getByTestId('mute-toggle').getAttribute('aria-pressed');
await page.getByTestId('mute-toggle').click();
const mute1 = await page.getByTestId('mute-toggle').getAttribute('aria-pressed');
if (mute1 === mute0) problems.push('hud: mute toggle did not change state');
await page.getByTestId('mute-toggle').click();
await page.waitForTimeout(2000);
const clock1 = Number(await page.getByTestId('shift-clock').getAttribute('data-minutes'));
const pat1 = Number(await page.getByTestId('patience').getAttribute('data-value'));
if (!(clock1 > clock0)) problems.push(`hud: shift clock did not advance (${clock0} -> ${clock1})`);
if (!(pat1 < pat0)) problems.push(`hud: patience bar did not drain (${pat0} -> ${pat1})`);
const quotaText = (await page.getByTestId('quota').textContent())?.replace(/\s+/g, ' ').trim() ?? '';
if (!quotaText.includes('0/3')) problems.push(`hud: quota text unexpected "${quotaText}"`);
const mood0 = await page.getByTestId('mood').textContent();
problems.push(...(await layoutProblems(page, 'shift-hud')));
await page.screenshot({ path: `${out}/05-shift-hud.png` });
report.push(`05-shift-hud.png  clock ${clock0}->${clock1}  patience ${pat0}->${pat1}  mood=${mood0}  quota="${quotaText}"`);

// 6: Walkaround multiple-choice pop-up in the drawer.
await open(page, q({ seed: 3, stage: 'WALKAROUND', vehicle: CR_V, paint: 'G-545M' }), CR_V);
const choices = await page.locator('[data-testid="walkaround-popup"] .choice').count();
if (choices !== 4) problems.push(`walkaround: expected 4 choices, found ${choices}`);
problems.push(...(await layoutProblems(page, 'walkaround')));
await page.screenshot({ path: `${out}/05b-walkaround-popup.png` });
report.push(`05b-walkaround-popup.png  choices=${choices}`);
await page.locator('.choice').first().click(); // answered state with feedback toast + HUD pop
await page.waitForTimeout(150);
await page.screenshot({ path: `${out}/05c-walkaround-answered.png` });

/** Read the competing quote grid and infer which suspect lines mismatch from the rendered values. */
async function readSuspects() {
  return page.locator('[data-testid="quote-sheet"] .ws-row[data-line]').evaluateAll((rows) =>
    rows.map((r) => {
      const ours = r.querySelector('.ws-ours')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      const theirs = r.querySelector('.ws-theirs')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      const line = r.getAttribute('data-line') ?? '';
      const mismatch = line === 'doc' ? theirs !== 'Written & signed' : ours !== theirs;
      return { line, mismatch };
    }),
  );
}

// 7: Interactive Competing Quote Sheet: fresh sheet, flagged lines, green stamp, and red stamp.
// Seed 6 produces a bait quote (buried fees); seed 4 produces a different-year bait.
await open(page, q({ seed: 6, stage: 'PRICE MATCH', vehicle: CR_V, paint: 'G-545M' }), CR_V);
await page.waitForTimeout(200);
const tappable = await page.locator('[data-testid="quote-sheet"] .ws-row[data-line]').count();
const freshRows = await page.locator('[data-testid="quote-sheet"] .ws-row').count();
if (tappable !== 5) problems.push(`quote sheet: expected 5 tappable suspect lines, found ${tappable}`);
if (freshRows < 7) problems.push(`quote sheet: expected at least 7 rows, found ${freshRows}`);
const sheetBox = await page.getByTestId('quote-sheet').boundingBox();
if (!sheetBox || sheetBox.height < tappable * 44 - 4) problems.push(`quote sheet: card height ${Math.round(sheetBox?.height ?? 0)} clips its ${tappable} 44px suspect rows`);
problems.push(...(await layoutProblems(page, 'price-match-sheet')));
await page.screenshot({ path: `${out}/06-price-match-sheet.png` });
report.push(`06-price-match-sheet.png  tappable=${tappable}  rows=${freshRows}`);

const suspects = await readSuspects();
// Toggle a row on and off to prove the tap interaction works.
const anyLine = suspects[0]?.line ?? 'year';
const row = page.locator(`[data-testid="quote-sheet"] .ws-row[data-line="${anyLine}"]`);
await row.click();
if ((await row.getAttribute('aria-pressed')) !== 'true') problems.push(`quote sheet: tapping ${anyLine} did not flag it`);
await row.click();
if ((await row.getAttribute('aria-pressed')) !== 'false') problems.push(`quote sheet: tapping ${anyLine} again did not clear the flag`);
const defects = suspects.filter((x) => x.mismatch);
if (!defects.length) problems.push('quote sheet: expected seed 6 to have at least one suspect line');
for (const s of defects) {
  const r = page.locator(`[data-testid="quote-sheet"] .ws-row[data-line="${s.line}"]`);
  await r.click();
  if ((await r.getAttribute('aria-pressed')) !== 'true') problems.push(`quote sheet: suspect ${s.line} did not stay flagged`);
}
await page.waitForTimeout(100);
await page.screenshot({ path: `${out}/06b-price-match-flagged.png` });
const rightChoice = defects.length ? 'hold' : 'match';
await page.getByTestId(`stamp-${rightChoice}`).click();
await page.waitForSelector('[data-testid="stamp"]', { timeout: 5000 });
const greenResult = await page.getByTestId('stamp').getAttribute('data-result');
if (greenResult !== 'green') problems.push(`quote sheet: correct stamp was "${greenResult}", expected green`);
const greenPop = (await page.getByTestId('hud-pops').textContent()) ?? '';
if (!greenPop.includes('SPIFF')) problems.push(`quote sheet: green stamp missing spiff popup ("${greenPop}")`);
problems.push(...(await layoutProblems(page, 'price-match-green-stamp')));
await page.waitForTimeout(260);
await page.screenshot({ path: `${out}/06c-price-match-stamp-green.png` });
report.push(`06b-price-match-flagged.png / 06c-price-match-stamp-green.png  suspects=${defects.map((s) => s.line).join(',') || 'none'}  result=${greenResult}  pop="${greenPop.trim()}"`);

// Red stamp: seed 4 with no flags and the wrong stamp slams a red "gross" penalty.
await open(page, q({ seed: 4, stage: 'PRICE MATCH', vehicle: CR_V, paint: 'G-545M' }), CR_V);
const suspectsRed = await readSuspects();
const wrongChoice = suspectsRed.some((s) => s.mismatch) ? 'match' : 'hold';
await page.getByTestId(`stamp-${wrongChoice}`).click();
await page.waitForSelector('[data-testid="stamp"]', { timeout: 5000 });
const redResult = await page.getByTestId('stamp').getAttribute('data-result');
if (redResult !== 'red') problems.push(`quote sheet: wrong stamp was "${redResult}", expected red`);
const redPop = (await page.getByTestId('hud-pops').textContent()) ?? '';
if (!redPop.includes('GROSS')) problems.push(`quote sheet: red stamp missing gross popup ("${redPop}")`);
problems.push(...(await layoutProblems(page, 'price-match-red-stamp')));
await page.waitForTimeout(260);
await page.screenshot({ path: `${out}/06d-price-match-stamp-red.png` });
report.push(`06d-price-match-stamp-red.png  suspects=${suspectsRed.filter((s) => s.mismatch).map((s) => s.line).join(',') || 'none'}  result=${redResult}  pop="${redPop.trim()}"`);

// 8-9: Discovery (4 cards) and F&I menu.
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
