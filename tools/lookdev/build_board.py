"""
Burn by Dawn - look-dev board builder (ART-ISO.md, phase I0).

Builds a 3/4 diorama of France in Blender, straight from the game's own data
(data/map.json, terrain.json, enemies.json), so the look-dev frames sit on the
real board. It settles the look the iso view aims at: simple inked models in
soft pastels on finely chamfered hexes, under a bright full moon, the garrison's torchlight, the blast.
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
from mathutils import Matrix, Vector, kdtree, noise

REPO = globals().get("REPO") or os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MAP = globals().get("MAP", "map.json")

HEX = 3.0          # hex circumradius in metres (diorama scale)
BASE = 1.7         # thickness of the board under ground level
WATER = -1.05      # the water's surface, below the bank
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
# The land's: the print's pastels, leaning a little toward the real thing.
LEAVES = [rgb("#7A8C62"), rgb("#87986E"), rgb("#70825B")]
HEDGE, EARTH, DIRT, RUT = rgb("#71835A"), rgb("#8E7C63"), rgb("#CDB78F"), rgb("#B49E77")
CANAL = rgb("#4C6B80")
TORCH = (1.0, 0.80, 0.42)                              # a torch's straw yellow
LAMP = (1.0, 0.66, 0.30)                               # windows, lanterns

# terrain id -> (ground colour, the second colour it is patched with, art height, how much it rolls).
GROUND = {
    "field": ("#C1CA9D", "#B9C394", 0.0, 1.0), "pale": ("#D3D2AC", "#CACB9F", 0.0, 1.0), "track": ("#D9D3B2", "#D0CCA6", 0.0, 0.6),
    "hedgerow": ("#BDC698", "#B4BE8E", 0.0, 0.9), "wood": ("#9DAA7A", "#A5A67C", 0.1, 1.0),
    "orchard": ("#BBC792", "#B2BF89", 0.0, 0.8), "marsh": ("#AFB99D", "#A3B2A0", -0.25, 0.7),
    "ridge": ("#C3BE98", "#B7B98F", 1.3, 1.2), "farmhouse": ("#DDD2B0", "#D3CDA6", 0.0, 0.15),
    "emplacement": ("#D6C59C", "#CCBF97", 0.0, 0.15), "depot": ("#D6C7A2", "#CABB97", 0.0, 0.1),
    "canal": ("#3A5E7C", None, WATER, 0.0), "bridge": ("#3A5E7C", None, WATER, 0.0), "lock": ("#3A5E7C", None, WATER, 0.0),
}
PLAIN = ("#D2CDBB", "#C8C3B1", 0.0, 0.5)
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


def printed(name, colour, dots=0.30, grain=0.05, patch=None, steps=0):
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
    if patch:      # a second flat colour laid in soft-edged patches, as a colourist would
        big = n.new("ShaderNodeTexNoise")
        big.inputs["Scale"].default_value = 0.23
        big.inputs["Detail"].default_value = 1.5
        link(geo.outputs["Position"], big.inputs["Vector"])
        two = n.new("ShaderNodeMix")
        two.data_type = "RGBA"
        two.inputs[6].default_value, two.inputs[7].default_value = (*colour, 1), (*patch, 1)
        link(math_node(t, "DIVIDE", math_node(t, "SUBTRACT", big.outputs[0], 0.42), 0.18, clamp=True), two.inputs[0])
        link(two.outputs[2], scale.inputs[1])
    if steps:      # shade in a few flat steps, soft at the edges, as a colourist lays it
        b = math_node(t, "MULTIPLY", bw.outputs[0], steps)
        part = math_node(t, "FRACT", b)
        soft = math_node(t, "DIVIDE", math_node(t, "SUBTRACT", part, 0.40), 0.20, clamp=True)
        flat = math_node(t, "DIVIDE", math_node(t, "ADD", math_node(t, "SUBTRACT", b, part), math_node(t, "ADD", soft, 0.12)), steps)
        k = math_node(t, "MULTIPLY", k, math_node(t, "DIVIDE", flat, math_node(t, "MAXIMUM", bw.outputs[0], 0.02)))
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
    """A ball, or with `lump` a soft uneven one: a crown, a puff of smoke."""
    v = bmesh.ops.create_icosphere(bm, subdivisions=max(sub, 3) if lump else sub, radius=0.5)["verts"]
    if lump:
        off = Vector((rng.uniform(-50, 50), rng.uniform(-50, 50), 0))
        for p in v:
            p.co *= 1 + lump * 2.2 * noise.noise(p.co * 3.4 + off)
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

    def links(h, kinds):
        return [n for n in ((h[0] + a, h[1] + b) for a, b in NEIGHBOURS) if cells.get(n) in kinds]

    runs = road_runs(cells, links, {h for h, t in cells.items() if t == "track" and h[1] == m["railway"][-1][1]})
    ground = Land(cells, runs, line)
    build_ground(land, ground)
    build_water(land, ground)
    build_roads(land, ground, runs)
    build_railway(land, line, bridge)
    build_bridge(dress, bridge, blown=scene == "blast")
    build_growth(dress, ground, links, rng)
    build_places(dress, lights, ground, exchange, rng)

    stick = STICK_BLAST if scene == "blast" else STICK
    for i, h in enumerate(stick):
        trooper(pieces, ground.on(*h) + Vector((0, 0, 0.16)), i)
    for e in m["enemies"]:
        here, facing, seen = vision(load_cells(m), terrain, types, e)
        garrison(pieces, lights, ground.on(*here) + Vector((0, 0, 0.16)), facing, e, seen, ground)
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


def smooth(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def level(p):
    """The land's slow roll, the same function all over the board."""
    return 0.27 * noise.noise(Vector((p.x / 8.5, p.y / 8.5, 3.1))) + 0.04 * noise.noise(Vector((p.x / 2.7, p.y / 2.7, 8.4)))


