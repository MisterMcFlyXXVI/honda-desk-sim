// Download free, downloadable Honda models from Sketchfab (Data API v3) into raw_models/.
//
//   export SKETCHFAB_API_TOKEN=...        # sketchfab.com/settings/password -> "API token"
//   node scripts/fetch_sketchfab_models.mjs [--only crv passport civic_sedan hrv accord pilot odyssey]
//        [--licenses cc0,by,by-sa]         allowed license slugs for the core models (default; NC/ND are excluded)
//        [--uid crv=<uid> passport=<uid>]  pin a specific model instead of searching
//        [--pick crv=2]                    take the 2nd search candidate instead of the 1st
//        [--list]                          only print candidates, download nothing
//
// Wave 2 models (hrv, accord, pilot, odyssey) accept cc0,by,by-sa,by-nc,free-st and are optional:
// when one cannot be found the script logs a warning and skips it, and exits 0 so the other models keep going.
//
// Output: raw_models/<key>.glb (or raw_models/<key>/scene.gltf when Sketchfab only offers a glTF zip),
// raw_models/manifest.json and raw_models/CREDITS.md (creator + license + source URL for every model).
// raw_models/ is git-ignored except CREDITS.md. Credits are copied into public/models/CREDITS.md by the optimizer step
// because CC-BY requires attribution wherever the converted files ship.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'raw_models');
const API = process.env.SKETCHFAB_API_BASE ?? 'https://api.sketchfab.com';
const TOKEN = process.env.SKETCHFAB_API_TOKEN;

if (!TOKEN) {
  console.error(
    'ERROR: SKETCHFAB_API_TOKEN is not set.\n' +
      '  1. Sign in at https://sketchfab.com and open https://sketchfab.com/settings/password\n' +
      '  2. Copy your API token (the "Token" value, not your password).\n' +
      '  3. Run:  export SKETCHFAB_API_TOKEN=<your token>   then re-run this script.\n' +
      '  Never commit the token; it is only read from the environment.',
  );
  process.exit(1);
}

