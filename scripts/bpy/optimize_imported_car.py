"""
Optimize a downloaded (Sketchfab) car model for the 390x844 WebGL showroom.

    python scripts/bpy/optimize_imported_car.py --in raw_models/crv.glb --out public/models/crv_2027.glb --kind crv
    blender -b --python scripts/bpy/optimize_imported_car.py -- --in ... --out ... --kind passport

--kind        crv | passport | civic_sedan   (sets real-world length/width, see REAL below)
--target-tris triangle budget (default 22000; the spec is 18k-25k). Sources already under budget are not touched.
--forward     auto (default) | +x | -x | +z | -z   direction the car faces in the SOURCE file (glTF axes).
              Auto compares hood vs. tail height; it prints its confidence. Override if the log says LOW.
--keep-textures  skip the 1024px texture clamp

What it does (in order):
  1. import, flatten hierarchy, bake transforms, drop lights/cameras/ground planes/shadow cards
  2. orient: length along Z, nose toward glTF +Z, +X is the car's left
  3. scale uniformly to the real length; warn when width/length is off from the real car (> 8%)
  4. center on x = 0 and on the axle midpoint (wheel parts if found, else bbox), tire bottoms on y = 0
  5. materials: pick the exterior paint, rename it `body_paint`, drop its color textures so code can recolor it,
     merge duplicate paint materials, sanitize every other name, clamp textures to 1024 px
  6. decimate with a symmetric collapse budget. Lamps / grille / tail lights / wheels keep more triangles than the
     body so headlights, grille lines and arch curvature survive
  7. smooth shading with a 38 degree crease angle, export GLB, re-open it and assert the result
Exit status is non-zero when an assertion fails so CI notices.
"""
import json
import math
import os
import re
import struct
import sys

import bpy  # must come first (registers bmesh / mathutils in the pip build)
import bmesh
from mathutils import Matrix, Vector

# Real 2027 dimensions in meters (same numbers as SPECS in bake_honda_fleet.py).
REAL = {
    'crv': dict(L=4.703, W=1.866, H=1.690),
    'passport': dict(L=4.840, W=1.996, H=1.820),
    'civic_sedan': dict(L=4.678, W=1.802, H=1.415),
}
# glTF forward axis (x, z) -> direction in Blender XY after the importer's Y-up -> Z-up conversion (y = -z).
FORWARD_MAP = {'+x': (1, 0), '-x': (-1, 0), '+z': (0, -1), '-z': (0, 1)}

NAME_PAINT = re.compile(r'paint|carpaint|car_paint|bodywork|exterior|lak|body(?!kit)', re.I)
NAME_NOT_PAINT = re.compile(
    r'glass|window|windshield|windscreen|tire|tyre|rubber|wheel|rim|chrome|light|lamp|lens|brake|disc|caliper|interior|seat|leather|'
    r'plastic|trim|grill|grille|logo|badge|plate|mirror|carbon|metal|steel|alu|black|dark|matte|emit|led|tail|head|turn|signal|reflect',
    re.I,
)
NAME_PROTECT = re.compile(r'head|lamp|light|led|lens|grill|tail|drl|wheel|rim|tire|tyre', re.I)
NAME_JUNK_OBJ = re.compile(r'shadow|ground|floor|plane|backdrop|studio|stand|turntable|platform|background|ao_|\bbase\b', re.I)
NAME_WHEEL = re.compile(r'wheel|tire|tyre|rim', re.I)


# ----------------------------------------------------------------------------------------------
def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    a = dict(inp=None, out=None, kind=None, target=22000, forward='auto', textures=True)
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == '--in':
            a['inp'] = argv[i + 1]; i += 2
        elif k == '--out':
            a['out'] = argv[i + 1]; i += 2
        elif k == '--kind':
            a['kind'] = argv[i + 1]; i += 2
        elif k == '--target-tris':
            a['target'] = int(argv[i + 1]); i += 2
        elif k == '--forward':
            a['forward'] = argv[i + 1]; i += 2
        elif k == '--keep-textures':
            a['textures'] = False; i += 1
        else:
            i += 1
    if not (a['inp'] and a['out'] and a['kind'] in REAL):
        sys.exit('usage: --in <glb|gltf> --out <glb> --kind crv|passport|civic_sedan [--target-tris N] [--forward auto|+x|-x|+z|-z]')
    if a['forward'] not in ('auto', *FORWARD_MAP):
        sys.exit('--forward must be auto, +x, -x, +z or -z')
    return a


