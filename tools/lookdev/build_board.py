"""
Burn by Dawn - look-dev board builder (ART-ISO.md, phase I0).

Builds a 3/4 diorama of France in Blender, straight from the game's own data
(data/map.json, terrain.json, enemies.json), so the look-dev frames sit on the
real board. It settles the look the iso view aims at: the paper board's palette
and ink line under a bright full moon, the garrison's torchlight, the blast.
Art heights, models and lights here are look-dev only: no rule reads them.

Headless, never touching an open scene (from the repo folder):
    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -noaudio --python-exit-code 1 --python tools/lookdev/build_board.py -- --stills docs/lookdev
which renders the four stills into docs/lookdev: turn 1, turn 10 (the goods
train), turn 15 (first light) and the bridge going up (turn 5). `--only blast` renders
those whose name contains the word; `--scale 50` renders them at half size.

Inside Blender (Scripting tab):
    import runpy; g = runpy.run_path("<repo>/tools/lookdev/build_board.py",
        init_globals={"REPO": "<repo>"})

Everything it makes lives in collections named BBD_*. Run it again to rebuild.
"""

import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

REPO = globals().get("REPO") or os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MAP = globals().get("MAP", "map.json")

HEX = 3.0          # hex circumradius in metres (diorama scale)
BASE = 0.9         # thickness of the board under ground level
WATER = -0.45      # the water's surface, below the bank
SEED = 7
LINE = 0.055       # the ink line's thickness, metres
PIECE = 1.75       # pieces are drawn larger than life, as model soldiers are


def rgb(h):
    """A #rrggbb colour as Blender's linear values."""
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# The paper board's palette (src/render/theme.js PALETTE), and its tints.
PAPER, INK, GREEN = rgb("#F2E8D5"), rgb("#1A1A18"), rgb("#5C6B4A")
RED, BLUE, FIRE, LEADER, MEADOW = rgb("#C1272D"), rgb("#3D5A73"), rgb("#C98249"), rgb("#2F7BBF"), rgb("#D3D6B7")
LEAF, LEAF_LIT = rgb("#4C6238"), rgb("#627A45")       # the hedges and crowns, as printed
CANAL = rgb("#2C4A70")
GRASS = rgb("#C3CF98")                                # the meadow, a little stronger: moonlight greys it
MARSH, RIDGE, SAND = rgb("#AEB8A6"), rgb("#B5B798"), rgb("#DCC9A0")
TORCH = (1.0, 0.80, 0.42)                              # a torch's straw yellow
LAMP = (1.0, 0.66, 0.30)                               # windows, lanterns

# terrain id -> (ground colour, art height). Anything else is a plain prism.
GROUND = {
    "field": (GRASS, 0.0), "track": (PAPER, 0.0), "hedgerow": (GRASS, 0.0), "wood": (rgb("#869A62"), 0.0),
    "orchard": (rgb("#B4C48A"), 0.0), "marsh": (MARSH, -0.15), "canal": (CANAL, WATER), "ridge": (RIDGE, 1.2),
    "farmhouse": (PAPER, 0.0), "emplacement": (SAND, 0.0), "bridge": (CANAL, WATER), "lock": (CANAL, WATER),
    "depot": (SAND, 0.0),
}
WET = {"canal", "bridge", "lock"}
NEIGHBOURS = [(0, -1), (1, -1), (1, 0), (0, 1), (-1, 1), (-1, 0)]   # src/hex.js NEIGHBOR_DIRS
FACINGS = ["NW", "NE", "E", "SE", "SW", "W"]                         # src/hex.js DIRECTION_NAMES
STICK = [(1, 3), (2, 3), (1, 4), (2, 4), (0, 5), (4, 3)]             # look-dev placement, by La Butte
STICK_BLAST = [(7, 3), (6, 8), (5, 8), (7, 9), (5, 4), (4, 7)]       # for the blast: getting clear
TRAIN_HEAD, TRAIN_CARS = (5, 6), 5       # where src/train.js has it on turn 10, running east


# ---------------------------------------------------------------- the game's data and hex maths

def read(name):
    with open(os.path.join(REPO, "data", name)) as f:
        return json.load(f)


def row_q_start(r):          # src/hex.js rowQStart
    return -math.floor(r / 2)


def at(q, r, z=0.0):         # src/hex.js axialToPixel, y flipped so north is +y
    return Vector((HEX * math.sqrt(3) * (q + r / 2), -HEX * 1.5 * r, z))


def load_cells(m):
    return {(row_q_start(r) + i, r): m["legend"].get(ch, ch)
            for r, row in enumerate(m["rows"]) for i, ch in enumerate(row)}


def distance(a, b):
    return (abs(a[0] - b[0]) + abs(a[0] + a[1] - b[0] - b[1]) + abs(a[1] - b[1])) // 2


def js_round(x):
    return math.floor(x + 0.5)


def hex_line(a, b):          # src/hex.js hexLine
    n, eps, out = distance(a, b), 1e-6, []
    for i in range(n + 1):
        t = i / n
        fq = a[0] + eps + (b[0] - a[0]) * t
        fr = a[1] + 2 * eps + (b[1] - a[1]) * t
        fs = -fq - fr
        q, r, s = js_round(fq), js_round(fr), js_round(fs)
        dq, dr, ds = abs(q - fq), abs(r - fr), abs(s - fs)
        if dq > dr and dq > ds:
            q = -r - s
        elif dr > ds:
            r = -q - s
        out.append((q, r))
    return out


def vision(cells, terrain, enemy_types, enemy):
    """The hexes an enemy sees on a calm night: src/enemy.js visibleHexes, copied, so a torch lights exactly those."""
    here = tuple(enemy.get("at") or enemy["route"][0])
    kind = enemy_types[enemy["type"]]
    radius = kind["visionRadius"] + (terrain[cells[here]].get("spotBonus") or 0)
    d = NEIGHBOURS[FACINGS.index(enemy["facing"])]
    f = at(*d).normalized()
    seen = []
    for h in cells:
        if h == here or distance(here, h) > radius:
            continue
        v = (at(*h) - at(*here)).normalized()
        if f.dot(v) < math.cos(math.radians(kind["arcDegrees"] / 2)) - 1e-6:
            continue
        if any(terrain.get(cells.get(x), {}).get("blocksLOS") for x in hex_line(here, h)[1:-1]):
            continue
        seen.append(h)
    return here, f, seen


# ---------------------------------------------------------------- materials

_mats = {}


def nodes_of(name):
    m = bpy.data.materials.new("BBD_" + name)
    if m.node_tree is None:
        m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out = t.nodes.new("ShaderNodeOutputMaterial")
    return m, t, out


