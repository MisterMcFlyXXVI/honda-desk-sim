"""
Optimize a downloaded (Sketchfab) car model for the 390x844 WebGL showroom.

    python scripts/bpy/optimize_imported_car.py --in raw_models/crv.glb --out public/models/crv_2027.glb --kind crv
    blender -b --python scripts/bpy/optimize_imported_car.py -- --in ... --out ... --kind passport
    python scripts/bpy/optimize_imported_car.py --all --raw-dir raw_models --out-dir public/models

--kind        crv | passport | civic_sedan | hrv | accord | pilot | odyssey   (sets real-world dimensions, see REAL)
--all         optimize every raw_models/<key>.glb that exists; core models must exist, optional Wave 2 models
              (hrv, accord, pilot, odyssey) are skipped with a message when their raw file was not downloaded
--target-tris triangle budget (default 22000; the spec is 18k-25k). Sources already under budget are not touched.
--up          auto (default) | +y | -y | +x | -x | +z | -z   which source axis points at the roof (glTF axes).
              Auto finds length = longest axis, width = mirror-symmetric axis, up = denser (wheel) side down.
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
    # Wave 2 (2023-2027 US models)
    'hrv': dict(L=4.567, W=1.839, H=1.610),
    'accord': dict(L=4.971, W=1.862, H=1.450),
    'pilot': dict(L=5.077, W=1.994, H=1.803),
    'odyssey': dict(L=5.189, W=1.994, H=1.768),
}
CORE_KINDS = ('crv', 'passport', 'civic_sedan')
OPTIONAL_KINDS = ('hrv', 'accord', 'pilot', 'odyssey')
ALL_KINDS = CORE_KINDS + OPTIONAL_KINDS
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
    a = dict(inp=None, out=None, kind=None, target=22000, forward='auto', up=None, textures=True,
             all=False, raw_dir='raw_models', out_dir='public/models')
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
        elif k == '--up':
            a['up'] = argv[i + 1]; i += 2
        elif k == '--all':
            a['all'] = True; i += 1
        elif k == '--raw-dir':
            a['raw_dir'] = argv[i + 1]; i += 2
        elif k == '--out-dir':
            a['out_dir'] = argv[i + 1]; i += 2
        elif k == '--keep-textures':
            a['textures'] = False; i += 1
        else:
            i += 1
    if a['all']:
        return a
    if not (a['inp'] and a['out'] and a['kind'] in REAL):
        sys.exit('usage: --in <glb|gltf> --out <glb> --kind crv|passport|civic_sedan|hrv|accord|pilot|odyssey '
                 '[--target-tris N] [--forward auto|+x|-x|+z|-z]  |  --all [--raw-dir DIR] [--out-dir DIR]')
    if a['up'] is not None and a['up'] not in ('+x', '-x', '+y', '-y', '+z', '-z'):
        sys.exit('--up must be one of +x -x +y -y +z -z (glTF axes)')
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


# glTF axis name -> unit vector in Blender coordinates right after import (glTF Y-up -> Blender Z-up, z -> -y)
GLTF_AXIS = {'+x': (1, 0, 0), '-x': (-1, 0, 0), '+y': (0, 0, 1), '-y': (0, 0, -1), '+z': (0, -1, 0), '-z': (0, 1, 0)}


def sample_verts(objs, cap=150000):
    verts = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
    step = max(1, len(verts) // cap)
    return verts[::step]


def mirror_overlap(verts, axis, lo, hi, cell):
    """Fraction of occupied voxels that are also occupied after mirroring across the bbox center on `axis`."""
    occ, mir = set(), set()
    c = (lo[axis] + hi[axis]) / 2
    for v in verts:
        k = [int(v.x // cell), int(v.y // cell), int(v.z // cell)]
        occ.add(tuple(k))
        m = [v.x, v.y, v.z]
        m[axis] = 2 * c - m[axis]
        mir.add((int(m[0] // cell), int(m[1] // cell), int(m[2] // cell)))
    return len(occ & mir) / max(len(occ), 1)


def rotate_to_car_axes(objs, up_flag, fwd_flag):
    """Rotate so up = +Z and the car's length lies on Y (nose toward -Y == glTF +Z). Handles sources that are
    lying on their side or nose-up: the longest of the THREE axes is the length, the mirror-symmetric one the width."""
    lo, hi = world_bbox(objs)
    dim = hi - lo
    verts = sample_verts(objs)
    cell = max(dim) / 48
    if up_flag:
        up = Vector(GLTF_AXIS[up_flag])
        horiz = [i for i in range(3) if abs(up[i]) < 0.5]
        length_ax = max(horiz, key=lambda i: dim[i])
        log(f'forced up {up_flag}')
    else:
        length_ax = max(range(3), key=lambda i: dim[i])
        cands = [i for i in range(3) if i != length_ax]
        sym = {i: mirror_overlap(verts, i, lo, hi, cell) for i in cands}
        width_ax = max(cands, key=lambda i: sym[i])
        up_ax = [i for i in cands if i != width_ax][0]
        gap = abs(sym[cands[0]] - sym[cands[1]])
        # Wheels, sills and the drivetrain make the lower part of a car far denser than the roof.
        c = (lo[up_ax] + hi[up_ax]) / 2
        low = sum(1 for v in verts if v[up_ax] < lo[up_ax] + dim[up_ax] * 0.25)
        top = sum(1 for v in verts if v[up_ax] > hi[up_ax] - dim[up_ax] * 0.25)
        sign = 1 if low >= top else -1
        up = Vector((0, 0, 0))
        up[up_ax] = sign
        log(f'auto axes: length={"XYZ"[length_ax]} ({dim[length_ax]:.2f}), width={"XYZ"[width_ax]} (mirror overlap '
            f'{sym[width_ax]:.2f} vs {sym[up_ax]:.2f}), up={"+" if sign > 0 else "-"}{"XYZ"[up_ax]} (verts in bottom/top quarter: {low}/{top}) '
            f'{"ok" if gap >= 0.04 and max(low, top) > 1.3 * min(low, top, 1) else "LOW CONFIDENCE: pass --up +y|-y|+x|-x|+z|-z"}')
    # Provisional forward = +length axis; the height test below flips it by 180 degrees if needed.
    f0 = Vector((0, 0, 0))
    f0[length_ax] = 1
    if fwd_flag:
        f0 = Vector(GLTF_AXIS[fwd_flag])
    left = up.cross(f0)
    R = Matrix(((left.x, left.y, left.z), (-f0.x, -f0.y, -f0.z), (up.x, up.y, up.z))).to_4x4()
    c = (lo + hi) / 2
    apply_matrix(objs, Matrix.Translation(c) @ R @ Matrix.Translation(-c))


def orient(objs, forward, up_flag=None):
    rotate_to_car_axes(objs, up_flag, forward if forward != 'auto' else None)
    if forward != 'auto':
        return
    lo, hi = world_bbox(objs)
    dim = hi - lo
    log(f'oriented bbox = {dim.x:.3f} x {dim.y:.3f} x {dim.z:.3f} (W x L x H before scaling)')
    # Hood is lower than the tail on SUVs and sedans: compare the tallest point 10-28% in from each end of Y.
    verts = sample_verts(objs)
    span = dim.y

    def slice_h(f0, f1):
        hs = [v.z for v in verts if lo.y + span * f0 <= v.y <= lo.y + span * f1]
        return max(hs) if hs else 0.0

    neg, pos = slice_h(0.10, 0.28), slice_h(0.72, 0.90)  # nose should be at -Y (the low end)
    conf = abs(neg - pos) / max(dim.z, 1e-6)
    log(f'forward test: height near -Y end {neg:.3f}, near +Y end {pos:.3f} ({"ok" if conf >= 0.04 else "LOW CONFIDENCE: pass --forward +x|-x|+z|-z"}, diff={conf:.1%})')
    if neg > pos:
        c = (lo + hi) / 2
        apply_matrix(objs, Matrix.Translation(c) @ Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Translation(-c))
        log('rotated 180 degrees about Z so the nose points to glTF +Z')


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


def mat_family(name):
    """First alphabetic token of a material name: 'SlateGrayPearl_267389146' and 'SlateGrayPearl_sukima_2680' -> 'slategraypearl'."""
    return re.split(r'[_\.\s\-]', clean_name(name))[0].lower()


def pick_paint(objs):
    """Exterior paint = the opaque material covering the most surface after penalizing trim-like names.
    Artists often name it after the color ('SlateGrayPearl_...'), so a 'paint' substring is only a mild hint:
    'BLACK_PAINTED_PARTS' is cladding, not the body."""
    area = material_areas(objs)
    best, best_score = None, -1e9
    for m, a in area.items():
        score = a
        if NAME_NOT_PAINT.search(m.name):
            score *= 0.15
        if re.search(r'pearl|metallic|candy|exterior|carpaint|car_paint|body(?!kit)', m.name, re.I):
            score *= 3.0
        elif re.search(r'paint', m.name, re.I):
            score *= 1.3
        bsdf, bc = base_color_info(m)
        if bsdf is not None:
            if bsdf.inputs['Alpha'].default_value < 0.99 or bsdf.inputs['Transmission Weight'].default_value > 0.3:
                score = -1.0  # glass
        if score > best_score:
            best, best_score = m, score
    ranked = sorted(area.items(), key=lambda kv: -kv[1])[:6]
    log('largest materials: ' + ', '.join(f'{m.name} ({a:.1f} m^2)' for m, a in ranked))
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
    for other in bpy.data.materials:
        if other is not paint and other.name == 'body_paint':
            other.name = 'previous_body_paint'  # re-processing an already optimized file
    paint.name = 'body_paint'
    # Merge other paint-family materials (e.g. "paint.001", "Paint_Mirror") into the shared one.
    merged = 0
    fam = mat_family(old)
    for o in objs:
        for slot in o.material_slots:
            m = slot.material
            if m and m is not paint and len(fam) >= 6 and mat_family(m.name) == fam:
                slot.material = paint  # same color family, e.g. the panel-gap variant of the paint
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
# Some downloads (e.g. old spec/gloss exports) lose their authored colors on import: every material comes in as the
# same neutral gray, so tires, glass and rims all look like plastic. Rebuild sensible looks from the material names.
ROLE_LOOKS = [  # (name regex, hex, metallic, roughness, alpha)
    (re.compile(r'red.?glass|tail.?lens|rearlight', re.I), '#8a0f16', 0.0, 0.1, 0.8),
    (re.compile(r'orange.?glass|turn|signal|amber', re.I), '#c4570c', 0.0, 0.1, 0.8),
    (re.compile(r'dark.?glass|privacy', re.I), '#080b0e', 0.0, 0.05, 0.85),
    (re.compile(r'glass|window|windshield|windscreen', re.I), '#101820', 0.0, 0.05, 0.45),
    (re.compile(r'tire|tyre|rubber', re.I), '#161719', 0.0, 0.9, 1.0),
    (re.compile(r'chrome|mirror(?!_?paint)', re.I), '#d4d7db', 1.0, 0.12, 1.0),
    (re.compile(r'rim|alloy|wheel', re.I), '#a9adb2', 0.9, 0.3, 1.0),
    (re.compile(r'interior|seat|dash|carpet', re.I), '#1b1c1f', 0.0, 0.85, 1.0),
    (re.compile(r'black|plastic|trim|grill', re.I), '#141517', 0.0, 0.6, 1.0),
]


def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def restore_role_colors():
    fixed = []
    for m in bpy.data.materials:
        if m.name == 'body_paint':
            continue
        bsdf, bc = base_color_info(m)
        if bsdf is None or bc.links:
            continue
        r, g, b, a = bc.default_value
        # Lost colors show up as one shared neutral gray (all channels equal, fully opaque, mid brightness).
        if not (abs(r - g) < 0.005 and abs(g - b) < 0.005 and 0.3 < r < 0.8 and a > 0.99):
            continue
        for rx, hx, met, rough, alpha in ROLE_LOOKS:
            if rx.search(m.name):
                h = hx.lstrip('#')
                bc.default_value = tuple(_lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)
                bsdf.inputs['Metallic'].default_value = met
                bsdf.inputs['Roughness'].default_value = rough
                if alpha < 1:
                    bsdf.inputs['Alpha'].default_value = alpha
                    if hasattr(m, 'surface_render_method'):
                        m.surface_render_method = 'BLENDED'
                    if hasattr(m, 'blend_method'):
                        try:
                            m.blend_method = 'BLEND'
                        except Exception:
                            pass
                    m.use_backface_culling = True
                fixed.append(m.name)
                break
    if fixed:
        log(f'restored lost colors on {len(fixed)} neutral-gray materials from their names: {fixed}')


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


def double_side_opaque():
    """Open door/panel shells sometimes face inward after import; render both sides of every opaque material so no
    panel can vanish through back-face culling (glass keeps culling to avoid sorting artifacts)."""
    for m in bpy.data.materials:
        bsdf, _ = base_color_info(m)
        translucent = bsdf is not None and bsdf.inputs['Alpha'].default_value < 0.99
        m.use_backface_culling = translucent


def finish_shading(objs):
    limit = math.radians(38)
    for o in objs:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        # No recalc_face_normals here: imported shells (door skins, panels) are often open, and recalculating
        # them can flip a whole panel inward so it vanishes with back-face culling. Decimation keeps the winding.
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
    assert 0.75 * real['H'] < H < 1.25 * real['H'], f'height {H:.2f} m vs real {real["H"]} m: the car is probably mis-oriented (try --up)'
    assert 0.8 * real['W'] < W < 1.25 * real['W'], f'width {W:.2f} m vs real {real["W"]} m (mirrors add ~10%): wrong axes or stray geometry'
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


def optimize_one(inp, out, kind, a):
    inp = os.path.abspath(inp)
    if os.path.isdir(inp):  # extracted glTF folder
        cands = [os.path.join(inp, n) for n in os.listdir(inp) if n.lower().endswith(('.gltf', '.glb'))]
        if not cands:
            sys.exit(f'{inp}: no .gltf/.glb file found')
        inp = sorted(cands)[0]
    objs = import_and_flatten(inp)
    objs = drop_junk(objs)
    src_tris = total_tris()
    orient(objs, a['forward'], a['up'])
    scale_center_ground(objs, kind)
    paint, _ = fix_materials(objs, a['textures'])
    restore_role_colors()
    decimate(objs, a['target'])
    objs = meshes()
    finish_shading(objs)
    double_side_opaque()
    root = finalize_scene(objs, paint, kind)
    out = os.path.abspath(out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    export_glb(out, root)
    tris = verify(out, kind, a['target'], src_tris)
    record_import(out, kind, inp, tris)
    return tris


def find_raw(raw_dir, key):
    p = os.path.join(raw_dir, f'{key}.glb')
    if os.path.isfile(p):
        return p
    d = os.path.join(raw_dir, key)
    if os.path.isdir(d):
        cands = [os.path.join(d, n) for n in os.listdir(d) if n.lower().endswith(('.gltf', '.glb'))]
        if cands:
            return sorted(cands)[0]
    return None


def main():
    a = parse_args()
    if a['all']:
        missing_core = []
        for kind in ALL_KINDS:
            raw = find_raw(a['raw_dir'], kind)
            if raw is None:
                if kind in OPTIONAL_KINDS:
                    log(f'skipping optional {kind}: no raw file in {a["raw_dir"]} (not downloaded); other models continue')
                else:
                    missing_core.append(kind)
                    log(f'ERROR: core model {kind} is missing from {a["raw_dir"]}')
                continue
            about = f' (optional)' if kind in OPTIONAL_KINDS else ''
            log(f'optimizing {kind}{about} from {raw}')
            optimize_one(raw, os.path.join(a['out_dir'], f'{kind}_2027.glb'), kind, a)
        if missing_core:
            sys.exit(f'missing core raw models: {missing_core}')
        return
    optimize_one(a['inp'], a['out'], a['kind'], a)


main()
