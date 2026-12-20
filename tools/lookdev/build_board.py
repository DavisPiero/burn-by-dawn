"""
Burn by Dawn - look-dev board builder (ISO-PLAN.md, phase I0).

Builds a grey-box 3/4 diorama of a mission map in Blender, straight from the
game's own data (data/map*.json + data/terrain.json), so the look-dev frames
sit on the real board. Art heights here are look-dev guesses, not rules: the
game's rules never read them.

Run inside Blender (Scripting tab, or Blender MCP):
    import runpy; runpy.run_path("<repo>/tools/lookdev/build_board.py",
        init_globals={"REPO": "<repo>", "MAP": "map.json"})
Then:
    set_dawn(0.0)   # turn 1, full night
    set_dawn(0.5)   # about turn 10, grey before dawn
    set_dawn(0.9)   # about turn 18, first light
    render_stills("<folder>")   # the three stills above, as PNGs

Or headless, never touching an open scene (from the repo folder):
    /Applications/Blender.app/Contents/MacOS/Blender -b --python tools/lookdev/build_board.py -- --stills docs/lookdev
which builds the board and renders the three stills into docs/lookdev.

Everything it makes lives in collections named BBD_*, so it never touches
anything else in the open file. Run it again to rebuild (it clears BBD_* first).
"""

import json
import math
import os
import random

import bpy
from mathutils import Vector

REPO = globals().get("REPO", os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
MAP = globals().get("MAP", "map.json")

HEX = 3.0          # hex circumradius in metres (diorama scale; a man is 1.8 m)
BASE = 0.6         # thickness of the board under ground level
SEED = 7

# Look-dev art table: terrain id -> (ground colour, ground height, dressing).
# Unknown ids fall back to a neutral prism, as the game's iso skin will.
TERRAIN_ART = {
    "field":       ((0.20, 0.24, 0.10), 0.00, None),
    "track":       ((0.30, 0.25, 0.17), 0.00, "track"),
    "hedgerow":    ((0.16, 0.20, 0.08), 0.05, "hedge"),
    "wood":        ((0.10, 0.14, 0.06), 0.05, "wood"),
    "orchard":     ((0.18, 0.22, 0.09), 0.00, "orchard"),
    "marsh":       ((0.16, 0.19, 0.12), -0.15, "marsh"),
    "canal":       ((0.12, 0.11, 0.09), -0.90, "water"),
    "ridge":       ((0.22, 0.22, 0.12), 1.40, None),
    "farmhouse":   ((0.24, 0.22, 0.14), 0.00, "house"),
    "emplacement": ((0.24, 0.22, 0.15), 0.00, "sandbags"),
    "bridge":      ((0.12, 0.11, 0.09), -0.90, "bridge"),
    "lock":        ((0.28, 0.27, 0.25), 0.00, "lock"),
    "depot":       ((0.27, 0.25, 0.20), 0.00, "sheds"),
}
FALLBACK = ((0.30, 0.30, 0.30), 0.00, None)

MAN = (0.45, 0.38, 0.22)      # paratrooper smock, look-dev only
ENEMY = (0.26, 0.29, 0.27)    # field grey
LANTERN = (1.0, 0.62, 0.28)


# ---------------------------------------------------------------- data

def load():
    with open(os.path.join(REPO, "data", MAP)) as f:
        m = json.load(f)
    with open(os.path.join(REPO, "data", "terrain.json")) as f:
        t = json.load(f)
    return m, t


def row_q_start(r):          # src/hex.js rowQStart
    return -math.floor(r / 2)


def axial_to_world(q, r):    # src/hex.js axialToPixel, y flipped so north is +y
    return Vector((HEX * math.sqrt(3) * (q + r / 2), -HEX * 1.5 * r, 0.0))


NEIGHBOURS = [(0, -1), (1, -1), (1, 0), (0, 1), (-1, 1), (-1, 0)]   # src/hex.js NEIGHBOR_DIRS


def hedge_at(m, q, r):
    if not 0 <= r < len(m["rows"]):
        return False
    i = q - row_q_start(r)
    row = m["rows"][r]
    return 0 <= i < len(row) and m["legend"].get(row[i]) == "hedgerow"


def cells(m):
    for r, row in enumerate(m["rows"]):
        for i, ch in enumerate(row):
            yield row_q_start(r) + i, r, m["legend"].get(ch, ch)


# ---------------------------------------------------------------- scene helpers

def clear():
    for coll in [c for c in bpy.data.collections if c.name.startswith("BBD_")]:
        for ob in list(coll.objects):
            bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.collections.remove(coll)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
        for item in list(block):
            if item.name.startswith("BBD_") and item.users == 0:
                block.remove(item)


def collection(name):
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    return c


_mats = {}


def mat(name, colour, rough=0.9, emit=None, alpha=None):
    key = "BBD_" + name
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*colour, 1)
    p.inputs["Roughness"].default_value = rough
    if emit:
        p.inputs["Emission Color"].default_value = (*emit, 1)
        p.inputs["Emission Strength"].default_value = 4.0
    _mats[key] = m
    return m