// ---- config -----------------------------------------------------------------------------------
/** What we look for. `name` must match the model title; `reject` filters toys, parts, concepts, etc. */
const TARGETS = {
  crv: {
    label: '2026 Honda CR-V',
    uids: ['806e25ce44ed441c93ef265dcfe135f9', '528b73270b7e4e339fee425de8a3845b'], // primary, then fallback
    queries: ['2026 Honda CR-V', 'Honda CR-V 2025', 'Honda CR-V 2024', 'Honda CR-V 2023'],
    name: /cr-?v/i,
    // 6th generation (MY2023+) shares the 2026/2027 body; older generations look different.
    prefer: [/2026/, /2025/, /2024/, /2023/],
    reject: /(lego|toy|wheel only|rim|interior only|concept|mod\b|rigged for|1st|2nd|3rd|4th|5th|2017|2018|2019|2020|2021|2022|2016|2015)/i,
  },
  passport: {
    label: '2026 Honda Passport',
    uids: ['3d394ab1b8ba48cfb8a17ac99183fa0c'], // pinned by the project owner; tried before searching
    queries: ['2026 Honda Passport', 'Honda Passport TrailSport', 'Honda Passport 2025', 'Honda Passport 2024'],
    name: /passport/i,
    prefer: [/2026/, /2025/, /2024/, /trailsport/i],
    reject: /(lego|toy|wheel only|rim|interior only|concept|1st|1994|1995|1996|1997|1998|1999|2000|2001|2002)/i,
  },
  civic_sedan: {
    label: '2022-2025 Honda Civic Sedan',
    uids: ['35cbd73adbe8411b80bdeeaa4f3cd151', '57d19da05aaa45e9a417535998975646'], // primary, then fallback
    queries: ['2025 Honda Civic Sedan', '2024 Honda Civic Sedan', '2023 Honda Civic Sedan', '2022 Honda Civic Sedan'],
    name: /civic/i,
    prefer: [/2025/, /2024/, /2023/, /2022/, /sedan/i],
    // Reject hatch/coupe/Type R/Si bodies and other generations.
    reject: /(lego|toy|wheel only|rim|interior only|concept|hatch|coupe|type[- ]?r|\bsi\b|2016|2017|2018|2019|2020|2021|2015|2014|2013|2012|1\d{3})/i,
  },
  // ---- Wave 2 (optional): a missing model is skipped with a warning, never a hard failure. ----
  hrv: {
    label: '2023-2027 Honda HR-V (US spec)',
    optional: true,
    licenses: ['cc0', 'by', 'by-sa', 'by-nc', 'free-st'],
    queries: ['Honda HR-V US-Spec', 'Honda HR-V', '2026 Honda HR-V', '2025 Honda HR-V'],
    name: /hr-?v/i,
    prefer: [/2026/, /2025/, /2024/, /2023/, /us[- ]?spec/i],
    // Reject the 1st generation (2016-2022) and non-US market names/builds.
    reject: /(lego|toy|wheel only|rim|interior only|concept|vezel|2015|2016|2017|2018|2019|2020|2021|2022)/i,
  },
  accord: {
    label: '2023-2027 Honda Accord',
    uids: ['426650a51329462b90630d0c6b7f4864'], // pinned; search fallback if unavailable
    optional: true,
    licenses: ['cc0', 'by', 'by-sa', 'by-nc', 'free-st'],
    queries: ['Honda Accord 11th gen', 'Honda Accord', '2026 Honda Accord', '2025 Honda Accord'],
    name: /accord/i,
    prefer: [/2026/, /2025/, /2024/, /2023/, /11th/i],
    // Reject 8th/9th/10th generation (pre-2023) and non-car props.
    reject: /(lego|toy|wheel only|rim|interior only|concept|8th|9th|10th|200[89]|201\d|202[0-2])/i,
  },
  pilot: {
    label: '2023-2027 Honda Pilot',
    uids: ['29a81813b84c4f4190c43132476f9b20'], // pinned; search fallback if unavailable
    optional: true,
    licenses: ['cc0', 'by', 'by-sa', 'by-nc', 'free-st'],
    queries: ['Honda Pilot', '2026 Honda Pilot', '2025 Honda Pilot', 'Honda Pilot TrailSport'],
    name: /pilot/i,
    prefer: [/2026/, /2025/, /2024/, /2023/, /trailsport/i],
    // Reject pre-2023 generations and non-car props.
    reject: /(lego|toy|wheel only|rim|interior only|concept|200\d|201\d|202[0-2])/i,
  },
  odyssey: {
    label: '2018-2027 Honda Odyssey',
    uids: ['df38e59596d64cebaeb62abc38c9136f'], // pinned; search fallback if unavailable
    optional: true,
    licenses: ['cc0', 'by', 'by-sa', 'by-nc', 'free-st'],
    queries: ['Honda Odyssey Sport-L 2026', 'Honda Odyssey 2018', 'Honda Odyssey'],
    name: /odyssey/i,
    // 5th generation (2018-2027); the 2018 fallback query is the same body.
    prefer: [/2026/, /2025/, /2024/, /2023/, /sport[- ]?l/i, /2018/],
    reject: /(lego|toy|wheel only|rim|interior only|concept|200\d|201[0-7])/i,
  },
};

// ---- args -------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const values = (n) => {
  const i = argv.indexOf(`--${n}`);
  if (i < 0) return [];
  const out = [];
  for (let k = i + 1; k < argv.length && !argv[k].startsWith('--'); k++) out.push(argv[k]);
  return out;
};
const kv = (n) => Object.fromEntries(values(n).map((s) => s.split('=')));
const only = values('only');
const allowed = new Set((values('licenses')[0] ?? 'cc0,by,by-sa').split(',').map((x) => x.trim()).filter(Boolean));
const pinned = kv('uid');
const picks = kv('pick');
const listOnly = flag('list');

// ---- helpers ----------------------------------------------------------------------------------
const auth = { Authorization: `Token ${TOKEN}` };

