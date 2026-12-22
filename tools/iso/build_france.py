"""France's pieces, made once in Blender (ART-ISO.md, The France kit, part 2).

    "/Applications/Blender 5.2.app/Contents/MacOS/Blender" -b --factory-startup -noaudio \
        --python-exit-code 1 --python tools/iso/build_france.py

It opens assets/Source/iso/france.blend, or starts it, and adds the pieces that
are not in it yet. The .blend is the master after that: anything in it may be
changed by hand, and a piece that is there is never touched. `-- --remake bridge`
throws that one away and makes it again, hand work and all.

A piece is a collection named by its id. x is along it, z is up, metres, its foot
at the origin. Materials are named as in data/iso/terrain-art.json; `steel.edge` is
steel worn bright, which the Bevel modifier puts on the edges. How a surface
looks (grit, rust, courses) is the game's: src/render-iso/surface.js.
"""

import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MASTER = os.path.join(REPO, "assets", "Source", "iso", "france.blend")
with open(os.path.join(REPO, "data", "iso", "terrain-art.json")) as f:
    COLOURS = json.load(f)["materials"]


# --- tools ------------------------------------------------------------------------

def material(name):
    """A material as the game knows it, coloured only so that Blender shows something like it."""
    found = bpy.data.materials.get(name)
    if found:
        return found
    m = bpy.data.materials.new(name)
    base, _, edge = name.partition(".")
    h = COLOURS[base]["c"].lstrip("#")
    rgb = [(int(h[i:i + 2], 16) / 255) ** 2.2 * (1.8 if edge else 1) for i in (0, 2, 4)]
    m.diffuse_color = (*[min(1, c) for c in rgb], 1)
    m.use_nodes = True
    shader = m.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = m.diffuse_color
    shader.inputs["Roughness"].default_value = 0.8
    return m


class Piece:
    """One model: a collection, and a mesh for each part of it that is worth picking up by itself."""

    def __init__(self, name):
        self.collection = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(self.collection)
        self.name = name

    def add(self, part, of, bm, bevel=0.02, segments=1, bend=None):
        if bend:
            for v in bm.verts:
                v.co = bend(v.co)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(f"{self.name}.{part}")
        bm.to_mesh(mesh)
        bm.free()
        ob = bpy.data.objects.new(f"{self.name}.{part}", mesh)
        self.collection.objects.link(ob)
        mesh.materials.append(material(of))
        if bevel:
            mesh.materials.append(material(f"{of}.edge"))
            m = ob.modifiers.new("Worn edges", "BEVEL")
            m.width, m.segments, m.limit_method, m.angle_limit = bevel, segments, "ANGLE", math.radians(40)
            m.material = 1
            m.use_clamp_overlap = True
        return ob


