"""
Honda Desk Sim - headless asset bake.

Builds stylized low-poly Honda GLBs procedurally (no .blend inputs) and exports them to public/models/.

Run with either:
    blender -b --python scripts/bpy/bake_honda_fleet.py -- --out public/models
    python scripts/bpy/bake_honda_fleet.py --out public/models        # pip install bpy==5.1.2
Options:  --only crv_2027 wheel_18_black ...   (bake a subset by output name, no extension)

Conventions (CLAUDE.md "GLB naming conventions"):
  glTF: meters, Y up, car faces +Z, +X is the car's LEFT, origin on the ground between the axles.
  All geometry here is authored directly in glTF axes and converted to Blender axes in `to_object`.
  One shared paint material `MAT_Paint` (white-ish placeholder; Three.js recolors it from honda-catalog.json).
  Vertex AO is baked into COLOR_0 (1.0 = open, <1.0 = occluded). Base colors never contain baked light.

Output is deterministic (no timestamps, no RNG) so the CI workflow only commits when a model really changed.
"""
import json
import math
import os
import struct
import sys

import bpy  # must come first (registers bmesh/mathutils in the pip build)
import bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

# ----------------------------------------------------------------------------------------------
# CLI
# ----------------------------------------------------------------------------------------------
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models')
ONLY = None
i = 0
while i < len(argv):
    if argv[i] == '--out':
        OUT_DIR = argv[i + 1]
        i += 2
    elif argv[i] == '--only':
        ONLY = set()
        i += 1
        while i < len(argv) and not argv[i].startswith('--'):
            ONLY.add(argv[i])
            i += 1
    else:
        i += 1
OUT_DIR = os.path.abspath(OUT_DIR)
os.makedirs(OUT_DIR, exist_ok=True)

REQUIRED_CAR_NODES = ['body_paint', 'glass', 'mirrors', 'roof_rails', 'skid_garnish', 'exhaust', 'headlights_drl', 'badges']

# ----------------------------------------------------------------------------------------------
# Materials (hex values are sRGB; Blender node colors are linear, so convert once here)
# ----------------------------------------------------------------------------------------------


def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(h, a=1.0):
    h = h.lstrip('#')
    r, g, b = (int(h[k:k + 2], 16) / 255.0 for k in (0, 2, 4))
    return (_lin(r), _lin(g), _lin(b), a)


MATS = {
    # Paint is recolored at runtime (color/metalness/roughness from honda-catalog.json); coat stays.
    'MAT_Paint': dict(hex='#c9ccd0', metallic=0.55, rough=0.32, coat=1.0, coat_rough=0.06),
    'MAT_Glass': dict(hex='#16222c', metallic=0.0, rough=0.04, alpha=0.52),
    'MAT_Interior': dict(hex='#17181b', rough=0.9),
    'MAT_TrimBlack': dict(hex='#1a1c1f', rough=0.55),
    'MAT_Underbody': dict(hex='#0d0e10', rough=0.95),
    'MAT_Chrome': dict(hex='#d9dce0', metallic=1.0, rough=0.12),
    'MAT_Headlamp': dict(hex='#58626c', metallic=0.5, rough=0.1),
    'MAT_DRL': dict(hex='#ffffff', rough=0.2, emissive=('#ffffff', 2.5)),
    'MAT_Taillamp': dict(hex='#6d0c11', rough=0.15, emissive=('#ff1c26', 0.9)),
    'MAT_RoofRail': dict(hex='#25272b', metallic=0.4, rough=0.45),
    'MAT_Skid': dict(hex='#8a9096', metallic=0.7, rough=0.5),
    'MAT_Hook': dict(hex='#c8102e', rough=0.4),
    'MAT_Tire': dict(hex='#17181a', rough=0.88),
    'MAT_RimSteel': dict(hex='#b9bdc1', metallic=0.8, rough=0.4),
    'MAT_RimCover': dict(hex='#2b2e33', rough=0.55),
    'MAT_RimSilver': dict(hex='#c3c7cb', metallic=0.9, rough=0.25),
    'MAT_RimSharkGray': dict(hex='#474c52', metallic=0.6, rough=0.55),
    'MAT_RimBlack': dict(hex='#0d0e10', metallic=0.6, rough=0.2),
    'MAT_RimMachined': dict(hex='#d3d6d9', metallic=1.0, rough=0.18),
    # Showroom stage
    'MAT_FloorLight': dict(hex='#d8d3c8', rough=0.35),
    'MAT_FloorDark': dict(hex='#b9b4a9', rough=0.4),
    'MAT_StageTop': dict(hex='#eceae5', rough=0.25),
    'MAT_StageBase': dict(hex='#5b5f66', rough=0.5),
    'MAT_HondaRed': dict(hex='#cc0000', rough=0.3),
    'MAT_Frame': dict(hex='#2a2e33', metallic=0.3, rough=0.55),
    'MAT_SunPatch': dict(hex='#fff1cf', rough=1.0, alpha=0.22, emissive=('#fff1cf', 0.6)),
}

_mat_cache = {}


def get_mat(name):
    if name in _mat_cache and _mat_cache[name].name == name:
        return _mat_cache[name]
    spec = MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = hex_lin(spec['hex'])
    bsdf.inputs['Metallic'].default_value = spec.get('metallic', 0.0)
    bsdf.inputs['Roughness'].default_value = spec.get('rough', 0.5)
    if 'coat' in spec:
        bsdf.inputs['Coat Weight'].default_value = spec['coat']
        bsdf.inputs['Coat Roughness'].default_value = spec.get('coat_rough', 0.05)
    if 'emissive' in spec:
        bsdf.inputs['Emission Color'].default_value = hex_lin(spec['emissive'][0])
        bsdf.inputs['Emission Strength'].default_value = spec['emissive'][1]
    if 'alpha' in spec:
        bsdf.inputs['Alpha'].default_value = spec['alpha']
        if hasattr(m, 'surface_render_method'):
            m.surface_render_method = 'BLENDED'
        if hasattr(m, 'blend_method'):
            try:
                m.blend_method = 'BLEND'
            except Exception:
                pass
        m.use_backface_culling = True
    _mat_cache[name] = m
    return m


