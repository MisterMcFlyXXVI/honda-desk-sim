// Shared Playwright helpers for scripts/screenshot.mjs and scripts/verify_3d.mjs (iPhone 390x844, SwiftShader GL).
import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';

export const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
};

export async function launch({ scale = 1 } = {}) {
  const executablePath = process.env.CHROMIUM_PATH ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
  const browser = await chromium.launch({ executablePath, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => {
    // SwiftShader emits harmless "GL Driver Message" perf warnings; ignore only those.
    if (m.text().includes('GL Driver Message')) return;
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  return { browser, page, problems };
}

export const mkout = (dir) => (mkdirSync(dir, { recursive: true }), dir);

/** Open a URL and wait for the WebGL canvas and the requested car (data-vehicle) to be ready. */
export async function open(page, url, vehicleId) {
  await page.goto(url);
  await page.waitForSelector('[data-testid="showroom-canvas"][data-ready="true"]', { timeout: 30000 });
  await page.waitForFunction((v) => {
    const el = document.querySelector('[data-testid="showroom-canvas"]');
    return el && el.dataset.vehicle && (!v || el.dataset.vehicle === v);
  }, vehicleId ?? null, { timeout: 60000 });
  await page.waitForTimeout(1600);
}

/** Number of distinct coarse colors in the canvas screenshot: tiny means a black/blank canvas. */
export async function distinctColors(page) {
  const png = (await page.locator('[data-testid="showroom-canvas"]').screenshot()).toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const t = document.createElement('canvas');
    t.width = 48;
    t.height = 48;
    const g = t.getContext('2d');
    g.drawImage(img, 0, 0, 48, 48);
    const d = g.getImageData(0, 0, 48, 48).data;
    const s = new Set();
    for (let i = 0; i < d.length; i += 4) s.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
    return s.size;
  }, png);
}

/** Layout invariants for the phone layout: no horizontal scroll, HUD and tab bar on screen. */
export async function layoutProblems(page, label) {
  const r = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    hud: document.querySelector('[data-testid="deal-hud"]')?.getBoundingClientRect().toJSON(),
    tab: document.querySelector('.tabbar')?.getBoundingClientRect().toJSON(),
    small: [...document.querySelectorAll('button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43.5).map((b) => b.textContent?.trim().slice(0, 24)),
  }));
  const out = [];
  if (r.sw > 390) out.push(`${label}: horizontal scroll (scrollWidth ${r.sw})`);
  if (!r.hud || r.hud.height < 50) out.push(`${label}: HUD missing or squashed`);
  if (!r.tab || r.tab.bottom > 844.5) out.push(`${label}: tab bar off screen`);
  if (r.small.length) out.push(`${label}: touch targets under 44px: ${r.small.join(', ')}`);
  return out;
}