def beam(bm, a, b, wide, high, up=(0, 0, 1), cuts=0):
    """A square bar from a to b, `wide` across and `high` along `up`; `cuts` lets it be bent."""
    a, b = Vector(a), Vector(b)
    along = b - a
    x = along.normalized()
    y = Vector(up).cross(x).normalized()
    z = x.cross(y)
    rings = []
    for i in range(cuts + 2):
        p = a + along * i / (cuts + 1)
        rings.append([bm.verts.new(p + y * s * wide / 2 + z * t * high / 2) for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    for p, q in zip(rings, rings[1:]):
        for i in range(4):
            bm.faces.new((p[i], p[(i + 1) % 4], q[(i + 1) % 4], q[i]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])


def girder(bm, a, b, wide, high, up=(0, 0, 1), cuts=0, thick=0.05):
    """A rolled steel joist: a web between two flanges."""
    a, b, up = Vector(a), Vector(b), Vector(up)
    x = (b - a).normalized()
    z = x.cross(up.cross(x).normalized())
    beam(bm, a, b, thick, high - thick, up, cuts)
    for s in (-1, 1):
        beam(bm, a + z * s * (high - thick) / 2, b + z * s * (high - thick) / 2, wide, thick, up, cuts)


def block(bm, at, size, turn=0.0, tilt=(0.0, 0.0)):
    """A box standing on `at`."""
    m = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(tilt[0], 4, "X") @ Matrix.Rotation(tilt[1], 4, "Y")
    m = m @ Matrix.Translation((0, 0, size[2] / 2)) @ Matrix.Diagonal((*size, 1))
    bmesh.ops.create_cube(bm, size=1, matrix=m)


def prism(bm, points, low, high):
    """A flat shape, its corners in order, pushed up from `low` to `high`."""
    under = [bm.verts.new((x, y, low)) for x, y in points]
    over = [bm.verts.new((x, y, high)) for x, y in points]
    bm.faces.new(under[::-1])
    bm.faces.new(over)
    for i in range(len(points)):
        j = (i + 1) % len(points)
        bm.faces.new((under[i], under[j], over[j], over[i]))


# --- the Rail Bridge --------------------------------------------------------------
# Three hexes long and a little over, so that its ends stand on the banks. No
# braces over the line: the goods train is taller than the trusses, and a man on
# the deck must be seen.

HEX_WIDE = 3 * math.sqrt(3)
LONG = 3 * HEX_WIDE + 0.7
HALF = LONG / 2
RAILS = 1.5 * HEX_WIDE  # the bridge's own rails stop at its hexes' ends, where the land's begin
BAYS = 6
BAY = LONG / BAYS
SIDE = 1.65  # the trusses, either side of the line
LOW, TOP = -0.04, 2.02


def pier(piece, name, x, thick, top, wide=3.9, ruined=False, seed=1):
    """Courses of dressed stone with a cutwater at each end, and a cap."""
    rng = random.Random(seed)
    bm = bmesh.new()
    course, z, k = 0.4, -1.8, 0  # the water lies at -1.05: what is deeper is never seen
    while z < top - 0.01:
        high = min(course, top - z)
        batter = 0.05 * (top - z) / 2
        w, t = wide / 2 + batter, thick / 2 + batter
        last = ruined and z + course >= top - 0.45
        n = 3 + k % 2
        for i in range(n):
            if last and rng.random() < 0.55:
                continue
            y0, y1 = -w + 2 * w * i / n, -w + 2 * w * (i + 1) / n
            out = rng.uniform(-0.02, 0.03)
            block(bm, (x, (y0 + y1) / 2, z), (2 * t + out, y1 - y0 - 0.025, high - 0.025))
        for s in (-1, 1):
            if last and rng.random() < 0.6:
                continue
            nose = [(x - t, s * w), (x + t, s * w), (x + t * 0.35, s * (w + 0.62)), (x - t * 0.35, s * (w + 0.62))]
            prism(bm, nose if s > 0 else nose[::-1], z, z + high - 0.025)
        z += course
        k += 1
    piece.add(name, "stone", bm, 0.045, 2)
    if not ruined:
        bm = bmesh.new()
        w, t = wide / 2, thick / 2 + 0.13
        prism(bm, [(x - t, -w), (x - t * 0.45, -w - 0.78), (x + t * 0.45, -w - 0.78), (x + t, -w), (x + t, w), (x + t * 0.45, w + 0.78), (x - t * 0.45, w + 0.78), (x - t, w)], top, top + 0.2)
        piece.add(f"{name} cap", "stone", bm, 0.05, 2)


def truss(steel, plates, rivets, bays, cuts=0, ragged=None):
    """The two side trusses over `bays` (each 0 to 5); `ragged` says how far a bar at x is let run."""
    keep = ragged or (lambda a, b: (a, b))
    for s in (-SIDE, SIDE):
        out = 1 if s > 0 else -1
        for i in bays:
            x0, x1 = i * BAY - HALF, (i + 1) * BAY - HALF
            xm = (x0 + x1) / 2
            bars = [((x0, s, LOW), (x1, s, LOW), "chord")]
            if i < BAYS - 1:
                bars.append(((xm, s, TOP), (xm + BAY, s, TOP), "chord"))
            bars += [((x0, s, LOW), (xm, s, TOP), "end" if i == 0 else "web"), ((xm, s, TOP), (x1, s, LOW), "end" if i == BAYS - 1 else "web")]
            bars.append(((xm, s, LOW), (xm, s, TOP), "post"))
            for a, b, kind in bars:
                cut = keep(Vector(a), Vector(b))
                if not cut:
                    continue
                a, b = cut
                if kind == "chord":
                    girder(steel, a, b, 0.27, 0.26, cuts=cuts * 2)
                elif kind == "end":
                    girder(steel, a, b, 0.27, 0.22, cuts=cuts)
                elif kind == "web":
                    for o in (-0.065, 0.065):
                        beam(steel, a + Vector((0, o, 0)), b + Vector((0, o, 0)), 0.045, 0.16, cuts=cuts)
                else:
                    beam(steel, a, b, 0.09, 0.09, up=(1, 0, 0), cuts=cuts)
            # Gussets where the bars meet, with their rivets on the outer face; a knee brace from each upper joint.
            joints = [(x0, LOW, 0.62, 0.46), (xm, TOP, 0.66, 0.44)] + ([(x1, LOW, 0.62, 0.46)] if i == BAYS - 1 else [])
            for x, z, wide, high in joints:
                if not keep(Vector((x - 0.05, s, z)), Vector((x + 0.05, s, z))):
                    continue
                for o in (-0.12, 0.12):
                    beam(plates, (x - wide / 2, s + o, z + (0.1 if z == LOW else -0.1)), (x + wide / 2, s + o, z + (0.1 if z == LOW else -0.1)), 0.03, high)
                for dx in (-0.23, -0.08, 0.08, 0.23):
                    for dz in (-0.07, 0.09):
                        p = Vector((x + dx, s + out * 0.15, z + (0.1 if z == LOW else -0.1) + dz))
                        bmesh.ops.create_icosphere(rivets, subdivisions=1, radius=0.034, matrix=Matrix.Translation(p))
            if keep(Vector((xm - 0.05, s, TOP)), Vector((xm + 0.05, s, TOP))) and keep(Vector((xm - 0.05, s, LOW)), Vector((xm + 0.05, s, LOW))):
                beam(steel, (xm, s + out * 0.05, TOP - 0.25), (xm, s + out * 0.52, LOW - 0.12), 0.08, 0.1, up=(1, 0, 0), cuts=cuts)


def deck(steel, wood, dark, rails, x0, x1, rng, cuts=0):
    """Cross girders, stringers, planks, sleepers and rails from x0 to x1."""
    n = BAYS * 2
    for i in range(n + 1):
        x = i * BAY / 2 - HALF
        if x0 - 0.01 <= x <= x1 + 0.01:
            girder(steel, (x, -SIDE - 0.55 * (i % 2), LOW - 0.2), (x, SIDE + 0.55 * (i % 2), LOW - 0.2), 0.2, 0.24)
    for y in (-0.52, 0.52):
        girder(steel, (x0, y, LOW - 0.12), (x1, y, LOW - 0.12), 0.16, 0.14, cuts=cuts)
    # Planks along the line, either side of the sleepers and between the rails: the way a man walks over.
    for y, wide in [(s * (1.03 + 0.215 * k), 0.2) for s in (-1, 1) for k in range(3)]:
        x = x0
        while x < x1 - 0.2:
            to = min(x1, x + rng.uniform(1.9, 3.3))
            beam(wood, (x + 0.012, y, -0.02 + rng.uniform(-0.012, 0.008)), (to - 0.012, y, -0.02 + rng.uniform(-0.012, 0.008)), wide, 0.07, cuts=cuts)
            x = to
    x = -RAILS + 0.3
    while x < RAILS:
        if x0 + 0.1 < x < x1 - 0.1:
            block(dark, (x, rng.uniform(-0.03, 0.03), 0.0), (0.27, 1.86, 0.2), rng.uniform(-0.03, 0.03))
        x += 0.62
    a, b = max(x0, -RAILS), min(x1, RAILS)
    for y in (-0.52, 0.52):
        beam(rails, (a, y, 0.215), (b, y, 0.215), 0.15, 0.03, cuts=cuts)
        beam(rails, (a, y, 0.255), (b, y, 0.255), 0.04, 0.07, cuts=cuts)
        beam(rails, (a, y, 0.3), (b, y, 0.3), 0.085, 0.05, cuts=cuts)


def bridge():
    piece = Piece("bridge")
    rng = random.Random(6)
    for k, x in enumerate((-HALF + 0.7, -LONG / 6, LONG / 6, HALF - 0.7)):
        pier(piece, f"pier {k + 1}", x, 1.05, -0.62, seed=k + 1)
    steel, plates, rivets, wood, dark, rails = [bmesh.new() for _ in range(6)]
    truss(steel, plates, rivets, range(BAYS))
    deck(steel, wood, dark, rails, -HALF, HALF, rng)
    # Bearings, where the trusses sit on the stone.
    for x in (-HALF + 0.7, -LONG / 6, LONG / 6, HALF - 0.7):
        for y in (-SIDE, SIDE):
            block(plates, (x, y, -0.43), (0.55, 0.42, 0.27))
    piece.add("trusses", "steel", steel, 0.014)
    piece.add("gussets", "steel", plates, 0.012)
    piece.add("rivets", "steel", rivets, 0)
    piece.add("planks", "plank", wood, 0.014)
    piece.add("sleepers", "sleeper", dark, 0.025)
    piece.add("rails", "rail", rails, 0)


def falling(side, hinge, steep, over, twist):
    """Bends what lies past `hinge` (metres from the middle) down into the canal, `steep` radians, over `over` metres."""
    def at(d):
        n, x, z = 24, 0.0, 0.0
        for i in range(n):
            a = steep * min(1, d * (i + 0.5) / n / over)
            x += math.cos(a) * d / n
            z -= math.sin(a) * d / n
        return x, z, steep * min(1, d / over)

    def bend(p):
        d = hinge - side * p.x
        if d <= 0:
            return p
        x, z, a = at(d)
        roll = twist * min(1, d / over) ** 2
        y, h = p.y * math.cos(roll) - p.z * math.sin(roll), p.y * math.sin(roll) + p.z * math.cos(roll)
        return Vector((side * (hinge - x - math.sin(a) * h), y, z + math.cos(a) * h))
    return bend


def bridge_wreck():
    """Blown in the middle: a span hangs from each bank, one length of it lies in the canal, a pier is down to its stump."""
    piece = Piece("bridge-wreck")
    rng = random.Random(9)
    pier(piece, "pier 1", -HALF + 0.7, 1.05, -0.62, seed=1)
    pier(piece, "pier 2", -LONG / 6, 1.05, -0.5, ruined=True, seed=12)
    pier(piece, "pier 3", LONG / 6, 1.05, -0.9, ruined=True, seed=23)
    pier(piece, "pier 4", HALF - 0.7, 1.05, -0.62, seed=4)

    def ragged(side, end):
        """Bars stop, each at its own length, where the span was torn off."""
        def keep(a, b):
            stop = end + rng.uniform(-0.55, 0.35)
            if side * a.x < side * b.x:
                a, b = b, a  # a is the end nearer the bank
            if side * a.x < stop + 0.12:
                return None
            if side * b.x < stop:
                b = a.lerp(b, (side * a.x - stop) / (side * (a.x - b.x)))
            return a, b
        return keep

    for side, hinge, end, steep, twist in ((-1, 5.4, 1.4, 0.64, 0.2), (1, 5.6, 2.4, 0.84, -0.34)):
        name = "west" if side < 0 else "east"
        steel, plates, rivets, wood, dark, rails = [bmesh.new() for _ in range(6)]
        truss(steel, plates, rivets, range(3) if side < 0 else range(3, 6), 2, ragged(side, end))
        x0, x1 = sorted((side * HALF, side * end))
        deck(steel, wood, dark, rails, x0, x1, rng, 4)
        bend = falling(side, hinge, steep, 2.2, twist)
        # The rails tore later than the deck, and curl past its end.
        for y, far, lift in ((-0.52, 1.5, 0.75), (0.52, 0.9, 0.35)):
            pts = [Vector((side * (end - far * t), y + 0.22 * t * t, 0.27 + lift * t * t)) for t in [i / 6 for i in range(7)]]
            for a, b in zip(pts, pts[1:]):
                beam(rails, a, b, 0.09, 0.13)
        for x in (side * (HALF - 0.7),):
            for y in (-SIDE, SIDE):
                block(plates, (x, y, -0.43), (0.55, 0.42, 0.27))
        piece.add(f"trusses {name}", "burnt", steel, 0.014, bend=bend)
        piece.add(f"gussets {name}", "burnt", plates, 0.012, bend=bend)
        piece.add(f"rivets {name}", "burnt", rivets, 0, bend=bend)
        piece.add(f"planks {name}", "char", wood, 0.014, bend=bend)
        piece.add(f"sleepers {name}", "char", dark, 0.025, bend=bend)
        piece.add(f"rails {name}", "rail", rails, 0, bend=bend)

    # The length that fell clear lies on its side in the water.
    steel, plates, rivets = [bmesh.new() for _ in range(3)]
    truss(steel, plates, rivets, (2, 3), 0, lambda a, b: (a, b) if min(a.x, b.x) > -1.9 and max(a.x, b.x) < 2.8 and a.y > 0 else None)
    lie = Matrix.Translation((0.1, -1.0, -1.02)) @ Matrix.Rotation(0.3, 4, "Z") @ Matrix.Rotation(math.radians(66), 4, "X") @ Matrix.Rotation(-0.12, 4, "Y") @ Matrix.Translation((-0.2, -SIDE, -0.7))
    for part, bm, b in (("fallen truss", steel, 0.014), ("fallen gussets", plates, 0.012), ("fallen rivets", rivets, 0)):
        piece.add(part, "burnt", bm, b, bend=lambda p: lie @ p)

    planks, stones = bmesh.new(), bmesh.new()
    for x, y, turn, tip in ((-1.0, 1.3, 0.9, 0.05), (0.8, 1.7, -0.5, -0.12), (1.6, -2.2, 0.3, 0.1), (-1.7, -2.0, -1.0, -0.06), (0.2, 0.4, 1.4, 0.2)):
        block(planks, (x, y, -1.08), (rng.uniform(1.1, 2.0), 0.24, 0.1), turn, (0.1, tip))
    for x in (-LONG / 6, LONG / 6):
        for _ in range(9):
            a = rng.uniform(0, 2 * math.pi)
            r = rng.uniform(0.9, 1.5)
            block(stones, (x + r * math.cos(a), 1.5 * r * math.sin(a), rng.uniform(-1.35, -1.12)), (rng.uniform(0.4, 0.8), rng.uniform(0.35, 0.6), 0.38), rng.uniform(0, 3), (rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4)))
    piece.add("driftwood", "char", planks, 0.02)
    piece.add("rubble", "stone", stones, 0.045, 2)


PIECES = {"bridge": bridge, "bridge-wreck": bridge_wreck}


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    remake = argv[argv.index("--remake") + 1].split(",") if "--remake" in argv else []
    if os.path.exists(MASTER):
        bpy.ops.wm.open_mainfile(filepath=MASTER)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
    made = []
    for name, make in PIECES.items():
        old = bpy.data.collections.get(name)
        if old and name not in remake:
            continue
        if old:
            for ob in list(old.objects):
                bpy.data.objects.remove(ob)
            bpy.data.collections.remove(old)
        make()
        made.append(name)
    # Side by side on the desk would move them off their origins: the ones not being looked at are hidden instead.
    for i, name in enumerate(PIECES):
        bpy.data.collections[name].hide_viewport = i > 0
    if made:
        bpy.data.orphans_purge()
        bpy.ops.wm.save_as_mainfile(filepath=MASTER, compress=True)
    print("made", ", ".join(made) or "nothing: every piece is in the master already")


main()