async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...auth, ...(init.headers ?? {}) } });
  if (res.status === 401 || res.status === 403) {
    throw new Error(`${res.status} from Sketchfab for ${path}: token rejected or model not downloadable with this account.`);
  }
  if (res.status === 429) throw new Error('429 rate limited by Sketchfab; wait a few minutes and retry.');
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${path}`);
  return res.json();
}

const targetLicenses = (target) => new Set(target.licenses ?? [...allowed]);
const licenseOk = (m, licenses) => licenses.has(m.license?.slug ?? '');
const describe = (m) =>
  `${m.name} | ${m.user?.displayName ?? '?'} | ${m.license?.slug ?? m.license?.label ?? 'no license'} | ${m.faceCount ?? '?'} faces | ${m.uid}`;

function score(target, m) {
  let s = 0;
  target.prefer.forEach((re, i) => {
    if (re.test(m.name)) s += (target.prefer.length - i) * 10;
  });
  s += Math.log10(1 + (m.likeCount ?? 0)) * 3;
  // Very heavy scans make poor sources: they decimate badly.
  if ((m.faceCount ?? 0) > 3_000_000) s -= 8;
  return s;
}

async function candidates(key, target, licenses) {
  const seen = new Map();
  for (const q of target.queries) {
    const url = `/v3/search?type=models&downloadable=true&count=24&sort_by=-likeCount&q=${encodeURIComponent(q)}`;
    const data = await api(url);
    for (const m of data.results ?? []) {
      if (!m.isDownloadable || seen.has(m.uid)) continue;
      if (!target.name.test(m.name) || target.reject.test(m.name)) continue;
      if (!licenseOk(m, licenses)) continue;
      seen.set(m.uid, m);
    }
  }
  return [...seen.values()].sort((a, b) => score(target, b) - score(target, a));
}

async function chooseModel(key, target) {
  const licenses = targetLicenses(target);
  // 1. Pinned UIDs (--uid first, then the ones in TARGETS) in order. A pin skips the title filter (the owner picked it
  //    by hand) but must still be downloadable and use an allowed license.
  const pins = [pinned[key], ...(target.uids ?? [])].filter(Boolean);
  for (const uid of pins) {
    try {
      const m = await api(`/v3/models/${uid}`);
      if (!target.name.test(m.name)) console.warn(`[${key}] note: pinned ${uid} is titled "${m.name}" (not matching ${target.name}); using it because it is pinned.`);
      if (!m.isDownloadable) {
        console.warn(`[${key}] pinned ${uid} ("${m.name}") is not downloadable; trying the next option.`);
        continue;
      }
      if (!licenseOk(m, licenses)) {
        console.warn(`[${key}] pinned ${uid} ("${m.name}") has license "${m.license?.slug}", not in allowed licenses ${[...licenses].join(',')}; trying the next option.`);
        continue;
      }
      return m;
    } catch (e) {
      console.warn(`[${key}] could not read pinned uid ${uid}: ${e.message}; trying the next option.`);
    }
  }
  // 2. Search fallback.
  const list = await candidates(key, target, licenses);
  console.log(`[${key}] search fallback: ${list.length} candidates (licenses: ${[...licenses].join('/')}):`);
  list.slice(0, 8).forEach((m, i) => console.log(`   ${i + 1}. ${describe(m)}`));
  if (!list.length) throw new Error(`no usable ${target.label}: pinned UIDs failed and search found nothing with licenses ${[...licenses].join(',')}; try --uid ${key}=<uid>`);
  return list[Math.max(0, Number(picks[key] ?? 1) - 1)] ?? list[0];
}

async function saveUrl(url, file) {
  const res = await fetch(url); // signed S3 URL: must NOT carry the Sketchfab token
  if (!res.ok) throw new Error(`download failed: ${res.status} ${res.statusText}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(file, buf);
  return buf;
}

function unzip(zip, dest) {
  mkdirSync(dest, { recursive: true });
  try {
    execFileSync('unzip', ['-q', '-o', zip, '-d', dest]);
  } catch {
    // No unzip binary: fall back to Python's stdlib (always present where Blender/bpy runs).
    execFileSync('python3', ['-m', 'zipfile', '-e', zip, dest]);
  }
}

function findGltf(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      const r = findGltf(p);
      if (r) return r;
    } else if (/\.(gltf|glb)$/i.test(e.name)) return p;
  }
  return null;
}

