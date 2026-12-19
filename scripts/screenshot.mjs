// Visual verification for 3D/UI changes at the target viewport (iPhone 390x844 portrait).
// Usage: npm run build && (npm run preview &) && npm run shot -- [--url http://localhost:4173] [--out screenshots] [--scale 1|2]
// Fails (exit 1) on console errors/page errors or if the WebGL canvas never becomes ready or renders blank.
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

// Use CHROMIUM_PATH, else the sandbox's preinstalled Chromium, else Playwright's own download.
const executablePath = process.env.CHROMIUM_PATH ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
import { mkdirSync } from 'node:fs';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
};
const url = arg('url', 'http://localhost:4173');
const out = arg('out', 'screenshots');
const scale = Number(arg('scale', '1'));
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale, hasTouch: true, isMobile: true });
const page = await ctx.newPage();

const problems = [];
page.on('console', (m) => {
  // SwiftShader (software GL in CI/sandbox) emits harmless "GL Driver Message" perf warnings; ignore only those.
  if (m.text().includes('GL Driver Message')) return;
  if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()}`);
});
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));

await page.goto(url);
await page.waitForSelector('[data-testid="showroom-canvas"][data-ready="true"]', { timeout: 20000 });
await page.waitForTimeout(500); // let a few frames render

// Sanity: the canvas region of a real screenshot must contain several distinct colors (not blank/black).
// (Reading the WebGL buffer directly would be blank without preserveDrawingBuffer, so analyze a screenshot.)
const png = (await page.locator('[data-testid="showroom-canvas"]').screenshot()).toString('base64');
const distinct = await page.evaluate(async (b64) => {
  const img = new Image();
  img.src = `data:image/png;base64,${b64}`;
  await img.decode();
  const t = document.createElement('canvas');
  t.width = 48; t.height = 48;
  const g = t.getContext('2d');
  g.drawImage(img, 0, 0, 48, 48);
  const d = g.getImageData(0, 0, 48, 48).data;
  const s = new Set();
  for (let i = 0; i < d.length; i += 4) s.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
  return s.size;
}, png);
if (distinct < 6) problems.push(`canvas looks blank (distinct colors: ${distinct})`);

const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
await shot('01-showroom-discovery');
for (const [i, name] of ['walkaround', 'price-match', 'fi', 'delivery'].entries()) {
  await page.getByRole('button', { name: 'Next step' }).click();
  await shot(`0${i + 2}-showroom-${name}`);
}
await page.getByRole('tab', { name: 'My Desk' }).click();
await shot('06-my-desk');
await page.getByRole('tab', { name: 'My Garage' }).click();
await shot('07-my-garage');

await browser.close();
if (problems.length) {
  console.error('PROBLEMS:\n' + problems.join('\n'));
  process.exit(1);
}
console.log(`OK: ${out}/ (canvas distinct colors: ${distinct})`);