# ----------------------------------------------------------------------------------------------
# Tiny mesh accumulator (glTF axes: x left, y up, z forward)
# ----------------------------------------------------------------------------------------------
class Mesh:
    def __init__(self):
        self.v = []
        self.f = []
        self.t = []  # material name per face

    def vert(self, p):
        self.v.append((float(p[0]), float(p[1]), float(p[2])))
        return len(self.v) - 1

    def face(self, idx, tag):
        self.f.append(tuple(idx))
        self.t.append(tag)

    def box(self, c, size, tag, rot=None):
        """Axis-aligned box centered at c; `rot` = 3x3 Matrix applied about the center."""
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
        corners = [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
                   (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)]
        ids = []
        for p in corners:
            q = Vector(p)
            if rot is not None:
                q = rot @ q
            ids.append(self.vert((q.x + c[0], q.y + c[1], q.z + c[2])))
        for quad in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (3, 7, 6, 2), (0, 4, 7, 3), (1, 2, 6, 5)):
            self.face([ids[k] for k in quad], tag)

    def lathe(self, prof, seg, tag, offset=(0, 0, 0), cap=False):
        """Revolve [(axial_x, radius)] around the X axis. Closed loop => solid (caller closes the polygon)."""
        n = len(prof)
        rings = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            ca, sa = math.cos(a), math.sin(a)
            rings.append([self.vert((p[0] + offset[0], p[1] * ca + offset[1], p[1] * sa + offset[2])) for p in prof])
        for k in range(seg):
            k2 = (k + 1) % seg
            for j in range(n):
                j2 = (j + 1) % n
                self.face((rings[k][j], rings[k2][j], rings[k2][j2], rings[k][j2]), tag)

    def lathe_y(self, prof, seg, tag):
        """Revolve [(radius, height_y)] around the vertical Y axis (turntable discs)."""
        n = len(prof)
        rings = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            ca, sa = math.cos(a), math.sin(a)
            rings.append([self.vert((p[0] * ca, p[1], p[0] * sa)) for p in prof])
        for k in range(seg):
            k2 = (k + 1) % seg
            for j in range(n):
                j2 = (j + 1) % n
                self.face((rings[k][j], rings[k2][j], rings[k2][j2], rings[k][j2]), tag)

    def loft(self, rings, tagger, cap_tag):
        """rings: list of equal-length point rings (closed). tagger(i, j, centroid, normal) -> tag."""
        ids = [[self.vert(p) for p in ring] for ring in rings]
        n = len(rings[0])
        for i in range(len(rings) - 1):
            for j in range(n):
                j2 = (j + 1) % n
                quad = (ids[i][j], ids[i][j2], ids[i + 1][j2], ids[i + 1][j])
                pts = [Vector(self.v[q]) for q in quad]
                cen = sum(pts, Vector()) / 4
                nrm = (pts[1] - pts[0]).cross(pts[3] - pts[0])
                nrm = nrm.normalized() if nrm.length > 1e-12 else Vector((0, 1, 0))
                self.face(quad, tagger(i, j, cen, nrm))
        self.face(list(reversed(ids[0])), cap_tag)
        self.face(list(ids[-1]), cap_tag)


def rot_x(deg):
    return Matrix.Rotation(math.radians(deg), 3, 'X')


def rot_y(deg):
    return Matrix.Rotation(math.radians(deg), 3, 'Y')


def rot_z(deg):
    return Matrix.Rotation(math.radians(deg), 3, 'Z')


def cylinder_x(m, c, r, length, seg, tag):
    m.lathe([(-length / 2, 0.0), (-length / 2, r), (length / 2, r), (length / 2, 0.0)], seg, tag, offset=c)


def cylinder_z(m, c, r, length, seg, tag):
    """Cylinder along Z built by lathe-then-rotate."""
    tmp = Mesh()
    tmp.lathe([(-length / 2, 0.0), (-length / 2, r), (length / 2, r), (length / 2, 0.0)], seg, tag)
    base = len(m.v)
    for p in tmp.v:  # x-axis -> z-axis
        m.vert((p[2] + c[0], p[1] + c[1], p[0] + c[2]))
    for f, t in zip(tmp.f, tmp.t):
        m.face([base + k for k in reversed(f)], t)