async function download(key, m) {
  const info = await api(`/v3/models/${m.uid}/download`);
  mkdirSync(OUT, { recursive: true });
  if (info.glb?.url) {
    const file = join(OUT, `${key}.glb`);
    await saveUrl(info.glb.url, file);
    return { path: `raw_models/${key}.glb`, format: 'glb' };
  }
  if (!info.gltf?.url) throw new Error(`model ${m.uid} has no glb/gltf download (formats: ${Object.keys(info).join(', ')})`);
  const zip = join(OUT, `${key}.zip`);
  await saveUrl(info.gltf.url, zip);
  const dir = join(OUT, key);
  rmSync(dir, { recursive: true, force: true });
  unzip(zip, dir);
  rmSync(zip);
  const gltf = findGltf(dir);
  if (!gltf) throw new Error(`zip for ${key} contained no .gltf/.glb`);
  if (/\.glb$/i.test(gltf)) {
    renameSync(gltf, join(OUT, `${key}.glb`));
    rmSync(dir, { recursive: true, force: true });
    return { path: `raw_models/${key}.glb`, format: 'glb (from zip)' };
  }
  return { path: gltf.slice(ROOT.length + 1), format: 'gltf (zip extracted)' };
}

// ---- main -------------------------------------------------------------------------------------
const keys = Object.keys(TARGETS).filter((k) => !only.length || only.includes(k));
if (!keys.length) {
  console.error(`Nothing to do: --only must be some of ${Object.keys(TARGETS).join(', ')}`);
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
const manifest = {};
let failed = 0;
const skipped = [];
for (const key of keys) {
  const target = TARGETS[key];
  try {
    const m = await chooseModel(key, target);
    console.log(`[${key}] chose: ${describe(m)}`);
    if (listOnly) continue;
    const got = await download(key, m);
    const size = statSync(join(ROOT, got.path)).size;
    console.log(`[${key}] saved ${got.path} (${got.format}, ${(size / 1e6).toFixed(1)} MB)`);
    manifest[key] = {
      ...got,
      uid: m.uid,
      title: m.name,
      creator: m.user?.displayName ?? m.user?.username ?? 'unknown',
      creatorUrl: m.user?.profileUrl ?? null,
      license: m.license?.label ?? m.license?.slug ?? 'unknown',
      licenseSlug: m.license?.slug ?? null,
      sourceUrl: m.viewerUrl ?? `https://sketchfab.com/3d-models/${m.uid}`,
      faceCount: m.faceCount ?? null,
      wanted: target.label,
    };
  } catch (e) {
    if (target.optional) {
      skipped.push(key);
      console.warn(`[${key}] WARNING: optional Wave 2 model skipped: ${e.message}`);
    } else {
      failed++;
      console.error(`[${key}] FAILED: ${e.message}`);
    }
  }
}
if (skipped.length) {
  console.warn(`[fetch] skipped optional models: ${skipped.join(', ')}. The downloaded models still optimize and commit.`);
}

if (!listOnly && Object.keys(manifest).length) {
  const manifestPath = join(OUT, 'manifest.json');
  let merged = manifest;
  if (existsSync(manifestPath)) {
    try {
      merged = { ...JSON.parse(readFileSync(manifestPath, 'utf8')), ...manifest };
    } catch {
      /* corrupt manifest: overwrite */
    }
  }
  writeFileSync(manifestPath, JSON.stringify(merged, null, 2) + '\n');
  const lines = [
    '# Model credits',
    '',
    'Source models are downloaded from [Sketchfab](https://sketchfab.com) under the licenses listed below and then',
    '**modified** (decimated, re-scaled, re-oriented, materials renamed) by `scripts/bpy/optimize_imported_car.py`.',
    'Honda and model names are trademarks of Honda Motor Co., Ltd.; this project is not affiliated with Honda.',
    '',
  ];
  for (const [key, v] of Object.entries(merged)) {
    lines.push(
      `## ${v.wanted} (\`${key}\`)`,
      `- Title: "${v.title}"`,
      `- Creator: ${v.creator}${v.creatorUrl ? ` (${v.creatorUrl})` : ''}`,
      `- License: ${v.license}`,
      `- Source: ${v.sourceUrl}`,
      `- Raw file: \`${v.path}\``,
      '',
    );
  }
  writeFileSync(join(OUT, 'CREDITS.md'), lines.join('\n'));
  console.log('Wrote raw_models/manifest.json and raw_models/CREDITS.md');
} else if (!listOnly) {
  // Optional-only run where nothing downloaded: still leave a usable credits file when one exists.
  console.warn('[fetch] no models downloaded in this run; raw_models/CREDITS.md was not changed.');
}
process.exit(failed ? 1 : 0);
