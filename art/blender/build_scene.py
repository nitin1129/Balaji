"""Bus Radio scenery: builds the village and the bus from simple shapes.

Each scenery layer is built as one repeating tile, x from 0 to its period P (settings.LAYERS), in its own
collection L_<layer>. Two linked copies of that tile sit at -P and +P (collection W_<layer>), so anything
that crosses an edge carries on into the neighbouring tile, and a camera spanning exactly 0..P renders a
strip whose right edge runs straight into its left edge.

Things that will later come from downloaded models are built here as stand-ins named PH_<slot> (palm,
banyan, cow ...). Put an approved model at the path in settings.ASSET_SLOTS and it replaces its stand-in
on the next run, scaled to the same height and recoloured with the same palette roles.

Conventions: x along the road, y away from the viewer (the camera looks along +y), z up, all content at
y >= 0 so the bottom of each strip is its front edge. Written against Blender 5.3.
"""
import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

from look import role_material
from settings import ASSET_SLOTS, ASSETS, LAYERS

TAU = math.pi * 2

# ---------- collections ----------

def collection(name, parent=None):
    coll = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    parent = parent or bpy.context.scene.collection
    if coll.name not in parent.children:
        parent.children.link(coll)
    return coll


def clear_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj)
    for coll in list(bpy.data.collections):
        bpy.data.collections.remove(coll)
    for block in (bpy.data.meshes, bpy.data.curves, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for item in list(block):
            block.remove(item)

# ---------- shapes: each returns a bmesh, placed by a matrix ----------

def _at(x=0, y=0, z=0, sx=1, sy=1, sz=1, rx=0, ry=0, rz=0):
    rot = (Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X'))
    return Matrix.Translation((x, y, z)) @ rot @ Matrix.Diagonal((sx, sy, sz, 1))


def box(x0, x1, y0, y1, z0, z1):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=_at((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0))
    return bm


def cylinder(r1, r2, h, segs=10, **at):
    """Upright, base at the placement point (r2 = top radius, 0 for a cone)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=h,
                          matrix=_at(**at) @ Matrix.Translation((0, 0, h / 2)))
    return bm


def disc(r, depth, x, z, y=0.0, segs=24):
    """A short cylinder facing the camera (axis along y), its front face at y."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r, depth=depth,
                          matrix=Matrix.Translation((x, y + depth / 2, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    return bm


def blob(ax, ay, az, subdiv=2, **at):
    """An ellipsoid with half-widths ax, ay, az."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1, matrix=_at(**at) @ Matrix.Diagonal((ax, ay, az, 1)))
    return bm


def prism(points, y0, y1):
    """A flat outline in the x-z plane (the side view), given thickness from y0 to y1."""
    bm = bmesh.new()
    front = [bm.verts.new((x, y0, z)) for x, z in points]
    back = [bm.verts.new((x, y1, z)) for x, z in points]
    bm.faces.new(front[::-1])
    bm.faces.new(back)
    n = len(points)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[i], front[j], back[j], back[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def hip_roof(x0, x1, y0, y1, z, rise, eave=0.4):
    """A Mangalore-tile hip roof: ridge along the road, four slopes, eaves overhanging the walls."""
    bm = bmesh.new()
    a, b, c, d = x0 - eave, x1 + eave, y0 - eave, y1 + eave
    inset = (d - c) / 2
    base = [bm.verts.new(v) for v in ((a, c, z), (b, c, z), (b, d, z), (a, d, z))]
    r0 = bm.verts.new((a + inset, (c + d) / 2, z + rise))
    r1 = bm.verts.new((b - inset, (c + d) / 2, z + rise))
    for f in ((base[0], base[1], r1, r0), (base[2], base[3], r0, r1), (base[3], base[0], r0), (base[1], base[2], r1),
              (base[0], base[3], base[2], base[1])):
        bm.faces.new(f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def heightfield(coll, name, P, y0, half_depth, height, role, nx=360, ny=10):
    """A range of hills across one tile: crest height(x) at depth y0, sloping down to the ground in front
    and behind. height(x) repeats every P, so the tile's ends meet. Its normals are worked out from the
    height function itself, not from the mesh: at the tile's ends the mesh only knows the faces on one
    side, and the light-and-shade band would jump right at the join."""
    fall = lambda t: math.cos(t * math.pi / 2) ** 0.7 if abs(t) < 1 else 0.0
    def z(x, t):
        return height(x % P) * fall(t)
    verts, normals, faces = [], [], []
    dx, dt = P / nx / 2, 1 / ny / 2
    for j in range(ny + 1):
        t = j / ny * 2 - 1                                      # -1 front foot, 0 crest, +1 back foot
        for i in range(nx + 1):
            x = P * i / nx
            verts.append((x, y0 + t * half_depth, z(x, t)))
            gx = (z(x + dx, t) - z(x - dx, t)) / (2 * dx)
            gy = (z(x, min(1, t + dt)) - z(x, max(-1, t - dt))) / ((min(1, t + dt) - max(-1, t - dt)) * half_depth)
            normals.append(Vector((-gx, -gy, 1)).normalized())
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.shade_smooth()
    me.normals_split_custom_set_from_vertices(normals)
    obj = bpy.data.objects.new(name, me)
    obj.data.materials.append(role_material(role))
    coll.objects.link(obj)
    return obj


def skyline(P, base, amp, waves):
    """A crest line that repeats exactly every P: a sum of sines with whole numbers of cycles, the same idea
    as ridge() in lib/engine/scene.js. kind 'p' folds into sharp peaks, 't' flattens into table-tops."""
    def h(x):
        y = base
        for cycles, a, ph, *kind in waves:
            v = math.sin(x / P * TAU * cycles + ph)
            k = kind[0] if kind else ''
            y += amp * a * ((1 - abs(v)) * 2 - 1 if k == 'p' else math.tanh(v * 2.4) if k == 't' else v)
        return max(0.0, y)
    return h

# ---------- objects ----------

def add(coll, name, bm, role, smooth=False):
    if smooth:
        for f in bm.faces:
            f.smooth = True
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj.data.materials.append(role_material(role))
    coll.objects.link(obj)
    return obj


def wire(coll, name, a, b, sag, role='pole', thick=0.02, n=16):
    """A sagging wire between two points (a catenary, near enough)."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = thick
    sp = cu.splines.new('POLY')
    sp.points.add(n)
    for i in range(n + 1):
        t = i / n
        p = Vector(a).lerp(Vector(b), t)
        sp.points[i].co = (p.x, p.y, p.z - sag * 4 * t * (1 - t), 1)
    cu.materials.append(role_material(role))
    obj = bpy.data.objects.new(name, cu)
    coll.objects.link(obj)
    return obj

# ---------- prototypes: one of each thing, placed many times as instances ----------

PROTOS = {}


def proto(name, builder, *args):
    """A collection P_<name> under the excluded Prototypes collection, filled by a downloaded model if one
    is in place (see ASSET_SLOTS), otherwise by its stand-in builder."""
    key = name if not args else f'{name}_{"_".join(str(a) for a in args)}'
    if key in PROTOS:
        return PROTOS[key]
    coll = collection(f'P_{key}', collection('Prototypes'))
    slot = ASSET_SLOTS.get(name)                                # a model, once approved, stands in for every variant
    if slot and isinstance(slot['file'], list):                 # one file per variant
        pick = (args[0] if args and isinstance(args[0], int) else 1) - 1
        slot = dict(slot, file=slot['file'][pick % len(slot['file'])])
    if not (slot and load_asset(name, slot, coll)):
        builder(coll, *args)
    PROTOS[key] = coll
    return coll


def load_asset(name, slot, coll):
    path = os.path.join(ASSETS, slot['file'])
    if not os.path.exists(path):
        return False
    before = set(bpy.data.objects)
    ext = os.path.splitext(path)[1].lower()
    if ext in ('.glb', '.gltf'):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == '.fbx':
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext == '.obj':
        bpy.ops.wm.obj_import(filepath=path)
    elif ext == '.blend':
        with bpy.data.libraries.load(path) as (src, dst):
            dst.objects = list(src.objects)
        for obj in dst.objects:
            bpy.context.scene.collection.objects.link(obj)
    else:
        print(f'  asset {path}: unknown format, using the stand-in')
        return False
    new = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
    if not new:
        return False
    for obj in new:
        for c in list(obj.users_collection):
            c.objects.unlink(obj)
        coll.objects.link(obj)
        obj.parent = None
        # recolour with the palette: a material whose name contains a keyword gets that role
        for i, ms in enumerate(obj.material_slots):
            mname = (ms.material.name if ms.material else '').lower()
            role = next((r for k, r in slot['roles'].items() if k and k in mname), slot['roles'].get('', 'leaf'))
            obj.material_slots[i].material = role_material(role)
    # scale to the stand-in's height, standing on z = 0, centred on x and y
    pts = [o.matrix_world @ Vector(c) for o in new for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    k = slot['height'] / max(1e-6, hi.z - lo.z)
    shift = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    slim = slot.get('slim', 1.0)
    for obj in new:
        obj.matrix_world = Matrix.Diagonal((k * slim, k * slim, k, 1)) @ Matrix.Translation(-shift) @ obj.matrix_world
    print(f'  asset {name}: {slot["file"]} ({len(new)} meshes)')
    return True


def place(coll_into, proto_coll, x, y, z=0.0, s=1.0, rz=0.0, flip=False):
    e = bpy.data.objects.new(f'{proto_coll.name}.at', None)
    e.instance_type = 'COLLECTION'
    e.instance_collection = proto_coll
    e.location = (x, y, z)
    e.rotation_euler = (0, 0, rz)
    e.scale = (-s if flip else s, s, s)
    coll_into.objects.link(e)
    return e

# ---------- more shapes: lights, lattice members, fronds, crowns ----------

def flat_disc(r, x, y, z, segs=20):
    """A flat disc facing the camera (a glow or a far-off light)."""
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=segs, radius=r,
                            matrix=Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    return bm


def beam(a, b, w, y=0.0, d=None):
    """A thin bar from a to b in the side view (x, z): a tower leg, a brace, a branch."""
    (x0, z0), (x1, z1) = a, b
    length = math.hypot(x1 - x0, z1 - z0)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(((x0 + x1) / 2, y, (z0 + z1) / 2))
                          @ Matrix.Rotation(-math.atan2(z1 - z0, x1 - x0), 4, 'Y') @ Matrix.Diagonal((length, d or w, w, 1)))
    return bm


def glow(c, x, y, z, r, role='halo'):
    """A soft glow round a light; invisible by day."""
    return add(c, 'glow', flat_disc(r, x, y, z), role)


def frond(base, az, length, droop, width=0.32, comb=True, n=14):
    """A palm frond: a midrib arching out and down, with a row of leaflets hanging from each side (one row
    towards the camera, one away), so from the side it reads as a feathery comb. comb=False makes a solid
    blade instead (banana leaves)."""
    d = Vector((math.cos(az), math.sin(az) * 0.45, 0)).normalized()
    pts = []
    for i in range(n + 1):
        t = i / n
        p = Vector(base) + d * length * t
        p.z += length * (0.32 * t - droop * t * t)
        pts.append(p)
    bm = bmesh.new()
    for side in (1, -1):
        hang = (d * 0.35 + Vector((0, side * 0.55, -0.78))).normalized()
        edge = []
        for i in range(n + 1):
            t = i / n
            ln = width * length * max(0.0, math.sin(math.pi * min(1.0, t * 1.05))) ** 0.6
            edge.append(pts[i] + hang * ln + d * ln * 0.35)
        for i in range(n):
            if comb:
                bm.faces.new((bm.verts.new(pts[i]), bm.verts.new(pts[i + 1]), bm.verts.new(edge[i + 1] if i % 2 else edge[i])))
            else:
                bm.faces.new((bm.verts.new(pts[i]), bm.verts.new(pts[i + 1]), bm.verts.new(edge[i + 1]), bm.verts.new(edge[i])))
    return bm


def canopy(c, name, cx, cz, w, h, rnd, role='leaf', n=16, y=0.0, lobe=0.22):
    """A crown made of overlapping lobes over a dome, big ones in the middle and smaller ones on the rim, so
    the outline is scalloped and each lobe takes its own light and shade (a layered crown, not one blob).
    The lobes along the bottom are flattened, as a real crown is underneath."""
    add(c, name, blob(w * 0.4, w * 0.28, h * 0.4, x=cx, y=y, z=cz), role, smooth=True)
    for i in range(n):
        a = math.pi * (0.03 + 0.94 * i / max(1, n - 1)) + rnd.uniform(-0.1, 0.1)
        rr = rnd.uniform(0.72, 1.0)
        s = w * lobe * rnd.uniform(0.75, 1.25) * (1.15 - 0.35 * rr)
        low = math.sin(a) < 0.4
        add(c, name, blob(s, s * 0.8, s * (0.55 if low else 0.85), x=cx - math.cos(a) * w / 2 * rr * 0.82,
                          y=y + rnd.uniform(-w * 0.12, w * 0.12), z=cz + math.sin(a) * h / 2 * rr * 0.85 - (s * 0.2 if low else 0)),
            role, smooth=True)
    for _ in range(max(2, n // 3)):                               # a few lobes in front, for depth
        s = w * lobe * rnd.uniform(0.6, 0.9)
        add(c, name, blob(s, s * 0.7, s * 0.75, x=cx + rnd.uniform(-w * 0.3, w * 0.3), y=y - w * 0.22,
                          z=cz + rnd.uniform(-h * 0.1, h * 0.3)), role, smooth=True)


def string_lights(c, a, b, sag, n, roles=('bulb_red', 'bulb_yellow', 'bulb_green', 'bulb_blue', 'bulb_warm'), r=0.06):
    """Serial lights: a sagging wire with coloured bulbs, dull by day, bright after dark."""
    wire(c, 'lights.wire', a, b, sag, role='pole', thick=0.008)
    for i in range(n + 1):
        t = i / n
        p = Vector(a).lerp(Vector(b), t)
        add(c, 'lights.bulb', blob(r, r, r, subdiv=1, x=p.x, y=p.y - 0.02, z=p.z - sag * 4 * t * (1 - t) - r), roles[i % len(roles)], smooth=True)


def surface(h, y0, half_depth, x, y):
    """Height of a heightfield range at (x, y), to stand things on its slopes."""
    t = (y - y0) / half_depth
    return h(x) * math.cos(t * math.pi / 2) ** 0.7 if abs(t) < 1 else 0.0

# ---------- the stand-ins (PH_*) ----------

def ph_palm(c, seed=1):
    """Coconut palm, 11 m: a slender trunk with a gentle curve, a crown of arching feathery fronds, a few
    dry ones hanging, a cluster of coconuts."""
    rnd = random.Random(seed)
    lean, x, z = rnd.uniform(-0.5, 0.5), 0.0, 0.0
    for i in range(10):
        nx, nz = lean * ((i + 1) / 10) ** 2 * 2, z + 1.0
        add(c, 'PH_palm.trunk', beam((x, z), (nx, nz + 0.05), 0.3 - i * 0.012, d=0.3 - i * 0.012), 'trunk')
        x, z = nx, nz
    top = Vector((x, 0, z))
    for k in range(13):
        az = k / 13 * TAU + rnd.uniform(-0.15, 0.15)
        add(c, 'PH_palm.frond', frond(top, az, rnd.uniform(3.4, 4.3), rnd.uniform(0.75, 1.2)), 'palm_leaf')
    for az in (0.9, 2.4):                                          # young fronds, nearly upright
        add(c, 'PH_palm.frond', frond(top, az, 2.6, 0.05, width=0.25), 'palm_leaf')
    for az in (-1.2, 1.9):                                         # dry fronds hanging down the trunk
        add(c, 'PH_palm.dry', frond(top + Vector((0, 0, -0.2)), az, 2.4, 2.4, width=0.2), 'trunk')
    for k in range(5):
        add(c, 'PH_palm.nut', blob(0.17, 0.17, 0.19, subdiv=1, x=x + (k - 2) * 0.17, y=-0.2, z=z - 0.35 - (k % 2) * 0.15), 'trunk', smooth=True)


def ph_farpalm(c, seed=9):
    """A coconut palm for the distance: fewer, fatter fronds, so it still reads as a palm a few pixels tall."""
    rnd = random.Random(seed)
    lean = rnd.uniform(-0.6, 0.6)
    add(c, 'PH_farpalm.trunk', beam((0, 0), (lean, 10.6), 0.45), 'trunk')
    for k in range(8):
        a = k / 8 * TAU
        out = Vector((math.cos(a), math.sin(a) * 0.5, 0))
        add(c, 'PH_farpalm.frond', blob(2.0, 0.45, 0.35, subdiv=1, x=lean + out.x * 1.7, y=out.y * 1.7, z=10.3 - abs(math.cos(a)) * 0.6,
                                        rz=a, ry=0.5 if math.cos(a) > 0 else -0.5), 'palm_leaf', smooth=True)


def ph_banyan(c, seed=2):
    """Banyan, 9 m: a massive trunk, pillar roots that have become trunks, long level boughs, a wide
    tiered canopy, and many aerial roots hanging from it."""
    rnd = random.Random(seed)
    add(c, 'PH_banyan.trunk', cylinder(0.95, 0.6, 4.6, segs=12), 'trunk')
    for px in (-4.2, -2.6, 3.0, 5.0):                             # pillar roots under the boughs
        add(c, 'PH_banyan.pillar', cylinder(0.22, 0.18, 5.0, segs=8, x=px, y=rnd.uniform(-0.6, 0.6)), 'trunk')
    for a, b in (((0, 4.2), (-6.0, 5.2)), ((0, 4.4), (6.2, 5.3)), ((0, 4.5), (-2.0, 6.6)), ((0, 4.5), (2.4, 6.7))):
        add(c, 'PH_banyan.bough', beam(a, b, 0.32), 'trunk')
    canopy(c, 'PH_banyan.crown', -3.4, 6.0, 7.2, 3.0, rnd, n=14)
    canopy(c, 'PH_banyan.crown', 3.6, 6.1, 7.6, 3.1, rnd, n=14)
    canopy(c, 'PH_banyan.crown', 0.0, 7.4, 6.8, 3.0, rnd, n=12)
    for _ in range(30):                                            # aerial roots, some reaching the ground
        x = rnd.uniform(-6.6, 6.6)
        length = rnd.choice((rnd.uniform(1.2, 3.2), 5.0))
        add(c, 'PH_banyan.root', cylinder(0.035, 0.025, length, segs=4, x=x, y=rnd.uniform(-1.2, 0.8), z=5.2 - length), 'trunk')


def ph_mango(c, seed=3):
    """Mango, 8 m: a short trunk forking into a few strong limbs under a dense, dark, rounded crown."""
    rnd = random.Random(seed)
    add(c, 'PH_mango.trunk', cylinder(0.4, 0.3, 2.4, segs=10), 'trunk')
    for b in ((-1.7, 3.7), (0.2, 4.2), (1.8, 3.6)):
        add(c, 'PH_mango.limb', beam((0, 2.2), b, 0.24), 'trunk')
    canopy(c, 'PH_mango.crown', 0, 4.9, 7.0, 4.6, rnd, n=20)


def ph_neem(c, seed=4):
    """Neem, 8 m: a forking trunk whose branches each end in a light, airy clump, with sky between."""
    rnd = random.Random(seed)
    add(c, 'PH_neem.trunk', cylinder(0.3, 0.2, 2.8, segs=8), 'trunk')
    for b in ((-2.0, 4.6), (0.3, 5.9), (2.1, 4.5), (-0.8, 6.6), (1.2, 6.8)):
        add(c, 'PH_neem.branch', beam((0, 2.6), b, 0.14), 'trunk')
        canopy(c, 'PH_neem.clump', b[0], b[1] + 0.4, 2.6, 1.9, rnd, role='leaf2', n=7, lobe=0.28)


def ph_banana(c, seed=5):
    """Banana plant, 3 m: a soft stem and broad paddle leaves arching out, one or two torn."""
    rnd = random.Random(seed)
    add(c, 'PH_banana.stem', cylinder(0.15, 0.1, 2.0, segs=8), 'leaf2')
    for k in range(6):
        az = k / 6 * TAU + rnd.uniform(-0.2, 0.2)
        add(c, 'PH_banana.leaf', frond((0, 0, 1.9), az, rnd.uniform(1.4, 1.9), rnd.uniform(0.5, 0.9), width=0.22, comb=k % 3 == 0, n=8), 'leaf2')


def ph_bush(c, seed=6):
    canopy(c, 'PH_bush', 0, 0.65, 1.9, 1.2, random.Random(seed), n=6, lobe=0.3)


def ph_hilltree(c, seed=7):
    canopy(c, 'PH_hilltree', 0, 1.1, 2.0, 1.6, random.Random(seed), n=5, lobe=0.3)
    add(c, 'PH_hilltree.trunk', cylinder(0.12, 0.08, 0.8, segs=5), 'trunk')


def ph_cow(c, graze=False):
    """A white zebu as on Tamil Nadu roads (Kangayam-like), 1.3 m at the withers: a long barrel, grey
    forequarters, the hump over the shoulders, a deep dewlap, a long face, upswept horns, jointed legs
    and a tufted tail. graze=True lowers the head to the grass."""
    add(c, 'PH_cow.barrel', blob(0.78, 0.31, 0.34, x=-0.05, z=0.98), 'cow', smooth=True)
    add(c, 'PH_cow.rump', blob(0.36, 0.29, 0.36, x=-0.58, z=1.02), 'cow', smooth=True)
    add(c, 'PH_cow.chest', blob(0.42, 0.3, 0.43, x=0.48, z=0.97), 'cow_grey', smooth=True)
    add(c, 'PH_cow.hump', blob(0.2, 0.16, 0.2, x=0.6, z=1.36, ry=-0.35), 'cow_grey', smooth=True)
    hz = 0.32 if graze else 0.84                                  # where the head hangs
    add(c, 'PH_cow.dewlap', blob(0.3, 0.06, 0.2, x=0.84, z=0.62 if graze else 0.72, ry=0.5), 'cow_grey', smooth=True)
    add(c, 'PH_cow.neck', blob(0.34, 0.16, 0.17, x=0.98, z=(1.0 + hz) / 2 + 0.12, ry=1.0 if graze else 0.55), 'cow_grey', smooth=True)
    hx = 1.12 if graze else 1.22
    add(c, 'PH_cow.head', blob(0.25, 0.12, 0.12, x=hx, z=hz, ry=1.45 if graze else 1.15), 'cow', smooth=True)
    add(c, 'PH_cow.muzzle', blob(0.09, 0.09, 0.08, x=hx + 0.1, z=hz - 0.2), 'cow_dark', smooth=True)
    for sy in (-1, 1):
        add(c, 'PH_cow.ear', blob(0.11, 0.03, 0.04, x=hx - 0.08, y=sy * 0.14, z=hz + 0.13, rz=sy * 0.5), 'cow_grey', smooth=True)
        add(c, 'PH_cow.horn', cylinder(0.035, 0.008, 0.3, segs=6, x=hx - 0.12, y=sy * 0.07, z=hz + 0.17, ry=-0.45, rx=-sy * 0.25), 'horn')
    # legs: a thick upper leg, a thin cannon bone, a dark hoof; one front leg a step ahead
    for lx, ly, step in ((0.56, -0.13, 0.08), (0.5, 0.13, -0.04), (-0.62, -0.13, -0.05), (-0.56, 0.13, 0.05)):
        x = lx + step
        add(c, 'PH_cow.thigh', cylinder(0.09 if lx < 0 else 0.08, 0.06, 0.48, segs=8, x=x, y=ly, z=0.4), 'cow', smooth=True)
        add(c, 'PH_cow.shin', cylinder(0.045, 0.04, 0.42, segs=6, x=x, y=ly, z=0.03), 'cow_grey')
        add(c, 'PH_cow.hoof', box(x - 0.05, x + 0.06, ly - 0.045, ly + 0.045, 0.0, 0.07), 'cow_dark')
    add(c, 'PH_cow.tail', cylinder(0.025, 0.014, 0.74, segs=5, x=-0.92, z=0.4, ry=0.14), 'cow')
    add(c, 'PH_cow.tuft', blob(0.04, 0.04, 0.09, x=-0.93, z=0.36), 'cow_dark', smooth=True)


def tile_rows(c, name, x0, x1, y0, y1, z, rise, eave=0.4, rows=4):
    """The courses of Mangalore tiles on a hip roof's front slope: thin dark lines across it, each a little
    shorter as the slope narrows towards the ridge, a dark ridge cap and the eave's front edge. From the
    road this is what says tiled roof rather than orange triangle."""
    a, b, cc, d = x0 - eave, x1 + eave, y0 - eave, y1 + eave
    inset = (d - cc) / 2
    for k in range(1, rows):
        f = k / rows
        y, zz = cc + f * inset, z + f * rise
        add(c, name, box(a + f * inset + 0.05, b - f * inset - 0.05, y - 0.1, y - 0.01, zz - 0.05, zz + 0.11), 'roof_dark')
    add(c, name, box(a + inset - 0.1, b - inset + 0.1, cc + inset - 0.12, cc + inset + 0.12, z + rise - 0.04, z + rise + 0.12), 'roof_dark')
    add(c, name, box(a, b, cc - 0.06, cc + 0.02, z - 0.24, z + 0.04), 'roof_dark')


def ph_house(c, colour='pink', flat=False, w=6.0, festive=False, compound=False):
    """A Tamil Nadu village house: limewashed walls with a darker painted dado on a plinth, a Mangalore-
    tile hip roof with its tile courses and ridge, or a flat roof with a parapet and a black water tank;
    a tiled verandah on two pillars over a raised thinnai platform and steps, a framed doorway, barred and
    shuttered windows with sills that glow after dark, a bulb over the door, sometimes a low compound wall
    in front; festive houses carry serial lights along the eaves."""
    d, h = 5.0, 3.0
    add(c, 'PH_house.plinth', box(-0.15, w + 0.15, -0.15, d + 0.15, 0, 0.45), 'plinth')
    add(c, 'PH_house.walls', box(0, w, 0, d, 0.45, h), f'wall_{colour}')
    add(c, 'PH_house.dado', box(-0.03, w + 0.03, -0.03, d + 0.03, 0.45, 1.05), 'dado')
    add(c, 'PH_house.band', box(-0.02, w + 0.02, -0.02, d, h - 0.35, h - 0.15), 'shutter')
    if flat:
        add(c, 'PH_house.parapet', box(-0.1, w + 0.1, -0.1, d + 0.1, h, h + 0.55), 'wall_cream')
        add(c, 'PH_house.coping', box(-0.15, w + 0.15, -0.15, d + 0.15, h + 0.55, h + 0.65), 'plinth')
        add(c, 'PH_house.tank', cylinder(0.55, 0.55, 1.0, segs=12, x=w - 1.0, y=d * 0.6, z=h + 0.1), 'tank_black')
    else:
        add(c, 'PH_house.roof', hip_roof(0, w, 0, d, h, 1.7, eave=0.45), 'roof_tile')
        tile_rows(c, 'PH_house.tiles', 0, w, 0, d, h, 1.7, eave=0.45)
    vw = w * 0.45                                               # the verandah over the door
    add(c, 'PH_house.verandah', prism(((-0.3, h - 0.3), (vw + 0.3, h - 0.3), (vw + 0.3, h - 0.62), (-0.3, h - 0.62)), -1.35, 0.0), 'roof_tile')
    add(c, 'PH_house.verandah_edge', box(-0.3, vw + 0.3, -1.4, -1.3, h - 0.7, h - 0.58), 'roof_dark')
    add(c, 'PH_house.thinnai', box(-0.2, vw + 0.2, -1.3, 0.0, 0.0, 0.62), 'plinth')
    dx = vw * 0.35
    for k, top in enumerate((0.21, 0.42)):                      # two steps up to the door
        add(c, 'PH_house.step', box(dx - 0.2, dx + 1.1, -1.7 + k * 0.2, -1.3, 0.0, top), 'plinth')
    for px in (0.05, vw - 0.15):
        add(c, 'PH_house.pillar', cylinder(0.1, 0.09, h - 0.92, segs=8, x=px, y=-1.12, z=0.62), 'wall_cream')
    add(c, 'PH_house.doorframe', box(dx - 0.12, dx + 1.02, -0.06, 0.02, 0.45, 2.45), 'door')
    add(c, 'PH_house.door', box(dx, dx + 0.9, -0.08, 0.02, 0.62, 2.3), 'doorway')
    add(c, 'PH_house.doorbulb', blob(0.08, 0.08, 0.08, subdiv=1, x=dx + 0.45, y=-0.15, z=2.55), 'bulb_warm', smooth=True)
    glow(c, dx + 0.45, -1.4, 2.0, 1.3)
    for k in range(1 if w < 6 else 2):
        wx = vw + 0.6 + k * 1.5
        add(c, 'PH_house.window', box(wx, wx + 0.8, -0.04, 0.02, 1.3, 2.2), 'win')
        for bx in (0.2, 0.4, 0.6):                              # iron bars
            add(c, 'PH_house.bar', box(wx + bx - 0.02, wx + bx + 0.02, -0.07, -0.03, 1.3, 2.2), 'door')
        add(c, 'PH_house.sill', box(wx - 0.1, wx + 0.9, -0.12, 0.02, 1.2, 1.3), 'plinth')
        for sx_ in (wx - 0.42, wx + 0.82):
            add(c, 'PH_house.shutter', box(sx_, sx_ + 0.38, -0.06, 0.0, 1.3, 2.2), 'shutter')
    if compound:                                                # a low limewashed wall, a gap for the gate
        gy, gate = -2.6, (dx - 0.4, dx + 1.4)
        for x0, x1 in ((-0.8, gate[0]), (gate[1], w + 0.8)):
            add(c, 'PH_house.compound', box(x0, x1, gy - 0.12, gy + 0.12, 0, 0.95), 'wall_cream')
            add(c, 'PH_house.coping', box(x0 - 0.04, x1 + 0.04, gy - 0.16, gy + 0.16, 0.95, 1.05), 'dado')
        for gx in gate:
            add(c, 'PH_house.gatepost', box(gx - 0.14, gx + 0.14, gy - 0.16, gy + 0.16, 0, 1.3), 'wall_cream')
    if festive:
        string_lights(c, (-0.5, -0.6, h + 0.05), (w + 0.5, -0.6, h + 0.05), 0.25, 14)


def ph_gopuram(c):
    """A small temple: a striped compound wall with lamp posts, a stepped gopuram outlined in bulbs, a
    barrel top with gold kalasams, a gilded flag mast with a saffron flag, a doorway lit from inside."""
    add(c, 'PH_gopuram.wall', box(-4.5, 9.5, 2.6, 2.9, 0, 1.6), 'temple')
    add(c, 'PH_gopuram.stripe', box(-4.5, 9.5, 2.57, 2.6, 0.55, 1.05), 'temple_band')
    add(c, 'PH_gopuram.base', box(0, 5.0, 3.0, 6.0, 0, 3.0), 'temple')
    add(c, 'PH_gopuram.door', box(1.9, 3.1, 2.96, 3.0, 0, 2.2), 'doorway')
    glow(c, 2.5, 2.3, 1.4, 1.8)
    z, w, d = 3.0, 4.6, 2.7
    for i in range(5):                                          # tiers, each with a ledge and a row of bulbs
        add(c, 'PH_gopuram.ledge', box(2.5 - w / 2 - 0.15, 2.5 + w / 2 + 0.15, 4.5 - d / 2 - 0.1, 4.5 + d / 2, z, z + 0.18), 'temple_band')
        add(c, 'PH_gopuram.tier', box(2.5 - w / 2, 2.5 + w / 2, 4.5 - d / 2, 4.5 + d / 2, z + 0.18, z + 1.05), 'temple')
        n = max(3, int(w / 0.42))
        for k in range(n + 1):
            add(c, 'PH_gopuram.bulb', blob(0.07, 0.07, 0.07, subdiv=1, x=2.5 - w / 2 - 0.1 + (w + 0.2) * k / n, y=4.5 - d / 2 - 0.16, z=z + 0.22),
                'bulb_warm', smooth=True)
        z, w, d = z + 1.05, w - 0.45, d - 0.2
    barrel = bmesh.new()
    bmesh.ops.create_cone(barrel, cap_ends=True, cap_tris=False, segments=16, radius1=0.55, radius2=0.55, depth=w + 0.2,
                          matrix=Matrix.Translation((2.5, 4.5, z + 0.1)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
    add(c, 'PH_gopuram.barrel', barrel, 'temple_band', smooth=True)
    for k in range(5):
        add(c, 'PH_gopuram.kalasam', cylinder(0.14, 0.0, 0.55, segs=8, x=2.5 - w / 2 + 0.2 + k * (w - 0.4) / 4, y=4.5, z=z + 0.55), 'gold')
    glow(c, 2.5, 2.0, z + 0.6, 2.2)
    add(c, 'PH_gopuram.mast', cylinder(0.09, 0.06, 6.5, segs=8, x=7.4, y=1.8), 'gold')
    add(c, 'PH_gopuram.flag', prism(((7.45, 6.4), (8.6, 6.1), (7.45, 5.7)), 1.78, 1.82), 'saffron')
    for px in (-3.6, 8.8):                                      # lamp posts at the wall
        add(c, 'PH_gopuram.post', cylinder(0.06, 0.05, 2.4, segs=6, x=px, y=2.4), 'pole')
        add(c, 'PH_gopuram.lamp', blob(0.16, 0.16, 0.16, subdiv=1, x=px, y=2.35, z=2.5), 'bulb_warm', smooth=True)
        glow(c, px, 2.0, 2.5, 1.1)


def ph_chai(c):
    """A roadside tea stall: a counter, a lit back wall, a tin roof on posts, a yellow board, a tea urn, a
    hanging bulb and serial lights, a bench for the customers."""
    add(c, 'PH_chai.counter', box(0, 3.2, 0, 1.0, 0, 1.0), 'wall_green')
    add(c, 'PH_chai.back', box(0, 3.2, 1.6, 1.8, 0, 2.5), 'stall_glow')
    for px in (0.05, 3.1):
        add(c, 'PH_chai.post', box(px, px + 0.1, -0.05, 0.05, 0, 2.6), 'trunk')
    add(c, 'PH_chai.roof', box(-0.4, 3.6, -0.7, 2.0, 2.6, 2.7), 'tin')
    add(c, 'PH_chai.board', box(0.2, 3.0, -0.74, -0.7, 2.72, 3.3), 'board_yellow')
    add(c, 'PH_chai.stripe', box(0.2, 3.0, -0.76, -0.74, 2.9, 3.0), 'band_red')
    add(c, 'PH_chai.urn', cylinder(0.22, 0.18, 0.55, segs=10, x=0.7, y=0.5, z=1.0), 'stone')
    add(c, 'PH_chai.bulb', blob(0.09, 0.09, 0.09, subdiv=1, x=1.7, y=0.3, z=2.25), 'bulb_warm', smooth=True)
    glow(c, 1.7, -0.9, 1.9, 1.7)
    string_lights(c, (-0.3, -0.75, 2.6), (3.5, -0.75, 2.6), 0.18, 10)
    add(c, 'PH_chai.bench', box(3.7, 5.3, 0.2, 0.6, 0.38, 0.48), 'trunk')
    for px in (3.8, 5.1):
        add(c, 'PH_chai.leg', box(px, px + 0.08, 0.3, 0.5, 0, 0.38), 'trunk')


def ph_haystack(c):
    add(c, 'PH_haystack', cylinder(1.1, 0.15, 2.0, segs=12), 'hay')
    add(c, 'PH_haystack.pole', cylinder(0.04, 0.03, 2.5, segs=4), 'trunk')


def ph_pole(c, lamp=False):
    """A concrete electricity pole, 9 m, with a crossarm and white insulators; most carry a sodium street
    lamp whose light falls in a soft pool below it after dark."""
    add(c, 'PH_pole.shaft', cylinder(0.16, 0.1, 9.0, segs=4, rz=math.pi / 4), 'stone')
    add(c, 'PH_pole.arm', box(-0.9, 0.9, -0.06, 0.06, 8.3, 8.45), 'pole')
    for dx in (-0.75, -0.3, 0.3, 0.75):
        add(c, 'PH_pole.insulator', cylinder(0.05, 0.04, 0.18, segs=6, x=dx, z=8.45), 'stone_white')
    if lamp:
        add(c, 'PH_pole.lamparm', prism(((0, 6.4), (1.4, 6.75), (1.4, 6.65), (0, 6.28)), -0.04, 0.04), 'pole')
        add(c, 'PH_pole.lamp', box(1.15, 1.75, -0.12, 0.12, 6.55, 6.72), 'lamp')
        glow(c, 1.45, -0.4, 6.5, 1.6)
        add(c, 'PH_pole.pool', prism(((1.2, 6.5), (1.7, 6.5), (3.4, 0.0), (-0.5, 0.0)), -0.35, -0.34), 'pool')


def ph_milestone(c):
    """A highway milestone: white stone, yellow rounded top."""
    add(c, 'PH_milestone.stone', box(-0.24, 0.24, 0, 0.18, 0, 0.6), 'stone_white')
    cap = bmesh.new()
    bmesh.ops.create_cone(cap, cap_ends=True, cap_tris=False, segments=16, radius1=0.24, radius2=0.24, depth=0.18,
                          matrix=Matrix.Translation((0, 0.09, 0.6)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    add(c, 'PH_milestone.cap', cap, 'stone_yellow')


def ph_roadtree(c, seed=8):
    """A big roadside rain tree, its trunk painted in white and red bands, a wide umbrella of a crown."""
    rnd = random.Random(seed)
    add(c, 'PH_roadtree.trunk', cylinder(0.34, 0.24, 4.6, segs=10), 'trunk')
    add(c, 'PH_roadtree.white', cylinder(0.36, 0.35, 1.1, segs=10), 'stone_white')
    add(c, 'PH_roadtree.red', cylinder(0.37, 0.36, 0.25, segs=10, z=0.45), 'band_red')
    for b in ((-2.6, 5.6), (2.8, 5.5), (0.3, 6.4)):
        add(c, 'PH_roadtree.limb', beam((0, 4.2), b, 0.2), 'trunk')
    canopy(c, 'PH_roadtree.crown', 0, 6.6, 8.6, 4.0, rnd, n=20)


def ph_tuft(c):
    for k in range(5):
        add(c, 'PH_tuft', cylinder(0.012, 0.0, 0.14 + 0.04 * (k % 3), segs=4, x=(k - 2) * 0.025, rx=(k - 2) * 0.18), 'grass' if k % 2 else 'leaf_lit')


def ph_hut(c, w=5.0, flat=False):
    """A house far away: walls that become a speck of warm light after dark, a tile roof."""
    add(c, 'PH_hut.walls', box(0, w, 0, 4.0, 0, 3.0), 'hamlet')
    if flat:
        add(c, 'PH_hut.parapet', box(-0.1, w + 0.1, -0.1, 4.1, 3.0, 3.5), 'wall_cream')
    else:
        add(c, 'PH_hut.roof', hip_roof(0, w, 0, 4.0, 3.0, 1.5, eave=0.4), 'roof_tile')


def ph_shrine(c):
    """A hilltop temple: a white shrine with a small stepped tower, a gold dome and a flag, outlined in
    bulbs so it shows on the hill after dark."""
    add(c, 'PH_shrine.base', box(0, 7, 0, 5, 0, 3.5), 'shrine_white')
    z, w = 3.5, 5.4
    for i in range(3):
        add(c, 'PH_shrine.tier', box(3.5 - w / 2, 3.5 + w / 2, 0.8, 4.2, z, z + 1.3), 'shrine_white')
        add(c, 'PH_shrine.ledge', box(3.5 - w / 2 - 0.2, 3.5 + w / 2 + 0.2, 0.7, 4.3, z, z + 0.25), 'temple_band')
        for k in range(6):
            add(c, 'PH_shrine.bulb', blob(0.18, 0.18, 0.18, subdiv=1, x=3.5 - w / 2 + w * k / 5, y=0.55, z=z + 0.35), 'bulb_warm', smooth=True)
        z, w = z + 1.3, w - 1.3
    add(c, 'PH_shrine.dome', blob(1.0, 1.0, 0.9, x=3.5, y=2.5, z=z + 0.3), 'gold', smooth=True)
    add(c, 'PH_shrine.mast', cylinder(0.08, 0.06, 4, segs=6, x=6.4, y=0.2, z=3.5), 'gold')
    add(c, 'PH_shrine.flag', prism(((6.45, 7.4), (7.9, 7.1), (6.45, 6.7)), 0.18, 0.22), 'saffron')
    glow(c, 3.5, -1.0, z - 1.0, 6.0)


def ph_tank(c):
    """An overhead water tank on four concrete legs, with a blue band."""
    for x0, x1 in ((-1.6, -1.1), (1.6, 1.1)):
        add(c, 'PH_tank.leg', beam((x0, 0), (x1, 9.0), 0.3), 'concrete')
    for zz in (3.0, 6.0):
        add(c, 'PH_tank.brace', box(-1.5, 1.5, -0.1, 0.1, zz, zz + 0.2), 'concrete')
    add(c, 'PH_tank.tank', cylinder(2.3, 2.3, 3.4, segs=16, z=9.0), 'concrete')
    add(c, 'PH_tank.band', cylinder(2.33, 2.33, 0.5, segs=16, z=10.4), 'wall_blue')
    add(c, 'PH_tank.cap', cylinder(2.3, 0.4, 0.8, segs=16, z=12.4), 'concrete')


def ph_tower(c):
    """A mobile phone tower: a tapering lattice, antennas near the top, a red light that shows at night."""
    H = 34.0
    for s in (-1, 1):
        add(c, 'PH_tower.leg', beam((s * 2.2, 0), (s * 0.5, H), 0.6), 'pole')
    levels = [H * k / 8 for k in range(9)]
    half = lambda z: 2.2 - 1.7 * z / H
    for i, z in enumerate(levels):
        add(c, 'PH_tower.rung', beam((-half(z), z), (half(z), z), 0.4), 'pole')
        if i < 8:
            z2 = levels[i + 1]
            add(c, 'PH_tower.brace', beam((-half(z), z), (half(z2), z2), 0.3), 'pole')
            add(c, 'PH_tower.brace', beam((half(z), z), (-half(z2), z2), 0.3), 'pole')
    for s in (-1, 1):
        add(c, 'PH_tower.antenna', box(s * 0.9 - 0.25, s * 0.9 + 0.25, -0.3, 0.3, H - 5, H - 1), 'stone_white')
    add(c, 'PH_tower.beacon', blob(0.5, 0.5, 0.5, subdiv=1, x=0, y=-0.3, z=H + 0.6), 'beacon', smooth=True)
    glow(c, 0, -1.0, H + 0.6, 4.5, 'halo_red')


def ph_turbine(c, angle=0.0):
    """A wind turbine, as on the passes of Tamil Nadu: a white tower, its rotor facing us, a red light on top."""
    add(c, 'PH_turbine.tower', cylinder(2.2, 1.2, 80, segs=14), 'turbine')
    add(c, 'PH_turbine.nacelle', box(-1.6, 1.6, -4.5, 3.0, 78.5, 82.0), 'turbine')
    add(c, 'PH_turbine.hub', blob(1.4, 1.6, 1.4, x=0, y=-5.0, z=80.3), 'turbine', smooth=True)
    for k in range(3):
        a = angle + k * TAU / 3
        add(c, 'PH_turbine.blade', blob(21, 0.6, 1.5, subdiv=2, x=math.cos(a) * 21, y=-5.4, z=80.3 + math.sin(a) * 21, ry=-a), 'turbine', smooth=True)
    add(c, 'PH_turbine.beacon', blob(0.6, 0.6, 0.6, subdiv=1, x=0, y=-1, z=82.6), 'beacon', smooth=True)
    glow(c, 0, -6.0, 82.6, 6.0, 'halo_red')


def ph_pylon(c):
    """A high-voltage pylon: tapering lattice legs, two crossarms, a peak."""
    for s in (-1, 1):
        add(c, 'PH_pylon.leg', beam((s * 4.0, 0), (s * 1.2, 30), 0.9), 'pole')
        add(c, 'PH_pylon.peak', beam((s * 1.2, 30), (0, 38), 0.7), 'pole')
    for z, half in ((26, 7.0), (31, 5.0)):
        add(c, 'PH_pylon.arm', beam((-half, z), (half, z), 0.8), 'pole')
        add(c, 'PH_pylon.arm', beam((-half, z), (-1.4, z - 3), 0.45), 'pole')
        add(c, 'PH_pylon.arm', beam((half, z), (1.4, z - 3), 0.45), 'pole')
    zs = [0, 7, 14, 21, 28]
    w = lambda z: 4.0 - 2.8 * z / 30
    for z0, z1 in zip(zs, zs[1:]):
        add(c, 'PH_pylon.brace', beam((-w(z0), z0), (w(z1), z1), 0.45), 'pole')
        add(c, 'PH_pylon.brace', beam((w(z0), z0), (-w(z1), z1), 0.45), 'pole')

# ---------- the layers ----------

def tile(key):
    """The collection for one layer's tile, plus its two wrap-around copies."""
    L = LAYERS[key]
    P = L['units'] * L['ratio']
    coll = collection(f'L_{key}')
    wrap = collection(f'W_{key}')
    for side, dx in (('left', -P), ('right', P)):
        e = bpy.data.objects.new(f'W_{key}.{side}', None)
        e.instance_type = 'COLLECTION'
        e.instance_collection = coll
        e.location = (dx, 0, 0)
        wrap.objects.link(e)
    return coll, P, L, random.Random(L['seed'])


def sparks(c, rnd, x, y, z, spread, n, r, cool=0.2):
    """A scatter of far-off lights: warm village lights with the odd cooler white tube light."""
    for _ in range(n):
        add(c, 'spark', flat_disc(r * rnd.uniform(0.7, 1.3), x + rnd.uniform(-spread, spread), y, z + rnd.uniform(-r, r * 4), segs=8),
            'spark_cool' if rnd.random() < cool else 'spark')


def lights(c, name, pts, rnd, r, cool=0.2):
    """Many far-off lights as one mesh per colour: warm sodium and tungsten, the odd cool white tube light.
    pts: (x, y, z) for each. Like every spark they show only after dark (palette.SHEER, the hour's --lamp)."""
    warm, white = bmesh.new(), bmesh.new()
    for x, y, z in pts:
        bm = white if rnd.random() < cool else warm
        bmesh.ops.create_circle(bm, cap_ends=True, segments=8, radius=r * rnd.uniform(0.6, 1.35),
                                matrix=Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    for bm, role in ((warm, 'city'), (white, 'city_cool')):          # flat: the merged mesh has no per-light centre to fade from
        if bm.verts:
            add(c, name, bm, role)
        else:
            bm.free()


def city(rnd, h, y0, hd, x, width, n, climb=(0.55, 0.97)):
    """A town at the foot of a range: lights thickest at its centre, thinning outwards and climbing a little
    way up the slope behind it, as the lights of a hill town do."""
    pts = []
    for _ in range(n):
        dx = rnd.gauss(0, width / 3)
        t = -rnd.uniform(*climb) if abs(dx) < width * 0.25 else -rnd.uniform(max(climb[0], 0.75), climb[1])
        y = y0 + t * hd
        pts.append((x + dx, y - 6, surface(h, y0, hd, x + dx, y) + 1.5))
    return pts


def ghat_road(rnd, h, y0, hd, x, bends=7, reach=38.0, step=7.0):
    """The lights of a ghat road climbing a range in hairpin bends: back and forth across the slope, each
    leg a little higher, as the roads up the Western Ghats do."""
    pts, t, side = [], -0.95, 1
    for _ in range(bends):
        t_next = t + rnd.uniform(0.08, 0.12)
        n = int(reach * 2 / step)
        for i in range(n + 1):
            f = i / n
            xx = x + side * reach * (2 * f - 1)
            tt = t + (t_next - t) * f
            y = y0 + tt * hd
            pts.append((xx, y - 6, surface(h, y0, hd, xx, y) + 1.5))
        t, side = t_next, -side
        if t > -0.25:
            break
    return pts


def road_lights(rnd, h, y0, hd, x0, x1, step, t, lift=1.5):
    """Street lights along a road at the foot of a range, a gentle wave in it."""
    pts, x = [], x0
    while x < x1:
        tt = t + 0.04 * math.sin(x * 0.01)
        y = y0 + tt * hd
        pts.append((x, y - 6, surface(h, y0, hd, x, y) + lift))
        x += step * rnd.uniform(0.8, 1.2)
    return pts


def hamlet(c, rnd, x, y, z, s, n):
    """A few houses close together, with their lights after dark."""
    for k in range(n):
        hut = proto('hut', ph_hut, rnd.choice((4.0, 5.0, 6.0)), rnd.random() < 0.3)
        place(c, hut, x + k * 7 * s + rnd.uniform(-1, 1) * s, y + rnd.uniform(-4, 4) * s, z, s=s)
    sparks(c, rnd, x + n * 3.5 * s, y - 6 * s, z + 2 * s, n * 4 * s, n * 2, 0.6 * s)


def ridge_line(P, rnd, base, amp, rough=1.0):
    """A natural, ragged ridge silhouette that still repeats every P: many sine waves with whole numbers of
    cycles and random phases, larger ones for the shape, smaller and smaller ones for the broken crest, a
    few folded into sharp peaks."""
    waves = []
    for cycles, a in ((1, 0.5), (2, 0.42), (3, 0.3), (5, 0.22), (8, 0.15), (13, 0.1), (21, 0.065), (34, 0.04), (55, 0.025)):
        waves.append((cycles, a * rnd.uniform(0.7, 1.3) * (rough if cycles > 8 else 1), rnd.uniform(0, TAU), 'p' if rnd.random() < 0.25 else ''))
    total = sum(w[1] for w in waves)                              # so the crest stays within base +- amp
    waves = [(c_, a / total, ph, k) for c_, a, ph, k in waves]
    return skyline(P, base, amp, [(c_, a, ph, k) if k else (c_, a, ph) for c_, a, ph, k in waves])


def forest(c, rnd, h, y0, hd, P, role, n, size, crest=0.6):
    """Tree cover on a ridge: a broken treeline along the crest and patches down the slope, small lobes
    that each take their own light and shade, so the range has texture rather than one flat fill."""
    for _ in range(n):
        x = rnd.uniform(0, P)
        t = -rnd.uniform(0, 0.25) if rnd.random() < crest else -rnd.uniform(0.25, 0.85)
        y = y0 + t * hd
        r = size * rnd.uniform(0.6, 1.4)
        add(c, 'far.trees', blob(r, r * 0.7, r * 0.6, subdiv=1, x=x, y=y - r * 0.3, z=surface(h, y0, hd, x, y) + r * 0.15), role, smooth=True)


def build_far():
    """The Western Ghats far off: five thin ridgelines one behind the other, each farther one lighter and
    bluer, with ragged natural crests, forest along the nearer crests, windmills, and town lights after dark."""
    c, P, L, rnd = tile('far')
    U, D = L['units'], L['depth']
    ridges = []
    #          depth     crest base  height   roughness   role
    for k, (yf, base, amp, rough) in enumerate(((0.92, 0.50, 0.30, 0.8), (0.74, 0.40, 0.28, 1.0), (0.56, 0.30, 0.25, 1.1),
                                                 (0.38, 0.20, 0.22, 1.2), (0.20, 0.10, 0.16, 1.3))):
        role = f'far{5 - k}'
        y0, hd = D * yf, D * 0.09
        h = ridge_line(P, rnd, base * U, amp * U, rough)
        heightfield(c, f'far.{role}', P, y0, hd, h, role, nx=720)
        ridges.append((h, y0, hd, role))
        if k >= 2:                                                # forest on the three nearer ridges
            forest(c, rnd, h, y0, hd, P, role, int(P / (60 - 10 * k) * 2.5), 7 + 2 * k, crest=0.7)
    h, y0, hd, _ = ridges[-1]
    # a row of wind turbines on the nearest ridge, as on the Tamil Nadu passes
    for k, x in enumerate((P * 0.12, P * 0.155, P * 0.19, P * 0.6, P * 0.635)):
        place(c, proto('turbine', ph_turbine, (k * 0.7) % TAU), x, y0 - hd * 0.1, surface(h, y0, hd, x, y0 - hd * 0.1) - 3, s=0.8)
    # after dark the valley floor fills with towns: three spreading cities and a string of smaller towns along
    # the foot of the nearest ridge, the highway between them lit, and village lights scattered up the
    # slopes of the ridges behind, fewer and fainter the farther they are (only after dark)
    # On the page the nearer hills hide the foot of these ranges, so the towns sit up on the slopes that
    # show: hill towns spreading over the middle ridges, lit ghat roads zig-zagging up them, and village
    # lights scattered higher, fainter the farther back.
    pts = []
    for cx, width, n in ((P * 0.08, 520, 260), (P * 0.43, 700, 340), (P * 0.76, 460, 220)):
        pts += city(rnd, h, y0, hd, cx, width, n)               # the valley towns, seen in the gaps
    lights(c, 'far.valley', pts, rnd, 4.4, cool=0.28)
    hb, yb, hdb, _ = ridges[2]                                  # the middle ridge: the hill towns
    pts = []
    for cx, width, n in ((P * 0.2, 380, 300), (P * 0.55, 520, 380), (P * 0.88, 300, 220)):
        pts += city(rnd, hb, yb, hdb, cx, width, n, climb=(0.3, 0.85))
    for _ in range(12):
        pts += city(rnd, hb, yb, hdb, rnd.uniform(0, P), rnd.uniform(40, 120), rnd.randint(15, 45), climb=(0.25, 0.9))
    for gx in (P * 0.36, P * 0.7):
        pts += ghat_road(rnd, hb, yb, hdb, gx, reach=60.0, step=10.0)
    lights(c, 'far.towns', pts, rnd, 4.0, cool=0.25)
    for k, (hb, yb, hdb, _) in enumerate((ridges[1], ridges[0])):   # the two farthest ridges: villages
        pts = []
        for _ in range(30 - 12 * k):
            pts += city(rnd, hb, yb, hdb, rnd.uniform(0, P), rnd.uniform(20, 70), rnd.randint(4, 14), climb=(0.25, 0.85))
        if k == 0:
            pts += ghat_road(rnd, hb, yb, hdb, P * 0.15, reach=50.0, step=10.0)
        lights(c, f'far.villages{k}', pts, rnd, 3.4 - 0.6 * k, cool=0.15)


def build_hills():
    c, P, L, rnd = tile('hills')
    U, D = L['units'], L['depth']
    back = ridge_line(P, random.Random(191), 0.38 * U, 0.2 * U, 1.1)
    front = skyline(P, 0.26 * U, 0.10 * U, [(3, 0.5, 1.4), (5, 0.35, 0.3), (13, 0.08, 2.4)])
    by, fy, hd = D * 0.75, D * 0.35, D * 0.22
    heightfield(c, 'hills.back', P, by, hd, back, 'hill', nx=600)
    heightfield(c, 'hills.front', P, fy, hd, front, 'hill_near')
    forest(c, rnd, back, by, hd, P, 'hill_near', int(P / 2), 2.0, crest=0.6)    # tree cover on the back range
    forest(c, rnd, front, fy, hd, P, 'hill_near', int(P / 4), 1.8, crest=0.4)
    on_front = lambda x, t: (fy + t * hd, surface(front, fy, hd, x, fy + t * hd))
    tree, hay = proto('hilltree', ph_hilltree), proto('haystack', ph_haystack)
    palm = proto('farpalm', ph_farpalm)
    # woods: trees in clumps over the slopes of both ranges
    for _ in range(int(P / 60)):
        gx, gt = rnd.uniform(0, P), rnd.uniform(-0.8, -0.2)
        for _ in range(rnd.randint(4, 10)):
            x, t = gx + rnd.uniform(-25, 25), gt + rnd.uniform(-0.12, 0.12)
            y, z = on_front(x, t)
            place(c, tree, x, y, z - 0.8, s=rnd.uniform(2.6, 4.0))
    for _ in range(int(P / 30)):
        x, t = rnd.uniform(0, P), rnd.uniform(-0.7, -0.15)
        y = by + t * hd
        place(c, tree, x, y, surface(back, by, hd, x, y) - 0.8, s=rnd.uniform(3.0, 4.5))
    # palm groves and haystacks at the foot
    for _ in range(4):
        gx = rnd.uniform(0, P)
        for _ in range(rnd.randint(5, 9)):
            x, t = gx + rnd.uniform(-22, 22), rnd.uniform(-0.98, -0.85)
            y, z = on_front(x, t)
            place(c, palm, x, y, z - 0.3, s=rnd.uniform(1.0, 1.4), rz=rnd.uniform(0, TAU))
    for _ in range(5):
        x, t = rnd.uniform(0, P), rnd.uniform(-0.98, -0.9)
        y, z = on_front(x, t)
        place(c, hay, x, y, z, s=1.6)
    # terraced fields stepping up the front slope
    for gx in (P * 0.3, P * 0.72):
        for k in range(6):
            t = -0.92 + k * 0.1
            y, z = on_front(gx + 10, t)
            add(c, 'hills.terrace', box(gx, gx + 26 - k * 2, y - 4, y + 4, z - 5.0, z + 0.3), 'field1' if k % 2 else 'field2')
    # hamlets on the lower slopes, a water tank by one of them
    for gx in (P * 0.08, P * 0.46, P * 0.86):
        t = rnd.uniform(-0.8, -0.6)
        y, z = on_front(gx, t)
        hamlet(c, rnd, gx, y, z - 0.3, 1.2, rnd.randint(4, 7))
    y, z = on_front(P * 0.5, -0.7)
    place(c, proto('tank', ph_tank), P * 0.5 + 34, y, z - 0.5, s=1.1)
    # a temple on the highest point of the back range
    peak = max((back(P * i / 400), P * i / 400) for i in range(400))[1]
    place(c, proto('shrine', ph_shrine), peak - 3.5, by - 4, back(peak) - 1.5, s=1.4)
    # a phone tower and two windmills on the front range
    tx = P * 0.64
    y, z = on_front(tx, -0.3)
    place(c, proto('tower', ph_tower), tx, y, z - 0.5)
    for k, wx in enumerate((P * 0.18, P * 0.235)):
        y, z = on_front(wx, -0.2)
        place(c, proto('turbine', ph_turbine, 0.4 + k * 1.1), wx, y, z - 2, s=0.42)
    # a high-voltage line marching across the front slope (the last span reaches the next tile's first pylon)
    pylon, gap, t = proto('pylon', ph_pylon), P / 3, -0.55
    tops = []
    for k in range(4):
        x = gap * k + gap * 0.4
        y, z = on_front(x, t)
        if k < 3:
            place(c, pylon, x, y, z - 1, s=0.8)
        tops.append((x, y, z - 1 + 0.8 * 26))
    for (x0, y0_, z0), (x1, y1_, z1) in zip(tops, tops[1:]):
        for dx in (-5.4, 0.0, 5.4):
            wire(c, 'hills.line', (x0 + dx, y0_ - 0.5, z0), (x1 + dx, y1_ - 0.5, z1), sag=6.0, thick=0.35)
    # lights on the slopes after dark: a small town at the foot, a lit road, and farmhouses everywhere
    pts = []
    for _ in range(45):
        x, t = rnd.uniform(0, P), rnd.uniform(-0.92, -0.35)
        y, z = on_front(x, t)
        for _ in range(rnd.randint(1, 4)):
            pts.append((x + rnd.uniform(-5, 5), y - 8, z + rnd.uniform(0.6, 2.2)))
    for cx, width, n in ((P * 0.3, 110, 120), (P * 0.82, 80, 80)):
        pts += city(rnd, front, fy, hd, cx, width, n, climb=(0.6, 0.98))
    for cx, width, n in ((P * 0.12, 120, 160), (P * 0.58, 150, 200)):   # towns up the back range, above the fields
        pts += city(rnd, back, by, hd, cx, width, n, climb=(0.25, 0.8))
    pts += ghat_road(rnd, back, by, hd, P * 0.4, bends=6, reach=14.0, step=2.2)
    pts += road_lights(rnd, front, fy, hd, 0, P, 9, -0.96, lift=1.0)
    for _ in range(30):                                          # the odd light up on the back range
        x, t = rnd.uniform(0, P), rnd.uniform(-0.8, -0.3)
        y = by + t * hd
        pts.append((x, y - 8, surface(back, by, hd, x, y) + 1.2))
    lights(c, 'hills.lights', pts, rnd, 0.75, cool=0.22)


def build_plain():
    c, P, L, rnd = tile('plain')
    U, D = L['units'], L['depth']
    # paddy and fallow in bands along the road, cut into fields; bunds between them
    rows = [0.0, D * 0.2, D * 0.42, D * 0.62, D * 0.8]
    crops = ('field1', 'field1', 'field2', 'field3')
    lake = (P * 0.34, P * 0.52)                                 # a pond in the second band
    for r in range(len(rows) - 1):
        cuts = [rnd.uniform(4, 20)]                             # field edges fall anywhere, not on the tile's edge
        while cuts[-1] < P - 30:
            cuts.append(cuts[-1] + rnd.uniform(9, 30))
        for a, b in zip(cuts, cuts[1:]):
            if r == 1 and b > lake[0] and a < lake[1]:
                if a < lake[0]:
                    add(c, 'plain.field', box(a, lake[0], rows[r], rows[r + 1], -0.05, 0.0), rnd.choice(crops))
                if b > lake[1]:
                    add(c, 'plain.field', box(lake[1], b, rows[r], rows[r + 1], -0.05, 0.0), rnd.choice(crops))
                continue
            add(c, 'plain.field', box(a, b, rows[r], rows[r + 1], -0.05, 0.0), rnd.choice(crops))
        wrap = rnd.choice(crops)                                # the last field carries on round into the first
        add(c, 'plain.field', box(cuts[-1], P, rows[r], rows[r + 1], -0.05, 0.0), wrap)
        add(c, 'plain.field', box(0, cuts[0], rows[r], rows[r + 1], -0.05, 0.0), wrap)
        add(c, 'plain.bund', box(0, P, rows[r + 1] - 0.25, rows[r + 1] + 0.25, 0, 0.18), 'earth')
    add(c, 'plain.pond', box(lake[0], lake[1], rows[1], rows[2], -0.06, -0.01), 'water')
    for _ in range(8):                                          # sun or moon glinting on it
        x = rnd.uniform(lake[0] + 2, lake[1] - 8)
        y = rnd.uniform(rows[1] + 1, rows[2] - 1)
        add(c, 'plain.glint', box(x, x + rnd.uniform(2, 6), y, y + 0.3, -0.01, 0.0), 'glint')
    # a river behind the fields, glinting, with a strip of grass beyond
    add(c, 'plain.river', box(0, P, rows[-1], rows[-1] + 4, -0.06, -0.01), 'water')
    for _ in range(int(P / 12)):
        x = rnd.uniform(0, P - 8)
        add(c, 'plain.glint', box(x, x + rnd.uniform(2, 7), rows[-1] + rnd.uniform(0.5, 3), rows[-1] + 3.5, -0.01, 0.0), 'glint')
    add(c, 'plain.back', box(0, P, rows[-1] + 4, D, -0.05, 0.0), 'field2')
    hay, bush = proto('haystack', ph_haystack), proto('bush', ph_bush)
    neem, mango = proto('neem', ph_neem), proto('mango', ph_mango)
    for _ in range(5):                                          # palm groves along the river
        gx = rnd.uniform(0, P)
        for _ in range(rnd.randint(3, 7)):
            place(c, proto('palm', ph_palm, rnd.randint(1, 3)), gx + rnd.uniform(-8, 8), rnd.uniform(D * 0.87, D * 0.99), s=rnd.uniform(0.55, 0.8), rz=rnd.uniform(0, TAU))
    for _ in range(4):
        place(c, rnd.choice((neem, mango)), rnd.uniform(0, P), rnd.uniform(D * 0.9, D), s=rnd.uniform(0.6, 0.85))
    for _ in range(int(P / 30)):
        place(c, hay, rnd.uniform(0, P), rnd.uniform(D * 0.25, D * 0.6), s=rnd.uniform(0.7, 1.0))
    for _ in range(int(P / 30)):
        place(c, bush, rnd.uniform(0, P), rnd.uniform(D * 0.8, D), s=rnd.uniform(1.0, 1.6))
    hamlet(c, rnd, P * 0.62, D * 0.95, 0, 0.75, 4)
    hamlet(c, rnd, P * 0.08, D * 0.96, 0, 0.7, 3)
    place(c, proto('tank', ph_tank), P * 0.83, D * 0.97, s=0.62)
    place(c, proto('house', ph_house, 'cream', False, 5.0), P * 0.22, D * 0.9, s=0.8)


def build_mid():
    """The village along the road, as small scenes so it reads as places, not scattered props."""
    c, P, L, rnd = tile('mid')
    D = L['depth']
    add(c, 'mid.ground', box(0, P, 0, D, -0.05, 0.0), 'grass')
    palm = lambda: proto('palm', ph_palm, rnd.randint(1, 3))     # three palm variants
    banyan, neem, mango, banana = proto('banyan', ph_banyan), proto('neem', ph_neem), proto('mango', ph_mango), proto('banana', ph_banana)
    cow, bush, hay, gopuram = proto('cow', ph_cow), proto('bush', ph_bush), proto('haystack', ph_haystack), proto('gopuram', ph_gopuram)
    chai = proto('chai', ph_chai)
    house = lambda festive=False: proto('house', ph_house, rnd.choice(('pink', 'blue', 'yellow', 'green', 'ochre', 'cream')),
                                        rnd.random() < 0.35 and not festive, rnd.choice((5.0, 6.0, 7.0)), festive,
                                        rnd.random() < 0.5 and not festive)
    grazer = proto('cow_grazing', ph_cow, True)
    scenes = {
        'village': lambda x: (place(c, banana, x + 0.8, 5.5), place(c, house(), x + 2.2, 4.0), place(c, house(True), x + 10.0, 4.6), 18.0),
        'temple':  lambda x: (place(c, neem, x + 1.5, 7.5, s=1.1), place(c, gopuram, x + 6.0, 3.0), 20.0),
        'grove':   lambda x: (place(c, palm(), x + 1.0, 6.0, rz=1.0), place(c, banana, x + 3.5, 4.5), place(c, palm(), x + 6.0, 8.0, s=0.9, rz=2.3),
                              place(c, neem, x + 9.5, 9.0, s=0.9), 12.0),
        'chai':    lambda x: (place(c, mango, x + 6.5, 7.5), place(c, chai, x + 1.0, 1.4), place(c, bush, x + 9.5, 2.5, s=1.2), 12.0),
        'farm':    lambda x: (place(c, house(), x + 1.0, 4.5), place(c, hay, x + 9.0, 5.0), place(c, grazer, x + 11.5, 3.0, s=1.2, flip=True),
                              place(c, cow, x + 13.4, 4.2, s=1.2), 15.0),
        'trees':   lambda x: (place(c, banyan, x + 7.0, 7.0), place(c, cow, x + 3.0, 2.6, s=1.2), place(c, bush, x + 13.5, 3.0, s=1.4), 16.0),
    }
    order = ['village', 'chai', 'grove', 'temple', 'farm', 'trees', 'village', 'grove']
    x = 1.0
    for name in order:
        w = scenes[name](x)[-1]
        x += w + rnd.uniform(1.0, 2.5)
        if x > P - 14:                                          # leave room so the last scene clears the first
            break


def build_poles():
    """The roadside: electricity poles with sodium street lamps and sagging wires, rain trees with painted
    trunks, a milestone, bushes."""
    c, P, L, rnd = tile('poles')
    lamp_pole = proto('pole_lamp', ph_pole, True)
    tree, stone, bush = proto('roadtree', ph_roadtree), proto('milestone', ph_milestone), proto('bush', ph_bush)
    gap = P / 2
    for i in range(2):
        place(c, lamp_pole, gap * i + gap / 2, 1.6)
    for i in range(2):                                          # each span ends at the next tile's first pole
        a, b = gap * i + gap / 2, gap * (i + 1) + gap / 2
        for dx, dz in ((-0.75, 8.5), (0.75, 8.5), (-0.3, 8.6)):
            wire(c, 'poles.wire', (a + dx, 1.6, dz), (b + dx, 1.6, dz), sag=0.9)
    place(c, tree, P * 0.02, 3.2)
    place(c, tree, P * 0.55, 3.6, s=0.9, flip=True)
    place(c, stone, P * 0.38, 0.5)
    for _ in range(5):
        place(c, bush, rnd.uniform(0, P), rnd.uniform(0.6, 2.5), s=rnd.uniform(0.6, 1.1))


def build_verge():
    """The edge of the road: red laterite earth, tufts of grass, a few stones and wild flowers."""
    c, P, L, rnd = tile('verge')
    D = L['depth']
    add(c, 'verge.earth', box(0, P, 0, D, -0.05, 0.0), 'verge')    # the road's own verge colour
    tuft = proto('tuft', ph_tuft)
    for _ in range(int(P * 9)):
        place(c, tuft, rnd.uniform(0, P), rnd.uniform(0.15, D), s=rnd.uniform(0.7, 1.6), rz=rnd.uniform(0, TAU))
    for _ in range(int(P * 1.2)):
        add(c, 'verge.stone', blob(0.05, 0.04, 0.03, subdiv=1, x=rnd.uniform(0, P), y=rnd.uniform(0.05, D), z=0.01), 'stone', smooth=True)
    for _ in range(int(P * 1.5)):
        add(c, 'verge.flower', blob(0.018, 0.018, 0.018, subdiv=1, x=rnd.uniform(0, P), y=rnd.uniform(0.2, D), z=rnd.uniform(0.08, 0.16)),
            rnd.choice(('saffron', 'gold', 'stone_white')), smooth=True)


LAYER_BUILDERS = {'far': build_far, 'hills': build_hills, 'plain': build_plain, 'mid': build_mid, 'poles': build_poles, 'verge': build_verge}

# ---------- the bus ----------
# Built in the SVG's own coordinates (components/scene/Bus.tsx, viewBox 0 0 1000 330) so the rendered body
# drops under the overlays the site keeps: glass and passengers show through the window holes (holdout),
# the wheels, luggage, lamps, garland, name and song board are drawn on top as before.

def sx(x): return x / 100.0
def sz(y): return (330 - y) / 100.0


def svg_box(c, name, x, y, w, h, role, y0=-0.01, y1=0.0):
    return add(c, name, box(sx(x), sx(x + w), y0, y1, sz(y + h), sz(y)), role)


WINDOWS = [(92 + 98 * i, 94, 86, 70) for i in range(6)] + [(748, 94, 104, 70), (864, 94, 76, 86), (946, 86, 19, 106),
                                                           (686, 94, 48, 70)]    # the last: the open doorway


def build_bus():
    body = collection('BUS_body')
    # the cream body: the SVG's own outline (corners rounded 8 units), one flat face towards us. A bevel
    # would catch light along the edges and read as a grey outline, which the drawing does not have.
    r, corners = 8, ((962, 42, 0), (962, 250, 1), (68, 250, 2), (68, 42, 3))
    outline = [(sx(cx + r * math.cos(a)), sz(cy - r * math.sin(a)))
               for cx, cy, q in corners for a in (math.pi / 2 * (q - 1 + i / 6) * -1 for i in range(7))]
    add(body, 'bus.body', prism(outline, 0.0, 2.5), 'bus_cream')
    svg_box(body, 'bus.roofcap', 60, 34, 910, 6, 'bus_red', -0.012, 2.5)
    # the livery: red bands, gold pinstripes, maroon skirt, chrome rails
    svg_box(body, 'bus.band', 60, 199, 910, 6, 'bus_red')
    svg_box(body, 'bus.band', 60, 210, 910, 29, 'bus_red')
    svg_box(body, 'bus.pin', 60, 214.4, 910, 1.2, 'bus_gold', -0.014)
    svg_box(body, 'bus.pin', 60, 196, 910, 1.2, 'bus_gold', -0.014)
    svg_box(body, 'bus.skirt', 60, 242, 910, 20, 'bus_maroon')
    svg_box(body, 'bus.rail', 60, 163, 910, 5.5, 'chrome', -0.016)
    svg_box(body, 'bus.rail', 60, 238.5, 910, 3.5, 'chrome', -0.016)
    # windows: holdout panes cut holes so the site's glass and passengers show; frames, valances and curtains in front
    for x, y, w, h in WINDOWS:
        add(body, 'bus.glass', box(sx(x), sx(x + w), -0.02, -0.018, sz(y + h), sz(y)), 'holdout')
        t = 2.4
        for fx, fy, fw, fh in ((x - t, y - t, w + 2 * t, t), (x - t, y + h, w + 2 * t, t), (x - t, y, t, h), (x + w, y, t, h)):
            svg_box(body, 'bus.frame', fx, fy, fw, fh, 'bus_dark', -0.03, -0.015)
        if w == 86:                                              # sliding windows: a centre post and two rails
            svg_box(body, 'bus.mullion', x + w / 2 - 0.7, y, 1.4, h, 'bus_dark', -0.028, -0.02)
            for ry in (120, 140):
                svg_box(body, 'bus.mullion', x, ry - 0.7, w, 1.4, 'bus_dark', -0.028, -0.02)
        if w >= 76:                                              # a red arch with a gold edge across the top
            svg_box(body, 'bus.valance', x + 2, y, w - 4, 10, 'bus_red', -0.03, -0.02)
            svg_box(body, 'bus.valance_edge', x + 2, y + 10, w - 4, 1.6, 'bus_gold', -0.03, -0.02)
    for x, role in ((94, 'curtain_red'), (358, 'curtain_blue'), (388, 'curtain_gold'), (652, 'curtain_red')):
        svg_box(body, 'bus.curtain', x, 106, 14, 44, role, -0.026, -0.02)
    # the door frame around the open doorway, the step below
    for fx, fy, fw, fh in ((682, 88, 4, 156), (734, 88, 4, 156), (682, 88, 56, 4)):
        svg_box(body, 'bus.door', fx, fy, fw, fh, 'chrome', -0.022, -0.012)
    svg_box(body, 'bus.step', 676, 248, 68, 12, 'bus_dark', -0.2, 0.3)
    # roof rack and ladder (the luggage is its own render so it can bounce)
    svg_box(body, 'bus.rack', 114, 14, 764, 4, 'bus_dark', 0.05, 0.12)
    svg_box(body, 'bus.rack', 114, 29, 764, 3, 'bus_dark', 0.05, 0.12)
    for px in range(124, 867, 53):
        svg_box(body, 'bus.rackpost', px - 1.5, 16, 3, 18, 'bus_dark', 0.05, 0.12)
    svg_box(body, 'bus.ladder', 51, 50, 4, 176, 'bus_dark', -0.05, 0.0)
    svg_box(body, 'bus.ladder', 51, 29, 65, 4, 'bus_dark', -0.05, 0.0)
    for ry in range(58, 212, 17):
        svg_box(body, 'bus.rung', 53, ry - 1, 7, 2, 'bus_dark', -0.05, 0.0)
    # wheel arches (the wheels themselves are drawn on top by the site), mudflaps, chassis
    for cx in (236, 822):
        half = [(sx(cx) + 0.58 * math.cos(a), sz(258) + 0.58 * math.sin(a)) for a in (math.pi * i / 20 for i in range(21))]
        add(body, 'bus.arch_lip', prism(half, -0.02, 0.0), 'chrome')
        half = [(sx(cx) + 0.55 * math.cos(a), sz(258) + 0.55 * math.sin(a)) for a in (math.pi * i / 20 for i in range(21))]
        add(body, 'bus.arch', prism(half, -0.03, -0.02), 'bus_dark')
    for fx in (170, 756):
        svg_box(body, 'bus.flap', fx, 226, 12, 44, 'bus_dark', -0.04, 0.0)
        svg_box(body, 'bus.reflector', fx + 3, 258, 6, 8, 'bus_red', -0.045, -0.04)
    svg_box(body, 'bus.chassis', 292, 250, 472, 12, 'bus_dark', 0.2, 2.3)
    svg_box(body, 'bus.tank', 430, 248, 96, 22, 'bus_grey', 0.15, 0.9)
    svg_box(body, 'bus.battery', 560, 250, 48, 16, 'bus_dark', 0.15, 0.6)
    # the front: rabbit-ear mirror, headlamp bezel, bumper; the tail-lamp bezel and the door handle
    svg_box(body, 'bus.mirror_arm', 962, 38, 28, 3, 'bus_dark', -0.03, 0.0)
    svg_box(body, 'bus.mirror_arm', 987, 38, 3, 14, 'bus_dark', -0.03, 0.0)
    svg_box(body, 'bus.mirror', 983, 50, 10, 28, 'bus_dark', -0.05, 0.0)
    svg_box(body, 'bus.lamp_bezel', 945, 209, 24, 17, 'chrome', -0.02, 0.0)
    svg_box(body, 'bus.bumper', 930, 238, 49, 12, 'bus_dark', -0.06, 0.4)
    svg_box(body, 'bus.bumper_chrome', 930, 239, 47, 2, 'chrome', -0.065, -0.06)
    svg_box(body, 'bus.plate', 975.5, 239, 3.5, 9, 'bus_gold', -0.07, -0.06)
    svg_box(body, 'bus.tail_bezel', 55, 192, 12, 40, 'chrome', -0.02, 0.0)
    svg_box(body, 'bus.handle', 716, 170, 14, 4, 'chrome', -0.025, -0.01)

    luggage = collection('BUS_luggage')
    svg_box(luggage, 'bus.trunk', 168, 8, 74, 22, 'luggage_green', 0.3, 1.0)
    svg_box(luggage, 'bus.trunk_band', 168, 14, 74, 2, 'luggage_sack', 0.29, 0.3)
    add(luggage, 'bus.tarp', blob(sx(92), 0.6, sx(28), x=sx(360), y=1.1, z=sz(30)), 'luggage_blue', smooth=True)
    add(luggage, 'bus.sack', blob(sx(32), 0.35, sx(26), x=sx(509), y=0.8, z=sz(30)), 'luggage_sack', smooth=True)
    svg_box(luggage, 'bus.case', 566, 12, 52, 18, 'luggage_red', 0.4, 0.9)
    add(luggage, 'bus.bundle', blob(sx(44), 0.45, sx(20), x=sx(686), y=0.9, z=sz(30)), 'luggage_yellow', smooth=True)
    # anything below the rack's top sinks behind the body render, so only the part above it shows

    wheel = collection('BUS_wheel')                              # one wheel, hub at the origin; the site spins it
    add(wheel, 'bus.tyre', disc(0.44, 0.3, 0, 0, -0.15, segs=48), 'tyre', smooth=True)
    add(wheel, 'bus.rim', disc(0.28, 0.02, 0, 0, -0.17, segs=40), 'rim_red', smooth=True)
    add(wheel, 'bus.rim_ring', disc(0.225, 0.01, 0, 0, -0.18, segs=40), 'bus_cream', smooth=True)
    add(wheel, 'bus.rim_inner', disc(0.205, 0.01, 0, 0, -0.185, segs=40), 'rim_red', smooth=True)
    for k in range(6):
        a = k * TAU / 6
        add(wheel, 'bus.vent', disc(0.04, 0.01, 0.175 * math.cos(a), 0.175 * math.sin(a), -0.19, segs=12), 'tyre')
    for k in range(6):
        a = k * TAU / 6 + TAU / 12
        add(wheel, 'bus.bolt', disc(0.018, 0.01, 0.12 * math.cos(a), 0.12 * math.sin(a), -0.195, segs=8), 'hubcap')
    add(wheel, 'bus.hubcap', disc(0.085, 0.02, 0, 0, -0.205, segs=24), 'hubcap', smooth=True)
    add(wheel, 'bus.hub', disc(0.03, 0.01, 0, 0, -0.215, segs=12), 'bus_dark')


def build(layers=None, bus=True):
    """Build everything from scratch (or just the named layers)."""
    clear_scene()
    PROTOS.clear()
    collection('Prototypes')
    for key in (layers or LAYER_BUILDERS):
        LAYER_BUILDERS[key]()
    if bus:
        build_bus()
