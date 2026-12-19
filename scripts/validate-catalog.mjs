// Validates src/data/honda-catalog.json and used-breakpoints.json against the agreed schema.
import { readFileSync } from 'node:fs'

const errs = []
const bad = (id, m) => errs.push(`${id}: ${m}`)
const isStr = (v) => typeof v === 'string' && v.length > 0
const isInt = (v) => Number.isInteger(v)
const keysEq = (id, path, o, keys) => {
  const k = Object.keys(o).sort().join()
  if (k !== [...keys].sort().join()) bad(id, `${path} keys [${Object.keys(o)}] != [${keys}]`)
}
const arrStr = (id, path, a) => {
  if (!Array.isArray(a) || !a.every((s) => typeof s === 'string')) bad(id, `${path} must be string[]`)
}

const d = JSON.parse(readFileSync('src/data/honda-catalog.json', 'utf8'))
if (!Array.isArray(d)) throw new Error('catalog must be an array')
const STATUS = ['active', 'carryover', 'paused_after_2026', 'discontinued_after_2026']
const BODY = ['sedan','hatchback','coupe','subcompact-suv','compact-suv','midsize-suv','3row-suv','minivan','truck','ev-suv']
const ids = new Set()
for (const v of d) {
  const id = v.id ?? '(no id)'
  // Required keys plus optional Wave 2 pricing metadata (backwards compatible with existing entries).
  const reqVehicle = ['id','year','model','trim','status','body_style','msrp_estimate','powertrain','visuals','features']
  const optVehicle = ['pricing_status','destination_charge']
  const vehicleKeys = Object.keys(v)
  const missing = reqVehicle.filter((k) => !vehicleKeys.includes(k))
  const extra = vehicleKeys.filter((k) => !reqVehicle.includes(k) && !optVehicle.includes(k))
  if (missing.length || extra.length) bad(id, `vehicle keys [${vehicleKeys}] == required [${reqVehicle}] + optional [${optVehicle}]`)
  if (v.pricing_status !== undefined && !['estimated', 'confirmed'].includes(v.pricing_status)) bad(id, 'pricing_status must be estimated or confirmed')
  if (v.destination_charge !== undefined && (!isInt(v.destination_charge) || v.destination_charge < 0)) bad(id, 'destination_charge must be a non-negative integer')
  if (ids.has(id)) bad(id, 'duplicate id'); ids.add(id)
  if (![2026, 2027].includes(v.year)) bad(id, 'year')
  if (!id.startsWith(`${v.year}-`)) bad(id, 'id must start with year')
  if (!isStr(v.model) || !isStr(v.trim)) bad(id, 'model/trim')
  if (!STATUS.includes(v.status)) bad(id, 'status')
  if (!BODY.includes(v.body_style)) bad(id, 'body_style')
  if (!isInt(v.msrp_estimate) || v.msrp_estimate < 15000) bad(id, 'msrp_estimate')
  const p = v.powertrain
  keysEq(id, 'powertrain', p, ['engine','horsepower','torque_lb_ft','transmission','drivetrain','mpg_city_hwy_comb','towing_lbs'])
  if (!isStr(p.engine) || !isStr(p.transmission) || !isStr(p.drivetrain)) bad(id, 'powertrain strings')
  for (const k of ['horsepower','torque_lb_ft','towing_lbs']) if (!isInt(p[k]) || p[k] < 0) bad(id, k)
  if (p.horsepower <= 0 || p.torque_lb_ft <= 0) bad(id, 'hp/torque must be > 0')
  if (!Array.isArray(p.mpg_city_hwy_comb) || p.mpg_city_hwy_comb.length !== 3 || !p.mpg_city_hwy_comb.every(isInt)) bad(id, 'mpg tuple')
  const vi = v.visuals
  keysEq(id, 'visuals', vi, ['wheel_style','tire_type','roof_rails','lower_garnish','exhaust','badges','paint_options','interior'])
  for (const k of ['wheel_style','tire_type','lower_garnish','exhaust']) if (!isStr(vi[k])) bad(id, `visuals.${k}`)
  if (typeof vi.roof_rails !== 'boolean') bad(id, 'visuals.roof_rails must be boolean')
  arrStr(id, 'badges', vi.badges)
  if (!Array.isArray(vi.paint_options) || vi.paint_options.length === 0) bad(id, 'paint_options empty')
  else for (const c of vi.paint_options) {
    keysEq(id, 'paint', c, ['name','code','hex','metallic','roughness'])
    if (!isStr(c.name) || !isStr(c.code)) bad(id, 'paint name/code')
    if (!/^#[0-9a-f]{6}$/i.test(c.hex)) bad(id, `paint hex ${c.hex}`)
    for (const k of ['metallic','roughness']) if (typeof c[k] !== 'number' || c[k] < 0 || c[k] > 1) bad(id, `paint.${k}`)
  }
  keysEq(id, 'interior', vi.interior, ['upholstery','accent_color','screen_inches'])
  if (!isStr(vi.interior.upholstery) || !isStr(vi.interior.accent_color) || typeof vi.interior.screen_inches !== 'number') bad(id, 'interior')
  const f = v.features
  keysEq(id, 'features', f, ['honda_sensing','tech_highlights','key_upgrades_over_prior_trim','delta_from_prior_year'])
  for (const k of ['honda_sensing','tech_highlights','key_upgrades_over_prior_trim']) arrStr(id, k, f[k])
  if (f.honda_sensing.length === 0) bad(id, 'honda_sensing empty')
  if (typeof f.delta_from_prior_year !== 'string') bad(id, 'delta_from_prior_year')
}

const u = JSON.parse(readFileSync('src/data/used-breakpoints.json', 'utf8'))
const LV = Object.keys(u._meta.verification_levels)
for (const m of u.models) for (const b of m.breakpoints) {
  if (!isInt(b.year) || !isStr(b.topic) || !isStr(b.detail) || !LV.includes(b.verification)) bad(`used:${m.model}`, JSON.stringify(b))
}

console.log(`Trims: ${d.length}; used-breakpoint models: ${u.models.length}`)
if (errs.length) { console.error(`${errs.length} schema mismatches:\n` + errs.join('\n')); process.exit(1) }
console.log('Schema mismatches: 0')