def hex_mesh(name, height):
    """A pointy-top hex prism, top face at z=height, bottom at -BASE."""
    me = bpy.data.meshes.new("BBD_" + name)
    verts, faces = [], []
    for z in (-BASE, height):
        for k in range(6):
            a = math.radians(60 * k + 30)
            verts.append((HEX * 0.995 * math.cos(a), HEX * 0.995 * math.sin(a), z))
    faces.append(list(range(5, -1, -1)))
    faces.append(list(range(6, 12)))
    for k in range(6):
        n = (k + 1) % 6
        faces.append([k, n, n + 6, k + 6])
    me.from_pydata(verts, [], faces)
    me.update()
    return me


def add(coll, name, mesh, loc, material, rot=(0, 0, 0), scale=(1, 1, 1)):
    ob = bpy.data.objects.new("BBD_" + name, mesh)
    ob.location = loc
    ob.rotation_euler = rot
    ob.scale = scale
    if material and not ob.data.materials:
        ob.data.materials.append(material)
    coll.objects.link(ob)
    return ob


_prims = {}


def prim(kind):
    """Shared primitive meshes for dressing (unit size, origin at the base)."""
    if kind in _prims:
        return _prims[kind]
    if kind == "cube":
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.5))
    elif kind == "cone":
        bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.5, depth=1, location=(0, 0, 0.5))
    elif kind == "ball":
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.5, location=(0, 0, 0.5))
    elif kind == "capsule":
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.5, depth=1, location=(0, 0, 0.5))
    ob = bpy.context.active_object
    bpy.ops.object.transform_apply(location=True)
    me = ob.data
    me.name = "BBD_prim_" + kind
    bpy.data.objects.remove(ob, do_unlink=True)
    _prims[kind] = me
    return me


def dress_copy(coll, kind, loc, scale, material, name, rz=0.0):
    me = prim(kind).copy()
    me.materials.clear()
    me.materials.append(material)
    return add(coll, name, me, loc, None, rot=(0, 0, rz), scale=scale)


# ---------------------------------------------------------------- build

