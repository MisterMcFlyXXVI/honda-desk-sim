// Quick smoke screenshots at 390x844. Usage: npm run build && (npm run preview &) && npm run shot -- [--url ...] [--out screenshots] [--scale 1|2]
// For the full spec set (named cars, paints, walkaround, price match) use `npm run verify:3d`.
import { arg, distinctColors, launch, layoutProblems, mkout, open } from './lib/browser.mjs';

const url = arg('url', 'http://localhost:4173');
const out = mkout(arg('out', 'screenshots'));
const { browser, page, problems } = await launch({ scale: Number(arg('scale', '1')) });

await open(page, url);
const distinct = await distinctColors(page);
if (distinct < 6) problems.push(`canvas looks blank (distinct colors: ${distinct})`);
problems.push(...(await layoutProblems(page, 'lobby')));
await page.screenshot({ path: `${out}/01-lobby.png` });
for (const [i, stage] of ['DISCOVERY', 'WALKAROUND', 'PRICE MATCH', 'F&I'].entries()) {
  await open(page, `${url}/?seed=5&stage=${encodeURIComponent(stage)}`);
  problems.push(...(await layoutProblems(page, stage)));
  await page.screenshot({ path: `${out}/0${i + 2}-${stage.replace(/\W/g, '').toLowerCase()}.png` });
}
await page.getByRole('tab', { name: 'My Desk' }).click();
await page.screenshot({ path: `${out}/06-my-desk.png` });
await page.getByRole('tab', { name: 'My Garage' }).click();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/07-my-garage.png` });

const canvas = page.locator('[data-testid="showroom-canvas"]');
for (const id of ['2027-civic-sedan-sport-touring-hybrid', '2027-passport-trailsport', '2027-cr-v-trailsport-hybrid']) {
  await open(page, `${url}/?vehicle=${id}&camera=hero`, id);
  await canvas.screenshot({ path: `${out}/model-${id}.png` });
}
for (const label of ['Front DRL', 'Wheels/Profile', 'Rear/Hatch']) {
  await page.getByRole('button', { name: label }).click();
  await page.waitForTimeout(1500);
  await canvas.screenshot({ path: `${out}/camera-${label.replace(/\W/g, '')}.png` });
}

await browser.close();
if (problems.length) {
  console.error('PROBLEMS:\n' + problems.join('\n'));
  process.exit(1);
}
console.log(`OK: ${out}/ (canvas distinct colors: ${distinct})`);