class Land:
    """The ground's height. Each hex is a tile of its own, a little higher or lower than
    the next and rolling, its edges bevelled; roads and the railway are cut level through."""
    RINGS = (0.25, 0.5, 0.68, 0.78, 0.86, 0.91, 0.947, 0.972, 1.0)
    SIDE = 6       # points along each edge

    def __init__(self, cells, roads, rail):
        self.cells = cells
        rng = random.Random(SEED + 1)
        made = {"farmhouse", "emplacement", "depot", "track"}
        self.base = {h: GROUND.get(t, PLAIN)[2] + (0 if t in WET or t in made else rng.uniform(-0.035, 0.035)) for h, t in sorted(cells.items())}
        self.roads, self.rail = self.tree(roads), self.tree([rail])

    @staticmethod
    def tree(lines):
        pts = [p for line in lines for p, _ in along(line, 0.3)]
        kd = kdtree.KDTree(len(pts))
        for i, p in enumerate(pts):
            kd.insert((p.x, p.y, 0), i)
        kd.balance()
        return kd

    def hex_at(self, p):
        r = -p.y / (HEX * 1.5)
        q = p.x / (HEX * math.sqrt(3)) - r / 2
        return min(((js_round(q) + a, js_round(r) + b) for a in (-1, 0, 1) for b in (-1, 0, 1)), key=lambda h: (at(*h) - Vector((p.x, p.y, 0))).length)

    def z(self, p, h=None):
        h = h or self.hex_at(p)
        t = self.cells.get(h)
        z = self.base.get(h, 0.0) + level(p) * GROUND.get(t, PLAIN)[3]
        flat = Vector((p.x, p.y, 0))
        w = 1 - smooth((self.roads.find(flat)[2] - 1.0) / 0.9)
        z += (level(p) * 0.6 - 0.13 - z) * w
        w = 1 - smooth((self.rail.find(flat)[2] - 1.5) / 1.1)
        return z + (-0.06 - z) * w

    def on(self, q, r):
        p = at(q, r)
        return Vector((p.x, p.y, self.z(p, (q, r))))

    def surface(self, h, s, k, f):
        """A point of hex h's top: ring s (1 is the rim), edge k, f of the way along it."""
        c = at(*h)
        corner = [Vector((math.cos(math.radians(60 * (k + i) + 30)), math.sin(math.radians(60 * (k + i) + 30)), 0)) * HEX * 0.993 for i in (0, 1)]
        p = c + (corner[0] + (corner[1] - corner[0]) * f) * s
        wet = [self.shore(h, k + i) for i in (-1, 0, 1)]
        bank = wet[1] + (((wet[0] + wet[1]) / 2 - wet[1]) * max(0, 1 - 3 * f) if f < 0.5 else ((wet[2] + wet[1]) / 2 - wet[1]) * max(0, 3 * f - 2))
        inwards, wide, deep = (1 - s) * HEX * math.sqrt(3) / 2, 0.14 + 0.55 * bank, 0.09 + 0.40 * bank
        z = self.z(p, h) - (deep * (1 - inwards / wide) ** (1 + 0.5 * bank) if inwards < wide else 0)
        return Vector((p.x, p.y, z))

    def shore(self, h, k):
        """1 where edge k of a hex meets water: the bank falls away there."""
        d = [(1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1), (1, 0)][k % 6]
        return 1.0 if self.cells.get((h[0] + d[0], h[1] + d[1])) in WET else 0.0

    def top(self, bm, h, lift=0.0):
        n = 6 * self.SIDE
        c = self.on(*h)
        mid = bm.verts.new((c.x, c.y, c.z + lift))
        last = None
        for s in self.RINGS:
            ring = [bm.verts.new(self.surface(h, s, i // self.SIDE, (i % self.SIDE) / self.SIDE) + Vector((0, 0, lift))) for i in range(n)]
            for i in range(n):
                j = (i + 1) % n
                bm.faces.new((mid, ring[i], ring[j]) if last is None else (last[i], ring[i], ring[j], last[j]))
            last = ring
        return last


def build_ground(coll, land):
    by = {}
    for h, t in land.cells.items():
        if t not in WET:
            made = any(land.cells.get((h[0] + a, h[1] + b)) in WET | {"track"} for a, b in NEIGHBOURS)
            by.setdefault("pale" if t == "field" and made else t, []).append(h)
    earth = bmesh.new()
    for t, hexes in by.items():
        colour, patch, *_ = GROUND.get(t, PLAIN)
        bm = bmesh.new()
        for h in hexes:
            rim = [v.co.copy() for v in land.top(bm, h)]
            hi = [earth.verts.new(p) for p in rim]
            lo = [earth.verts.new((p.x, p.y, -BASE)) for p in rim]
            for i in range(len(rim)):
                j = (i + 1) % len(rim)
                earth.faces.new((lo[i], lo[j], hi[j], hi[i]))
        obj(coll, "ground_" + t, bm, printed("ground_" + t, rgb(colour), patch=rgb(patch)), line=0, smooth=True)
    obj(coll, "earth", earth, printed("earth", EARTH, patch=rgb("#827059")), line=0)


def build_water(coll, land):
    bm, foam = bmesh.new(), bmesh.new()
    for h, t in land.cells.items():
        if t not in WET:
            continue
        prism(bm, at(*h), WATER, -BASE, 1.0)
        for k, (a, b) in enumerate([(1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1), (1, 0)]):
            n = (h[0] + a, h[1] + b)
            if n in land.cells and land.cells[n] not in WET:      # a pale lap of water along the bank
                d = at(a, b)
                mid = at(*h) + d * 0.478
                box(foam, Vector((mid.x, mid.y, WATER)), (0.08, HEX * 0.96, 0.02), math.atan2(d.y, d.x))
    obj(coll, "water", bm, water(), line=0)
    obj(coll, "foam", foam, printed("foam", rgb("#9DB4BC"), dots=0), line=0)


def bends(c, others):
    """A line through a hex's centre c to each neighbour it joins: bent from edge to edge, the
    straightest pair first, any third meeting it in a T."""
    mids = [(c + o) / 2 for o in others]
    if len(mids) < 2:
        return [[c + (m - c) * (i / 8) for i in range(9)] for m in mids]
    a, b = min(((x, y) for i, x in enumerate(mids) for y in mids[i + 1:]), key=lambda e: (e[0] - c).normalized().dot((e[1] - c).normalized()))
    bend = [(1 - t) ** 2 * a + 2 * t * (1 - t) * c + t * t * b for t in (i / 12 for i in range(13))]
    return [bend] + [[bend[6] + (m - bend[6]) * (i / 8) for i in range(9)] for m in mids if m is not a and m is not b]


def road_runs(cells, links, on_rail):
    def ways(h):      # not along the railway's own hexes
        return [n for n in links(h, {"track", "lock"}) if not (h in on_rail and n in on_rail)]
    # Where two of them could carry a road over the line, only the one that joins both sides does.
    spare = {h for h in on_rail if any(len(ways(n)) > len(ways(h)) for n in on_rail if distance(h, n) == 1)}
    runs = []
    for h in cells:
        if cells[h] != "track" or h in spare:
            continue
        c, near = at(*h), [at(*n) for n in ways(h) if n not in spare]
        off = [c + at(a, b) for a, b in NEIGHBOURS if (h[0] + a, h[1] + b) not in cells]
        if len(near) == 1 and off:      # a road that meets the edge runs off it
            near.append(min(off, key=lambda e: (e - c).normalized().dot((near[0] - c).normalized())))
        runs += bends(c, near)
    return runs


def swath(bm, run, profile, height):
    """A strip along a run with a shaped cross-section: [(offset, rise)], laid at height(p)."""
    rows = []
    for i, p in enumerate(run):
        d = (run[min(i + 1, len(run) - 1)] - run[max(i - 1, 0)]).normalized()
        side = Vector((-d.y, d.x, 0))
        z = height(p)
        rows.append([bm.verts.new((*(p + side * o).xy, z + up)) for o, up in profile])
    for a, b in zip(rows, rows[1:]):
        for i in range(len(profile) - 1):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))


def build_roads(coll, land, runs):
    """Worn dirt, sunk between its verges, crowned, with two wheel ruts."""
    bed, ruts = bmesh.new(), bmesh.new()

    def height(p):
        return level(p) * 0.6 - 0.10
    for run in runs:
        swath(bed, run, [(-1.05, -0.12), (-0.85, 0.02), (-0.44, 0.0), (0, 0.035), (0.44, 0.0), (0.85, 0.02), (1.05, -0.12)], height)
        for o in (-0.44, 0.44):
            swath(ruts, run, [(o - 0.13, 0.03), (o + 0.13, 0.03)], height)
    obj(coll, "road", bed, printed("road", DIRT, patch=rgb("#C6AF86")), line=0, smooth=True)
    obj(coll, "ruts", ruts, printed("ruts", RUT), line=0, smooth=True)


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
        swath(bed, s, [(-1.5, -0.2), (-0.95, 0.14), (0, 0.16), (0.95, 0.14), (1.5, -0.2)], lambda p: 0.0)
    obj(land, "ballast", bed, printed("ballast", rgb("#C3BAA5"), patch=rgb("#B9B09A")), line=0)
    ties, rails = bmesh.new(), bmesh.new()
    for p, d in along(path, 0.78):
        if gap[0] < p.x < gap[1]:
            continue
        box(ties, p + Vector((0, 0, 0.16)), (0.26, 1.7, 0.08), math.atan2(d.y, d.x))
    for s in sides:
        for off in (-0.5, 0.5):
            ribbon(rails, [p + Vector((0, off, 0)) for p in s], 0.12, 0.34, 0.1)
    obj(land, "ties", ties, printed("ties", rgb("#5E5142")), line=0)
    obj(land, "rails", rails, printed("rails", rgb("#23231F")), line=0)


def build_bridge(coll, bridge, blown):
    a, b = at(*bridge[0]), at(*bridge[-1])
    x0, x1, y = a.x - HEX * 0.95, b.x + HEX * 0.95, a.y
    steel, deck, stone = printed("steel", rgb("#56636C")), printed("deck", rgb("#9A8A6C")), printed("pier", rgb("#CBBFA6"))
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
            mtx = Matrix.Translation((x0 + span * 3 + dx, y, -0.45)) @ Matrix.Rotation(tilt, 4, "Y") @ Matrix.Diagonal((span, 3.0, 0.22, 1))
            bmesh.ops.transform(d_bm, matrix=mtx, verts=v)
    obj(coll, "deck", d_bm, deck)
    obj(coll, "truss", s_bm, steel, line=0.04)


def hedge_tree(cells):
    """Which hedgerow hexes a hedge joins: board.js hedgeTree, copied. A tree, so three
    touching hexes make a bend and never a triangle, and a hedge runs straight on where it can."""
    hexes = [h for h, t in cells.items() if t == "hedgerow"]
    touching = {h: sum((h[0] + a, h[1] + b) in hexes for a, b in NEIGHBOURS) for h in hexes}
    edges = [(h, (h[0] + NEIGHBOURS[d][0], h[1] + NEIGHBOURS[d][1]), d) for h in hexes for d in (2, 3, 4)]
    edges = [e for e in edges if e[1] in touching]
    parent, links = {h: h for h in hexes}, {h: [] for h in hexes}

    def root(h):
        while parent[h] != h:
            h = parent[h]
        return h
    while True:
        edges = [e for e in edges if root(e[0]) != root(e[1])]
        if not edges:
            return {h: [(h[0] + NEIGHBOURS[d][0], h[1] + NEIGHBOURS[d][1]) for d in ds] for h, ds in links.items()}
        best = min(edges, key=lambda e: (touching[e[0]] + touching[e[1]], -int((e[2] + 3) % 6 in links[e[0]] or e[2] in links[e[1]])))
        parent[root(best[0])] = root(best[1])
        links[best[0]].append(best[2])
        links[best[1]].append((best[2] + 3) % 6)


def flowing(ob, voxel, rounds):
    """Melt an object's overlapping lumps into one soft mass, then ink it."""
    m = ob.modifiers.new("melt", "REMESH")
    m.mode, m.voxel_size, m.use_smooth_shade = "VOXEL", voxel, True
    m = ob.modifiers.new("soften", "SMOOTH")
    m.factor, m.iterations = 0.5, rounds
    line = ob.modifiers.new("ink", "SOLIDIFY")
    ob.data.materials.append(ink())
    line.thickness, line.offset, line.use_flip_normals, line.material_offset, line.use_rim = 0.07, 1.0, True, 1, False


def build_growth(coll, land, links, rng):
    cells = land.cells
    hedge, stems, reeds, tufts, pools = (bmesh.new() for _ in range(5))
    crowns = [bmesh.new() for _ in LEAVES]

    def spot(p, dx=0.0, dy=0.0):
        q = Vector((p.x + dx, p.y + dy, 0))
        return Vector((q.x, q.y, land.z(q)))
    for h, near in hedge_tree(cells).items():
        c = at(*h)
        runs = bends(c, [at(*n) for n in near]) or [[c + Vector((x, 0, 0)) for x in (-1.6, 0, 1.6)]]
        if len(near) == 1:      # a hedge's end runs on a little past the middle of its hex
            runs.append([c, c + (c - at(*near[0])).normalized() * 1.1])
        for run in runs:
            for p, _ in along(run, 0.30):
                w = 1 + 0.30 * noise.noise(Vector((p.x * 0.8, p.y * 0.8, 1.7)))
                g = spot(p, 0.14 * noise.noise(Vector((p.x, p.y, 5))), 0.14 * noise.noise(Vector((p.x, p.y, 9))))
                ball(hedge, g + Vector((0, 0, 0.38 * w)), (1.15 * w, 1.15 * w, 1.3 * w), 2)
            for p, _ in along(run, 0.62):      # clumps of leaf, big and small, so it is a hedge and not a pipe
                k = rng.uniform(0.75, 1.35)
                g = spot(p, rng.uniform(-0.38, 0.38), rng.uniform(-0.38, 0.38))
                ball(hedge, g + Vector((0, 0, rng.uniform(0.5, 0.95))), (k, k, k * 0.95), 2)
    for h, t in cells.items():
        p = at(*h)
        if t == "wood":
            for i in range(4):
                a = i * math.pi / 2 + rng.uniform(0.3, 1.1)
                g = spot(p, 1.45 * math.cos(a), 1.35 * math.sin(a))
                w, top = rng.uniform(2.7, 3.5), rng.uniform(2.0, 3.0)
                drum(stems, g - Vector((0, 0, 0.2)), 0.2, top, seg=7)
                ball(crowns[rng.choice((0, 0, 1, 2))], g + Vector((0, 0, top + 0.25)), (w, w, w * 0.82), 3, 0.11, rng)
        elif t == "orchard":
            for dx in (-1.25, 1.25):
                for dy in (-0.95, 0.95):
                    g = spot(p, dx, dy)
                    drum(stems, g - Vector((0, 0, 0.1)), 0.11, 1.0, seg=6)
                    ball(crowns[1], g + Vector((0, 0, 1.35)), (1.45, 1.45, 1.3), 3, 0.09, rng)
        elif t == "marsh":
            for _ in range(2):
                g = spot(p, rng.uniform(-1.2, 1.2), rng.uniform(-1.0, 1.0))
                drum(pools, g + Vector((0, 0, 0.02)), rng.uniform(0.45, 0.8), 0.04, seg=18)
            for _ in range(5):
                g = spot(p, rng.uniform(-1.8, 1.8), rng.uniform(-1.5, 1.5))
                for k in range(4):
                    drum(reeds, g + Vector((0.15 * (k - 1.5), 0, 0)), 0.06, rng.uniform(.5, .95), 0.015, 4)
        elif t in ("field", "ridge") and rng.random() < 0.45:
            g = spot(p, rng.uniform(-1.5, 1.5), rng.uniform(-1.2, 1.2))
            for k in range(3):
                drum(tufts, g + Vector((0.16 * (k - 1), 0, -0.02)), 0.07, rng.uniform(.25, .42), 0.015, 4)
    flowing(obj(coll, "hedge", hedge, printed("hedge", HEDGE, patch=rgb("#7B8C64"), steps=4), line=0, smooth=True), 0.11, 3)
    for i, bm in enumerate(crowns):
        obj(coll, f"crowns{i}", bm, printed(f"leaf{i}", LEAVES[i], steps=4), line=0.08, smooth=True)
    obj(coll, "stems", stems, printed("trunk", rgb("#6B5A46")), line=0)
    obj(coll, "reeds", reeds, printed("reed", rgb("#8A9468")), line=0)
    obj(coll, "tufts", tufts, printed("tuft", rgb("#93A06F")), line=0)
    obj(coll, "pools", pools, printed("puddle", rgb("#87A0A6"), dots=0), line=0)


def house(walls, roofs, windows, p, w, d, h, rz=0.0):
    box(walls, p, (w, d, h), rz)
    gable(roofs, p + Vector((0, 0, h)), (w + 0.4, d + 0.5, d * 0.55), rz)
    n = max(2, int(w / 1.1))
    for i in range(n):
        x = (i - (n - 1) / 2) * w / n
        off = Matrix.Rotation(rz, 4, "Z") @ Vector((x, -d / 2 - 0.02, h * 0.42))
        box(windows, p + off, (0.38, 0.06, 0.55), rz)


def build_places(coll, lights, land, exchange, rng):
    cells = land.cells
    walls, red, slate, win, misc, gates = (bmesh.new() for _ in range(6))
    for h, t in cells.items():
        p = land.on(*h) - Vector((0, 0, 0.08))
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
            p = at(*h)
            box(gates, p + Vector((0, 0, WATER - 0.2)), (HEX * 1.75, 0.5, 1.25))
            box(gates, p + Vector((0, 0, 0.05)), (HEX * 1.85, 1.1, 0.14))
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
            p = land.on(q, r) - Vector((0, 0, 0.1))
            drum(poles, p, 0.1, 3.0, seg=6)
            box(poles, p + Vector((0, 0, 2.6)), (1.2, 0.12, 0.12))
        obj(coll, "poles", poles, printed("pole", rgb("#4A3E2E")), line=0.04)
    depot = [h for h, t in cells.items() if t == "depot"]
    drums, net, tank = bmesh.new(), bmesh.new(), bmesh.new()
    for i, h in enumerate(depot):
        p = land.on(*h) - Vector((0, 0, 0.05))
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
    obj(coll, "walls", walls, printed("wall", rgb("#E6DABC")))
    obj(coll, "roofs_red", red, printed("roof_red", rgb("#AE6456")))
    obj(coll, "roofs_blue", slate, printed("roof_blue", rgb("#74869A")))
    obj(coll, "windows", win, glow("window", (1.0, 0.68, 0.30), 2.6), line=0.03)
    obj(coll, "gates", gates, printed("gate", rgb("#9A8A6C")))
    obj(coll, "sandbags", misc, printed("sandbag", rgb("#C6B188")))
    obj(coll, "drums", drums, printed("drum", rgb("#6E7A56")))
    obj(coll, "net", net, printed("net", rgb("#86845C")))
    obj(coll, "tank", tank, printed("tank", rgb("#7E7F70")))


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
    figures(coll, f"ours_{i}", [(top, Vector((1, 0.15 * (i % 3 - 1), 0)).normalized(), 0.9)], rgb("#D2C28E"), rgb("#8F9A62"))


def garrison(coll, lights, p, facing, enemy, seen, land):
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
        beam(coll, enemy["id"], p, seen, land, reach)


def beam(coll, name, origin, seen, land, reach):
    bm, edge = bmesh.new(), bmesh.new()
    inside = set(seen)
    for h in seen:
        if land.cells[h] in WET:
            c = at(*h)
            for k in range(6):
                a, b = (c + Vector((math.cos(math.radians(60 * (k + i) + 30)), math.sin(math.radians(60 * (k + i) + 30)), 0)) * HEX for i in (0, 1))
                for i in range(5):
                    for j in range(6):
                        q = [c + (a + (b - a) * (f / 6) - c) * (g / 5) for g, f in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
                        q = q[1:] if i == 0 else q
                        bm.faces.new([bm.verts.new((v.x, v.y, WATER + 0.05)) for v in q])
        else:
            land.top(bm, h, 0.17)
        for k, (a, b) in enumerate([(1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1), (1, 0)]):
            if (h[0] + a, h[1] + b) in inside:
                continue      # its edge is drawn only where his sight ends
            for i in range(6):
                q = [land.surface(h, s, k, f / 6) for s, f in ((0.955, i), (0.99, i), (0.99, i + 1), (0.955, i + 1))]
                wet = land.cells[h] in WET
                edge.faces.new([edge.verts.new((v.x, v.y, WATER + 0.06 if wet else v.z + 0.19)) for v in q])
    ob = obj(coll, "beam_" + name, bm, light_pool(), line=0)
    ob.visible_shadow = False
    col = ob.data.color_attributes.new("beam", "FLOAT_COLOR", "POINT")
    for i, v in enumerate(ob.data.vertices):
        d = Vector((v.co.x - origin.x, v.co.y - origin.y, 0)).length / reach
        k = 0.05 + 0.50 * max(0.0, 1 - d) ** 1.6
        tint = TORCH
        if v.co.z < WATER + 0.1:      # on water: paler and weaker, so it never goes to mud
            k, tint = k * 0.45, (0.85, 0.95, 0.80)
        col.data[i].color = (tint[0] * k, tint[1] * k, tint[2] * k, 1)
    e = obj(coll, "beamedge_" + name, edge, glow("beamedge", (1.0, 0.82, 0.42), 0.9), line=0)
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
            lamp(lights, "headlamp", "SPOT", nose + d * 0.3, (1.0, 0.94, 0.82), 15000, 0.15, aim=d * 6 + Vector((0, 0, -0.75)), cone=math.radians(44), blend=0.8, reach=44)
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
    lamp(lights, "blast_low", "POINT", c + Vector((0, -0.5, 8.0)), (1.0, 0.36, 0.09), 13000, 1.6, reach=60)
    lamp(lights, "blast_high", "POINT", c + Vector((0, -3.0, 15.0)), (1.0, 0.43, 0.14), 8500, 2.0, reach=70)


# ---------------------------------------------------------------- the night's light, camera, render

# night (0 = turn 1, 1 = the last turn) -> the key light and the sky. The moon
# stands high in the north-west, so shadows fall down and to the right, as the
# paper board prints them, and the water between it and the camera shines.
#        night  key colour          power  azim  elev   sky fill               power  table               lamps  shimmer
HOURS = [
    (0.0, (0.79, 0.89, 1.00), 2.55, 320, 43, (0.42, 0.54, 0.84), 0.24, (0.014, 0.022, 0.044), 1.00, 1.2),
    (0.6, (0.87, 0.92, 1.00), 1.90, 305, 33, (0.58, 0.63, 0.80), 0.33, (0.045, 0.058, 0.090), 0.95, 1.1),
    (0.7, (1.00, 0.66, 0.52), 1.10, 80, 9, (0.66, 0.60, 0.72), 0.40, (0.090, 0.085, 0.110), 0.70, 0.8),
    (0.93, (1.00, 0.79, 0.57), 3.10, 78, 20, (0.64, 0.63, 0.76), 0.36, (0.255, 0.205, 0.175), 0.40, 0.8),
    (1.0, (1.00, 0.85, 0.66), 3.30, 80, 26, (0.70, 0.68, 0.76), 0.40, (0.260, 0.210, 0.170), 0.15, 0.9),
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
    m = glow("table", (0.02, 0.03, 0.06), 1.0)
    # A soft pool of light round the board, falling away to the corners of the frame.
    t = m.node_tree
    if "pool_of_light" not in t.nodes:
        geo, off = t.nodes.new("ShaderNodeNewGeometry"), t.nodes.new("ShaderNodeVectorMath")
        off.name, off.operation = "pool_of_light", "DISTANCE"
        off.inputs[1].default_value = (45, -22, -BASE - 1.1)
        t.links.new(geo.outputs["Position"], off.inputs[0])
        fall = math_node(t, "DIVIDE", off.outputs["Value"], 75.0, clamp=True)
        em = next(n for n in t.nodes if n.type == "EMISSION")
        t.links.new(math_node(t, "SUBTRACT", 1.45, math_node(t, "MULTIPLY", math_node(t, "MULTIPLY", fall, fall), 0.85)), em.inputs["Strength"])
    obj(coll, "table", bm, m, line=0)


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