def math_node(t, op, a, b=None, c=None, clamp=False):
    n = t.nodes.new("ShaderNodeMath")
    n.operation = op
    n.use_clamp = clamp
    for i, v in enumerate((a, b, c)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            t.links.new(v, n.inputs[i])
    return n.outputs[0]


def printed(name, colour, dots=0.30, grain=0.05):
    """The annual's print under real light: flat spot colour, lit by every lamp,
    with Ben-Day dots coming up in the shade and a little paper grain."""
    if name in _mats:
        return _mats[name]
    m, t, out = nodes_of(name)
    n, link = t.nodes, t.links.new
    diff = n.new("ShaderNodeBsdfDiffuse")
    diff.inputs["Color"].default_value = (1, 1, 1, 1)
    s2r = n.new("ShaderNodeShaderToRGB")
    link(diff.outputs[0], s2r.inputs[0])
    bw = n.new("ShaderNodeRGBToBW")
    link(s2r.outputs[0], bw.inputs[0])
    # the screen: dots at 45 degrees, larger the darker it is
    win = n.new("ShaderNodeTexCoord")
    sep = n.new("ShaderNodeSeparateXYZ")
    link(win.outputs["Window"], sep.inputs[0])
    x = math_node(t, "MULTIPLY", sep.outputs[0], 1600 / 6.0)
    y = math_node(t, "MULTIPLY", sep.outputs[1], 1000 / 6.0)
    u = math_node(t, "SUBTRACT", math_node(t, "FRACT", math_node(t, "ADD", x, y)), 0.5)
    v = math_node(t, "SUBTRACT", math_node(t, "FRACT", math_node(t, "ADD", math_node(t, "SUBTRACT", x, y), 500.0)), 0.5)
    r = math_node(t, "SQRT", math_node(t, "ADD", math_node(t, "MULTIPLY", u, u), math_node(t, "MULTIPLY", v, v)))
    shade = math_node(t, "DIVIDE", math_node(t, "SUBTRACT", 0.30, bw.outputs[0]), 0.30, clamp=True)
    size = math_node(t, "MULTIPLY", shade, 0.62)
    dot = math_node(t, "MULTIPLY", math_node(t, "DIVIDE", math_node(t, "SUBTRACT", size, r), 0.14, clamp=True), dots)
    noise = n.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.55
    noise.inputs["Detail"].default_value = 3
    geo = n.new("ShaderNodeNewGeometry")
    link(geo.outputs["Position"], noise.inputs["Vector"])
    tone = math_node(t, "ADD", 1 - grain, math_node(t, "MULTIPLY", noise.outputs["Fac"] if "Fac" in noise.outputs else noise.outputs[0], 2 * grain))
    k = math_node(t, "MULTIPLY", math_node(t, "SUBTRACT", 1.0, dot), tone)
    scale = n.new("ShaderNodeVectorMath")
    scale.operation = "MULTIPLY"
    scale.inputs[1].default_value = colour
    link(s2r.outputs[0], scale.inputs[0])
    final = n.new("ShaderNodeVectorMath")
    final.operation = "SCALE"
    link(scale.outputs[0], final.inputs[0])
    link(k, final.inputs["Scale"])
    em = n.new("ShaderNodeEmission")
    link(final.outputs[0], em.inputs["Color"])
    link(em.outputs[0], out.inputs["Surface"])
    _mats[name] = m
    return m


def glow(name, colour, strength):
    if name in _mats:
        return _mats[name]
    m, t, out = nodes_of(name)
    em = t.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*colour, 1)
    em.inputs["Strength"].default_value = strength
    t.links.new(em.outputs[0], out.inputs["Surface"])
    _mats[name] = m
    return m


def ink():
    """The line: the model's own shell, a little larger, seen only from inside."""
    if "ink" not in _mats:
        m = glow("ink", tuple(c * 0.5 for c in INK), 1.0)
        m.use_backface_culling = True
        if hasattr(m, "use_backface_culling_shadow"):
            m.use_backface_culling_shadow = True
    return _mats["ink"]


def water():
    """Navy, with the moon broken up on it: a soft sheen, and bright ticks where a ripple catches it."""
    if "water" in _mats:
        return _mats["water"]
    m, t, out = nodes_of("water")
    n, link = t.nodes, t.links.new
    geo = n.new("ShaderNodeNewGeometry")
    stretch = n.new("ShaderNodeVectorMath")
    stretch.operation = "MULTIPLY"
    stretch.inputs[1].default_value = (0.55, 2.6, 1)
    link(geo.outputs["Position"], stretch.inputs[0])
    ripple = n.new("ShaderNodeTexNoise")
    ripple.inputs["Scale"].default_value = 1.15
    ripple.inputs["Detail"].default_value = 2.5
    link(stretch.outputs[0], ripple.inputs["Vector"])
    broad = n.new("ShaderNodeTexNoise")
    broad.inputs["Scale"].default_value = 0.10
    link(geo.outputs["Position"], broad.inputs["Vector"])
    p = n.new("ShaderNodeBsdfPrincipled")
    p.inputs["Base Color"].default_value = (*CANAL, 1)
    p.inputs["Roughness"].default_value = 0.22
    bump = n.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.5
    link(ripple.outputs[0], bump.inputs["Height"])
    link(bump.outputs[0], p.inputs["Normal"])
    ticks = math_node(t, "DIVIDE", math_node(t, "SUBTRACT", ripple.outputs[0], 0.60), 0.05, clamp=True)
    where = math_node(t, "DIVIDE", math_node(t, "SUBTRACT", broad.outputs[0], 0.40), 0.2, clamp=True)
    face = n.new("ShaderNodeSeparateXYZ")
    link(geo.outputs["Normal"], face.inputs[0])
    where = math_node(t, "MULTIPLY", where, math_node(t, "GREATER_THAN", face.outputs[2], 0.5))
    shine = n.new("ShaderNodeValue")
    shine.name = shine.label = "shimmer"
    em = n.new("ShaderNodeEmission")
    em.name = "shimmer_light"
    em.inputs["Color"].default_value = (0.72, 0.84, 1.0, 1)
    link(math_node(t, "MULTIPLY", math_node(t, "MULTIPLY", ticks, where), shine.outputs[0]), em.inputs["Strength"])
    add_s = n.new("ShaderNodeAddShader")
    link(p.outputs[0], add_s.inputs[0])
    link(em.outputs[0], add_s.inputs[1])
    link(add_s.outputs[0], out.inputs["Surface"])
    _mats["water"] = m
    return m


def light_pool():
    """Torchlight on the ground: light added over the hexes he sees, strongest near him (the mesh's own colours)."""
    if "pool" in _mats:
        return _mats["pool"]
    m, t, out = nodes_of("pool")
    col = t.nodes.new("ShaderNodeVertexColor")
    col.layer_name = "beam"
    em = t.nodes.new("ShaderNodeEmission")
    power = t.nodes.new("ShaderNodeValue")
    power.name = "power"
    power.outputs[0].default_value = 1.0
    t.links.new(col.outputs["Color"], em.inputs["Color"])
    t.links.new(power.outputs[0], em.inputs["Strength"])
    tr = t.nodes.new("ShaderNodeBsdfTransparent")
    ad = t.nodes.new("ShaderNodeAddShader")
    t.links.new(em.outputs[0], ad.inputs[0])
    t.links.new(tr.outputs[0], ad.inputs[1])
    t.links.new(ad.outputs[0], out.inputs["Surface"])
    if hasattr(m, "surface_render_method"):
        m.surface_render_method = "BLENDED"
    _mats["pool"] = m
    return m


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
    # Headless from the startup file: its cube, lamp and camera would stand on the board.
    if bpy.app.background and not bpy.data.filepath:
        for ob in list(bpy.data.objects):
            bpy.data.objects.remove(ob, do_unlink=True)