def build():
    clear()
    _mats.clear()
    _prims.clear()
    m, terrain = load()
    rng = random.Random(SEED)
    ground = collection("BBD_Ground")
    dress = collection("BBD_Dressing")
    pieces = collection("BBD_Pieces")
    rig = collection("BBD_Light")

    heights = {}
    meshes = {}
    for q, r, tid in cells(m):
        colour, h, kind = TERRAIN_ART.get(tid, FALLBACK)
        heights[(q, r)] = h
        if tid not in meshes:
            meshes[tid] = hex_mesh("hex_" + tid, h)
        p = axial_to_world(q, r)
        add(ground, f"{tid}_{q}_{r}", meshes[tid], p, mat(tid, colour))
        z = max(h, 0.0)
        if kind == "wood":
            for _ in range(5):
                off = Vector((rng.uniform(-1.6, 1.6), rng.uniform(-1.6, 1.6), z))
                s = rng.uniform(1.4, 2.0)
                dress_copy(dress, "cone", p + off, (s, s, s * rng.uniform(2.2, 3.0)),
                           mat("pine", (0.05, 0.09, 0.04)), f"tree_{q}_{r}")
        elif kind == "orchard":
            for dx in (-1.1, 1.1):
                for dy in (-1.1, 1.1):
                    dress_copy(dress, "ball", p + Vector((dx, dy, z + 0.9)), (1.3, 1.3, 1.1),
                               mat("appletree", (0.12, 0.17, 0.06)), f"apple_{q}_{r}")
        elif kind == "hedge":
            # Half-hex runs of hedge toward each neighbouring hedgerow hex, so
            # the hedges read as the lanes the paper board prints.
            links = [(dq, dr) for dq, dr in NEIGHBOURS if hedge_at(m, q + dq, r + dr)] or [(1, 0)]
            for dq, dr in links:
                d = axial_to_world(q + dq, r + dr) - p
                dress_copy(dress, "cube", p + d / 4 + Vector((0, 0, z)), (d.length / 2 + 0.6, 0.9, 1.4),
                           mat("hedge", (0.08, 0.12, 0.05)), f"hedge_{q}_{r}", rz=math.atan2(d.y, d.x))
        elif kind == "house":
            dress_copy(dress, "cube", p + Vector((0, 0, z)), (3.2, 2.4, 2.6),
                       mat("stone", (0.42, 0.38, 0.32)), f"house_{q}_{r}")
            dress_copy(dress, "cube", p + Vector((0, 0, z + 2.6)), (3.4, 2.6, 0.5),
                       mat("roof", (0.22, 0.12, 0.08)), f"roof_{q}_{r}")
            add_light(rig, f"window_{q}_{r}", "POINT", p + Vector((0, -1.5, z + 1.3)), LANTERN, 15, 0.2, night_only=True)
        elif kind == "sheds":
            dress_copy(dress, "cube", p + Vector((0.6, 0.4, z)), (3.4, 2.0, 1.8),
                       mat("shed", (0.30, 0.30, 0.28)), f"shed_{q}_{r}")
        elif kind == "sandbags":
            for k in range(8):
                a = k * math.pi / 4
                dress_copy(dress, "cube", p + Vector((1.5 * math.cos(a), 1.5 * math.sin(a), z)),
                           (0.9, 0.5, 0.5), mat("sandbag", (0.38, 0.33, 0.24)), f"bag_{q}_{r}_{k}", rz=a)
        elif kind in ("water", "bridge"):
            water = hex_mesh("water", -0.25)
            add(ground, f"water_{q}_{r}", water, p,
                mat("water", (0.03, 0.05, 0.06), rough=0.08))
        if kind == "bridge":
            dress_copy(dress, "cube", p + Vector((0, 0, 0.4)), (HEX * 1.8, 3.0, 0.5),
                       mat("girder", (0.16, 0.15, 0.14), rough=0.5), f"deck_{q}_{r}")
        elif kind == "lock":
            dress_copy(dress, "cube", p + Vector((0, 0, 0)), (4.5, 0.5, 1.2),
                       mat("lockgate", (0.2, 0.16, 0.12)), f"lockgate_{q}_{r}")

    # Railway: polyline through the map's rail points, on a low embankment.
    rail = m.get("railway", [])
    for (a, b) in zip(rail, rail[1:]):
        pa, pb = axial_to_world(*a), axial_to_world(*b)
        mid, d = (pa + pb) / 2, pb - pa
        dress_copy(dress, "cube", mid + Vector((0, 0, 0.05)), (d.length, 1.4, 0.25),
                   mat("ballast", (0.18, 0.17, 0.16)), "rail", rz=math.atan2(d.y, d.x))

    # The stick (look-dev placement on La Butte) and the garrison at its posts.
    def stand(q, r, colour, name, facing=None):
        p = axial_to_world(q, r)
        z = max(heights.get((q, r), 0.0), 0.0)
        ob = dress_copy(pieces, "capsule", p + Vector((0, 0, z)), (0.55, 0.55, 1.8), mat(name.split("_")[0], colour), name)
        return p + Vector((0, 0, z))

    for i, (q, r) in enumerate([(1, 3), (2, 3), (1, 4), (2, 4), (0, 5), (1, 5)]):
        stand(q, r, MAN, f"man_{i}")
    for e in m.get("enemies", []):
        at = e.get("at") or (e.get("route") or [None])[0]
        if not at:
            continue
        p = stand(at[0], at[1], ENEMY, f"enemy_{e['id']}")
        if e.get("type") == "sentry":
            add_light(rig, f"lantern_{e['id']}", "POINT", p + Vector((0.6, 0, 1.4)), LANTERN, 60, 0.1)

    build_rig(rig, m)
    build_cameras(rig, m)
    setup_render()
    set_dawn(0.0)
    return "built"


# ---------------------------------------------------------------- light, camera, render

_night_only = []


def add_light(coll, name, kind, loc, colour, power, radius, night_only=False):
    ld = bpy.data.lights.new("BBD_" + name, kind)
    ld.color = colour
    ld.energy = power
    if hasattr(ld, "shadow_soft_size"):
        ld.shadow_soft_size = radius
    ob = bpy.data.objects.new("BBD_" + name, ld)
    ob.location = loc
    coll.objects.link(ob)
    if night_only:
        _night_only.append(ob.name)
    return ob


def board_centre(m):
    pts = [axial_to_world(q, r) for q, r, _ in cells(m)]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), 0))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), 0))
    return (lo + hi) / 2, hi - lo