def log(msg):
    print(f'[optimize] {msg}')


def clean_name(n):
    n = re.sub(r'\.\d{3,}$', '', n)
    n = re.sub(r'[^A-Za-z0-9_]+', '_', n).strip('_')
    return n or 'part'


def meshes():
    return [o for o in bpy.context.scene.objects if o.type == 'MESH']


def world_bbox(objs):
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
            hi = Vector((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
    return lo, hi


def tri_count(o):
    o.data.calc_loop_triangles()
    return len(o.data.loop_triangles)


def total_tris():
    return sum(tri_count(o) for o in meshes())


def apply_matrix(objs, m):
    for o in objs:
        o.matrix_world = m @ o.matrix_world
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


# ----------------------------------------------------------------------------------------------
def import_and_flatten(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    for o in list(bpy.context.scene.objects):
        if o.type in ('LIGHT', 'CAMERA'):
            bpy.data.objects.remove(o, do_unlink=True)
    objs = meshes()
    if not objs:
        sys.exit(f'{path}: no meshes after import')
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    for o in list(bpy.context.scene.objects):
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    objs = meshes()
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return objs


def drop_junk(objs):
    """Remove ground planes / shadow cards / studio props so they don't distort bounds."""
    lo, hi = world_bbox(objs)
    dim = hi - lo
    big = max(dim.x, dim.y)
    removed = []
    for o in objs:
        olo, ohi = world_bbox([o])
        d = ohi - olo
        flat = d.z < 0.02 * big and min(d.x, d.y) > 0.3 * big  # wide in BOTH directions: a ground/shadow card, not a rail
        if flat or NAME_JUNK_OBJ.search(o.name):
            removed.append(o.name)
            bpy.data.objects.remove(o, do_unlink=True)
    if removed:
        log(f'removed non-car objects: {removed}')
    return meshes()


def orient(objs, forward):
    lo, hi = world_bbox(objs)
    dim = hi - lo
    length_axis = 0 if dim.x > dim.y else 1  # longest horizontal axis
    log(f'source bbox (Blender Z-up) = {dim.x:.3f} x {dim.y:.3f} x {dim.z:.3f}, length axis = {"XY"[length_axis]}')
    if forward == 'auto':
        # Hood is lower than the tail on SUVs and sedans: compare the tallest point 10-28% in from each end.
        verts = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
        ax = length_axis
        a0, a1 = (lo.x, hi.x) if ax == 0 else (lo.y, hi.y)
        span = a1 - a0

        def slice_h(f0, f1):
            hs = [v.z for v in verts if a0 + span * f0 <= (v.x if ax == 0 else v.y) <= a0 + span * f1]
            return max(hs) if hs else 0.0

        neg, pos = slice_h(0.10, 0.28), slice_h(0.72, 0.90)
        sign = -1 if neg < pos else 1  # the LOWER end is the front
        conf = abs(neg - pos) / max(dim.z, 1e-6)
        log(f'auto forward: end heights -{"XY"[ax]}={neg:.3f}  +{"XY"[ax]}={pos:.3f} -> nose at {"+" if sign > 0 else "-"}{"XY"[ax]} '
            f'({"ok" if conf >= 0.04 else "LOW CONFIDENCE: pass --forward +x|-x|+z|-z"}, diff={conf:.1%} of height)')
        fvec = Vector((sign if ax == 0 else 0, sign if ax == 1 else 0, 0))
    else:
        fx, fy = FORWARD_MAP[forward]
        fvec = Vector((fx, fy, 0))
        log(f'forced forward {forward}')
    target = Vector((0, -1, 0))  # Blender -Y == glTF +Z
    ang = math.atan2(fvec.x * target.y - fvec.y * target.x, fvec.x * target.x + fvec.y * target.y)
    c = (lo + hi) / 2
    m = Matrix.Translation(c) @ Matrix.Rotation(ang, 4, 'Z') @ Matrix.Translation(-c)
    apply_matrix(objs, m)


def scale_center_ground(objs, kind):
    real = REAL[kind]
    lo, hi = world_bbox(objs)
    dim = hi - lo
    s = real['L'] / dim.y
    apply_matrix(objs, Matrix.Scale(s, 4))
    lo, hi = world_bbox(objs)
    dim = hi - lo
    ratio, want = dim.x / dim.y, real['W'] / real['L']
    off = ratio / want - 1
    flag = 'OK' if abs(off) <= 0.08 else ('WARN (mirrors/flares inflate width a bit; check the render)' if off > 0 else 'WARN (narrower than the real car)')
    log(f'scaled x{s:.4f}: {dim.x:.3f} W x {dim.y:.3f} L x {dim.z:.3f} H; W/L {ratio:.3f} vs real {want:.3f} ({off:+.1%}) {flag}')
    hr = dim.z / real['H']
    if abs(hr - 1) > 0.10:
        log(f'WARN height {dim.z:.3f} m vs real {real["H"]:.3f} m ({hr - 1:+.0%}); model may be lifted/lowered or include extra parts')

    # Axle midpoint from wheel parts when the artist named them, else the bbox center.
    wheel_objs = [o for o in objs if NAME_WHEEL.search(o.name)]
    cy = (lo.y + hi.y) / 2
    zmin = lo.z
    if len(wheel_objs) >= 4:
        centers = []
        for o in wheel_objs:
            wlo, whi = world_bbox([o])
            if (whi.z - wlo.z) > 0.3 * dim.z:  # ignore big "wheels" meshes that are actually the whole body
                continue
            centers.append(((wlo + whi) / 2, wlo.z))
        if len(centers) >= 4:
            cy = sum(c.y for c, _ in centers) / len(centers)
            zmin = min(z for _, z in centers)
            log(f'{len(centers)} wheel parts found: axle midpoint y={cy:.3f}, tire bottom z={zmin:.3f}')
    else:
        log('no separate wheel parts: centering on the bbox, grounding on the lowest vertex')
    cx = (lo.x + hi.x) / 2
    apply_matrix(objs, Matrix.Translation((-cx, -cy, -zmin)))


# ----------------------------------------------------------------------------------------------
def material_areas(objs):
    area = {}
    for o in objs:
        me = o.data
        for p in me.polygons:
            if p.material_index < len(me.materials) and me.materials[p.material_index]:
                m = me.materials[p.material_index]
                area[m] = area.get(m, 0.0) + p.area
    return area


def base_color_info(m):
    if not m.use_nodes:
        return None, None
    bsdf = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not bsdf:
        return None, None
    return bsdf, bsdf.inputs['Base Color']


def pick_paint(objs):
    area = material_areas(objs)
    best, best_score = None, -1e9
    for m, a in area.items():
        name = m.name
        score = a
        if NAME_PAINT.search(name):
            score += 1e6
        if NAME_NOT_PAINT.search(name):
            score -= 1e5
        bsdf, bc = base_color_info(m)
        if bsdf is not None:
            if bsdf.inputs['Alpha'].default_value < 0.99:
                score -= 1e7  # glass
            if bsdf.inputs['Transmission Weight'].default_value > 0.3:
                score -= 1e7
        if score > best_score:
            best, best_score = m, score
    return best, area


def fix_materials(objs, keep_textures):
    paint, area = pick_paint(objs)
    if paint is None:
        sys.exit('no materials found: cannot choose a body paint')
    log(f'exterior paint material = "{paint.name}" ({area[paint]:.1f} m^2 of {sum(area.values()):.1f})')
    old = paint.name
    bsdf, bc = base_color_info(paint)
    # Honda paint codes are applied from code (color + metalness + roughness): textures on the base color would tint it.
    if bsdf is not None:
        for link in list(bc.links):
            paint.node_tree.links.remove(link)
        bc.default_value = (0.58, 0.60, 0.63, 1.0)
        bsdf.inputs['Metallic'].default_value = 0.55
        bsdf.inputs['Roughness'].default_value = 0.32
        for n in ('Coat Weight',):
            if n in bsdf.inputs:
                bsdf.inputs[n].default_value = 1.0
        if 'Coat Roughness' in bsdf.inputs:
            bsdf.inputs['Coat Roughness'].default_value = 0.06
        for sock in ('Normal',):
            pass
    paint.name = 'body_paint'
    # Merge other paint-family materials (e.g. "paint.001", "Paint_Mirror") into the shared one.
    merged = 0
    for o in objs:
        for slot in o.material_slots:
            m = slot.material
            if m and m is not paint and re.search(r'paint', clean_name(m.name), re.I) and not NAME_NOT_PAINT.search(re.sub(r'paint', '', m.name, flags=re.I)):
                slot.material = paint
                merged += 1
    if merged:
        log(f'merged {merged} duplicate paint slots into body_paint')
    seen = {'body_paint'}
    for m in bpy.data.materials:
        if m is paint:
            continue
        base = clean_name(m.name)
        n, k = base, 2
        while n in seen:
            n = f'{base}_{k}'
            k += 1
        m.name = n
        seen.add(n)
    if keep_textures:
        for img in bpy.data.images:
            if img.size[0] > 1024 or img.size[1] > 1024:
                f = 1024 / max(img.size[0], img.size[1])
                img.scale(max(1, int(img.size[0] * f)), max(1, int(img.size[1] * f)))
    return paint, old


# ----------------------------------------------------------------------------------------------
def decimate(objs, target):
    tris = {o: tri_count(o) for o in objs}
    total = sum(tris.values())
    log(f'source triangles: {total:,}')
    if total <= target:
        log('already within budget: no decimation')
        return
    protected = [o for o in objs if NAME_PROTECT.search(o.name)]
    # Wheel/lamp parts keep 60% of their triangles (capped), the body takes the rest of the budget.
    prot_keep = {o: tris[o] * 0.6 for o in protected}
    prot_total = sum(prot_keep.values())
    if prot_total > target * 0.5:  # never let protected parts eat more than half of the budget
        k = target * 0.5 / prot_total
        prot_keep = {o: v * k for o, v in prot_keep.items()}
        prot_total = sum(prot_keep.values())
    rest = [o for o in objs if o not in prot_keep]
    rest_total = sum(tris[o] for o in rest)
    rest_ratio = max(0.01, min(1.0, (target - prot_total) / max(rest_total, 1)))
    for o in objs:
        ratio = (prot_keep[o] / tris[o]) if o in prot_keep else rest_ratio
        if tris[o] < 200 or ratio >= 0.999:
            continue
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bm.to_mesh(o.data)
        bm.free()
        mod = o.modifiers.new('decimate', 'DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = max(0.01, min(1.0, ratio))
        mod.use_collapse_triangulate = True
        mod.use_symmetry = True  # keep the left/right halves identical
        mod.symmetry_axis = 'X'
        with bpy.context.temp_override(object=o, active_object=o):
            bpy.ops.object.modifier_apply(modifier=mod.name)
    now = total_tris()
    # A second, slightly harder pass if collapse stopped early (open meshes often do).
    if now > target * 1.12:
        extra = target / now
        for o in objs:
            if tri_count(o) < 200:
                continue
            mod = o.modifiers.new('decimate2', 'DECIMATE')
            mod.decimate_type = 'COLLAPSE'
            mod.ratio = max(0.05, extra)
            mod.use_collapse_triangulate = True
            with bpy.context.temp_override(object=o, active_object=o):
                bpy.ops.object.modifier_apply(modifier=mod.name)
        now = total_tris()
    log(f'decimated to {now:,} triangles (budget {target:,})')


def finish_shading(objs):
    limit = math.radians(38)
    for o in objs:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for e in bm.edges:
            e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0.0) > limit)
        for f in bm.faces:
            f.smooth = True
        bm.to_mesh(o.data)
        bm.free()


def finalize_scene(objs, paint, kind):
    root = bpy.data.objects.new('car', None)
    bpy.context.scene.collection.objects.link(root)
    lo, hi = world_bbox(objs)
    dim = hi - lo
    root['model'] = kind
    root['length'] = float(dim.y)
    root['width'] = float(dim.x)
    root['height'] = float(dim.z)
    root['source'] = 'sketchfab (see public/models/CREDITS.md)'
    # Name the object that carries most of the paint `body_paint` too, other names sanitized and unique.
    best, best_a = None, -1
    for o in objs:
        a = sum(p.area for p in o.data.polygons if p.material_index < len(o.data.materials) and o.data.materials[p.material_index] is paint)
        if a > best_a:
            best, best_a = o, a
    used = set()
    for o in objs:
        base = 'body_paint' if o is best else clean_name(o.name)
        n, k = base, 2
        while n in used or n == 'car':
            n = f'{base}_{k}'
            k += 1
        used.add(n)
        o.name = n
        o.data.name = n
        o.parent = root
    return root


def export_glb(path, root):
    bpy.ops.object.select_all(action='DESELECT')
    stack = [root]
    while stack:
        o = stack.pop()
        o.select_set(True)
        stack.extend(o.children)
    bpy.context.view_layer.objects.active = root
    props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
              export_normals=True, export_materials='EXPORT', export_extras=True, export_cameras=False,
              export_lights=False, export_animations=False, export_image_format='AUTO')
    bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in props})