def collection(name):
    c = bpy.data.collections.new("BBD_" + name)
    bpy.context.scene.collection.children.link(c)
    return c


def obj(coll, name, bm, material, line=LINE, smooth=False):
    me = bpy.data.meshes.new("BBD_" + name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    me.materials.append(material)
    ob = bpy.data.objects.new("BBD_" + name, me)
    coll.objects.link(ob)
    if line:
        me.materials.append(ink())
        s = ob.modifiers.new("ink", "SOLIDIFY")
        s.thickness, s.offset, s.use_flip_normals, s.material_offset, s.use_rim = line, 1.0, True, 1, False
    return ob


def place(bm, geom_verts, loc, scale, rz=0.0, rx=0.0):
    mtx = Matrix.Translation(loc) @ Matrix.Rotation(rz, 4, "Z") @ Matrix.Rotation(rx, 4, "X") @ Matrix.Diagonal((*scale, 1))
    bmesh.ops.transform(bm, matrix=mtx, verts=geom_verts)


def box(bm, loc, size, rz=0.0, rx=0.0):
    """A box standing on `loc`."""
    v = bmesh.ops.create_cube(bm, size=1)["verts"]
    bmesh.ops.translate(bm, verts=v, vec=(0, 0, 0.5))
    place(bm, v, loc, size, rz, rx)


def ball(bm, loc, size, sub=2, lump=0.0, rng=None):
    v = bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=0.5)["verts"]
    if lump:
        for p in v:
            p.co *= 1 + rng.uniform(-lump, lump)
    place(bm, v, loc, size)


def drum(bm, loc, r, h, r2=None, seg=14, rz=0.0, rx=0.0):
    v = bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)["verts"]
    if not rx:
        bmesh.ops.translate(bm, verts=v, vec=(0, 0, h / 2))
    place(bm, v, loc, (1, 1, 1), rz, rx)


def gable(bm, loc, size, rz=0.0):
    """A pitched roof, its ridge along x."""
    w, d, h = size
    pts = [(-w / 2, -d / 2, 0), (w / 2, -d / 2, 0), (w / 2, d / 2, 0), (-w / 2, d / 2, 0), (-w / 2, 0, h), (w / 2, 0, h)]
    v = [bm.verts.new(p) for p in pts]
    for f in ((0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5), (3, 2, 1, 0)):
        bm.faces.new([v[i] for i in f])
    place(bm, v, loc, (1, 1, 1), rz)


def prism(bm, centre, top, bottom, k=1.0):
    ring = [(centre.x + HEX * k * math.cos(math.radians(60 * i + 30)), centre.y + HEX * k * math.sin(math.radians(60 * i + 30))) for i in range(6)]
    lo, hi = [bm.verts.new((*p, bottom)) for p in ring], [bm.verts.new((*p, top)) for p in ring]
    bm.faces.new(hi)
    bm.faces.new(lo[::-1])
    for i in range(6):
        j = (i + 1) % 6
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))


def ribbon(bm, pts, width, z, thick=0.05):
    """A flat strip along points (x, y), mitred at each."""
    left, right = [], []
    for i, p in enumerate(pts):
        a, b = pts[max(i - 1, 0)], pts[min(i + 1, len(pts) - 1)]
        d = (b - a).normalized()
        n = Vector((-d.y, d.x, 0)) * width / 2
        left.append(p + n)
        right.append(p - n)
    for i in range(len(pts) - 1):
        q = [left[i], right[i], right[i + 1], left[i + 1]]
        hi = [bm.verts.new((v.x, v.y, z)) for v in q]
        lo = [bm.verts.new((v.x, v.y, z - thick)) for v in q]
        bm.faces.new(hi)
        for k in range(4):
            j = (k + 1) % 4
            bm.faces.new((lo[k], lo[j], hi[j], hi[k]))