def build_rig(coll, m):
    sun = bpy.data.lights.new("BBD_sky_key", "SUN")
    ob = bpy.data.objects.new("BBD_sky_key", sun)
    coll.objects.link(ob)
    world = bpy.context.scene.world or bpy.data.worlds.new("BBD_world")
    bpy.context.scene.world = world
    world.use_nodes = True


def lerp(a, b, t):
    return a + (b - a) * t


def mix(c1, c2, t):
    return tuple(lerp(x, y, t) for x, y in zip(c1, c2))


def set_dawn(t):
    """0 = full night (turn 1), 1 = first light (the last turn). Moves the key
    from a cold high moon in the south-west to a low warm sun in the east, and
    the sky from black-blue through grey to pale gold."""
    t = max(0.0, min(1.0, t))
    key = bpy.data.objects.get("BBD_sky_key")
    if key:
        if t < 0.6:   # moon
            u = t / 0.6
            key.rotation_euler = (math.radians(lerp(40, 55, u)), 0, math.radians(lerp(-140, -160, u)))
            key.data.color = (0.55, 0.65, 1.0)
            key.data.energy = lerp(0.35, 0.12, u)
        else:         # sun, low in the east
            u = (t - 0.6) / 0.4
            key.rotation_euler = (math.radians(lerp(88, 80, u)), 0, math.radians(95))
            key.data.color = mix((1.0, 0.55, 0.35), (1.0, 0.78, 0.55), u)
            key.data.energy = lerp(0.2, 2.2, u)
        key.data.angle = math.radians(1.5)
    world = bpy.context.scene.world
    bg = world.node_tree.nodes.get("Background") if world and world.node_tree else None
    if bg:
        sky = mix((0.004, 0.006, 0.015), (0.05, 0.055, 0.07), min(t / 0.6, 1)) if t < 0.6 else \
            mix((0.05, 0.055, 0.07), (0.45, 0.38, 0.28), (t - 0.6) / 0.4)
        bg.inputs[0].default_value = (*sky, 1)
        bg.inputs[1].default_value = 1.0
    for ob in bpy.data.objects:
        if ob.name.startswith("BBD_lantern") or ob.name in _night_only:
            ob.data.energy = (60 if "lantern" in ob.name else 15) * (1.0 - max(0.0, t - 0.6) / 0.4)
    bpy.context.scene["bbd_dawn"] = t
    return t


def build_cameras(coll, m):
    centre, size = board_centre(m)
    # 3/4 diorama: from the south, 38 degrees above the board, long lens.
    elev, lens = math.radians(38), 85
    cam = bpy.data.cameras.new("BBD_cam_diorama")
    cam.lens = lens
    cam.clip_end = 2000
    ob = bpy.data.objects.new("BBD_cam_diorama", cam)
    sensor_w = 36.0
    fov = 2 * math.atan(sensor_w / (2 * lens))
    dist = (size.x * 0.58) / math.tan(fov / 2)
    ob.location = centre + Vector((0, -dist * math.cos(elev), dist * math.sin(elev)))
    ob.rotation_euler = (math.pi / 2 - elev, 0, 0)
    coll.objects.link(ob)
    # The same view, orthographic: what the game's camera will actually be.
    oc = bpy.data.cameras.new("BBD_cam_ortho")
    oc.type = "ORTHO"
    oc.ortho_scale = size.x * 1.15
    oc.clip_end = 2000
    oo = bpy.data.objects.new("BBD_cam_ortho", oc)
    oo.location = ob.location.copy()
    oo.rotation_euler = ob.rotation_euler.copy()
    coll.objects.link(oo)
    bpy.context.scene.camera = ob


def setup_render():
    sc = bpy.context.scene
    for engine in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        try:
            sc.render.engine = engine
            break
        except TypeError:
            continue
    sc.render.resolution_x, sc.render.resolution_y = 1600, 1000
    try:
        sc.view_settings.view_transform = "AgX"
    except TypeError:
        pass


def render_stills(folder, turns=((0.0, "turn01_night"), (0.5, "turn10_predawn"), (0.9, "turn18_firstlight")), camera="BBD_cam_diorama"):
    os.makedirs(folder, exist_ok=True)
    sc = bpy.context.scene
    sc.camera = bpy.data.objects[camera]
    out = []
    for t, name in turns:
        set_dawn(t)
        sc.render.filepath = os.path.join(folder, f"{name}.png")
        bpy.ops.render.render(write_still=True)
        out.append(sc.render.filepath)
    return out


if __name__ == "__main__" or "REPO" in globals():
    print(build())
    import sys
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if "--stills" in argv:
        folder = argv[argv.index("--stills") + 1]
        print(render_stills(folder if os.path.isabs(folder) else os.path.join(REPO, folder)))