# ----------------------------------------------------------------------------------------------
# Blender conversion, cleanup, AO
# ----------------------------------------------------------------------------------------------
def to_object(name, m, parent):
    """glTF axes (x, y, z) -> Blender (x, -z, y): a proper rotation, so winding is preserved."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x, -z, y) for (x, y, z) in m.v], [], m.f)
    names = sorted(set(m.t))
    for n in names:
        me.materials.append(get_mat(n))
    me.polygons.foreach_set('material_index', [names.index(t) for t in m.t])
    me.update()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    limit = math.radians(38)
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0.0) > limit)
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me)
    bm.free()
    me.validate()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    return ob


def split_by_object(m, tag_to_obj):
    """Split one Mesh into several by material -> object name mapping."""
    out = {}
    remap = {}
    for f, t in zip(m.f, m.t):
        on = tag_to_obj.get(t, 'body_paint')
        sub = out.setdefault(on, Mesh())
        rm = remap.setdefault(on, {})
        idx = []
        for vi in f:
            if vi not in rm:
                rm[vi] = sub.vert(m.v[vi])
            idx.append(rm[vi])
        sub.face(idx, t)
    return out


def bake_vertex_ao(objs, ground=True, samples=32, max_d=0.5, strength=0.55, skip=(), extra_tris=()):
    """Per-vertex ambient occlusion -> FLOAT_COLOR attribute 'AO' (exported as COLOR_0)."""
    bpy.context.view_layer.update()
    verts, polys = [], []
    for ob in objs:
        if ob.name in skip or ob.type != 'MESH':
            continue
        base = len(verts)
        verts.extend(ob.matrix_world @ v.co for v in ob.data.vertices)
        polys.extend(tuple(base + i for i in p.vertices) for p in ob.data.polygons)
    for quad in extra_tris:
        base = len(verts)
        verts.extend(quad[0])
        polys.extend(tuple(base + i for i in p) for p in quad[1])
    if ground:  # contact shadow from the floor (Blender Z-up)
        base = len(verts)
        g = 8.0
        verts.extend([Vector((-g, -g, 0)), Vector((g, -g, 0)), Vector((g, g, 0)), Vector((-g, g, 0))])
        polys.append((base, base + 1, base + 2, base + 3))
    tree = BVHTree.FromPolygons(verts, polys)
    dirs = []
    for k in range(samples):  # cosine-weighted Fibonacci hemisphere
        u = (k + 0.5) / samples
        r = math.sqrt(u)
        ph = k * 2.399963229728653
        dirs.append((r * math.cos(ph), r * math.sin(ph), math.sqrt(1.0 - u)))
    for ob in objs:
        if ob.type != 'MESH':
            continue
        me = ob.data
        vals = [1.0] * len(me.vertices)
        if ob.name not in skip:
            for vi, v in enumerate(me.vertices):
                n = v.normal.normalized()
                t = n.cross(Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))).normalized()
                b = n.cross(t)
                o = ob.matrix_world @ v.co + n * 0.015
                occ = 0.0
                for lx, ly, lz in dirs:
                    d = t * lx + b * ly + n * lz
                    hit = tree.ray_cast(o, d, max_d)
                    if hit[0] is not None:
                        occ += 1.0 - hit[3] / max_d
                vals[vi] = max(0.0, 1.0 - strength * occ / samples)
        attr = me.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
        flat = []
        for a in vals:
            flat.extend((a, a, a, 1.0))
        attr.data.foreach_set('color', flat)
        me.color_attributes.active_color = attr


# ----------------------------------------------------------------------------------------------
# Procedural car body
# ----------------------------------------------------------------------------------------------
def hermite(keys, z):
    """Smooth interpolation through (z, y) keys sorted ascending in z (Catmull-Rom tangents)."""
    if z <= keys[0][0]:
        return keys[0][1]
    if z >= keys[-1][0]:
        return keys[-1][1]
    for i in range(len(keys) - 1):
        if keys[i][0] <= z <= keys[i + 1][0]:
            break
    z0, y0 = keys[i]
    z1, y1 = keys[i + 1]
    h = z1 - z0

    def slope(k):
        a = keys[max(k - 1, 0)]
        b = keys[min(k + 1, len(keys) - 1)]
        return (b[1] - a[1]) / (b[0] - a[0]) if b[0] != a[0] else 0.0

    t = (z - z0) / h
    m0, m1 = slope(i) * h, slope(i + 1) * h
    t2, t3 = t * t, t * t * t
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * m1


def chaikin(pts):
    """One corner-cutting pass on [(z, y, top_tag, side_tag)] keeping the end points."""
    out = [pts[0]]
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        tt, st = a[2], a[3]
        q = (0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1], tt, st)
        r = (0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1], tt, st)
        if i > 0:
            out.append(q)
        out.append(r if i < len(pts) - 2 else b)
    return out


# Per-model design data. Dimensions are the real 2026/27 numbers in meters; `ytop` is the centerline
# of the lower body (hood -> beltline -> deck); `cabin` is the greenhouse side profile as
# (z, roof_y, top_tag, side_tag) with G = glass, P = paint for the segment that FOLLOWS the point.
SPECS = {
    'crv_2027': dict(
        label='CR-V', L=4.703, W=1.866, H=1.690, wb=2.700, front_oh=0.985, yb=0.205, R=0.370,
        ytop=[(2.335, 0.78), (2.22, 0.855), (1.85, 0.960), (1.25, 1.040), (0.85, 1.070), (-0.5, 1.085), (-1.8, 1.095), (-2.368, 1.10)],
        e_f=0.42, e_r=0.26, crown_hood=0.018, flare=0.022, tumble=0.12, shoulder=0.050,
        cabin=[(1.05, 1.08, 'G', 'P'), (0.30, 1.665, 'P', 'P'), (0.18, 1.69, 'P', 'G'), (-0.38, 1.69, 'P', 'P'),
               (-0.52, 1.69, 'P', 'G'), (-1.90, 1.645, 'P', 'P'), (-2.16, 1.58, 'G', 'P'), (-2.345, 1.13, 'G', 'P')],
        grille=(0.22, 0.60, 0.50), lamp=(0.58, 0.93, 0.52), tail=(0.58, 0.92, 0.60), diffuser=0.26,
        rails=dict(z0=0.28, z1=-2.02, y_off=0.05), skid=True, hooks=True, exhaust_dual=True, tail_style='tall',
        mirror_z=0.78,
    ),
    'civic_sedan_2027': dict(
        label='Civic Sedan', L=4.678, W=1.802, H=1.415, wb=2.735, front_oh=0.935, yb=0.135, R=0.330,
        ytop=[(2.30, 0.600), (2.12, 0.700), (1.70, 0.790), (1.37, 0.820), (0.62, 0.895), (-0.4, 0.930), (-1.45, 0.940), (-2.10, 0.955), (-2.378, 0.950)],
        e_f=0.46, e_r=0.40, crown_hood=0.032, flare=0.018, tumble=0.15, shoulder=0.040,
        cabin=[(0.82, 0.915, 'G', 'P'), (0.12, 1.395, 'P', 'P'), (0.04, 1.415, 'P', 'G'), (-0.22, 1.415, 'P', 'P'),
               (-0.36, 1.410, 'P', 'G'), (-0.80, 1.370, 'G', 'P'), (-1.55, 0.975, 'G', 'P')],
        grille=(0.30, 0.58, 0.40), lamp=(0.56, 0.92, 0.48), tail=(0.62, 0.93, 0.62), diffuser=0.30,
        rails=dict(z0=0.0, z1=-0.8, y_off=0.05), skid=True, hooks=False, exhaust_dual=False, tail_style='low',
        mirror_z=0.84,
    ),
    'passport_2027': dict(
        label='Passport', L=4.840, W=1.996, H=1.820, wb=2.820, front_oh=0.970, yb=0.240, R=0.390,
        ytop=[(2.38, 0.99), (2.25, 1.06), (1.90, 1.140), (1.30, 1.190), (0.98, 1.210), (-0.6, 1.220), (-2.0, 1.230), (-2.46, 1.230)],
        e_f=0.36, e_r=0.30, crown_hood=0.012, flare=0.030, tumble=0.10, shoulder=0.045,
        cabin=[(1.00, 1.23, 'G', 'P'), (0.64, 1.79, 'P', 'P'), (0.55, 1.82, 'P', 'G'), (-0.38, 1.82, 'P', 'P'),
               (-0.55, 1.82, 'P', 'G'), (-2.05, 1.82, 'P', 'P'), (-2.16, 1.80, 'G', 'P'), (-2.43, 1.23, 'G', 'P')],
        grille=(0.20, 0.62, 0.56), lamp=(0.60, 0.94, 0.58), tail=(0.58, 0.92, 0.62), diffuser=0.24,
        rails=dict(z0=0.42, z1=-2.10, y_off=0.055), skid=True, hooks=True, exhaust_dual=True, tail_style='tall',
        mirror_z=0.90,
    ),
}


def build_car(key):
    s = SPECS[key]
    wb, R = s['wb'], s['R']
    z_f = wb / 2 + s['front_oh']
    z_r = z_f - s['L']
    half_w = s['W'] / 2
    ytop_keys = sorted(s['ytop'])
    yb = s['yb']
    Ra = R + 0.04
    axles = [wb / 2, -wb / 2]

    def ytop(z):
        return hermite(ytop_keys, z)

    def arch_y(z):
        a = 0.0
        for az in axles:
            dz = z - az
            if abs(dz) < Ra:
                a = max(a, R + math.sqrt(Ra * Ra - dz * dz))
        return a

    def wmax(z):
        f = sum(math.exp(-(((z - az) / 0.45) ** 2)) for az in axles)
        return half_w - s['flare'] + s['flare'] * min(1.0, f)

    # ---- stations (rear -> front) ------------------------------------------------------------
    zs = set()
    phis = [0.0, 0.35, 0.7, 1.0, 1.3, math.pi / 2]
    for ph in phis:
        zs.add(round(z_f - s['e_f'] * (1 - math.cos(ph)), 4))
        zs.add(round(z_r + s['e_r'] * (1 - math.cos(ph)), 4))
    zt = z_r + s['e_r'] + 0.05
    while zt < z_f - s['e_f'] - 0.05:
        zs.add(round(zt, 4))
        zt += 0.14
    for az in axles:
        for k in range(13):
            zs.add(round(az + Ra * math.cos(math.radians(15 * k)), 4))
        zs.add(round(az + Ra + 0.015, 4))
        zs.add(round(az - Ra - 0.015, 4))
    zlist = sorted(zs)
    cleaned = [zlist[0]]
    for z in zlist[1:]:
        if z - cleaned[-1] > 0.006:
            cleaned.append(z)
    zlist = cleaned

    def taper(z):
        if z > z_f - s['e_f']:
            c = 1 - (z_f - z) / s['e_f']  # cos(phi)
            sw = math.sqrt(max(0.0, 1 - c * c))
        elif z < z_r + s['e_r']:
            c = 1 - (z - z_r) / s['e_r']
            sw = math.sqrt(max(0.0, 1 - c * c))
        else:
            return 1.0, 1.0
        sw = max(sw, 0.13)
        return sw, 0.78 + 0.22 * sw

    rings, stinfo = [], []
    for z in zlist:
        sw, sh = taper(z)
        yt = ytop(z)
        a = arch_y(z)
        sill = yb + 0.085
        wm = wmax(z)
        ws = wm - s['shoulder']
        wsh = wm - s['shoulder'] * 0.55
        crown = s['crown_hood'] if z > 0.95 else s['crown_hood'] * 0.35
        low = max(sill, a)
        y_mid = low + (yt - low) * 0.5
        right = [
            (0.0, yb),
            (ws * 0.80, max(yb, a)),
            (ws, low),
            (wm, y_mid),
            (wsh, max(yt - 0.085, y_mid + 0.02)),
            (wsh * 0.93, yt - 0.012),
            (wsh * 0.52, yt + crown * 0.55),
            (0.0, yt + crown),
        ]
        # taper about the ring's own center so the nose/tail round off in plan and elevation
        cy = (yb + yt) / 2
        pts = [(x * sw, cy + (y - cy) * sh) for (x, y) in right]
        ring = [(x, y, z) for (x, y) in pts]  # R0..R7 on +X (car left)
        left = [(-x, y, z) for (x, y) in reversed(pts[1:7])]  # R6..R1 on -X
        rings.append(ring + left)
        stinfo.append(dict(z=z, yt=yt, yb=yb, w=wm))

    def tagger(i, j, c, nrm):
        st = stinfo[i]
        h = max(st['yt'] - st['yb'], 1e-3)
        rel = (c.y - st['yb']) / h
        ax = abs(c.x) / max(st['w'], 1e-3)
        if nrm.y < -0.55:
            return 'MAT_Underbody'
        if c.z > z_f - s['e_f'] * 0.9 and nrm.z > 0.25:
            lo, hi, xf = s['lamp']
            if lo <= rel <= hi and ax > xf:
                return 'MAT_DRL' if rel > hi - 0.17 else 'MAT_Headlamp'
            g0, g1, gx = s['grille']
            if g0 <= rel <= g1 and ax <= gx:
                return 'MAT_TrimBlack'
            if rel < g0 and ax < 0.72:
                return 'MAT_TrimBlack'
        if c.z < z_r + s['e_r'] * 0.9 and nrm.z < -0.25:
            lo, hi, xf = s['tail']
            if lo <= rel <= hi and ax > xf:
                return 'MAT_Taillamp'
            if rel < s['diffuser'] and ax < 0.72:
                return 'MAT_TrimBlack'
        return 'MAT_Paint'

    body = Mesh()
    body.loft(rings, tagger, 'MAT_Paint')

    # ---- greenhouse ----------------------------------------------------------------------------
    cab = s['cabin']
    for _ in range(2):
        cab = chaikin(cab)
    cabin_rings, cabin_tags = [], []
    inner_rings = []
    for k, (z, yr, tt, st_) in enumerate(cab):
        yt = ytop(z)
        wsh = wmax(z) - s['shoulder'] * 0.55
        wB = wsh * 0.90
        yB = yt - 0.03
        yr = max(yr, yB + 0.05)
        h = yr - yB
        wR = wB - s['tumble'] * min(1.0, h / 0.55)
        yE = yr - 0.035
        def ring_for(wB_, wR_, yB_, yE_, yr_):
            half = [(wB_, yB_), (wB_ + (wR_ - wB_) * 0.5, yB_ + (yE_ - yB_) * 0.5), (wR_, yE_), (wR_ * 0.58, yr_ - 0.008), (0.0, yr_)]
            return [(x, y, z) for x, y in half] + [(-x, y, z) for x, y in reversed(half[:4])] + [(-wB_ * 0.5, yB_, z), (wB_ * 0.5, yB_, z)]
        cabin_rings.append(ring_for(wB, wR, yB, yE, yr))
        inner_rings.append(ring_for(wB - 0.05, wR - 0.05, yB, yE - 0.03, yr - 0.045))
        cabin_tags.append((tt, st_))

    # ring index map: 0:P0-P1 1:P1-P2 2:P2-P3 3:P3-P4 | mirrored left: 4:P4-L3 5:L3-L2 6:L2-L1 7:L1-L0 | 8:base L0->b 9.. base
    # Build with explicit ring layout [P0,P1,P2,P3,P4,L3,L2,L1,L0,bl,br]: segments j -> (j, j+1)
    # j=0 P0P1, 1 P1P2, 2 P2P3, 3 P3P4, 4 P4L3, 5 L3L2, 6 L2L1, 7 L1L0, 8 L0bl, 9 blbr, 10 brP0
    def cab_tagger2(i, j, c, nrm):
        tt, st_ = cabin_tags[i]
        if j in (0, 1, 6, 7):
            return 'MAT_Glass' if st_ == 'G' else 'MAT_Paint'
        if j in (2, 3, 4, 5):
            return 'MAT_Glass' if tt == 'G' else 'MAT_Paint'
        return 'MAT_Underbody'

    cabin = Mesh()
    cabin.loft(cabin_rings, cab_tagger2, 'MAT_Paint')
    interior = Mesh()
    interior.loft(inner_rings, lambda *a: 'MAT_Interior', 'MAT_Interior')

    all_body = Mesh()
    for src in (body, cabin, interior):
        base = len(all_body.v)
        for p in src.v:
            all_body.vert(p)
        for f, t in zip(src.f, src.t):
            all_body.face([base + k for k in f], t)
    parts = split_by_object(all_body, {
        'MAT_Paint': 'body_paint', 'MAT_Glass': 'glass', 'MAT_TrimBlack': 'trim_black', 'MAT_Underbody': 'underbody',
        'MAT_Headlamp': 'headlights_drl', 'MAT_DRL': 'headlights_drl', 'MAT_Taillamp': 'taillights',
        'MAT_Interior': 'interior',
    })

    # ---- details -------------------------------------------------------------------------------
    cab_by_z = lambda z: min(cab, key=lambda p: abs(p[0] - z))  # noqa: E731

    def front_surface_z(x):  # plan-view ellipse at the nose
        f = min(0.98, abs(x) / max(half_w, 1e-3))
        return z_f - s['e_f'] * (1 - math.sqrt(1 - f * f))

    def rear_surface_z(x):
        f = min(0.98, abs(x) / max(half_w, 1e-3))
        return z_r + s['e_r'] * (1 - math.sqrt(1 - f * f))

    mirrors = Mesh()
    mz = s['mirror_z']
    wsh_m = wmax(mz) - s['shoulder'] * 0.55
    for sx in (1, -1):
        cx = sx * (wsh_m * 0.9 + 0.035)
        cy = ytop(mz) + 0.10
        mirrors.box((sx * (wsh_m * 0.9 - 0.02), cy - 0.03, mz), (0.1, 0.028, 0.07), 'MAT_TrimBlack')
        mirrors.box((cx, cy, mz - 0.03), (0.12, 0.09, 0.19), 'MAT_Paint', rot=rot_y(-sx * 8))
    parts['mirrors'] = mirrors

    rails = Mesh()
    rz0, rz1 = s['rails']['z0'], s['rails']['z1']
    for sx in (1, -1):
        zsamp = [rz0 + (rz1 - rz0) * k / 10 for k in range(11)]
        for k in range(10):
            za, zb = zsamp[k], zsamp[k + 1]
            ya = cab_by_z(za)[1] + s['rails']['y_off']
            yb2 = cab_by_z(zb)[1] + s['rails']['y_off']
            wa = wmax(za) - s['shoulder'] * 0.55
            xa = sx * (wa * 0.9 - s['tumble'] * 0.95)
            zc, yc = (za + zb) / 2, (ya + yb2) / 2
            ln = math.hypot(za - zb, ya - yb2) + 0.004
            ang = -math.degrees(math.atan2(yb2 - ya, zb - za))
            rails.box((xa, yc, zc), (0.034, 0.03, ln), 'MAT_RoofRail', rot=rot_x(ang))
        for zp in (rz0 - 0.02, (rz0 + rz1) / 2, rz1 + 0.02):
            wa = wmax(zp) - s['shoulder'] * 0.55
            xa = sx * (wa * 0.9 - s['tumble'] * 0.95)
            yr_ = cab_by_z(zp)[1]
            rails.box((xa, yr_ + s['rails']['y_off'] / 2, zp), (0.04, s['rails']['y_off'] + 0.01, 0.045), 'MAT_RoofRail')
    parts['roof_rails'] = rails

    skid = Mesh()
    if s['skid']:
        wsk = half_w * 0.62
        skid.box((0, yb + 0.055, z_f - 0.30), (wsk * 2, 0.028, 0.46), 'MAT_Skid', rot=rot_x(-7))
        skid.box((0, yb + 0.075, z_r + 0.24), (wsk * 2 * 0.9, 0.028, 0.36), 'MAT_Skid', rot=rot_x(7))
        if s['hooks']:
            for sx in (1, -1):
                skid.box((sx * half_w * 0.36, yb + 0.20, z_f - 0.075), (0.045, 0.1, 0.05), 'MAT_Hook')
                skid.box((sx * half_w * 0.36, yb + 0.14, z_f - 0.04), (0.045, 0.03, 0.09), 'MAT_Hook')
    parts['skid_garnish'] = skid

    exh = Mesh()
    tip_y = yb + 0.115
    xs = [half_w * 0.45, -half_w * 0.45] if s['exhaust_dual'] else [half_w * 0.46]
    for x in xs:
        zz = rear_surface_z(x) - 0.035
        cylinder_z(exh, (x, tip_y, zz), 0.036, 0.11, 10, 'MAT_Chrome')
        cylinder_z(exh, (x, tip_y, zz - 0.045), 0.026, 0.06, 10, 'MAT_Underbody')
    parts['exhaust'] = exh

    badges = Mesh()

    def honda_h(m, cx, cy, cz, w, h, d, sgn):
        t = w * 0.24
        m.box((cx - w / 2 + t / 2, cy, cz + sgn * d / 2), (t, h, d), 'MAT_Chrome')
        m.box((cx + w / 2 - t / 2, cy, cz + sgn * d / 2), (t, h, d), 'MAT_Chrome')
        m.box((cx, cy, cz + sgn * d / 2), (w, h * 0.22, d), 'MAT_Chrome')

    gl, gh, _ = s['grille']
    gy = yb + (ytop(z_f - 0.2) - yb) * (gl + gh) / 2 + 0.02
    honda_h(badges, 0, gy, z_f - 0.005, 0.12, 0.10, 0.012, 1)
    ty = ytop(z_r + 0.1) - 0.17 - (0.1 if s['tail_style'] == 'tall' else 0.0)
    honda_h(badges, 0, ty, z_r + 0.005, 0.12, 0.10, 0.012, -1)
    badges.box((-half_w * 0.34, ty - 0.02, z_r + 0.005 + 0.002), (0.22, 0.026, 0.01), 'MAT_Chrome')
    parts['badges'] = badges

    meta = dict(
        model=s['label'], length=s['L'], width=s['W'], height=s['H'], wheelbase=wb, ground_clearance=yb,
        wheel_radius=R, half_track=half_w - 0.118 * (R / 0.36) - 0.012, z_front=z_f, z_rear=z_r,
        front_axle_z=wb / 2, rear_axle_z=-wb / 2,
    )
    return parts, meta


# ----------------------------------------------------------------------------------------------
# Wheel packs
# ----------------------------------------------------------------------------------------------
R_REF = 0.36
TIRE_HW = 0.1175

WHEEL_PACKS = {
    'wheel_17_steel': dict(inches=17, style='steel'),
    'wheel_18_silver': dict(inches=18, style='silver'),
    'wheel_18_shark_gray_at': dict(inches=18, style='shark_at'),
    'wheel_18_black': dict(inches=18, style='black'),
    'wheel_19_machined': dict(inches=19, style='machined'),
}


def build_wheel(spec):
    rim_r = spec['inches'] * 0.0127 - 0.012
    style = spec['style']
    sw = R_REF - rim_r
    tire, rim = Mesh(), Mesh()
    hw = TIRE_HW
    prof = [(-hw * 0.78, rim_r), (-hw, rim_r + sw * 0.38), (-hw * 0.93, R_REF - 0.03), (-hw * 0.78, R_REF),
            (hw * 0.78, R_REF), (hw * 0.93, R_REF - 0.03), (hw, rim_r + sw * 0.38), (hw * 0.78, rim_r)]
    tire.lathe(prof, 32, 'MAT_Tire')
    if style == 'shark_at':  # chunky all-terrain shoulder lugs + sidewall blocks
        for k in range(24):
            a = 360.0 / 24 * k
            for sx in (-1, 1):
                c = rot_x(a) @ Vector((sx * hw * 0.62, R_REF + 0.006, 0))
                tire.box((c.x, c.y, c.z), (0.052, 0.022, 0.05), 'MAT_Tire', rot=rot_x(a))
            c = rot_x(a) @ Vector((hw + 0.003, R_REF - 0.05, 0))
            tire.box((c.x, c.y, c.z), (0.014, 0.034, 0.03), 'MAT_Tire', rot=rot_x(a))

    mat_face = {'steel': 'MAT_RimCover', 'silver': 'MAT_RimSilver', 'shark_at': 'MAT_RimSharkGray',
                'black': 'MAT_RimBlack', 'machined': 'MAT_RimMachined'}[style]
    mat_lip = {'steel': 'MAT_RimSteel', 'silver': 'MAT_RimSilver', 'shark_at': 'MAT_RimSharkGray',
               'black': 'MAT_RimBlack', 'machined': 'MAT_RimMachined'}[style]
    # barrel lip + dark well
    rim.lathe([(0.080, rim_r - 0.012), (0.096, rim_r + 0.004), (0.096, rim_r - 0.022), (0.080, rim_r - 0.034)], 32, mat_lip)
    rim.lathe([(-0.09, 0.0), (-0.09, rim_r), (0.012, rim_r), (0.012, 0.0)], 32, 'MAT_Underbody')

    def spoke(angle, r0, r1, wd, x, th, tag, sweep=0.0):
        rmid = (r0 + r1) / 2
        c = rot_x(angle) @ Vector((x, rmid, 0))
        rim.box((c.x, c.y, c.z), (th, r1 - r0, wd), tag, rot=rot_x(angle + sweep))

    if style == 'steel':
        rim.lathe([(0.07, 0.0), (0.07, rim_r - 0.02), (0.058, rim_r - 0.02), (0.058, 0.0)], 32, 'MAT_RimCover')
        for k in range(10):
            spoke(36 * k, 0.05, rim_r - 0.03, 0.026, 0.078, 0.014, 'MAT_RimCover')
        rim.lathe([(0.058, rim_r - 0.02), (0.088, rim_r - 0.012), (0.088, rim_r - 0.036), (0.058, rim_r - 0.034)], 32, 'MAT_RimSteel')
        cylinder_x(rim, (0.082, 0, 0), 0.045, 0.024, 12, 'MAT_RimSteel')
    elif style == 'silver':
        for k in range(5):  # five double spokes
            for off in (-5.5, 5.5):
                spoke(72 * k + off, 0.05, rim_r - 0.012, 0.03, 0.062, 0.022, mat_face)
        cylinder_x(rim, (0.075, 0, 0), 0.052, 0.026, 12, 'MAT_RimSilver')
    elif style == 'shark_at':
        for k in range(6):  # six wide spokes with beadlock bolts
            spoke(60 * k, 0.05, rim_r - 0.012, 0.062, 0.058, 0.03, mat_face)
        for k in range(18):
            a = 20.0 * k
            c = rot_x(a) @ Vector((0.099, rim_r - 0.012, 0))
            rim.box((c.x, c.y, c.z), (0.014, 0.016, 0.016), 'MAT_Chrome', rot=rot_x(a))
        cylinder_x(rim, (0.075, 0, 0), 0.056, 0.03, 12, 'MAT_RimSharkGray')
    elif style == 'black':
        for k in range(5):  # five split spokes
            for off in (-3.5, 3.5):
                spoke(72 * k + off, 0.045, rim_r - 0.012, 0.026, 0.066, 0.024, mat_face, sweep=off * 0.9)
        cylinder_x(rim, (0.078, 0, 0), 0.05, 0.028, 12, 'MAT_RimBlack')
        cylinder_x(rim, (0.093, 0, 0), 0.026, 0.01, 12, 'MAT_Chrome')
    else:  # machined 19: ten spokes, machined face over black pockets
        rim.lathe([(0.05, 0.0), (0.05, rim_r - 0.012), (0.036, rim_r - 0.012), (0.036, 0.0)], 32, 'MAT_RimBlack')
        for k in range(10):
            spoke(36 * k, 0.05, rim_r - 0.008, 0.028, 0.066, 0.02, 'MAT_RimMachined')
        cylinder_x(rim, (0.075, 0, 0), 0.052, 0.026, 12, 'MAT_RimMachined')
    for k in range(5):  # lug nuts
        a = 72.0 * k + 36
        c = rot_x(a) @ Vector((0.08, 0.052, 0))
        cylinder_x(rim, (c.x, c.y, c.z), 0.0075, 0.016, 6, 'MAT_Chrome')
    return tire, rim


# ----------------------------------------------------------------------------------------------
# Showroom stage
# ----------------------------------------------------------------------------------------------
def build_stage(root):
    floor = Mesh()
    tile, radius = 1.5, 17.0
    n = int(radius / tile) + 1
    for ix in range(-n, n):
        for iz in range(-n, n):
            cx, cz = (ix + 0.5) * tile, (iz + 0.5) * tile
            if math.hypot(cx, cz) > radius:
                continue
            tag = 'MAT_FloorLight' if (ix + iz) % 2 == 0 else 'MAT_FloorDark'
            a = floor.vert((cx - tile / 2, 0, cz - tile / 2))
            b = floor.vert((cx + tile / 2, 0, cz - tile / 2))
            c = floor.vert((cx + tile / 2, 0, cz + tile / 2))
            d = floor.vert((cx - tile / 2, 0, cz + tile / 2))
            floor.face((a, d, c, b), tag)  # normal +Y
    tt = Mesh()
    # turntable: base ring + glossy top + red accent
    tt.lathe_y([(0.0, 0.0), (3.55, 0.0), (3.55, 0.06), (0.0, 0.06)], 48, 'MAT_StageBase')
    tt.lathe_y([(0.0, 0.06), (3.45, 0.06), (3.45, 0.085), (0.0, 0.085)], 48, 'MAT_StageTop')
    tt.lathe_y([(3.45, 0.06), (3.55, 0.06), (3.55, 0.09), (3.45, 0.09)], 48, 'MAT_HondaRed')
    frame = Mesh()
    for i in range(-5, 6):
        frame.box((i * 2.4, 2.0, -9.0), (0.12, 4.0, 0.12), 'MAT_Frame')
    frame.box((0, 4.0, -9.0), (26, 0.2, 0.2), 'MAT_Frame')
    frame.box((0, 0.5, -9.0), (26, 0.12, 0.2), 'MAT_Frame')
    sun = Mesh()  # warm sun patches the window wall throws on the floor (alpha-blended, just above the tiles)
    for i in range(-3, 4):
        x0 = i * 2.4 + 0.35
        pts = [(x0, 0.004, -8.6), (x0 + 1.5, 0.004, -8.6), (x0 + 4.3, 0.004, 1.4), (x0 + 2.8, 0.004, 1.4)]
        ids = [sun.vert(p) for p in pts]
        sun.face((ids[0], ids[3], ids[2], ids[1]), 'MAT_SunPatch')
    return {'floor': floor, 'turntable': tt, 'window_frame': frame, 'sun_patches': sun}


# ----------------------------------------------------------------------------------------------
# Export + validation
# ----------------------------------------------------------------------------------------------
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mat_cache.clear()


def empty(name, parent=None, loc=(0, 0, 0), props=None):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.empty_display_type = 'PLAIN_AXES'
    e.empty_display_size = 0.1
    e.location = (loc[0], -loc[2], loc[1])  # glTF -> Blender axes
    e.parent = parent
    for k, v in (props or {}).items():
        e[k] = v
    return e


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
              export_normals=True, export_texcoords=False, export_materials='EXPORT', export_extras=True,
              export_vertex_color='ACTIVE', export_cameras=False, export_lights=False, export_animations=False)
    bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in props})


def read_glb(path):
    with open(path, 'rb') as fh:
        data = fh.read()
    magic, _ver, _ln = struct.unpack('<4sII', data[:12])
    assert magic == b'glTF', f'{path}: not a GLB'
    clen, ctype = struct.unpack('<II', data[12:20])
    assert ctype == 0x4E4F534A
    return json.loads(data[20:20 + clen]), len(data)


def validate(path, required=(), need_ao=True):
    g, size = read_glb(path)
    names = [n.get('name', '') for n in g['nodes']]
    bad = [n for n in names if '.00' in n or ' ' in n]
    assert not bad, f'{path}: bad node names {bad}'
    for r in required:
        assert r in names, f'{path}: missing node {r}'
    mats = [m['name'] for m in g.get('materials', [])]
    assert all(m.startswith('MAT_') and '.00' not in m for m in mats), f'{path}: material names {mats}'
    tris = 0
    for me in g['meshes']:
        for p in me['primitives']:
            assert 'NORMAL' in p['attributes'], f'{path}: {me.get("name")} has no normals'
            if need_ao:
                assert 'COLOR_0' in p['attributes'], f'{path}: {me.get("name")} has no baked AO (COLOR_0)'
            tris += g['accessors'][p['indices']]['count'] // 3 if 'indices' in p else 0
    return size, tris, names


def bake_car(key, filename):
    reset_scene()
    parts, meta = build_car(key)
    root = empty('car', props=dict(model=meta['model'], **{k: float(v) for k, v in meta.items() if k != 'model'}))
    objs = []
    for name in ['body_paint', 'glass', 'interior', 'trim_black', 'underbody', 'mirrors', 'roof_rails', 'skid_garnish',
                 'exhaust', 'headlights_drl', 'taillights', 'badges']:
        m = parts[name]
        if not m.f:
            raise RuntimeError(f'{key}: part {name} is empty')
        objs.append(to_object(name, m, root))
    hub_x, R = meta['half_track'], meta['wheel_radius']
    for tag, sx, az in (('FL', 1, meta['front_axle_z']), ('FR', -1, meta['front_axle_z']),
                        ('RL', 1, meta['rear_axle_z']), ('RR', -1, meta['rear_axle_z'])):
        empty(f'mount_{tag}', root, (sx * hub_x, R, az), props=dict(wheel_radius=R, side=sx))
    # Wheel proxies (not exported) so arches and sills pick up occlusion from the tires.
    proxy = []
    for sx in (1, -1):
        for az in (meta['front_axle_z'], meta['rear_axle_z']):
            tmp = Mesh()
            tmp.lathe([(-0.1, 0.0), (-0.1, R), (0.1, R), (0.1, 0.0)], 16, 'MAT_Tire', offset=(sx * hub_x, R, az))
            proxy.append(([(x, -z, y) for (x, y, z) in tmp.v], tmp.f))
    bake_vertex_ao(objs, skip=('interior', 'headlights_drl', 'taillights'), extra_tris=proxy)
    path = os.path.join(OUT_DIR, filename)
    export_glb(path, root)
    return validate(path, REQUIRED_CAR_NODES + ['mount_FL', 'mount_FR', 'mount_RL', 'mount_RR'])


def bake_wheel(filename, spec):
    reset_scene()
    tire, rim = build_wheel(spec)
    root = empty('wheel', props=dict(inches=spec['inches'], style=spec['style'], radius=R_REF, width=TIRE_HW * 2))
    objs = [to_object('tire', tire, root), to_object('rim', rim, root)]
    bake_vertex_ao(objs, ground=False, max_d=0.12, strength=0.7)
    path = os.path.join(OUT_DIR, filename)
    export_glb(path, root)
    return validate(path, ['tire', 'rim'])


def bake_stage(filename):
    reset_scene()
    parts = build_stage(None)
    root = empty('showroom_stage')
    for name, m in parts.items():
        to_object(name, m, root)
    for ob in bpy.data.objects:
        if ob.type == 'MESH':  # stage is lit by the scene, not by baked AO: keep COLOR_0 = 1 for a uniform pipeline
            me = ob.data
            attr = me.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
            attr.data.foreach_set('color', [1.0] * (4 * len(me.vertices)))
            me.color_attributes.active_color = attr
    path = os.path.join(OUT_DIR, filename)
    export_glb(path, root)
    return validate(path, ['floor', 'turntable', 'window_frame', 'sun_patches'])


def imported_files():
    """Files produced by optimize_imported_car.py (real Sketchfab models). The procedural bake must not clobber them."""
    f = os.path.join(OUT_DIR, 'imported.json')
    if not os.path.exists(f):
        return set()
    with open(f) as fh:
        return set(json.load(fh))


def main():
    skip = imported_files()
    jobs = [(k, lambda k=k: bake_car(k, f'{k}.glb')) for k in SPECS if f'{k}.glb' not in skip]
    for k in SPECS:
        if f'{k}.glb' in skip:
            print(f'skipped {k}.glb (imported model, listed in imported.json)')
    jobs += [(k, lambda k=k, v=v: bake_wheel(f'{k}.glb', v)) for k, v in WHEEL_PACKS.items()]
    jobs.append(('showroom_stage', lambda: bake_stage('showroom_stage.glb')))
    for name, fn in jobs:
        if ONLY and name not in ONLY:
            continue
        size, tris, _ = fn()
        print(f'baked {name}.glb  {size / 1024:.0f} KB  {tris} tris')


main()