def curve(points, per=8):
    """Catmull-Rom through points: the roads and the railway bend rather than turn."""
    p = [points[0] * 2 - points[1]] + points + [points[-1] * 2 - points[-2]]
    out = []
    for i in range(1, len(p) - 2):
        for s in range(per):
            t = s / per
            out.append(0.5 * ((2 * p[i]) + (p[i + 1] - p[i - 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t * t
                              + (3 * p[i] - p[i - 1] - 3 * p[i + 1] + p[i + 2]) * t ** 3))
    return out + [points[-1]]


def lamp(coll, name, kind, loc, colour, watts, radius=0.15, aim=None, cone=None, blend=0.5, reach=None, shadow=True):
    ld = bpy.data.lights.new("BBD_" + name, kind)
    ld.color, ld.energy, ld.shadow_soft_size = colour, watts, radius
    ld.use_shadow = shadow
    if reach:
        ld.use_custom_distance, ld.cutoff_distance = True, reach
    ob = bpy.data.objects.new("BBD_" + name, ld)
    ob.location = loc
    if aim is not None:
        ob.rotation_euler = aim.to_track_quat("-Z", "Y").to_euler()
    if cone:
        ld.spot_size, ld.spot_blend = cone, blend
    coll.objects.link(ob)
    return ob


# ---------------------------------------------------------------- the board

def build(scene="night"):
    """scene: "night", "train" (the goods train on the line) or "blast" (the bridge going up)."""
    clear()
    _mats.clear()
    m, terrain, types = read(MAP), read("terrain.json")["types"], read("enemies.json")["types"]
    cells = load_cells(m)
    rng = random.Random(SEED)
    land, dress, pieces, lights = (collection(n) for n in ("Ground", "Dressing", "Pieces", "Light"))
    bridge = [tuple(h) for o in m["objectives"] if o["id"] == "bridge" for h in o["hexes"]]
    exchange = [tuple(h) for o in m["objectives"] if o["id"] == "exchange" for h in o["hexes"]]
    line = rail_path(m, cells)
    for h, t in list(cells.items()):      # the railway goes through the ridge in a cutting
        if t == "ridge" and min((p - at(*h)).length for p, _ in along(line, 0.5)) < HEX * 0.8:
            cells[h] = "field"
    ground_z = {h: max(GROUND.get(t, (PAPER, 0.0))[1], 0.0) for h, t in cells.items()}

    def links(h, kinds):
        return [n for n in ((h[0] + a, h[1] + b) for a, b in NEIGHBOURS) if cells.get(n) in kinds]

    build_ground(land, cells)
    build_water(land, cells)
    build_roads(land, cells, links, {h for h, t in cells.items() if t == "track" and h[1] == m["railway"][-1][1]})
    build_railway(land, line, bridge)
    build_bridge(dress, bridge, blown=scene == "blast")
    build_growth(dress, cells, links, rng)
    build_places(dress, lights, cells, exchange, rng)

    stick = STICK_BLAST if scene == "blast" else STICK
    for i, h in enumerate(stick):
        trooper(pieces, at(*h, ground_z[h]), i)
    for e in m["enemies"]:
        here, facing, seen = vision(load_cells(m), terrain, types, e)
        garrison(pieces, lights, at(*here, ground_z[here]), facing, e, seen, ground_z, cells)
    if scene == "train":
        build_train(dress, lights, line)
    if scene == "blast":
        build_blast(dress, lights, bridge, rng)

    key = lamp(lights, "key", "SUN", (0, 0, 40), (1, 1, 1), 1.0)
    key.data.angle = math.radians(1.2)
    # A soft bounce from the player's side, casting nothing, so what faces him is never a black shape.
    lamp(lights, "bounce", "SUN", (0, 0, 40), (1, 1, 1), 1.0, aim=Vector((-0.25, 0.8, -0.62)), shadow=False)
    build_table(land)
    build_camera(lights, cells)
    setup_render()
    return "built " + scene


def build_ground(coll, cells):
    by = {}
    for h, t in cells.items():
        if t in WET:
            continue
        colour, z = GROUND.get(t, (PAPER, 0.0))
        near_made = any(cells.get((h[0] + a, h[1] + b)) in WET | {"track"} for a, b in NEIGHBOURS)
        # As printed: land by a road or the water is left paler, the rest is meadow.
        name = "pale" if t == "field" and near_made else t
        colour = rgb("#DCD9B4") if name == "pale" else colour
        by.setdefault(name, (colour, z, []))[2].append(h)
    for name, (colour, z, hexes) in by.items():
        bm = bmesh.new()
        for h in hexes:
            prism(bm, at(*h), z, -BASE, 0.988)
        obj(coll, "ground_" + name, bm, printed("ground_" + name, colour), line=0)
    # What shows between the tiles is the printed grid line.
    bm = bmesh.new()
    for h, t in cells.items():
        z = GROUND.get(t, (PAPER, 0.0))[1]
        if t not in WET:
            prism(bm, at(*h), z - 0.05, -BASE - 0.02, 1.001)
    obj(coll, "grid", bm, printed("grid", rgb("#7F8A68"), dots=0), line=0)


def build_water(coll, cells):
    bm = bmesh.new()
    for h, t in cells.items():
        if t in WET:
            prism(bm, at(*h), WATER, -BASE - 0.02, 1.0)
    obj(coll, "water", bm, water(), line=0)
    # The bank's ink line, along every edge where water meets land.
    bm = bmesh.new()
    for h, t in cells.items():
        if t not in WET:
            continue
        for a, b in NEIGHBOURS:
            n = (h[0] + a, h[1] + b)
            if n in cells and cells[n] not in WET:
                d = at(a, b)
                mid = at(*h) + d / 2
                z = max(GROUND.get(cells[n], (PAPER, 0))[1], -0.15)
                box(bm, Vector((mid.x, mid.y, z - 0.02)), (0.16, HEX + 0.12, 0.06), math.atan2(d.y, d.x))
    obj(coll, "banks", bm, glow("bankline", tuple(c * 0.8 for c in INK), 1.0), line=0)


def build_roads(coll, cells, links, on_rail):
    runs = []

    def ways(h):      # not along the railway's own hexes
        return [n for n in links(h, {"track", "lock"}) if not (h in on_rail and n in on_rail)]
    # Where two of them could carry a road over the line, only the one that joins both sides does.
    spare = {h for h in on_rail if any(len(ways(n)) > len(ways(h)) for n in on_rail if distance(h, n) == 1)}
    for h in cells:
        if cells[h] != "track" or h in spare:
            continue
        c, near = at(*h), [at(*n) for n in ways(h) if n not in spare]
        mids = [(c + n) / 2 for n in near]
        off = [c + at(a, b) / 2 for a, b in NEIGHBOURS if (h[0] + a, h[1] + b) not in cells]
        if len(mids) == 1 and off:      # a road that meets the edge runs off it
            mids.append(min(off, key=lambda e: (e - c).normalized().dot((mids[0] - c).normalized())))
        if len(mids) == 2:
            runs.append([(1 - t) ** 2 * mids[0] + 2 * t * (1 - t) * c + t * t * mids[1] for t in (i / 8 for i in range(9))])
        else:
            runs += [[c, e] for e in mids]
    for width, z, colour, name in ((1.75, 0.035, INK, "road_edge"), (1.45, 0.06, PAPER, "road")):
        bm = bmesh.new()
        for run in runs:
            ribbon(bm, run, width, z)
        for p in {tuple(round(v, 3) for v in x) for run in runs for x in (run[0], run[-1])}:
            drum(bm, Vector((p[0], p[1], z - 0.05)), width / 2, 0.05, seg=20)
        obj(coll, name, bm, printed(name, colour), line=0)


def rail_path(m, cells):
    """The line from edge to edge of the board."""
    first, last = at(*m["railway"][0]), at(*m["railway"][-1])
    half = HEX * math.sqrt(3) / 2
    west = Vector((min(at(*h).x for h in cells if h[1] == 5) - half, first.y, 0))
    east = Vector((max(at(*h).x for h in cells if h[1] == 6) + half, last.y, 0))
    # France's step down a row is one gentle slope (theme.js RAIL.bend).
    a, b = at(1, 5), at(5, 6)
    ease = []
    for i in range(17):
        t = i / 16
        s = t * t * (3 - 2 * t)
        ease.append(Vector((a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * s, 0)))
    return [west] + ease + [east]


def along(path, step):
    """Points every `step` metres down a path, each with the line's direction."""
    out, carry = [], 0.0
    for a, b in zip(path, path[1:]):
        d = b - a
        while carry <= d.length:
            out.append((a + d * (carry / d.length), d.normalized()))
            carry += step
        carry -= d.length
    return out


def build_railway(land, path, bridge):
    gap = (at(*bridge[0]).x - HEX * 0.93, at(*bridge[-1]).x + HEX * 0.93)
    sides = [[p for p, _ in along(path, 0.5) if p.x < gap[0]], [p for p, _ in along(path, 0.5) if p.x > gap[1]]]
    bed = bmesh.new()
    for s in sides:
        ribbon(bed, s, 2.0, 0.16, 0.2)
    obj(land, "ballast", bed, printed("ballast", rgb("#CFC6B0")), line=0)
    ties, rails = bmesh.new(), bmesh.new()
    for p, d in along(path, 0.78):
        if gap[0] < p.x < gap[1]:
            continue
        box(ties, p + Vector((0, 0, 0.16)), (0.26, 1.7, 0.08), math.atan2(d.y, d.x))
    for s in sides:
        for off in (-0.5, 0.5):
            ribbon(rails, [p + Vector((0, off, 0)) for p in s], 0.12, 0.34, 0.1)
    obj(land, "ties", ties, printed("ties", rgb("#4A4338")), line=0)
    obj(land, "rails", rails, printed("rails", rgb("#23231F")), line=0)


def build_bridge(coll, bridge, blown):
    a, b = at(*bridge[0]), at(*bridge[-1])
    x0, x1, y = a.x - HEX * 0.95, b.x + HEX * 0.95, a.y
    steel, deck, stone = printed("steel", rgb("#3F4A52")), printed("deck", rgb("#8C8168")), printed("pier", rgb("#CDBFA3"))
    bm = bmesh.new()
    for x in (x0 + 1.2, a.x + (b.x - a.x) * 0.34, a.x + (b.x - a.x) * 0.66, x1 - 1.2):
        box(bm, Vector((x, y, -BASE)), (1.1, 3.6, BASE + 0.35))
    obj(coll, "piers", bm, stone)
    n, span = 6, (x1 - x0) / 6
    d_bm, s_bm = bmesh.new(), bmesh.new()
    for i in range(n):
        if blown and i in (2, 3):
            continue
        xa, xm = x0 + span * i, x0 + span * (i + 0.5)
        box(d_bm, Vector((xm, y, 0.35)), (span * 0.99, 3.1, 0.22))
        for side in (-1.55, 1.55):
            box(s_bm, Vector((xm, y + side, 0.5)), (span, 0.2, 0.22))
            box(s_bm, Vector((xm, y + side, 1.9)), (span, 0.2, 0.22))
            box(s_bm, Vector((xa, y + side, 0.5)), (0.2, 0.2, 1.6))
            for s in (-1, 1):
                v = bmesh.ops.create_cube(s_bm, size=1)["verts"]
                tilt = math.atan2(1.3, span) * s
                mtx = Matrix.Translation((xm, y + side, 1.25)) @ Matrix.Rotation(-tilt, 4, "Y") @ Matrix.Diagonal((math.hypot(span, 1.3), 0.12, 0.14, 1))
                bmesh.ops.transform(s_bm, matrix=mtx, verts=v)
        for off in (-0.5, 0.5):
            box(s_bm, Vector((xm, y + off, 0.57)), (span, 0.12, 0.1))
    if blown:   # the broken spans, hanging into the canal
        for i, (dx, tilt) in enumerate(((-span * 0.55, 0.62), (span * 0.55, -0.5))):
            v = bmesh.ops.create_cube(d_bm, size=1)["verts"]
            mtx = Matrix.Translation((x0 + span * 3 + dx, y, -0.15)) @ Matrix.Rotation(tilt, 4, "Y") @ Matrix.Diagonal((span, 3.0, 0.22, 1))
            bmesh.ops.transform(d_bm, matrix=mtx, verts=v)
    obj(coll, "deck", d_bm, deck)
    obj(coll, "truss", s_bm, steel, line=0.04)


def build_growth(coll, cells, links, rng):
    leaf, lit, trunk = printed("leaf", LEAF), printed("leaf_lit", LEAF_LIT), printed("trunk", rgb("#5A4A36"))
    hedge, hedge2, crowns, crowns2, stems, reeds, tufts = (bmesh.new() for _ in range(7))
    done = set()
    for h, t in cells.items():
        p = at(*h)
        if t == "hedgerow":
            near = links(h, {"hedgerow"})
            runs = [at(*n) for n in near if (n, h) not in done]
            done.update((h, n) for n in near)
            if not near:
                runs = [p + Vector((HEX * 0.9, 0, 0))]
            for b in runs:
                d = b - p
                k = int(d.length / 0.62)
                for i in range(k):
                    c = p + d * (i / k) + Vector((rng.uniform(-.12, .12), rng.uniform(-.12, .12), 0.5))
                    s = rng.uniform(1.05, 1.4)
                    ball(hedge if rng.random() < 0.7 else hedge2, c, (s, s, s * 1.05), 2, 0.05, rng)
        elif t == "wood":
            for i in range(6):
                a = i * math.pi / 3 + rng.uniform(-.3, .3)
                rad = 1.75 if i else 0.0
                c = p + Vector((rad * math.cos(a), rad * math.sin(a), 0))
                s = rng.uniform(2.1, 2.7)
                top = rng.uniform(1.9, 2.8)
                drum(stems, c, 0.16, top, seg=6)
                bm = crowns if rng.random() < 0.65 else crowns2
                ball(bm, c + Vector((0, 0, top)), (s, s, s * 0.85), 2, 0.05, rng)
                ball(bm, c + Vector((s * .22, -s * .22, top + s * .18)), (s * .7, s * .7, s * .6), 2, 0.05, rng)
        elif t == "orchard":
            for dx in (-1.25, 1.25):
                for dy in (-0.95, 0.95):
                    c = p + Vector((dx, dy, 0))
                    drum(stems, c, 0.1, 0.9, seg=6)
                    ball(crowns2, c + Vector((0, 0, 1.2)), (1.25, 1.25, 1.15), 2, 0.05, rng)
        elif t == "marsh":
            for _ in range(6):
                c = p + Vector((rng.uniform(-1.9, 1.9), rng.uniform(-1.6, 1.6), -0.15))
                for k in range(4):
                    drum(reeds, c + Vector((0.13 * (k - 1.5), 0, 0)), 0.05, rng.uniform(.5, .9), 0.01, 4)
        elif t == "field" and rng.random() < 0.3:
            c = p + Vector((rng.uniform(-1.5, 1.5), rng.uniform(-1.2, 1.2), 0))
            for k in range(3):
                drum(tufts, c + Vector((0.14 * (k - 1), 0, 0)), 0.05, rng.uniform(.25, .4), 0.01, 4)
    for name, bm, mt in (("hedge", hedge, leaf), ("hedge2", hedge2, lit), ("crowns", crowns, leaf), ("crowns2", crowns2, lit)):
        obj(coll, name, bm, mt, line=0.07, smooth=True)
    obj(coll, "stems", stems, trunk, line=0)
    obj(coll, "reeds", reeds, printed("reed", rgb("#5F6B4B")), line=0)
    obj(coll, "tufts", tufts, printed("tuft", rgb("#7C8A5E")), line=0)


def house(walls, roofs, windows, p, w, d, h, rz=0.0):
    box(walls, p, (w, d, h), rz)
    gable(roofs, p + Vector((0, 0, h)), (w + 0.4, d + 0.5, d * 0.55), rz)
    n = max(2, int(w / 1.1))
    for i in range(n):
        x = (i - (n - 1) / 2) * w / n
        off = Matrix.Rotation(rz, 4, "Z") @ Vector((x, -d / 2 - 0.02, h * 0.42))
        box(windows, p + off, (0.38, 0.06, 0.55), rz)


def build_places(coll, lights, cells, exchange, rng):
    walls, red, slate, win, misc = (bmesh.new() for _ in range(5))
    for h, t in cells.items():
        p = at(*h)
        if t == "farmhouse" and h not in exchange:
            house(walls, red, win, p + Vector((-0.4, 0.4, 0)), 3.0, 2.0, 1.7)
            house(walls, red, win, p + Vector((1.5, -0.7, 0)), 1.5, 1.4, 1.1)
            lamp(lights, f"window_{h[0]}_{h[1]}", "POINT", p + Vector((-0.4, -1.6, 0.9)), LAMP, 45, 0.2, reach=7)
        elif t == "emplacement":
            for k in range(9):
                a = (k + 0.5) * 2 * math.pi / 10 - 0.9
                for z, sc in ((0, 1.0), (0.32, 0.92)):
                    box(misc, p + Vector((1.75 * math.cos(a), 1.75 * math.sin(a), z)), (0.55, 1.0 * sc, 0.34), a)
        elif t == "lock":
            box(misc, p + Vector((0, 0, -0.5)), (HEX * 1.8, 0.5, 0.75))
            box(misc, p + Vector((0, 0, 0.2)), (HEX * 1.8, 0.9, 0.12))
    if exchange:   # the exchange, blue-roofed, with the church beside it
        c = sum((at(*h) for h in exchange), Vector()) / len(exchange)
        house(walls, slate, win, c + Vector((1.2, 0.2, 0)), 4.8, 2.9, 2.9)
        house(walls, slate, win, c + Vector((-2.6, -0.6, 0)), 2.6, 1.8, 1.7)
        box(walls, c + Vector((-4.3, -0.6, 0)), (1.4, 1.4, 3.1))
        drum(slate, c + Vector((-4.3, -0.6, 3.1)), 1.15, 2.7, 0.02, 4, math.radians(45))
        lamp(lights, "window_exchange", "POINT", c + Vector((1.2, -2.4, 1.2)), LAMP, 90, 0.3, reach=9)
        lamp(lights, "window_church", "POINT", c + Vector((-2.8, -2.4, 0.9)), LAMP, 35, 0.3, reach=6)
        poles = bmesh.new()
        for q, r in ((13, 1), (15, 2), (14, 4)):
            p = at(q, r)
            drum(poles, p, 0.1, 3.0, seg=6)
            box(poles, p + Vector((0, 0, 2.6)), (1.2, 0.12, 0.12))
        obj(coll, "poles", poles, printed("pole", rgb("#4A3E2E")), line=0.04)
    depot = [h for h, t in cells.items() if t == "depot"]
    drums, net, tank = bmesh.new(), bmesh.new(), bmesh.new()
    for i, h in enumerate(depot):
        p = at(*h)
        if i == 0:
            for a in range(4):
                for b in range(3):
                    drum(drums, p + Vector(((a - 1.5) * 0.85, (b - 1) * 0.85, 0)), 0.34, 0.95, seg=12)
        elif i == 1:
            box(net, p, (3.0, 2.4, 1.0), 0.1)
            box(net, p + Vector((0.2, 0.1, 1.0)), (2.0, 1.6, 0.55), 0.1)
        else:
            drum(tank, p + Vector((0, 0, 0.95)), 0.75, 3.4, seg=18, rz=math.pi / 2, rx=math.pi / 2)
            box(tank, p, (3.0, 1.0, 0.3))
    obj(coll, "walls", walls, printed("wall", rgb("#EADDC2")))
    obj(coll, "roofs_red", red, printed("roof_red", rgb("#A93A34")))
    obj(coll, "roofs_blue", slate, printed("roof_blue", rgb("#3F6088")))
    obj(coll, "windows", win, glow("window", (1.0, 0.68, 0.30), 2.6), line=0.03)
    obj(coll, "sandbags", misc, printed("sandbag", rgb("#BFA77A")))
    obj(coll, "drums", drums, printed("drum", GREEN))
    obj(coll, "net", net, printed("net", rgb("#7D7A52")))
    obj(coll, "tank", tank, printed("tank", rgb("#6A6B5C")))


# ---------------------------------------------------------------- pieces

def figure(bm_body, bm_helm, bm_face, bm_gun, p, facing, k=PIECE, crouch=1.0):
    side = Vector((-facing.y, facing.x, 0))
    h = k * crouch
    for s in (-0.13, 0.13):
        drum(bm_body, p + side * s * k, 0.12 * k, 0.75 * h, 0.14 * k, 8)
    drum(bm_body, p + Vector((0, 0, 0.7 * h)), 0.30 * k, 0.68 * h, 0.23 * k, 10)
    ball(bm_face, p + Vector((0, 0, 1.52 * h)) + facing * 0.03 * k, (0.30 * k,) * 3, 2)
    ball(bm_helm, p + Vector((0, 0, 1.62 * h)), (0.44 * k, 0.44 * k, 0.32 * k), 2)
    box(bm_gun, p + Vector((0, 0, 1.0 * h)) + facing * 0.32 * k, (0.75 * k, 0.07 * k, 0.09 * k), math.atan2(facing.y, facing.x))


def stand(coll, name, p, colour, rim, r=1.4):
    """The counter he stands on: a chit, in the colour his side's counters are printed."""
    bm = bmesh.new()
    drum(bm, p, r, 0.16, seg=28)
    obj(coll, "chit_" + name, bm, printed("rim_" + name.split("_")[0] + str(rim), rim), line=0.05)
    bm = bmesh.new()
    drum(bm, p + Vector((0, 0, 0.14)), r - 0.14, 0.06, seg=28)
    obj(coll, "chittop_" + name, bm, printed("chit_" + name.split("_")[0] + str(colour), colour), line=0)
    return p + Vector((0, 0, 0.2))


def figures(coll, name, places, smock, helmet):
    body, helm, face, gun = (bmesh.new() for _ in range(4))
    for p, f, crouch in places:
        figure(body, helm, face, gun, p, f, crouch=crouch)
    side = name.split("_")[0]
    obj(coll, "body_" + name, body, printed("smock_" + side, smock), line=0.045, smooth=True)
    obj(coll, "helm_" + name, helm, printed("helm_" + side, helmet), line=0.045, smooth=True)
    obj(coll, "face_" + name, face, printed("face", rgb("#E0B48C")), line=0.03, smooth=True)
    obj(coll, "gun_" + name, gun, printed("gun", rgb("#2A2A26")), line=0)


def trooper(coll, p, i):
    top = stand(coll, f"ours_{i}", p, GREEN, LEADER if i == 0 else PAPER)
    figures(coll, f"ours_{i}", [(top, Vector((1, 0.15 * (i % 3 - 1), 0)).normalized(), 0.9)], rgb("#C2B47E"), rgb("#8E9C60"))


def garrison(coll, lights, p, facing, enemy, seen, ground_z, cells):
    name = "enemy_" + enemy["id"]
    top = stand(coll, name, p, rgb("#34342F"), RED)
    side = Vector((-facing.y, facing.x, 0))
    pair = [(top, facing, 1.0)] if enemy["type"] == "sentry" else [(top + side * 0.45, facing, 1.0), (top - side * 0.45, facing, 1.0)]
    figures(coll, name, pair, rgb("#A3B0AC"), rgb("#76837E"))
    # The torch. The light on the ground is exactly the hexes he sees, no more;
    # the lamp itself only models what stands in the beam.
    hand = top + facing * 0.75 + Vector((0, 0, 1.35))
    reach = max([(at(*h) - p).length for h in seen], default=HEX) + HEX
    lamp(lights, "torch_" + enemy["id"], "SPOT", hand, TORCH, 420, 0.08, aim=facing * 5 + Vector((0, 0, -1.0)), cone=math.radians(92), blend=0.6, reach=reach)
    bulb = bmesh.new()
    ball(bulb, hand, (0.3, 0.3, 0.3), 2)
    obj(coll, "bulb_" + enemy["id"], bulb, glow("bulb", (1.0, 0.88, 0.6), 9.0), line=0)
    if seen:
        beam(coll, enemy["id"], p, seen, cells, reach)


def beam(coll, name, origin, seen, cells, reach):
    bm = bmesh.new()
    n = 8
    for h in seen:
        c = at(*h)
        z = GROUND.get(cells[h], (PAPER, 0.0))[1] + 0.09
        ring = [c + Vector((HEX * math.cos(math.radians(60 * i + 30)), HEX * math.sin(math.radians(60 * i + 30)), 0)) for i in range(6)]
        for i in range(6):     # each sixth cut fine, so the fall-off is smooth
            a, b = ring[i], ring[(i + 1) % 6]
            grid = {}
            for u in range(n + 1):
                for v in range(n + 1 - u):
                    q = c + (a - c) * (u / n) + (b - c) * (v / n)
                    grid[u, v] = bm.verts.new((q.x, q.y, z))
            for u in range(n):
                for v in range(n - u):
                    bm.faces.new((grid[u, v], grid[u + 1, v], grid[u, v + 1]))
                    if u + v < n - 1:
                        bm.faces.new((grid[u + 1, v], grid[u + 1, v + 1], grid[u, v + 1]))
    ob = obj(coll, "beam_" + name, bm, light_pool(), line=0)
    ob.visible_shadow = False
    me = ob.data
    col = me.color_attributes.new("beam", "FLOAT_COLOR", "POINT")
    wet = GROUND["canal"][1] + 0.1
    for i, v in enumerate(me.vertices):
        d = (Vector((v.co.x, v.co.y, 0)) - Vector((origin.x, origin.y, 0))).length / reach
        k = 0.07 + 0.62 * max(0.0, 1 - d) ** 1.7
        k *= 0.5 if v.co.z < wet else 1.0
        col.data[i].color = (TORCH[0] * k, TORCH[1] * k, TORCH[2] * k, 1)
    # Its edge, so where his sight ends is never a guess.
    edge = bmesh.new()
    inside = set(seen)
    for h in seen:
        for a, b in NEIGHBOURS:
            if (h[0] + a, h[1] + b) not in inside:
                d = at(a, b)
                mid = at(*h) + d * 0.485
                z = GROUND.get(cells[h], (PAPER, 0.0))[1] + 0.1
                box(edge, Vector((mid.x, mid.y, z)), (0.1, HEX * 0.98, 0.02), math.atan2(d.y, d.x))
    e = obj(coll, "beamedge_" + name, edge, glow("beamedge", (1.0, 0.84, 0.5), 0.85), line=0)
    e.visible_shadow = False


# ---------------------------------------------------------------- the goods train, the blast

def build_train(coll, lights, line):
    path = along(line, 0.1)
    head = min(range(len(path)), key=lambda i: (path[i][0] - at(*TRAIN_HEAD)).length)
    gap = round(HEX * math.sqrt(3) / 0.1)      # a car to a hex
    body, blue, trim, wheels = (bmesh.new() for _ in range(4))
    for i in range(TRAIN_CARS):
        p, d = path[max(0, head - i * gap)]
        rz = math.atan2(d.y, d.x)
        z = Vector((0, 0, 0.55))
        for k in (-1.6, -0.6, 0.6, 1.6):
            box(wheels, p + d * k + Vector((0, 0, 0.3)), (0.7, 1.5, 0.5), rz)
        if i == 0:
            drum(wheels, p + d * 0.5 + Vector((0, 0, 1.45)), 0.72, 3.4, seg=16, rz=rz + math.pi / 2, rx=math.pi / 2)
            drum(wheels, p + d * 1.7 + Vector((0, 0, 2.0)), 0.24, 0.8, 0.3, 10)
            box(blue, p - d * 1.6 + z, (1.5, 1.8, 2.0), rz)
            nose = p + d * 2.35 + Vector((0, 0, 1.75))
            bulb = bmesh.new()
            ball(bulb, nose, (0.5, 0.5, 0.5), 2)
            obj(coll, "headlamp", bulb, glow("headlamp", (1.0, 0.93, 0.75), 14), line=0)
            lamp(lights, "headlamp", "SPOT", nose + d * 0.3, (1.0, 0.9, 0.7), 9000, 0.15, aim=d * 6 + Vector((0, 0, -0.75)), cone=math.radians(38), blend=0.7, reach=34)
        else:
            box(body, p + z, (4.3, 1.8, 1.7), rz)
            box(trim, p + z + Vector((0, 0, 1.7)), (4.45, 1.95, 0.16), rz)
    obj(coll, "wagons", body, printed("wagon", GREEN))
    obj(coll, "cab", blue, printed("cab", BLUE))
    obj(coll, "wagontrim", trim, printed("trim", PAPER))
    obj(coll, "engine", wheels, printed("engine", rgb("#2E2E2A")), line=0.04)


def build_blast(coll, lights, bridge, rng):
    c = at(*bridge[1], 1.2)
    core, flame, smoke, junk = (bmesh.new() for _ in range(4))
    for _ in range(26):
        d = Vector((rng.gauss(0, 1), rng.gauss(0, .7), abs(rng.gauss(0.5, .8)))).normalized()
        s = rng.uniform(1.7, 3.0)
        ball(flame, c + Vector((d.x * 3.2, d.y * 1.8, d.z * 4.0)), (s, s, s), 2, 0.07, rng)
    for _ in range(11):
        d = Vector((rng.gauss(0, 1), rng.gauss(0, .5), abs(rng.gauss(0.4, .7)))).normalized()
        s = rng.uniform(1.3, 2.1)
        ball(core, c + Vector((d.x * 2.0, d.y * 1.2 - 2.1, d.z * 2.6)), (s, s, s), 2, 0.07, rng)
    for i in range(34):
        up = rng.uniform(4.5, 12.0)
        a, rad = rng.uniform(0, 2 * math.pi), rng.uniform(0.3, 1.6 + up * 0.22)
        s = rng.uniform(2.2, 3.4) + up * 0.08
        ball(smoke, c + Vector((rad * math.cos(a) + up * 0.12, rad * math.sin(a) + 1.6, up)), (s, s, s * .9), 2, 0.07, rng)
    obj(coll, "fire", flame, glow("fire", (1.0, 0.20, 0.025), 1.0), line=0.08, smooth=True)
    obj(coll, "firecore", core, glow("core", (1.0, 0.62, 0.16), 1.25), line=0, smooth=True)
    obj(coll, "smoke", smoke, printed("smoke", rgb("#7A7268")), line=0.09, smooth=True)
    sparks = bmesh.new()
    for _ in range(170):      # sparks thrown out, each a streak along its own flight
        a, lift = rng.uniform(0, 2 * math.pi), rng.uniform(0.15, 1.25)
        v = Vector((math.cos(a) * math.cos(lift), math.sin(a) * math.cos(lift), math.sin(lift)))
        far = rng.uniform(4.0, 13.5)
        p = c + v * far - Vector((0, 0, 0.020 * far * far))
        if p.z < 0.2:
            continue
        along_v = (v - Vector((0, 0, 0.04 * far))).normalized()
        q = bmesh.ops.create_cube(sparks, size=1)["verts"]
        mtx = Matrix.Translation(p) @ along_v.to_track_quat("X", "Z").to_matrix().to_4x4() @ Matrix.Diagonal((rng.uniform(.3, 1.0), .05, .05, 1))
        bmesh.ops.transform(sparks, matrix=mtx, verts=q)
    obj(coll, "sparks", sparks, glow("spark", (1.0, 0.50, 0.14), 3.2), line=0)
    for _ in range(26):
        a, far = rng.uniform(0, 2 * math.pi), rng.uniform(3, 8)
        s = rng.uniform(.2, .6)
        box(junk, c + Vector((far * math.cos(a), far * math.sin(a) * .8, rng.uniform(.5, 6))), (s * 2, s * .5, s * .4), rng.uniform(0, 3), rng.uniform(0, 3))
    obj(coll, "debris", junk, printed("debris", rgb("#3B362E")), line=0.03)
    lamp(lights, "blast_low", "POINT", c + Vector((0, -0.5, 8.0)), (1.0, 0.33, 0.07), 19000, 1.6, reach=60)
    lamp(lights, "blast_high", "POINT", c + Vector((0, -3.0, 15.0)), (1.0, 0.40, 0.11), 12000, 2.0, reach=70)


# ---------------------------------------------------------------- the night's light, camera, render

# night (0 = turn 1, 1 = the last turn) -> the key light and the sky. The moon
# stands high in the north-west, so shadows fall down and to the right, as the
# paper board prints them, and the water between it and the camera shines.
#        night  key colour          power  azim  elev   sky fill               power  table               lamps  shimmer
HOURS = [
    (0.0, (0.78, 0.89, 1.00), 2.10, 322, 46, (0.36, 0.50, 0.84), 0.22, (0.010, 0.018, 0.042), 1.00, 1.7),
    (0.6, (0.86, 0.91, 1.00), 1.50, 305, 34, (0.56, 0.62, 0.80), 0.32, (0.045, 0.058, 0.090), 0.95, 1.1),
    (0.7, (1.00, 0.66, 0.52), 1.10, 80, 9, (0.66, 0.60, 0.72), 0.40, (0.090, 0.085, 0.110), 0.70, 0.8),
    (0.93, (1.00, 0.74, 0.46), 3.40, 78, 20, (0.64, 0.62, 0.74), 0.34, (0.200, 0.150, 0.125), 0.40, 1.0),
    (1.0, (1.00, 0.82, 0.58), 3.60, 80, 26, (0.70, 0.68, 0.76), 0.40, (0.260, 0.210, 0.170), 0.15, 0.9),
]
_full = {}


def lerp(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b)) if isinstance(a, tuple) else a + (b - a) * t


def set_night(t):
    t = max(0.0, min(1.0, t))
    a = max((h for h in HOURS if h[0] <= t), key=lambda h: h[0])
    b = min((h for h in HOURS if h[0] >= t), key=lambda h: h[0])
    u = 0 if a is b else (t - a[0]) / (b[0] - a[0])
    _, colour, power, az, el, fill, fill_power, table, lamps, shimmer = [lerp(x, y, u) for x, y in zip(a, b)]
    key = bpy.data.objects["BBD_key"]
    key.data.color, key.data.energy = colour, power
    az, el = math.radians(az), math.radians(el)
    sun_at = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
    key.rotation_euler = (-sun_at).to_track_quat("-Z", "Y").to_euler()
    bounce = bpy.data.objects["BBD_bounce"].data
    bounce.color, bounce.energy = fill, fill_power * 2.4
    world = bpy.context.scene.world or bpy.data.worlds.new("BBD_world")
    bpy.context.scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
    bg.inputs[0].default_value, bg.inputs[1].default_value = (*fill, 1), fill_power
    nodes = _mats["table"].node_tree.nodes
    next(n for n in nodes if n.type == "EMISSION").inputs["Color"].default_value = (*table, 1)
    _mats["water"].node_tree.nodes["shimmer"].outputs[0].default_value = shimmer
    for ob in bpy.data.objects:
        if ob.type == "LIGHT" and ob.name.startswith(("BBD_window", "BBD_torch", "BBD_headlamp")):
            full = _full.setdefault(ob.name, ob.data.energy)
            ob.data.energy = full * lamps
    _mats["pool"].node_tree.nodes["power"].outputs[0].default_value = 0.45 + 0.55 * lamps
    return t


def build_table(coll):
    bm = bmesh.new()
    box(bm, Vector((45, -27, -BASE - 2.1)), (900, 900, 2.0))
    obj(coll, "table", bm, glow("table", (0.02, 0.03, 0.06), 1.0), line=0)


def build_camera(coll, cells):
    """From the south, 38 degrees above the board, a long lens: perspective (the operator's, 20 Dec 2026)."""
    pts = [at(*h) for h in cells]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), 0))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), 0))
    centre, width = (lo + hi) / 2 + Vector((0, -0.8, 0)), hi.x - lo.x
    elev, lens = math.radians(38), 85
    cam = bpy.data.cameras.new("BBD_camera")
    cam.lens, cam.clip_end = lens, 2000
    ob = bpy.data.objects.new("BBD_camera", cam)
    dist = width * 0.588 / math.tan(math.atan(18 / lens))
    ob.location = centre + Vector((0, -dist * math.cos(elev), dist * math.sin(elev)))
    ob.rotation_euler = (math.pi / 2 - elev, 0, 0)
    coll.objects.link(ob)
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
    sc.view_settings.view_transform = "Standard"     # the spot colours as they are, not a film curve
    if hasattr(sc, "eevee"):
        sc.eevee.taa_render_samples = 48
    bloom(sc)