def verify(path, kind, target, src_tris):
    with open(path, 'rb') as fh:
        data = fh.read()
    clen = struct.unpack('<I', data[12:16])[0]
    g = json.loads(data[20:20 + clen])
    mats = [m.get('name', '') for m in g.get('materials', [])]
    assert 'body_paint' in mats, f'body_paint material missing from {mats}'
    bad = [n for n in [x.get('name', '') for x in g['nodes']] + mats if '.00' in n or ' ' in n]
    assert not bad, f'bad names {bad}'
    tris = 0
    for me in g['meshes']:
        for p in me['primitives']:
            assert 'NORMAL' in p['attributes'], 'missing normals'
            tris += g['accessors'][p['indices']]['count'] // 3
    if src_tris > target:
        assert tris <= target * 1.25, f'{tris} triangles is over budget {target}'
    # Re-measure geometry from POSITION accessors (min/max are mandatory in glTF).
    lo, hi = [1e9] * 3, [-1e9] * 3
    for me in g['meshes']:
        for p in me['primitives']:
            acc = g['accessors'][p['attributes']['POSITION']]
            lo = [min(a, b) for a, b in zip(lo, acc['min'])]
            hi = [max(a, b) for a, b in zip(hi, acc['max'])]
    # Nodes of the glTF are not transformed (all baked), so accessor bounds are world bounds.
    L, W, H = hi[2] - lo[2], hi[0] - lo[0], hi[1] - lo[1]
    real = REAL[kind]
    assert abs(L - real['L']) < 0.05, f'length {L:.3f} != {real["L"]}'
    assert abs(lo[1]) < 0.02, f'tires not on y=0 (min y = {lo[1]:.3f})'
    assert abs((lo[0] + hi[0]) / 2) < 0.05, 'not centered on x'
    log(f'verified {os.path.basename(path)}: {tris:,} tris, {W:.2f}W x {L:.2f}L x {H:.2f}H m, min y {lo[1]:+.3f}, {os.path.getsize(path) / 1e6:.2f} MB')
    return tris