def bloom(sc):
    """A soft glow round the lamps and the fire. In the game this is glow sprites, or an add-on to ask for."""
    if not hasattr(sc, "compositing_node_group"):
        return
    t = bpy.data.node_groups.get("BBD_grade") or bpy.data.node_groups.new("BBD_grade", "CompositorNodeTree")
    t.nodes.clear()
    if not t.interface.items_tree:
        t.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    src, g, out = t.nodes.new("CompositorNodeRLayers"), t.nodes.new("CompositorNodeGlare"), t.nodes.new("NodeGroupOutput")
    for key, value in (("Type", "Bloom"), ("Threshold", 1.15), ("Strength", 0.4), ("Size", 0.45)):
        if key in g.inputs:
            g.inputs[key].default_value = value
    t.links.new(src.outputs["Image"], g.inputs["Image"])
    t.links.new(g.outputs["Image"], out.inputs[0])
    sc.compositing_node_group = t


# name, scene, how far through the night. France's night is 16 turns: turn n is (n - 1) / 15.
STILLS = [("turn01_moonlight", "night", 0.0), ("turn05_blast", "blast", 4 / 15), ("turn10_train", "train", 0.6), ("turn15_firstlight", "night", 14 / 15)]


def render_stills(folder, only=None, scale=100):
    os.makedirs(folder, exist_ok=True)
    out = []
    for name, scene, t in STILLS:
        if only and only not in name:
            continue
        _full.clear()
        build(scene)
        set_night(t)
        sc = bpy.context.scene
        sc.render.resolution_percentage = scale
        sc.render.filepath = os.path.join(folder, f"{name}.png")
        bpy.ops.render.render(write_still=True)
        out.append(sc.render.filepath)
    return out


if __name__ == "__main__" or "REPO" in globals():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []

    def option(flag, fallback=None):
        return argv[argv.index(flag) + 1] if flag in argv else fallback

    if "--stills" in argv:
        folder = option("--stills")
        print(render_stills(folder if os.path.isabs(folder) else os.path.join(REPO, folder), option("--only"), int(option("--scale", 100))))
    elif "--vision" in argv:     # each enemy's hexes, to check this copy against the game's own
        m, cells = read(MAP), load_cells(read(MAP))
        print("VISION " + json.dumps({e["id"]: sorted(f"{q},{r}" for q, r in vision(cells, read("terrain.json")["types"], read("enemies.json")["types"], e)[2]) for e in m["enemies"]}))
    else:
        print(build())
        set_night(0.0)