def record_import(out_path, kind, raw_in, tris):
    """Tell bake_honda_fleet.py not to overwrite this file with the procedural stand-in."""
    d = os.path.dirname(os.path.abspath(out_path))
    f = os.path.join(d, 'imported.json')
    data = {}
    if os.path.exists(f):
        with open(f) as fh:
            data = json.load(fh)
    data[os.path.basename(out_path)] = dict(kind=kind, source=raw_in, triangles=tris)
    with open(f, 'w') as fh:
        json.dump(data, fh, indent=2, sort_keys=True)
        fh.write('\n')


def main():
    a = parse_args()
    inp = a['inp']
    if os.path.isdir(inp):  # extracted glTF folder
        cands = [os.path.join(inp, n) for n in os.listdir(inp) if n.lower().endswith(('.gltf', '.glb'))]
        inp = sorted(cands)[0]
    objs = import_and_flatten(os.path.abspath(inp))
    objs = drop_junk(objs)
    src_tris = total_tris()
    orient(objs, a['forward'])
    scale_center_ground(objs, a['kind'])
    paint, _ = fix_materials(objs, a['textures'])
    decimate(objs, a['target'])
    objs = meshes()
    finish_shading(objs)
    root = finalize_scene(objs, paint, a['kind'])
    out = os.path.abspath(a['out'])
    os.makedirs(os.path.dirname(out), exist_ok=True)
    export_glb(out, root)
    tris = verify(out, a['kind'], a['target'], src_tris)
    record_import(out, a['kind'], a['inp'], tris)


main()
