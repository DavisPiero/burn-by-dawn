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

    def add(self, part, of, bm, bevel=0.02, segments=1, bend=None, smooth=False, open_=False):
        """`smooth` rounds what is round; `open_` is a sheet, whose faces already look the right way."""
        if bend:
            for v in bm.verts:
                v.co = bend(v.co)
        if not open_:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(f"{self.name}.{part}")
        bm.to_mesh(mesh)
        bm.free()
        if smooth:
            mesh.shade_smooth()
            mesh.set_sharp_from_angle(angle=math.radians(38))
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


def bridge_damaged():
    """One charge has gone: a pier is blown to a stump, and the span over it sags, scorched, towards the near side."""
    piece = Piece("bridge-damaged")
    rng = random.Random(17)
    hit = -LONG / 6
    for k, x in enumerate((-HALF + 0.7, hit, LONG / 6, HALF - 0.7)):
        if k == 1:
            pier(piece, "pier 2", x, 1.05, -1.0, ruined=True, seed=31)
        else:
            pier(piece, f"pier {k + 1}", x, 1.05, -0.62, seed=k + 1)

    def sag(p):
        d = (p.x - hit) / 2.5
        k = math.exp(-d * d)
        near = 1 - 0.3 * p.y / SIDE
        return Vector((p.x, p.y - 0.2 * k * (p.z + 0.3), p.z - 0.86 * k * near))

    def torn(a, b):
        """A few of the hit bays' bars have parted: a web hangs by one end."""
        slanted = abs(a.z - b.z) > 1 and abs(a.x - b.x) > 0.5
        if slanted and a.y < 0 and min(a.x, b.x) > hit - 0.2 and max(a.x, b.x) < hit + 1.6:
            return a.lerp(b, 0.0), a.lerp(b, 0.55)
        return a, b

    for name, bays, of, x0, x1 in (("west", (0,), "steel", -HALF, -4.9), ("hit", (1, 2), "burnt", -4.9, -0.5), ("east", (3, 4, 5), "steel", -0.5, HALF)):
        steel, plates, rivets, wood, dark, rails = [bmesh.new() for _ in range(6)]
        cuts = 2 if name == "hit" else 0 if name == "west" else 1
        truss(steel, plates, rivets, bays, cuts, torn if name == "hit" else None)
        deck(steel, wood, dark, rails, x0, x1, rng, {"west": 2, "hit": 4, "east": 5}[name])
        for x in ((-HALF + 0.7,) if name == "west" else (LONG / 6, HALF - 0.7) if name == "east" else ()):
            for y in (-SIDE, SIDE):
                block(plates, (x, y, -0.43), (0.55, 0.42, 0.27))
        for part, bm, mat, bev in (("trusses", steel, of, 0.014), ("gussets", plates, of, 0.012), ("rivets", rivets, of, 0),
                                   ("planks", wood, "char" if name == "hit" else "plank", 0.014), ("sleepers", dark, "char" if name == "hit" else "sleeper", 0.025), ("rails", rails, "rail", 0)):
            piece.add(f"{part} {name}", mat, bm, bev, bend=sag)
    planks, stones = bmesh.new(), bmesh.new()
    for x, y, turn, tip in ((hit + 0.9, -2.6, 0.7, 0.1), (hit - 0.8, -3.0, -0.4, -0.08), (hit + 1.7, 2.3, 1.2, 0.06)):
        block(planks, (x, y, -1.06), (rng.uniform(1.1, 1.8), 0.24, 0.1), turn, (0.1, tip))
    for _ in range(16):
        a, r = rng.uniform(0, 2 * math.pi), rng.uniform(0.7, 1.5)
        block(stones, (hit + r * math.cos(a), 1.75 * r * math.sin(a), rng.uniform(-1.4, -1.1)), (rng.uniform(0.4, 0.8), rng.uniform(0.35, 0.6), 0.4), rng.uniform(0, 3), (rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4)))
    piece.add("driftwood", "char", planks, 0.02)
    piece.add("rubble", "stone", stones, 0.045, 2)


# --- tools for the rest ---------------------------------------------------------------

def drum(bm, a, b, r1, r2=None, sides=12, spin=0.0):
    """A round bar or a cone from a to b."""
    a, b = Vector(a), Vector(b)
    m = Matrix.Translation((a + b) / 2) @ (b - a).to_track_quat("Z", "Y").to_matrix().to_4x4() @ Matrix.Rotation(spin, 4, "Z")
    bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r1, radius2=r1 if r2 is None else r2, depth=(b - a).length, matrix=m)


def lathe(bm, line, place, sides=16, start=0.0, sweep=2 * math.pi, wobble=None):
    """A line of (along, radius) turned about `place`'s own x; radius 0 closes an end."""
    whole = sweep > 6.28
    n = sides if whole else sides + 1
    rings = []
    for x, r in line:
        if r < 1e-4:
            rings.append([bm.verts.new(place @ Vector((x, 0, 0)))] * n)
            continue
        ring = []
        for i in range(n):
            a = start + sweep * i / sides
            q = Vector((x, r * math.cos(a), r * math.sin(a)))
            ring.append(bm.verts.new(place @ (wobble(q, a) if wobble else q)))
        rings.append(ring)
    for p, q in zip(rings, rings[1:]):
        for i in range(sides):
            j = (i + 1) % n
            face = []
            for v in (p[i], q[i], q[j], p[j]):
                if v not in face:
                    face.append(v)
            if len(face) > 2:
                bm.faces.new(face)


def sheet(bm, at, nu, nv, under=False):
    """A cloth: at(u, v) for u and v from 0 to 1, looking up where u runs along x and v along y; `under` turns it over."""
    grid = [[bm.verts.new(at(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for j in range(nv):
            f = (grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1])
            bm.faces.new(f[::-1] if under else f)


def lump(bm, at, size, rng, rough=0.2, detail=1):
    """A stone, a coal: a ball knocked about."""
    made = bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=0.5, matrix=Matrix.Diagonal((*size, 1)))["verts"]
    turn = Matrix.Rotation(rng.uniform(0, 6), 4, "Z")
    for v in made:
        v.co = turn @ (v.co * rng.uniform(1 - rough, 1 + rough)) + Vector(at)


X, Y = Matrix.Identity(4), Matrix.Rotation(math.pi / 2, 4, "Z")
UP = Matrix.Rotation(-math.pi / 2, 4, "Y")


def on(x, y, z, turn=X):
    return Matrix.Translation((x, y, z)) @ turn


class Parts:
    """A mesh for each material (and `part`) of a piece, made as it is asked for: p["steel"], p["steel", "bolts"]."""

    def __init__(self, name):
        self.piece, self.meshes = Piece(name), {}

    def __getitem__(self, key):
        return self.meshes.setdefault(key if isinstance(key, tuple) else (key, ""), bmesh.new())

    def done(self, bevel=0.02, flat=(), smooth=(), open_=(), bevels=None, bend=None):
        """`flat`, `smooth`, `open_`: the parts with no worn edge, with round sides, and that are sheets."""
        for (of, part), bm in self.meshes.items():
            name = f"{of} {part}".strip()
            is_ = lambda names: part in names or of in names
            self.piece.add(name, of, bm, 0 if is_(flat) or is_(open_) else (bevels or {}).get(part or of, bevel), bend=bend, smooth=is_(smooth), open_=is_(open_))


def scorched(bm, radius, rng, high=0.09, at=(0, 0), stretch=(1, 1)):
    """Burnt ground, thrown up a little in the middle, its edge ragged and sunk so that rolling land swallows it."""
    n = 40
    f = [rng.uniform(0, 6) for _ in range(3)]
    reach = [radius * (0.9 + 0.05 * math.sin(3 * a + f[0]) + 0.05 * math.sin(8 * a + f[1]) + 0.07 * math.sin(17 * a + f[2])) for a in [2 * math.pi * i / n for i in range(n)]]

    def point(ring, i):
        a = 2 * math.pi * i / n
        r = reach[i % n] * ring
        z = high * (1 - ring) ** 0.7 + rng.uniform(-0.015, 0.015) if ring < 1 else -0.12
        return Vector((at[0] + stretch[0] * r * math.cos(a), at[1] + stretch[1] * r * math.sin(a), max(z, 0.045) if ring < 1 else z))
    rings = [0.35, 0.7, 0.93, 1]
    middle = bm.verts.new((at[0], at[1], high))
    rows = [[bm.verts.new(point(k, i)) for i in range(n)] for k in rings]
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((middle, rows[0][i], rows[0][j]))
        for a, b in zip(rows, rows[1:]):
            bm.faces.new((a[i], b[i], b[j], a[j]))


# --- the goods train: z = 0 is 0.36 m up, the plain train's rail; the painted rails' tops are 4 cm lower -------------------

RAILTOP = -0.04


def wheel(p, x, y, r, spokes=0, of="iron"):
    """A wheel on the rail, its flange on the inside."""
    s = 1 if y > 0 else -1
    z = RAILTOP + r
    rim = p[of, "wheels"]
    drum(rim, (x, y - s * 0.09, z), (x, y - s * 0.05, z), r + 0.045, sides=18)
    if spokes:
        lathe(rim, [(-0.05, r - 0.1), (-0.05, r), (0.06, r), (0.06, r - 0.1), (-0.05, r - 0.1)], on(x, y, z, Y), 18)
        for i in range(spokes):
            a = 2 * math.pi * i / spokes
            beam(rim, (x, y + s * 0.02, z), (x + (r - 0.06) * math.cos(a), y + s * 0.02, z + (r - 0.06) * math.sin(a)), 0.05, 0.06, up=(0, 1, 0))
    else:
        drum(rim, (x, y - s * 0.05, z), (x, y + s * 0.06, z), r, sides=18)
    drum(rim, (x, y - s * 0.05, z), (x, y + s * 0.11, z), 0.1, sides=8)


def buffers(p, x, s, of="iron"):
    """A beam across the end with its two buffers and a coupling. `s` is the way out."""
    block(p[of], (x, 0, 0.42), (0.12, 1.8, 0.32))
    for y in (-0.62, 0.62):
        drum(p["iron", "round"], (x, y, 0.58), (x + s * 0.2, y, 0.58), 0.085, sides=10)
        drum(p["iron", "round"], (x + s * 0.19, y, 0.58), (x + s * 0.24, y, 0.58), 0.17, sides=14)
    beam(p["iron"], (x, 0, 0.55), (x + s * 0.2, 0, 0.46), 0.07, 0.09)


def engine():
    """A small six-coupled tank engine, black and rusty, its lamp on the smokebox."""
    p = Parts("engine")
    rng = random.Random(3)
    iron, round_ = p["iron"], p["iron", "round"]
    for y in (-0.4, 0.4):
        block(iron, (0, y, 0.38), (4.3, 0.06, 0.42))
    block(iron, (0, 0, 0.76), (4.36, 1.84, 0.07))  # the footplate
    for s in (-1, 1):
        beam(iron, (-2.18, s * 0.9, 0.72), (2.18, s * 0.9, 0.72), 0.05, 0.16)
        buffers(p, s * 2.15, s, "redlead")
        for x in (1.42, 0.3, -0.82):
            wheel(p, x, s * 0.52, 0.5, 9)
        rods = p["steel"]
        beam(rods, (1.42, s * 0.72, 0.32), (-0.82, s * 0.72, 0.32), 0.05, 0.1)
        beam(rods, (0.3, s * 0.79, 0.32), (1.75, s * 0.79, 0.52), 0.05, 0.08)
        for x in (1.42, 0.3, -0.82):
            drum(rods, (x, s * 0.6, 0.32), (x, s * 0.8, 0.32), 0.07, sides=8)
        drum(round_, (1.5, s * 0.82, 0.55), (2.08, s * 0.82, 0.55), 0.19, sides=14)
        # The side tanks, with their filler and a grab rail.
        block(iron, (0.22, s * 0.7, 0.8), (1.86, 0.42, 0.94))
        block(p["iron", "strips"], (0.22, s * 0.92, 0.84), (1.9, 0.02, 0.06))
        block(p["iron", "strips"], (0.22, s * 0.92, 1.62), (1.9, 0.02, 0.06))
        for x in (-0.6, 0.22, 1.04):
            block(p["iron", "strips"], (x, s * 0.92, 0.84), (0.06, 0.02, 0.84))
        drum(round_, (0.75, s * 0.72, 1.74), (0.75, s * 0.72, 1.82), 0.13, sides=10)
        beam(p["steel"], (1.2, s * 0.6, 2.06), (2.0, s * 0.6, 2.02), 0.03, 0.03)
        for x in (-1.95, 0.0):
            for z in (0.12, 0.42):
                block(iron, (x, s * 0.88, z), (0.3, 0.2, 0.04))
            beam(iron, (x, s * 0.8, 0.1), (x, s * 0.8, 0.75), 0.05, 0.04, up=(1, 0, 0))
    # Boiler, smokebox and its door, bands, chimney, dome, valves.
    lathe(round_, [(-0.75, 0.6), (1.38, 0.6)], on(0, 0, 1.6), 20)
    for x in (-0.35, 0.3, 0.95):
        lathe(p["steel", "bands"], [(x - 0.03, 0.6), (x - 0.03, 0.62), (x + 0.03, 0.62), (x + 0.03, 0.6)], on(0, 0, 1.6), 20)
    lathe(round_, [(1.36, 0), (1.36, 0.68), (2.02, 0.68), (2.06, 0.64), (2.06, 0.52), (2.13, 0.46), (2.17, 0.2), (2.17, 0)], on(0, 0, 1.6), 20)
    beam(p["steel"], (2.19, 0, 1.6), (2.19, 0.26, 1.72), 0.03, 0.05, up=(1, 0, 0))
    for a in (0.6, 1.5, 2.6, 3.7, 4.7, 5.6):
        block(p["iron", "strips"], (2.05, 0.56 * math.cos(a), 1.57 + 0.56 * math.sin(a)), (0.08, 0.07, 0.07))
    lathe(round_, [(2.18, 0.3), (2.26, 0.2), (2.72, 0.17), (2.76, 0.25), (2.86, 0.27), (2.86, 0.18), (2.6, 0.14), (2.6, 0)], on(1.7, 0, 0, UP), 16)
    lathe(round_, [(2.1, 0.34), (2.2, 0.27), (2.38, 0.27), (2.48, 0.2), (2.53, 0)], on(0.62, 0, 0, UP), 16)
    for y in (-0.08, 0.08):
        drum(p["steel"], (-0.2, y, 2.15), (-0.2, y, 2.42), 0.045, sides=8)
    # The cab: a front plate with two lookouts, low side sheets, posts, a curved roof.
    block(iron, (-0.72, 0, 0.8), (0.07, 1.8, 1.72))
    for y in (-0.55, 0.55):
        block(p["darkglass"], (-0.67, y, 2.05), (0.03, 0.34, 0.28))
    for s in (-1, 1):
        block(iron, (-1.25, s * 0.9, 0.8), (1.1, 0.06, 0.82))
        for x in (-0.78, -1.78):
            block(iron, (x, s * 0.9, 1.6), (0.12, 0.06, 0.92))
    block(iron, (-1.8, 0, 0.8), (0.07, 1.8, 1.2))
    block(p["lampblack"], (-1.25, 0, 0.82), (1.0, 1.68, 0.04))
    top = p["vanroof"]
    n = 7
    for i in range(n):
        y0, y1 = [-1.02 + 2.04 * k / n for k in (i, i + 1)]
        h = lambda y: 2.72 - 0.26 * (y / 1.02) ** 2
        beam(top, (-1.95, (y0 + y1) / 2, (h(y0) + h(y1)) / 2), (-0.52, (y0 + y1) / 2, (h(y0) + h(y1)) / 2), y1 - y0 + 0.02, 0.07, up=(0, -(h(y1) - h(y0)), y1 - y0))
    block(p["iron", "strips"], (-1.25, 0, 2.74), (0.5, 0.6, 0.07))
    # The bunker and its coal.
    for s in (-1, 1):
        block(iron, (-2.02, s * 0.86, 0.8), (0.42, 0.06, 0.95))
    block(iron, (-2.22, 0, 0.8), (0.06, 1.78, 0.95))
    block(p["char", "bed"], (-2.0, 0, 0.8), (0.4, 1.66, 0.8))
    for _ in range(26):
        lump(p["char", "coal"], (rng.uniform(-2.14, -1.86), rng.uniform(-0.75, 0.75), rng.uniform(1.58, 1.78)), (rng.uniform(0.14, 0.26),) * 3, rng, 0.25)
    # The headlamp.
    drum(round_, (1.98, 0, 2.42), (2.2, 0, 2.42), 0.16, 0.2, sides=14)
    block(iron, (2.02, 0, 2.2), (0.12, 0.16, 0.14))
    drum(p["lampglow"], (2.18, 0, 2.42), (2.23, 0, 2.42), 0.155, sides=14)
    p.done(0.016, flat=("wheels", "bands", "strips", "lampglow", "coal", "bed", "round"), smooth=("round", "bands", "wheels"))


def wagon():
    """A covered goods van: brown boards behind an iron frame, a sliding door, a round roof of felted strips."""
    p = Parts("wagon")
    rng = random.Random(8)
    iron = p["iron"]
    for y in (-0.66, 0.66):
        girder(iron, (-2.15, y, 0.6), (2.15, y, 0.6), 0.14, 0.24)
    for s in (-1, 1):
        buffers(p, s * 2.17, s)
        for x in (-1.35, 1.35):
            wheel(p, x, s * 0.52, 0.39)
            beam(iron, (x - 0.26, s * 0.7, 0.55), (x, s * 0.7, 0.28), 0.04, 0.09, up=(0, 1, 0))
            beam(iron, (x + 0.26, s * 0.7, 0.55), (x, s * 0.7, 0.28), 0.04, 0.09, up=(0, 1, 0))
            block(iron, (x, s * 0.73, 0.24), (0.2, 0.14, 0.2))
            beam(p["steel"], (x - 0.42, s * 0.74, 0.5), (x + 0.42, s * 0.74, 0.5), 0.07, 0.07)
    block(p["van", "floor"], (0, 0, 0.72), (4.24, 1.72, 0.1))
    low, high = 0.8, 2.28
    # The boards: a side in lengths between its posts, some a little proud or sprung.
    boards, rows = p["van", "boards"], 8
    tall = (high - low) / rows
    for s in (-1, 1):
        for k in range(rows):
            z = low + tall * (k + 0.5)
            for x0, x1 in ((-2.1, -0.62), (0.62, 2.1)):
                out = rng.uniform(-0.008, 0.012)
                beam(boards, (x0, s * (0.86 + out), z + rng.uniform(-0.006, 0.006)), (x1, s * (0.86 + out), z), 0.05, tall - 0.022)
        # The door, its own boards upright, hung from a rail, with a cross on it.
        for i in range(7):
            x = -0.62 + 1.24 * (i + 0.5) / 7
            beam(p["van", "door"], (x, s * 0.92, low - 0.02), (x, s * 0.92 + rng.uniform(-0.006, 0.006), high - 0.06), 1.24 / 7 - 0.018, 0.045, up=(0, 1, 0))
        for z in (low + 0.1, high - 0.2):
            beam(iron, (-0.62, s * 0.955, z), (0.62, s * 0.955, z), 0.03, 0.09)
        beam(iron, (-0.58, s * 0.955, low + 0.12), (0.58, s * 0.955, high - 0.22), 0.03, 0.07)
        beam(iron, (-0.78, s * 0.97, high - 0.02), (1.95, s * 0.97, high - 0.02), 0.05, 0.07)
        block(p["steel"], (-0.52, s * 0.98, 1.45), (0.08, 0.04, 0.22))
        for x in (-2.1, -1.38, -0.7, 0.7, 1.38, 2.1):
            beam(iron, (x, s * 0.9, low - 0.1), (x, s * 0.9, high), 0.09, 0.06, up=(0, 1, 0))
        for x0, x1 in ((-2.06, -1.42), (2.06, 1.42)):
            beam(iron, (x0, s * 0.9, high - 0.06), (x1, s * 0.9, low + 0.05), 0.04, 0.07)
        for x in (-1.74, 1.74):  # the vents, high up
            block(p["lampblack"], (x, s * 0.895, high - 0.36), (0.44, 0.03, 0.2))
            for z in (0.31, 0.24, 0.17):
                beam(iron, (x - 0.22, s * 0.92, high - z), (x + 0.22, s * 0.92, high - z), 0.03, 0.025)
    for s in (-1, 1):
        for k in range(rows):
            z = low + tall * (k + 0.5)
            beam(boards, (s * 2.1, -0.84, z), (s * 2.1, 0.84, z), 0.05, tall - 0.022)
        for y in (-0.4, 0.4):
            beam(iron, (s * 2.14, y, low - 0.1), (s * 2.14, y, high + 0.12), 0.09, 0.06, up=(1, 0, 0))
        prism_ = [(-0.88, high), (-0.5, high + 0.2), (0, high + 0.28), (0.5, high + 0.2), (0.88, high)]
        end = [p["van", "floor"].verts.new((s * (2.08 + o), y, z)) for o in (0,) for y, z in prism_]
        p["van", "floor"].faces.new(end)
    # The roof: strips along it over hoops, their edges lapped.
    n, wide = 9, 1.02
    h = lambda y: 2.62 - 0.33 * (abs(y) / wide) ** 2.2
    for i in range(n):
        y0, y1 = [-wide + 2 * wide * k / n for k in (i, i + 1)]
        lap = 0.012 * (i % 2)
        beam(p["vanroof"], (-2.26, (y0 + y1) / 2, (h(y0) + h(y1)) / 2 + lap), (2.26, (y0 + y1) / 2, (h(y0) + h(y1)) / 2 + lap), y1 - y0 + 0.015, 0.05, up=(0, -(h(y1) - h(y0)), y1 - y0))
    for x in (-1.5, -0.5, 0.5, 1.5):
        for i in range(n):
            y0, y1 = [-wide + 2 * wide * k / n for k in (i, i + 1)]
            beam(p["vanroof", "hoops"], (x, y0, h(y0) + 0.04), (x, y1, h(y1) + 0.04), 0.05, 0.035)
    for x in (-1.0, 1.0):
        lathe(p["iron", "round"], [(2.6, 0.09), (2.7, 0.09), (2.7, 0.17), (2.76, 0.13), (2.78, 0)], on(x, 0, 0, UP), 10)
    p.done(0.013, flat=("wheels", "round", "hoops", "floor"), smooth=("round", "wheels"))


# --- the Dakota -------------------------------------------------------------------

def dakota():
    """A C-47 as the paper board has it: drab, twin radials, glazed nose, a rounded fin, and the invasion stripes."""
    p = Parts("dakota")
    drab = p["drab", "skin"]

    def body(x):
        """The fuselage's half width, half height and middle at x."""
        line = [(-4.55, 0.03, 0.10, 0.34), (-4.2, 0.1, 0.2, 0.3), (-3.2, 0.3, 0.38, 0.18), (-2.2, 0.5, 0.56, 0.08), (-1.0, 0.68, 0.72, 0.0), (0.4, 0.73, 0.78, 0.0), (2.4, 0.73, 0.78, 0.0),
                (3.1, 0.68, 0.72, -0.02), (3.7, 0.52, 0.55, -0.1), (4.1, 0.33, 0.36, -0.17), (4.32, 0.14, 0.16, -0.2), (4.38, 0.0, 0.0, -0.2)]
        for a, b in zip(line, line[1:]):
            if a[0] <= x <= b[0]:
                t = (x - a[0]) / (b[0] - a[0])
                return [u + (v - u) * t for u, v in zip(a[1:], b[1:])]
        return line[0][1:] if x < line[0][0] else line[-1][1:]

    def hull(bm, stations, sides=20, out=0.0):
        rings = []
        for x in stations:
            w, h, z = body(x)
            rings.append([bm.verts.new((x, (w + out) * math.cos(2 * math.pi * i / sides), z + (h + out) * math.sin(2 * math.pi * i / sides))) for i in range(sides)])
        for a, b in zip(rings, rings[1:]):
            for i in range(sides):
                j = (i + 1) % sides
                bm.faces.new((a[i], b[i], b[j], a[j]))
        return rings

    def patch(bm, x0, x1, low, high, s):
        """A pane let into the skin, from `low` to `high` degrees up its side."""
        def at(u, v):
            x, a = x0 + (x1 - x0) * u, math.radians(low + (high - low) * v)
            w, h, z = body(x)
            return Vector((x, s * (w + 0.018) * math.cos(a), z + (h + 0.018) * math.sin(a)))
        sheet(bm, at, 3, 3, under=s < 0)

    # The stripes round the tail are the skin itself there: five bands, light at each side.
    bands = [-2.95, -2.69, -2.43, -2.17, -1.91, -1.65]
    ends = hull(drab, [-4.55, -4.2, -3.6, -3.2, bands[0]])
    drab.faces.new(ends[0])
    for i, (a, b) in enumerate(zip(bands, bands[1:])):
        hull(p["lampblack" if i % 2 else "chalk", "skin"], [a, b])
    nose = hull(drab, [bands[-1], -1.0, -0.3, 0.4, 1.4, 2.4, 2.75, 3.1, 3.4, 3.7, 3.9, 4.1, 4.22, 4.32, 4.37])
    drab.faces.new(nose[-1][::-1])
    # Glazing: two raked panes and a side one each, framed; the astrodome; cabin windows and the door.
    for s in (-1, 1):
        glass = p["darkglass", "panes"]
        patch(glass, 3.3, 3.72, 48, 86, s)
        patch(glass, 3.02, 3.26, 26, 60, s)
        patch(glass, 3.3, 3.55, 24, 43, s)
        for i in range(7):
            patch(glass, 2.25 - 0.52 * i, 2.47 - 0.52 * i, 6, 24, s)
        if s > 0:
            patch(p["lampblack", "door"], -1.5, -1.05, -34, 34, s)
    lathe(p["darkglass", "dome"], [(0, 0.16), (0.09, 0.14), (0.14, 0.07), (0.15, 0)], on(2.72, 0, 0.72, UP), 12)
    # A spine and a few skin joints, which catch the moon.
    for x in (-0.6, 0.5, 1.6):
        w, h, z = body(x)
        for i in range(12):
            a0, a1 = [math.pi * k / 12 for k in (i, i + 1)]
            beam(p["drab", "joints"], (x, w * math.cos(a0), z + h * math.sin(a0)), (x, w * math.cos(a1), z + h * math.sin(a1)), 0.03, 0.02, up=(0, math.cos((a0 + a1) / 2), math.sin((a0 + a1) / 2)))

    def aerofoil(front, back, y, z, thick):
        """A wing's section: eight points round it from the front, over the top."""
        long = front - back
        return [(front, y, z), (front - 0.08 * long, y, z + 0.55 * thick), (front - 0.3 * long, y, z + 0.7 * thick), (front - 0.65 * long, y, z + 0.45 * thick), (back, y, z + 0.03),
                (back, y, z - 0.02), (front - 0.5 * long, y, z - 0.3 * thick), (front - 0.12 * long, y, z - 0.3 * thick)]

    def wing(s, at, parts):
        """Sections at spanwise places y; `parts` names what each stretch between them is painted."""
        for (y0, y1), of in zip(zip(at, at[1:]), parts):
            bm = p[of, "wings"]
            a, b = [[bm.verts.new(q) for q in section(s, y)] for y in (y0, y1)]
            for i in range(8):
                j = (i + 1) % 8
                bm.faces.new((a[i], b[i], b[j], a[j]))
            if y1 == at[-1]:
                bm.faces.new(b)

    TIP = 6.25

    def section(s, y):
        # Flat out to the engines, then swept at the front, straight at the back, tilted up, and round at the tip.
        t = max(0, (y - 2.1) / (TIP - 2.1))
        front, back = 1.95 - 1.35 * t, -0.62 + 0.34 * t
        if y > TIP - 0.7:
            k = 1 - math.sqrt(max(0, 1 - ((y - TIP + 0.7) / 0.72) ** 2))
            front, back = front - 0.62 * k, back + 0.5 * k
        return aerofoil(front, back, s * y, -0.42 + 0.5 * t, 0.34 * (1 - 0.72 * t))
    for s in (-1, 1):
        first, band = 2.55, 0.25
        at = [0.3, 1.2, 2.1, first] + [first + band * (i + 1) for i in range(5)] + [4.5, 5.2, TIP - 0.7, TIP - 0.45, TIP - 0.22, TIP - 0.08, TIP]
        wing(s, at, ["drab"] * 3 + ["chalk", "lampblack", "chalk", "lampblack", "chalk"] + ["drab"] * 7)
        # The aileron's and the flap's lines.
        for a, b in (((-0.12, 4.0), (0.1, 5.7)), ((-0.12, 4.0), (-0.5, 3.98)), ((0.1, 5.7), (-0.25, 5.7))):
            beam(p["lampblack", "lines"], (a[0], s * a[1], section(s, a[1])[3][2] + 0.02), (b[0], s * b[1], section(s, b[1])[4][2] + 0.03 if b[0] < -0.2 else section(s, b[1])[3][2] + 0.02), 0.03, 0.02)
        # A nacelle: a cowl with the engine in its mouth, faired away over the wing.
        y, z = s * 1.98, -0.28
        lathe(drab, [(-0.35, 0.02), (0.3, 0.2), (1.2, 0.38), (1.95, 0.43)], on(0, y, z), 16)
        lathe(p["drab", "cowls"], [(1.95, 0.43), (1.93, 0.52), (2.2, 0.55), (2.72, 0.53), (2.82, 0.46), (2.78, 0.4), (2.6, 0.38)], on(0, y, z), 18)
        lathe(p["lampblack", "cowls"], [(2.6, 0.4), (2.62, 0.0)], on(0, y, z), 18)
        for i in range(9):
            a = 2 * math.pi * i / 9
            beam(p["steel"], (2.68, y + 0.13 * math.cos(a), z + 0.13 * math.sin(a)), (2.68, y + 0.36 * math.cos(a), z + 0.36 * math.sin(a)), 0.1, 0.1, up=(1, 0, 0))
        lathe(p["steel", "cowls"], [(2.6, 0.12), (2.86, 0.1), (3.0, 0.05), (3.04, 0)], on(0, y, z), 10)
        for i in range(3):
            a = 2 * math.pi * i / 3 + 0.5 + s * 0.4
            d = Vector((0, math.cos(a), math.sin(a)))
            mid = Vector((2.93, y, z))
            beam(p["lampblack"], mid + d * 0.06, mid + d * 0.62, 0.1, 0.035, up=(1, 0.3 * -d.z, 0.3 * d.y))
            beam(p["chalk"], mid + d * 0.62, mid + d * 0.8, 0.1, 0.035, up=(1, 0.3 * -d.z, 0.3 * d.y))
        drum(p["lampblack", "lines"], (1.5, y - 0.3, z - 0.32), (0.85, y - 0.32, z - 0.34), 0.07, sides=8)
        for q in (2.2, 2.52):
            lathe(p["drab", "cowls"], [(q, 0.54), (q, 0.565), (q + 0.04, 0.565), (q + 0.04, 0.54)], on(0, y, z), 18)
        # The tailplane: round-ended, set at the foot of the fin.
        tail = [(0.05, -3.2, -4.3), (0.7, -3.42, -4.42), (1.4, -3.66, -4.45), (1.85, -3.86, -4.4), (2.05, -4.02, -4.3)]
        bm = p["drab", "wings"]
        rows = [[bm.verts.new(q) for q in aerofoil(f, b, s * y_, 0.33, 0.13)] for y_, f, b in tail]
        for a, b in zip(rows, rows[1:]):
            for i in range(8):
                bm.faces.new((a[i], b[i], b[(i + 1) % 8], a[(i + 1) % 8]))
        bm.faces.new(rows[-1])
        beam(p["lampblack", "lines"], (-4.02, s * 0.3, 0.41), (-4.12, s * 1.8, 0.4), 0.025, 0.02)
    # The fin: a long fillet up its front, and the round rudder behind.
    fin = [(-2.7, 0.62), (-3.2, 0.78), (-3.55, 1.15), (-3.8, 1.75), (-4.0, 2.05), (-4.25, 2.12), (-4.5, 1.98), (-4.64, 1.6), (-4.66, 1.0), (-4.55, 0.5), (-4.4, 0.35)]
    bm = p["drab", "fin"]
    left, right = [[bm.verts.new((x, s * 0.055, z)) for x, z in fin] for s in (-1, 1)]
    bm.faces.new(left)
    bm.faces.new(right[::-1])
    for i in range(len(fin)):
        j = (i + 1) % len(fin)
        bm.faces.new((left[i], left[j], right[j], right[i]))
    for s in (-1, 1):
        beam(p["lampblack", "lines"], (-4.1, s * 0.06, 0.55), (-4.1, s * 0.06, 2.0), 0.025, 0.02, up=(1, 0, 0))
    drum(p["steel"], (3.0, 0, 0.6), (3.0, 0, 0.95), 0.02, sides=5)
    p.done(0.02, flat=("skin", "wings", "joints", "lines", "cowls", "dome", "steel"), smooth=("skin", "wings", "cowls", "dome"), open_=("panes", "door"), bevels={"fin": 0.03, "frames": 0.01, "lampblack": 0.008, "chalk": 0.008})


# --- buildings ----------------------------------------------------------------------
# The front is the south wall, -y: it is what the camera sees, so the work is there.

def window(p, x, y, z, wide, high, lit=True, frame="wood", shutters=False, bars=(1, 1), stone="stone"):
    """A window in a south wall at y, its foot at z: sill, lintel, frame, glazing bars, and shutters thrown back."""
    block(p["window" if lit else "darkglass", "panes"], (x, y - 0.01, z), (wide, 0.05, high))
    f = p[frame, "frames"]
    for s in (-1, 1):
        block(f, (x + s * (wide / 2 + 0.02), y - 0.04, z - 0.02), (0.06, 0.09, high + 0.04))
    for zz in (z - 0.03, z + high - 0.03):
        block(f, (x, y - 0.04, zz), (wide + 0.1, 0.09, 0.06))
    for i in range(bars[0]):
        block(f, (x - wide / 2 + wide * (i + 1) / (bars[0] + 1), y - 0.045, z), (0.035, 0.05, high))
    for i in range(bars[1]):
        block(f, (x, y - 0.045, z + high * (i + 1) / (bars[1] + 1) - 0.02), (wide, 0.05, 0.035))
    block(p[stone, "dressed"], (x, y - 0.06, z - 0.13), (wide + 0.26, 0.2, 0.1))
    block(p[stone, "dressed"], (x, y - 0.03, z + high + 0.03), (wide + 0.22, 0.12, 0.15))
    if shutters:
        for s in (-1, 1):
            at = x + s * (wide / 2 + 0.05 + wide * 0.27)
            block(p["shutter"], (at, y - 0.05, z - 0.02), (wide * 0.5, 0.05, high + 0.04))
            for k in range(3):
                block(p["shutter", "slats"], (at, y - 0.08, z + high * (0.14 + 0.32 * k)), (wide * 0.4, 0.03, 0.06))


def door(p, x, y, z, wide, high, of="wood", stone="stone", step=True):
    n = max(3, round(wide / 0.17))
    for i in range(n):
        block(p[of], (x - wide / 2 + wide * (i + 0.5) / n, y - 0.02, z), (wide / n - 0.012, 0.06, high))
    for k in (0.16, 0.74):
        block(p["iron"], (x, y - 0.06, z + high * k), (wide * 0.9, 0.03, 0.06))
    for s in (-1, 1):
        block(p[stone, "dressed"], (x + s * (wide / 2 + 0.07), y - 0.03, z), (0.13, 0.13, high + 0.02))
    block(p[stone, "dressed"], (x, y - 0.04, z + high + 0.01), (wide + 0.34, 0.15, 0.17))
    if step:
        block(p[stone, "dressed"], (x, y - 0.22, z - 0.42), (wide + 0.24, 0.42, 0.42))


def quoins(bm, x, y, z0, z1, rng, tall=0.3):
    """Corner stones up a wall's front edge, long and short by turns; x's sign says which way they lie."""
    s = 1 if x > 0 else -1
    z, k = z0, 0
    while z < z1 - 0.1:
        long = (0.42, 0.26)[k % 2]
        block(bm, (abs(x) * s - s * (long / 2 - 0.03), y - 0.01, z), (long, 0.12, min(tall, z1 - z) - 0.02))
        z, k = z + tall, k + 1


def dressed(bm, x0, x1, y, z0, z1, share, rng, course=0.27, clear=()):
    """Some of a rough wall's stones standing proud of it, in their courses; none in the `clear` boxes (x0, x1, z0, z1)."""
    for k in range(int((z1 - z0) / course)):
        x = x0 + rng.uniform(0, 0.3)
        while x < x1 - 0.2:
            wide = rng.uniform(0.3, 0.56)
            z = z0 + k * course
            free = not any(x + wide > a - 0.12 and x < b + 0.12 and z + course > c - 0.15 and z < d + 0.2 for a, b, c, d in clear)
            if rng.random() < share and x + wide < x1 and free:
                block(bm, (x + wide / 2, y - 0.005 + rng.uniform(0, 0.015), z), (wide - 0.03, 0.08, course - 0.03))
            x += wide


def pitched(p, of, wall, x0, x1, y, half, eave, ridge, rng, rows=7, tile=0.5, over=0.22, gable=None, skip=0.0):
    """A pitched roof, its ridge along x: a gable of `wall` within, tiles in lapped courses on the south slope, plain courses on the north."""
    under = p[wall, "gables"]
    drop = (ridge - eave) / half
    a, b = gable or (x0 + over, x1 - over)
    ends = [[under.verts.new((x, y + yy, z)) for yy, z in ((-half + 0.16, eave - 0.05), (half - 0.16, eave - 0.05), (0, ridge - 0.1))] for x in (a, b)]
    under.faces.new(ends[0])
    under.faces.new(ends[1][::-1])
    for i in range(3):
        j = (i + 1) % 3
        under.faces.new((ends[0][i], ends[1][i], ends[1][j], ends[0][j]))
    slope = math.hypot(half, ridge - eave)
    lay = slope / rows
    for s in (-1, 1):
        up = Vector((0, s * (ridge - eave), half)).normalized()
        down = Vector((0, s * half, -(ridge - eave))).normalized()
        under_ = Vector((0, y, ridge)) + down * (slope * 0.52)
        beam(p[of, "back"], under_ + Vector((x0 + 0.02, 0, 0)), under_ + Vector((x1 - 0.02, 0, 0)), slope, 0.06, up=up)  # what shows between them
        for k in range(rows):
            mid = Vector((0, y, ridge)) + down * (lay * (k + 0.55)) + up * 0.035
            tip = (up + down * -0.16).normalized()  # each course rides on the one below
            if s > 0:
                beam(p[of, "back"], mid + Vector((x0, 0, 0)), mid + Vector((x1, 0, 0)), lay * 1.22, 0.05, up=tip)
                continue
            x = x0 - (0.5 * tile if k % 2 else 0)
            while x < x1 - 0.02:
                a_, b_ = max(x0, x), min(x1, x + tile * rng.uniform(0.92, 1.08))
                x = b_ if b_ > a_ else x + tile
                if b_ - a_ < 0.08 or rng.random() < skip:
                    continue
                lift = up * rng.uniform(-0.008, 0.014)
                beam(p[of, "tiles"], mid + lift + Vector((a_ + 0.006, 0, 0)), mid + lift + Vector((b_ - 0.006, 0, 0)), lay * 1.22, 0.05, up=tip)
    x = x0
    while x < x1 - 0.05:
        to = min(x1, x + 0.42)
        beam(p[of, "tiles"], (x, y, ridge + 0.05), (to - 0.015, y, ridge + 0.05), 0.24, 0.12)
        x = to


def chimney(p, x, y, z, top, rng, of="oldbrick", pots=2, wide=0.5):
    block(p[of], (x, y, z), (wide, wide, top - z))
    block(p[of], (x, y, top - 0.2), (wide + 0.13, wide + 0.13, 0.12))
    block(p[of], (x, y, top), (wide + 0.05, wide + 0.05, 0.07))
    for _ in range(7):
        a = rng.choice((-1, 1))
        block(p[of], (x + a * wide * 0.25, y - wide / 2, z + (top - z) * rng.uniform(0.35, 0.8)), (0.2, 0.05, 0.08))
    for i in range(pots):
        px = x + (i - (pots - 1) / 2) * 0.22
        lathe(p["rooftile", "pots"], [(top + 0.05, 0.09), (top + 0.27, 0.075), (top + 0.3, 0.1), (top + 0.3, 0.05), (top + 0.1, 0.05)], on(px, y, 0, UP), 9)


FLAT = ("panes", "back", "gables", "slats", "pots", "round", "wires")


def exchange():
    """The telephone exchange at Bellecour: a plastered house with slate and lit windows, a stone wing, and a tower with a spire."""
    p = Parts("exchange")
    rng = random.Random(5)
    # The house.
    front, x0, x1 = -1.1, -0.8, 4.6
    block(p["plaster"], (1.9, 0.5, -0.5), (5.4, 3.2, 4.02))
    block(p["stone"], (1.9, 0.5, -0.5), (5.54, 3.34, 0.78))
    block(p["stone", "dressed"], (1.9, 0.5, 1.72), (5.5, 3.3, 0.12))
    block(p["stone", "dressed"], (1.9, 0.5, 3.38), (5.56, 3.36, 0.16))
    for x in (x0, x1):
        for k in range(10):
            long = (0.44, 0.27)[k % 2]
            s = 1 if x > 1.9 else -1
            block(p["stone", "dressed"], (x - s * (long / 2 - 0.035), front - 0.005, 0.3 + 0.308 * k), (long, 0.1, 0.285))
    pitched(p, "slate", "plaster", x0 - 0.27, x1 + 0.27, 0.5, 1.95, 3.46, 5.2, rng, rows=8, tile=0.62)
    chimney(p, 3.9, 0.95, 4.2, 5.95, rng)
    chimney(p, 0.0, 0.95, 4.2, 5.95, rng)
    for i, x in enumerate((-0.1, 1.05, 3.12, 4.05)):
        window(p, x, front, 0.62, 0.5, 0.86, True, bars=(1, 2), shutters=False)
        window(p, x, front, 2.12, 0.5, 0.82, i in (1, 2), bars=(1, 2), shutters=True)
    window(p, 2.08, front, 2.12, 0.5, 0.82, False, bars=(1, 2))
    door(p, 2.08, front, 0.02, 0.72, 1.4, "shutter")
    block(p["lampblack"], (2.08, front - 0.09, 1.86), (1.5, 0.05, 0.2))
    for i in range(9):  # its name over the door, too small to read
        block(p["chalk", "slats"], (1.5 + 0.145 * i, front - 0.12, 1.91), (0.08, 0.02, 0.1))
    # The wires come in at a rack on the gable: this is what it is.
    drum(p["iron"], (4.2, 0.2, 4.0), (4.2, 0.2, 7.0), 0.05, sides=8)
    for z, wide in ((6.75, 1.5), (6.4, 1.5), (6.05, 1.2)):
        beam(p["wood"], (4.2 - wide / 2, 0.2, z), (4.2 + wide / 2, 0.2, z), 0.08, 0.09)
        for i in range(4):
            x = 4.2 + wide * (i / 3 - 0.5) * 0.9
            lathe(p["chalk", "pots"], [(z + 0.04, 0.035), (z + 0.1, 0.055), (z + 0.17, 0.045), (z + 0.2, 0)], on(x, 0.2, 0, UP), 7)
    for s in (-1, 1):
        beam(p["iron"], (4.2, 0.2, 6.0), (4.2 + s * 0.65, 0.2, 5.1), 0.03, 0.03)
    # The stone wing.
    block(p["stone"], (-2.9, -0.2, -0.5), (3.1, 2.1, 2.82))
    clear = [(-3.72, -3.28, 0.6, 1.8), (-2.52, -2.08, 0.6, 1.8)]
    dressed(p["stone", "dressed"], -4.0, -1.42, -1.25, 0.05, 2.2, 0.42, rng, clear=clear)
    block(p["stone", "dressed"], (-2.9, -0.2, -0.5), (3.2, 2.2, 0.62))
    pitched(p, "slate", "stone", -4.1, -1.05, -0.2, 1.34, 2.3, 3.75, rng, rows=5, tile=0.6, gable=(-4.0, -1.0))
    for x in (-3.5, -2.3):
        window(p, x, -1.25, 0.68, 0.34, 0.98, True, bars=(1, 2))
    # The tower: battered foot, stone courses, belfry openings, a slated spire.
    block(p["stone"], (-4.8, -0.2, -0.5), (1.6, 1.6, 4.72))
    block(p["stone", "dressed"], (-4.8, -0.2, -0.5), (1.78, 1.78, 0.9))
    dressed(p["stone", "dressed"], -5.5, -4.12, -1.0, 0.5, 2.7, 0.5, rng)
    for s in (-1, 1):
        for k in range(12):
            long = (0.4, 0.25)[k % 2]
            block(p["stone", "dressed"], (-4.8 + s * (0.83 - long / 2), -1.0, 0.45 + 0.31 * k), (long, 0.1, 0.285))
    block(p["stone", "dressed"], (-4.8, -0.2, 2.78), (1.72, 1.72, 0.12))
    block(p["stone", "dressed"], (-4.8, -0.2, 4.12), (1.86, 1.86, 0.16))
    block(p["lampblack"], (-4.8, -1.0, 3.05), (0.5, 0.06, 0.86))
    for k in range(5):
        block(p["wood", "slats"], (-4.8, -1.04, 3.1 + 0.16 * k), (0.48, 0.08, 0.05), tilt=(0.5, 0))
    block(p["stone", "dressed"], (-4.8, -1.02, 2.93), (0.74, 0.2, 0.11))
    block(p["stone", "dressed"], (-4.8, -1.0, 3.92), (0.72, 0.14, 0.14))
    for k in range(9):  # the spire, a course at a time
        a, b = [1.04 * (1 - i / 9) + 0.02 for i in (k, k + 1.12)]
        z = 4.28 + 2.95 * k / 9
        bmesh.ops.create_cone(p["slate", "spire"], cap_ends=True, segments=4, radius1=(a + 0.035) * math.sqrt(2), radius2=max(b, 0.01) * math.sqrt(2), depth=2.95 / 9 * 1.12,
                              matrix=on(-4.8, -0.2, z + 2.95 / 18 * 1.12) @ Matrix.Rotation(math.pi / 4, 4, "Z"))
    drum(p["iron"], (-4.8, -0.2, 7.1), (-4.8, -0.2, 7.75), 0.03, sides=6)
    beam(p["iron"], (-5.02, -0.2, 7.5), (-4.52, -0.2, 7.5), 0.03, 0.08)
    p.done(0.018, flat=FLAT, smooth=("pots",), bevels={"dressed": 0.022, "plaster": 0.03, "tiles": 0.014, "spire": 0.018, "frames": 0.008})


def shell(p, of, a, b, thick, z0, tops, holes, rng, step=0.27):
    """What is left of a wall from a to b (x, y): in strips, each as high as `tops(t)` says, with `holes` (from, to, foot, head) in metres along it."""
    a, b = Vector((*a, 0)), Vector((*b, 0))
    long = (b - a).length
    d, n = (b - a) / long, max(2, round((b - a).length / step))
    turn = math.atan2(d.y, d.x)
    edges = sorted({0.0, long, *[round(long * i / n, 3) for i in range(n + 1)], *[h[0] for h in holes], *[h[1] for h in holes]})
    for u, v in zip(edges, edges[1:]):
        if v - u < 0.02:
            continue
        mid = (u + v) / 2
        top = tops(mid / long) + rng.uniform(-0.16, 0.1)
        spans = [(z0, top)]
        for h0, h1, foot, head in holes:
            if h0 - 0.01 < mid < h1 + 0.01:
                spans = [(z0, min(foot, top)), (head, top)]
        at = a + d * mid
        for low, high in spans:
            if high - low > 0.05:
                block(p[of, "shell"], (at.x, at.y, low), (v - u, thick, high - low), turn)
                if high == top:  # the broken edge, bare
                    block(p["stone" if of == "stone" else "oldbrick", "broken"], (at.x, at.y, high - 0.04), ((v - u) * 0.94, thick * 0.8, rng.uniform(0.06, 0.14)), turn + rng.uniform(-0.1, 0.1))


def debris(p, x0, x1, y0, y1, n, rng, z=0.0, of=("stone", "oldbrick", "char")):
    for i in range(n):
        size = rng.uniform(0.18, 0.5)
        block(p[of[i % len(of)], "rubble"], (rng.uniform(x0, x1), rng.uniform(y0, y1), z + rng.uniform(-0.1, 0.12)), (size, size * rng.uniform(0.5, 0.9), size * rng.uniform(0.4, 0.7)), rng.uniform(0, 3), (rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5)))


def rafter(p, a, b, thick=0.13):
    beam(p["char", "rafters"], a, b, thick, thick * 1.2, up=(0, 0.3, 1))


def exchange_wreck():
    """Burnt out: walls to the first floor and the chimneys standing over a floor of beams and slates; the spire gone from the tower."""
    p = Parts("exchange-wreck")
    rng = random.Random(23)
    x0, x1, front, back = -0.8, 4.6, -1.1, 2.1
    line = [2.6, 2.9, 3.3, 2.2, 1.5, 1.3, 2.0, 3.0, 3.4, 3.45]
    tops = lambda t: line[min(9, int(t * 10))]
    holes = [(0.45, 0.95, 0.62, 1.48), (1.6, 2.1, 0.62, 1.48), (2.52, 3.24, 0.0, 1.42), (3.67, 4.17, 0.62, 1.48), (4.6, 5.1, 0.62, 1.48), (0.45, 0.95, 2.12, 2.94), (3.67, 4.17, 2.12, 2.94), (4.6, 5.1, 2.12, 2.94)]
    # Two windows one over the other are two holes in the same strips: the upper wall is laid after the lower.
    low = [h for h in holes if h[2] < 1.6]
    shell(p, "soot", (x0, front + 0.14), (x1, front + 0.14), 0.28, -0.5, lambda t: min(1.75, tops(t)), low, rng)
    shell(p, "soot", (x0, front + 0.14), (x1, front + 0.14), 0.28, 1.7, lambda t: max(1.75, tops(t)), [h for h in holes if h[2] > 1.6], rng)
    shell(p, "soot", (x0, back - 0.14), (x1, back - 0.14), 0.28, -0.5, lambda t: 3.4 - 1.3 * math.sin(math.pi * min(1, t * 1.6)), [], rng)
    shell(p, "soot", (x0 + 0.14, front), (x0 + 0.14, back), 0.28, -0.5, lambda t: 3.2 + 1.3 * (1 - abs(2 * t - 1)), [], rng)
    shell(p, "soot", (x1 - 0.14, front), (x1 - 0.14, back), 0.28, -0.5, lambda t: 3.4 + 1.6 * (1 - abs(2 * t - 1)), [], rng)
    block(p["scorch", "floor"], (1.9, 0.5, -0.5), (5.1, 2.9, 0.62))
    for h0, h1, foot, head in holes:
        if head < tops((h0 + h1) / 2 / 5.4) and foot > 0:
            block(p["stone", "broken"], (x0 + (h0 + h1) / 2, front - 0.05, foot - 0.12), (h1 - h0 + 0.24, 0.2, 0.1))
            block(p["char", "rubble"], (x0 + (h0 + h1) / 2, front - 0.012, head + 0.02), (h1 - h0 + 0.1, 0.03, 0.5))  # soot up the wall
    for x, top in ((3.9, 5.95), (0.0, 5.3)):
        block(p["oldbrick"], (x, 0.95, 0.0), (0.5, 0.5, top))
        block(p["oldbrick"], (x, 0.95, top - 0.2), (0.62, 0.62, 0.12))
    # The roof's timbers: a few still up, most fallen in.
    for x, y, z in ((3.3, -0.4, 4.0), (2.75, -0.9, 3.5), (4.2, -0.2, 4.3)):
        rafter(p, (x, 0.55, 4.95), (x + rng.uniform(-0.1, 0.1), y, z))
    rafter(p, (2.6, 0.5, 4.95), (4.4, 0.5, 5.0), 0.16)
    for a, b in (((0.0, -0.6, 0.2), (1.5, 1.2, 2.1)), ((0.8, 1.6, 0.2), (2.2, -0.4, 1.5)), ((1.4, -0.7, 0.3), (3.0, 1.5, 1.2)), ((2.2, 1.7, 0.25), (3.7, -0.5, 1.0)), ((-0.4, 1.0, 0.3), (1.1, -0.9, 1.9)), ((2.9, -0.7, 0.2), (4.2, 0.6, 1.9)), ((0.5, -1.9, 0.12), (2.6, -1.5, 0.3))):
        rafter(p, a, b, rng.uniform(0.11, 0.17))
    debris(p, -0.5, 4.3, -0.8, 1.8, 34, rng, 0.2, ("slate", "oldbrick", "char"))
    debris(p, -0.6, 4.6, -2.0, -1.2, 18, rng, 0.0, ("stone", "slate", "oldbrick"))
    # The rack of insulators, down across the front.
    beam(p["iron"], (4.3, -1.35, 0.9), (2.6, -2.1, 0.12), 0.07, 0.07)
    for t in (0.1, 0.25):
        m = Vector((2.6, -2.1, 0.12)).lerp(Vector((4.3, -1.35, 0.9)), t)
        beam(p["char", "rafters"], m + Vector((-0.3, 0.6, 0.02)), m + Vector((0.3, -0.6, 0.02)), 0.08, 0.09)
    # The wing: its walls, roofless.
    shell(p, "stone", (-4.0, -1.13), (-1.35, -1.13), 0.26, -0.5, lambda t: 2.3 - 0.9 * t, [(0.33, 0.67, 0.68, 1.66), (1.53, 1.87, 0.68, 1.66)], rng)
    shell(p, "stone", (-4.0, 0.73), (-1.35, 0.73), 0.26, -0.5, lambda t: 1.4 + 0.8 * abs(math.sin(5 * t)), [], rng)
    block(p["scorch", "floor"], (-2.7, -0.2, -0.5), (2.7, 1.9, 0.6))
    for a, b in (((-3.8, -0.8, 0.2), (-2.4, 0.6, 1.5)), ((-3.0, 0.6, 0.2), (-1.7, -0.9, 1.2)), ((-3.7, 0.4, 2.0), (-3.3, -1.1, 2.2))):
        rafter(p, a, b)
    debris(p, -3.8, -1.6, -0.9, 0.5, 14, rng, 0.15, ("slate", "stone", "char"))
    # The tower, broken off at the belfry.
    for (a, b), top in ((((-5.6, -0.87), (-4.0, -0.87)), lambda t: 3.0 + 1.1 * t), (((-5.6, 0.47), (-4.0, 0.47)), lambda t: 3.6 + 0.5 * t), (((-5.47, -1.0), (-5.47, 0.6)), lambda t: 3.0 + 0.5 * t), (((-4.13, -1.0), (-4.13, 0.6)), lambda t: 4.0)):
        shell(p, "stone", a, b, 0.26, -0.5, top, [(0.55, 1.05, 3.05, 3.9)] if a[1] == b[1] < 0 else [], rng)
    block(p["stone", "broken"], (-4.8, -0.2, -0.5), (1.78, 1.78, 0.9))
    block(p["scorch", "floor"], (-4.8, -0.2, 0.0), (1.3, 1.3, 2.4))
    dressed(p["stone", "broken"], -5.5, -4.12, -1.0, 0.5, 2.8, 0.45, rng)
    for a, b in (((-5.2, -0.6, 2.3), (-4.3, 0.2, 4.4)), ((-4.4, -0.7, 2.3), (-4.9, 0.3, 4.0))):
        rafter(p, a, b)
    debris(p, -5.8, -3.6, -1.9, -1.1, 14, rng, 0.0, ("stone", "slate", "stone"))
    scorched(p["scorch", "ground"], 4.6, rng, 0.06, (-0.4, -0.7), (1.25, 0.62))
    p.done(0.02, flat=("shell", "floor", "ground"), smooth=("ground",), open_=("ground",))


# --- the fuel dump -----------------------------------------------------------------

def barrel(bm, place, r=0.36, high=1.0, sides=13):
    """An oil drum: rims, and two hoops round it."""
    c = 0.035
    lathe(bm, [(0.03, 0), (0.03, r - 0.05), (0, r - 0.03), (0, r), (0.04, r + 0.012), (0.06, r)] + [q for z in (0.34, 0.67) for q in ((z - c, r), (z, r + 0.028), (z + c, r))] + [(0.94, r), (0.96, r + 0.012), (1.0, r), (1.0, r - 0.03), (0.965, r - 0.05), (0.965, 0)], place, sides)


def jerrycan(p, x, y, z, turn):
    block(p["drab"], (x, y, z), (0.36, 0.16, 0.46), turn)
    block(p["drab"], (x, y, z + 0.47), (0.2, 0.05, 0.05), turn)


def drums():
    """Oil drums on planks, one lying, two stacked over; a few cans."""
    p = Parts("drums")
    rng = random.Random(4)
    for y in (-1.15, -0.65, -0.35, 0.1, 0.45, 0.95):
        block(p["wood"], (-0.2, y, -0.12), (3.2, 0.2, 0.2))
    spots = [(-1.3, -0.9, 0), (-0.52, -0.92, 1), (0.28, -0.88, 0), (1.08, -0.9, 1), (-1.32, -0.12, 1), (-0.5, -0.1, 0), (0.3, -0.12, 0), (-1.28, 0.68, 0), (-0.5, 0.7, 1), (0.3, 0.68, 0)]
    for x, y, g in spots:
        barrel(p[("drumgreen", "drumgrey")[g], "drums"], on(x + rng.uniform(-0.03, 0.03), y + rng.uniform(-0.03, 0.03), 0.08, UP))
        drum(p["iron", "round"], (x + 0.18, y, 1.03), (x + 0.18, y, 1.08), 0.05, sides=7)
    for x, y, g in ((-0.9, -0.5, 0), (-0.12, -0.5, 1), (-0.9, 0.3, 0)):
        barrel(p[("drumgreen", "drumgrey")[g], "drums"], on(x, y, 1.08, UP))
        drum(p["iron", "round"], (x - 0.17, y, 2.03), (x - 0.17, y, 2.08), 0.05, sides=7)
    barrel(p["drumgreen", "drums"], on(1.05, 0.55, 0.33, Matrix.Rotation(0.45, 4, "Z")))
    block(p["wood"], (1.35, 0.25, -0.02), (0.3, 0.12, 0.16), 0.45)
    for i in range(4):
        jerrycan(p, 1.62, -0.75 + 0.2 * i, -0.02, rng.uniform(-0.1, 0.1))
    p.done(0.016, flat=("drums", "round"), smooth=("drums", "round"))


def drums_wreck():
    """The same, burst: some split open down their sides, all thrown about and burnt."""
    p = Parts("drums-wreck")
    rng = random.Random(14)
    scorched(p["scorch", "ground"], 2.55, rng, 0.1)
    tip = lambda a, b: Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(b, 4, "Y")
    for x, y, z, a, b in ((-1.4, -0.9, 0.3, 0.5, 0.1), (0.4, -1.3, 0.3, 2.4, -0.06), (1.5, 0.3, 0.32, 1.2, 0.05), (-0.4, 0.9, 0.3, 3.6, 0.0)):
        barrel(p["burnt", "drums"], on(x, y, z, tip(a, b)))
    for x, y, a, b in ((-0.55, -0.15, 0.4, -1.35), (-1.5, 0.45, 2.0, -1.75)):
        barrel(p["burnt", "drums"], on(x, y, 0.02, tip(a, b)))
    # Split ones: the skin opened out like a flower, dark within.
    for x, y, a, opened in ((0.55, -0.1, 0.3, 0.55), (-0.1, -1.0, 2.2, 0.4), (0.7, 1.05, 4.1, 0.5)):
        for k in range(5):
            start = 2 * math.pi * k / 5
            def bend(u, v, start=start, opened=opened):
                z = 1.0 * v
                r = 0.36 + opened * max(0, v - 0.25) ** 1.6 * (1 + 0.3 * math.sin(3 * k))
                w = (u - 0.5) * (2 * math.pi / 5) * (1 - 0.55 * v ** 2)
                return on(x, y, 0.02, Matrix.Rotation(a, 4, "Z")) @ Vector((r * math.cos(start + w), r * math.sin(start + w), z * (1 - 0.25 * v * opened)))
            sheet(p["burnt", "skins"], bend, 3, 4)
            sheet(p["char", "skins"], lambda u, v: bend(u, v) + Vector((0, 0, -0.012)), 3, 4, under=True)
        drum(p["char", "round"], (x, y, 0.02), (x, y, 0.08), 0.35, sides=12)
    for x, y, turn, tilt in ((-0.8, -1.5, 0.2, 0.05), (0.9, -0.75, 1.0, -0.1), (-0.9, 1.35, -0.3, 0.07), (0.1, 0.35, 0.7, 0.12)):
        block(p["char", "planks"], (x, y, 0.06), (rng.uniform(0.8, 1.5), 0.18, 0.1), turn, (0, tilt))
    for _ in range(5):  # drum heads, blown off
        x, y = rng.uniform(-1.9, 1.9), rng.uniform(-1.6, 1.6)
        n = Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), 1)).normalized()
        drum(p["burnt", "drums"], Vector((x, y, 0.1)), Vector((x, y, 0.1)) + n * 0.04, 0.35, sides=12)
    p.done(0.016, flat=("drums", "round", "ground", "skins"), smooth=("drums", "ground", "skins"), open_=("ground", "skins"))


def cloth(at, boxes, edge, rng, folds=0.05):
    """The height of a cloth thrown over boxes (x, y, long, wide, high): slack between them, down to the ground at its edge."""
    def height(x, y):
        z = 0.0
        for bx, by, long, wide, high in boxes:
            dx, dy = max(0, abs(x - bx) - long / 2), max(0, abs(y - by) - wide / 2)
            z = max(z, high - 1.9 * math.hypot(dx, dy))
        return max(0.0, z)
    return height


def tarpaulin():
    """Stores under a netted sheet, roped and weighted; crates at the side where it has been left open."""
    p = Parts("tarpaulin")
    rng = random.Random(12)
    boxes = [(-0.75, 0.15, 1.15, 1.25, 1.25), (0.35, 0.2, 0.9, 1.35, 1.0), (0.95, 0.0, 0.6, 1.0, 0.72), (-0.2, -0.45, 1.5, 0.4, 0.75)]
    height = cloth(None, boxes, 0, rng)
    phase = [rng.uniform(0, 6) for _ in range(4)]

    def at(u, v):
        a, r = 2 * math.pi * u, v
        reach = 1.0 + 0.07 * math.sin(5 * a + phase[0]) + 0.05 * math.sin(9 * a + phase[1])
        x, y = 1.85 * reach * r * math.cos(a), 1.42 * reach * r * math.sin(a)
        # Averaged over a little way round, a sheet lies slack over corners.
        z = sum(height(x + dx, y + dy) for dx in (-0.16, 0, 0.16) for dy in (-0.16, 0, 0.16)) / 9
        fold = 0.075 * r * math.sin(13 * a + 3 * r + phase[2]) + 0.03 * math.sin(7 * x + phase[3]) * math.cos(6 * y)
        return Vector((x, y, z + fold * min(1, z * 2 + 0.2) + (0.05 if r < 0.97 else -0.08)))
    # Round and round: u is the way round, v out from the middle; which looks up with u going clockwise.
    sheet(p["camonet", "sheet"], lambda u, v: at(-u, max(v, 0.02)), 44, 13)
    for y in (-0.55, 0.45):  # ropes over it, pegged
        pts = [Vector((x, y + 0.08 * math.sin(3 * x), height(x, y))) for x in [-1.75 + 3.5 * i / 14 for i in range(15)]]
        pts = [Vector((q.x, q.y, sum(height(q.x + d, q.y + e) for d in (-0.16, 0, 0.16) for e in (-0.16, 0, 0.16)) / 9 + 0.1)) for q in pts]
        for a, b in zip(pts, pts[1:]):
            beam(p["rope", "wires"], a, b, 0.045, 0.045)
    for i in range(11):
        a = 2 * math.pi * i / 11 + 0.2
        lump(p["rock", "stones"], (1.85 * math.cos(a), 1.42 * math.sin(a), 0.04), (0.3, 0.24, 0.2), rng, 0.15)
    for x, y, turn in ((1.75, -1.0, 0.3), (1.35, -1.45, -0.2)):
        block(p["wood"], (x, y, -0.1), (0.6, 0.42, 0.46), turn)
        for k in (-1, 1):
            block(p["wood"], (x + 0.2 * k * math.cos(turn), y + 0.2 * k * math.sin(turn), -0.08), (0.06, 0.47, 0.48), turn)
    jerrycan(p, 1.95, -0.45, -0.02, 0.4)
    jerrycan(p, 1.98, -0.25, -0.02, 0.5)
    p.done(0.016, flat=("sheet", "wires", "stones"), smooth=("sheet",), open_=("sheet",))


def tarpaulin_wreck():
    """The sheet gone but for rags; charred crates and what was in them."""
    p = Parts("tarpaulin-wreck")
    rng = random.Random(33)
    scorched(p["scorch", "ground"], 2.55, rng, 0.12)
    for x, y, long, wide, high, turn in ((-0.8, 0.2, 1.0, 0.9, 0.62, 0.15), (0.35, 0.35, 0.85, 0.9, 0.4, -0.25), (0.9, -0.5, 0.6, 0.55, 0.45, 0.6), (-0.3, -0.75, 0.9, 0.5, 0.3, -0.1)):
        # A crate with its lid and some of its boards gone.
        c, s = math.cos(turn), math.sin(turn)
        put = lambda u, v: (x + u * c - v * s, y + u * s + v * c)
        block(p["scorch", "floor"], (*put(0, 0), 0.0), (long * 0.86, wide * 0.86, high * 0.4), turn)
        for k in (-1, 1):
            for i in range(3):
                if rng.random() < 0.8:
                    block(p["char", "planks"], (*put(0, k * wide / 2), high * i / 3 + 0.04), (long, 0.06, high / 3 - 0.03), turn, (rng.uniform(-0.12, 0.12), rng.uniform(-0.06, 0.06)))
                if rng.random() < 0.8:
                    block(p["char", "planks"], (*put(k * long / 2, 0), high * i / 3 + 0.04), (0.06, wide, high / 3 - 0.03), turn, (0, rng.uniform(-0.12, 0.12)))
        for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            block(p["char", "planks"], (*put(u * long / 2, v * wide / 2), 0), (0.1, 0.1, high + rng.uniform(0, 0.25)), turn)
    for _ in range(9):
        block(p["char", "planks"], (rng.uniform(-1.8, 1.8), rng.uniform(-1.6, 1.4), 0.08), (rng.uniform(0.5, 1.1), 0.14, 0.06), rng.uniform(0, 3), (0, rng.uniform(-0.25, 0.25)))
    barrel(p["burnt", "drums"], on(1.0, 1.0, 0.3, Matrix.Rotation(0.7, 4, "Z")))
    phase = rng.uniform(0, 6)
    for x, y, turn in ((-1.2, -0.7, 0.4), (0.2, 0.95, 2.0)):  # rags
        sheet(p["soot", "sheet"], lambda u, v: on(x, y, 0.0, Matrix.Rotation(turn, 4, "Z")) @ Vector((1.1 * (u - 0.5), 0.8 * (v - 0.5) * (1 + 0.4 * math.sin(5 * u + phase)), 0.18 + 0.12 * math.sin(7 * u + phase) * math.cos(5 * v) - 0.35 * abs(v - 0.5))), 8, 5)
    p.done(0.014, flat=("ground", "floor", "drums", "sheet"), smooth=("ground", "drums", "sheet"), open_=("ground", "sheet"))


TANK = [(-2.25, 0), (-2.22, 0.3), (-2.12, 0.6), (-1.95, 0.83), (-1.75, 0.93), (-1.7, 0.95), (1.7, 0.95), (1.75, 0.93), (1.95, 0.83), (2.12, 0.6), (2.22, 0.3), (2.25, 0)]


def cradle(p, x, of="concrete"):
    block(p[of], (x, 0, -0.4), (0.46, 1.7, 0.82))
    for s in (-1, 1):
        block(p[of], (x, s * 0.72, 0.4), (0.4, 0.34, 0.44), 0, (s * -0.35, 0))


def fueltank():
    """A riveted storage tank on its cradles, with a manhole, a ladder and its valve."""
    p = Parts("fueltank")
    body, z = p["drumgrey", "round"], 1.25
    lathe(body, TANK, on(0, 0, z), 22)
    for x in (-1.7, -0.57, 0.57, 1.7):
        lathe(p["iron", "round"], [(x - 0.06, 0.94), (x - 0.06, 0.975), (x + 0.06, 0.975), (x + 0.06, 0.94)], on(0, 0, z), 22)
        for i in range(13):
            a = math.pi * (i + 0.5) / 13
            lump(p["iron", "rivets"], (x, 0.985 * math.cos(a), z + 0.985 * math.sin(a)), (0.05, 0.05, 0.05), random.Random(i), 0, 0)
    for x in (-1.1, 1.1):
        cradle(p, x)
        lathe(p["iron", "round"], [(x - 0.1, 0.95), (x - 0.1, 0.99), (x + 0.1, 0.99), (x + 0.1, 0.95)], on(0, 0, z), 22, 0, 2 * math.pi)
    lathe(p["iron", "round"], [(2.1, 0.26), (2.36, 0.26), (2.36, 0.32), (2.42, 0.32), (2.44, 0)], on(0.05, 0, 0, UP), 14)
    drum(p["iron", "round"], (-0.95, 0, 2.15), (-0.95, 0, 2.55), 0.06, sides=8)
    lathe(p["iron", "round"], [(2.5, 0.06), (2.52, 0.14), (2.6, 0.12), (2.62, 0)], on(-0.95, 0, 0, UP), 10)
    # The walkway and the ladder on the near side.
    for x in (0.98, 1.36):
        beam(p["steel"], (x, -1.32, -0.2), (x, -0.62, 2.12), 0.05, 0.05, up=(1, 0, 0))
    for i in range(7):
        t = (i + 0.7) / 7.4
        beam(p["steel"], (0.98, -1.32 + 0.7 * t, -0.2 + 2.32 * t), (1.36, -1.32 + 0.7 * t, -0.2 + 2.32 * t), 0.04, 0.04)
    drum(p["iron", "round"], (-0.35, -0.8, 0.62), (-0.35, -1.2, 0.5), 0.08, sides=9)
    drum(p["iron", "round"], (-0.35, -1.2, 0.56), (-0.35, -1.2, -0.2), 0.08, sides=9)
    lathe(p["redlead", "round"], [(0.72, 0.03), (0.74, 0.17), (0.78, 0.17), (0.8, 0.03)], on(-0.35, -1.2, 0, UP), 12)
    p.done(0.018, flat=("round", "rivets"), smooth=("round",))


def fueltank_wreck():
    """Split along the top and burnt out, one end off its cradle."""
    p = Parts("fueltank-wreck")
    rng = random.Random(9)
    scorched(p["scorch", "ground"], 2.6, rng, 0.1, stretch=(1.05, 0.9))
    lie = on(-0.05, 0, 1.02, Matrix.Rotation(0.13, 4, "Z") @ Matrix.Rotation(0.14, 4, "Y"))
    wobble = lambda q, a: Vector((q.x, q.y * (1 + 0.05 * math.sin(3 * q.x)), q.z * (1 - 0.07 * math.sin(2 * q.x + 1))))
    fine = TANK[:6] + [(-1.7 + 3.4 * i / 8, 0.95) for i in range(1, 8)] + TANK[6:]

    def skin(bm, out, under):
        # From the split's one lip round underneath to the other; the lips stand off, ragged, and curl out.
        n = 20
        rows = []
        for i, (x, r) in enumerate(fine):
            gap = 0.95 * max(0, 1 - ((x - 0.15) / 1.75) ** 2) ** 0.5
            row = []
            for k in range(n + 1):
                t = k / n
                a = math.pi / 2 + gap + (2 * math.pi - 2 * gap) * t
                edge = max(0, 1 - min(t, 1 - t) / 0.17) if gap > 0.05 else 0
                rr = max(0.001, r - (0 if out else 0.04)) + 0.5 * edge ** 1.6 * (0.7 + 0.4 * math.sin(5 * x + (2 if t > 0.5 else 0)))
                row.append(bm.verts.new(lie @ wobble(Vector((x, rr * math.cos(a), rr * math.sin(a))), a)))
            rows.append(row)
        for a, b in zip(rows, rows[1:]):
            for k in range(n):
                f = (a[k], b[k], b[k + 1], a[k + 1])
                bm.faces.new(f[::-1] if under else f)
    skin(p["burnt", "skins"], True, True)
    skin(p["char", "skins"], False, False)
    cradle(p, -1.1)
    block(p["concrete", "broken"], (1.15, 0.1, -0.4), (0.46, 1.5, 0.75), 0.2)
    debris(p, 0.4, 2.0, -1.5, 1.4, 9, rng, 0.05, ("burnt", "char", "soot"))
    for a, b in (((0.8, -1.5, 0.1), (2.1, -1.1, 0.16)), ((0.9, -1.25, 0.1), (2.2, -0.85, 0.2))):
        beam(p["burnt"], a, b, 0.05, 0.05)
    for t in (0.15, 0.4, 0.65, 0.9):
        a, b = Vector((0.8, -1.5, 0.1)).lerp(Vector((2.1, -1.1, 0.16)), t), Vector((0.9, -1.25, 0.1)).lerp(Vector((2.2, -0.85, 0.2)), t)
        beam(p["burnt"], a, b, 0.04, 0.04)
    p.done(0.018, flat=("ground", "skins"), smooth=("ground", "skins"), open_=("ground", "skins"))


# --- the farms, and what else stands about ---------------------------------------------------

def yard_wall(p, a, b, rng, high=0.55):
    """A low wall of rough stones with a coping."""
    a, b = Vector((*a, 0)), Vector((*b, 0))
    long, turn = (b - a).length, math.atan2(b.y - a.y, b.x - a.x)
    for k in range(2):
        x = 0.0
        while x < long - 0.05:
            w = min(long - x, rng.uniform(0.32, 0.55))
            c = a + (b - a) * ((x + w / 2) / long)
            block(p["stone", "walls"], (c.x, c.y, -0.3 + k * (high / 2 + 0.15)), (w - 0.02, 0.26 + rng.uniform(-0.03, 0.03), high / 2 + 0.14), turn)
            x += w
    x = 0.0
    while x < long - 0.05:
        w = min(long - x, 0.5)
        c = a + (b - a) * ((x + w / 2) / long)
        block(p["stone", "walls"], (c.x, c.y, high), (w - 0.02, 0.34, 0.09), turn)
        x += w


def farmhouse():
    """A plastered house under red tiles, with a lean-to and a walled yard."""
    p = Parts("farmhouse")
    rng = random.Random(2)
    block(p["plaster"], (-0.5, 0.45, -0.5), (3.7, 2.3, 2.5))
    block(p["stone"], (-0.5, 0.45, -0.5), (3.82, 2.42, 0.72))
    for s, x in ((-1, -2.35), (1, 1.35)):
        for k in range(6):
            long = (0.4, 0.25)[k % 2]
            block(p["stone", "dressed"], (x - s * (long / 2 - 0.03), -0.705, 0.24 + 0.29 * k), (long, 0.09, 0.27))
    pitched(p, "rooftile", "plaster", -2.6, 1.6, 0.45, 1.47, 1.98, 3.55, rng, rows=7, tile=0.46)
    chimney(p, -1.8, 0.62, 2.7, 4.05, rng, wide=0.46)
    for x in (-1.45, 0.45):
        window(p, x, -0.7, 0.74, 0.44, 0.62, True, bars=(1, 1), shutters=True)
    door(p, -0.5, -0.7, 0.02, 0.6, 1.26, "shutter")
    block(p["plaster"], (1.98, -0.3, -0.5), (1.3, 1.8, 1.92))
    block(p["stone"], (1.98, -0.3, -0.5), (1.4, 1.9, 0.66))
    pitched(p, "rooftile", "plaster", 1.34, 2.86, -0.3, 1.14, 1.4, 2.25, rng, rows=5, tile=0.46, over=0.16)
    window(p, 1.95, -1.2, 0.5, 0.4, 0.5, True, bars=(1, 1))
    yard_wall(p, (-2.45, -0.95), (-2.45, -2.3), rng)
    yard_wall(p, (-2.45, -2.35), (0.0, -2.35), rng)
    # A woodpile and a butt by the wall.
    for k in range(3):
        for i in range(5 - k):
            y, z = -1.0 - 0.0, 0.08 + 0.15 * k
            drum(p["wood", "round"], (0.72 + 0.155 * i + 0.078 * k, -0.78, z), (0.72 + 0.155 * i + 0.078 * k, -1.2, z), 0.075, sides=7)
    lathe(p["wood", "pots"], [(-0.1, 0.0), (-0.1, 0.2), (0.25, 0.25), (0.6, 0.2), (0.6, 0.16), (0.52, 0.16), (0.52, 0)], on(-2.15, -0.98, 0, UP), 11)
    p.done(0.016, flat=FLAT, smooth=("pots", "round"), bevels={"dressed": 0.022, "walls": 0.03, "plaster": 0.03, "tiles": 0.014, "frames": 0.007})


def barn():
    """Rough stone, a sagging tiled roof with slipped tiles, tall plank doors, a cart of hay."""
    p = Parts("barn")
    rng = random.Random(7)
    front = -0.95
    block(p["stone"], (0, 0.3, -0.5), (4.3, 2.5, 2.32))
    clear = [(-0.25, 1.25, 0, 1.75), (-1.6, -1.0, 0.8, 1.3)]
    dressed(p["stone", "dressed"], -2.12, 2.12, front, 0.0, 1.7, 0.5, rng, clear=clear)
    for s in (-1, 1):
        for k in range(6):
            long = (0.44, 0.28)[k % 2]
            block(p["stone", "dressed"], (s * (2.18 - long / 2), front - 0.01, 0.0 + 0.3 * k), (long, 0.11, 0.28))
    pitched(p, "rooftile", "stone", -2.42, 2.42, 0.3, 1.6, 1.78, 3.6, rng, rows=7, tile=0.5, skip=0.035)
    for x in (0.16, 0.84):
        n = 4
        for i in range(n):
            block(p["wood"], (x - 0.33 + 0.66 * (i + 0.5) / n, front - 0.05, -0.02), (0.66 / n - 0.014, 0.07, 1.62))
        for z in (0.25, 1.25):
            block(p["iron"], (x, front - 0.1, z), (0.58, 0.03, 0.07))
        beam(p["wood"], (x - 0.28, front - 0.105, 0.36), (x + 0.28, front - 0.105, 1.24), 0.04, 0.09)
    block(p["wood"], (0.5, front - 0.06, 1.62), (1.62, 0.18, 0.18))
    block(p["darkglass"], (-1.3, front - 0.02, 0.85), (0.4, 0.05, 0.4))
    block(p["stone", "dressed"], (-1.3, front - 0.05, 0.73), (0.62, 0.17, 0.1))
    # The cart.
    x, y = -1.75, -1.95
    block(p["wood"], (x, y, 0.36), (1.5, 0.86, 0.09))
    for s in (-1, 1):
        for z in (0.5, 0.68):
            beam(p["wood"], (x - 0.76, y + s * 0.45, z), (x + 0.76, y + s * 0.47, z), 0.05, 0.12)
        beam(p["wood"], (x + 0.7, y + s * 0.3, 0.4), (x + 1.85, y + s * 0.22, 0.02), 0.07, 0.08)
        lathe(p["wood", "round"], [(-0.04, 0.3), (-0.04, 0.38), (0.04, 0.38), (0.04, 0.3), (-0.04, 0.3)], on(x - 0.1, y + s * 0.56, 0.33, Y), 14)
        for i in range(6):
            a = math.pi * i / 3
            beam(p["wood"], (x - 0.1, y + s * 0.56, 0.33), (x - 0.1 + 0.32 * math.cos(a), y + s * 0.56, 0.33 + 0.32 * math.sin(a)), 0.04, 0.05, up=(0, 1, 0))
    for _ in range(9):
        lump(p["hay", "hay"], (x + rng.uniform(-0.5, 0.5), y + rng.uniform(-0.2, 0.2), 0.68 + rng.uniform(0, 0.16)), (0.62, 0.5, 0.42), rng, 0.16)
    p.done(0.016, flat=FLAT + ("hay",), smooth=("round",), bevels={"dressed": 0.024, "stone": 0.03, "tiles": 0.014})


def cottage():
    """Two rooms of stone under slate, and a garden wall."""
    p = Parts("cottage")
    rng = random.Random(15)
    front = -0.9
    block(p["stone"], (0, 0.2, -0.5), (3.1, 2.2, 2.18))
    clear = [(0.4, 1.1, 0.55, 1.3), (-0.75, -0.05, 0, 1.45)]
    dressed(p["stone", "dressed"], -1.5, 1.5, front, 0.0, 1.62, 0.5, rng, clear=clear)
    pitched(p, "slate", "stone", -1.8, 1.8, 0.2, 1.42, 1.62, 3.05, rng, rows=6, tile=0.5)
    chimney(p, 1.2, 0.36, 2.3, 3.5, rng, wide=0.44, pots=1)
    window(p, 0.75, front, 0.62, 0.44, 0.58, True, bars=(1, 1), shutters=True)
    door(p, -0.4, front, 0.02, 0.6, 1.26, "shutter")
    window(p, -1.15, front, 0.75, 0.26, 0.42, False, bars=(0, 1))
    yard_wall(p, (-1.5, -2.0), (0.1, -2.0), rng, 0.46)
    yard_wall(p, (0.75, -2.0), (1.95, -2.0), rng, 0.46)
    p.done(0.016, flat=FLAT, smooth=("pots",), bevels={"dressed": 0.024, "walls": 0.03, "stone": 0.03, "tiles": 0.014, "frames": 0.007})


def lock():
    """The lock's gates, shut: planked leaves with their balance beams, a plank way over with a rail, winding gear."""
    p = Parts("lock")
    for s in (-1, 1):
        block(p["stone"], (s * 2.6, 0, -2.2), (0.6, 1.9, 2.14))
        block(p["stone"], (s * 2.6, 0, -0.08), (0.74, 2.0, 0.16))
        foot, head = Vector((s * 2.35, -0.35, 0)), Vector((s * 0.03, -0.75, 0))
        n = 8
        for i in range(n):
            a, b = [foot.lerp(head, (k + 0.02) / n) for k in (i, i + 0.94)]
            beam(p["wood", "gates"], (*((a + b) / 2)[:2], -1.9), (*((a + b) / 2)[:2], -0.12), 0.14, (b - a).length, up=(head - foot).normalized())
        for z in (-0.95, -0.3):
            beam(p["sleeper"], foot + Vector((0, -0.12, z)), head + Vector((0, -0.12, z)), 0.12, 0.2)
        # The balance beam, square and heavy, run back over the bank.
        beam(p["sleeper"], head.lerp(foot, 0.1) + Vector((0, 0.05, 0.42)), foot + Vector((s * 0.75, 0.2, 0.46)), 0.24, 0.24)
        block(p["chalk"], (*(foot + Vector((s * 0.68, 0.19, 0)))[:2], 0.33), (0.2, 0.27, 0.27), math.atan2(0.4, 2.3) * s)
        q = foot.lerp(head, 0.45)
        beam(p["iron"], (q.x, q.y - 0.1, -0.1), (q.x, q.y - 0.1, 0.95), 0.08, 0.05, up=(1, 0, 0))
        lathe(p["iron", "round"], [(-0.05, 0.1), (-0.05, 0.2), (0.03, 0.2), (0.03, 0.1)], on(q.x, q.y - 0.18, 0.72, Y), 10)
        for i in range(4):
            x = s * (0.33 + 0.66 * i)
            block(p["plank"], (x, 0.3, -0.05), (0.62, 1.0, 0.1))
        drum(p["iron", "round"], (s * 2.4, 0.76, 0.0), (s * 2.4, 0.76, 0.95), 0.035, sides=7)
        drum(p["iron", "round"], (s * 0.8, 0.76, 0.0), (s * 0.8, 0.76, 0.95), 0.035, sides=7)
    for z in (0.5, 0.93):
        drum(p["iron", "round"], (-2.4, 0.76, z), (2.4, 0.76, z), 0.028, sides=6)
    p.done(0.02, flat=("round",), smooth=("round",), bevels={"stone": 0.04})


def bag(bm, at, turn, size, rng):
    """A filled sandbag: a flattened pillow, slumped, its ends tied."""
    made = bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=5, radius=1)["verts"]
    m = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, "Z")
    sag = rng.uniform(-0.03, 0.03)
    for v in made:
        c = v.co
        box = lambda t, k: math.copysign(abs(t) ** k, t)
        q = Vector((box(c.x, 0.6) * size[0] / 2, box(c.y, 0.6) * size[1] / 2, box(c.z, 0.7) * size[2] / 2))
        q.z -= 0.05 * (q.y / size[1]) ** 2 + sag * q.y
        v.co = m @ q


def emplacement():
    """A ring of sandbags open behind, and in it a machine gun on its mount."""
    p = Parts("emplacement")
    rng = random.Random(21)
    r = 1.95
    for c in range(4):
        n = 19
        for i in range(n):
            a = (i + 0.5 * (c % 2)) * 2 * math.pi / n
            # Open to the south as the model lies, as the plain one is.
            if abs((math.degrees(a) + 270) % 360 - 180) < (22 if c < 3 else 105):
                continue
            rr = r + rng.uniform(-0.04, 0.04) - 0.02 * c
            bag(p["sandbag", "bags"], (rr * math.cos(a), rr * math.sin(a), 0.08 + 0.205 * c), a + rng.uniform(-0.08, 0.08), (0.42, 0.68, 0.25), rng)
    # The gun, looking along x over the bags.
    top = Vector((0.95, 0, 0.98))
    for a in (0.5, 2.6, 4.2):
        drum(p["iron", "round"], top - Vector((0, 0, 0.12)), (0.95 + 0.55 * math.cos(a), 0.55 * math.sin(a), 0.0), 0.045, sides=7)
    drum(p["iron", "round"], top - Vector((0, 0, 0.2)), top, 0.07, sides=8)
    aim = Vector((1, 0, 0.16)).normalized()
    beam(p["gunmetal"], top + aim * -0.45, top + aim * 0.28, 0.12, 0.17)
    drum(p["gunmetal", "round"], top + aim * 0.28, top + aim * 1.15, 0.062, sides=9)
    drum(p["gunmetal", "round"], top + aim * 1.15, top + aim * 1.4, 0.035, 0.05, sides=8)
    for i in range(6):
        q = top + aim * (0.36 + 0.13 * i)
        drum(p["iron", "round"], q, q + aim * 0.05, 0.074, sides=9)
    beam(p["wood"], top + aim * -0.45 + Vector((0, 0, -0.02)), top + aim * -0.85 + Vector((0, 0, -0.08)), 0.07, 0.16)
    block(p["drab"], (0.95, 0.24, 0.8), (0.3, 0.2, 0.22))
    for x, y, turn in ((1.45, 0.75, 0.6), (1.35, -0.85, -0.5)):
        block(p["drab"], (x, y, 0.0), (0.42, 0.24, 0.3), turn)
    p.done(0.014, flat=("bags", "round"), smooth=("bags", "round"))


def pole():
    """A telegraph pole: two arms, their insulators, a stay."""
    p = Parts("pole")
    drum(p["bark", "round"], (0, 0, -0.5), (0, 0, 4.15), 0.095, 0.065, sides=8)
    drum(p["iron", "round"], (0, 0, 4.13), (0, 0, 4.22), 0.1, 0.02, sides=8)
    for z, wide in ((3.75, 1.4), (3.32, 1.1)):
        beam(p["wood"], (0.08, -wide / 2, z), (0.08, wide / 2, z), 0.08, 0.1)
        for s in (-1, 1):
            beam(p["iron"], (0.1, 0, z - 0.3), (0.1, s * wide * 0.3, z - 0.02), 0.03, 0.03)
            for y in (0.45, 0.24):
                lathe(p["chalk", "round"], [(z + 0.05, 0.03), (z + 0.09, 0.055), (z + 0.16, 0.05), (z + 0.2, 0)], on(0.08, s * wide * y, 0, UP), 7)
    p.done(0.01, flat=("round",), smooth=("round",))


# --- silk, and the charge ------------------------------------------------------------------

def canopy():
    """An open parachute: z = 0 is the hem, its lines run down to a man's shoulders 2.5 m below."""
    p = Parts("canopy")
    gores, r = 16, 1.75

    def at(out):
        def point(u, v):
            a = 2 * math.pi * u
            lift = math.sin(math.pi / 2 * v)  # v: 0 at the hem, 1 at the vent
            bulge = abs(math.sin(gores * a / 2))
            rr = (r + 0.1 * bulge * (1 - 0.5 * v) - (0 if out else 0.03)) * math.cos(math.pi / 2 * min(v, 0.94)) ** 0.85
            hem = 0.13 * bulge * (1 - v) ** 3
            return Vector((rr * math.cos(a), rr * math.sin(a), 1.42 * lift - 0.05 - (0 if out else 0.03) + hem))
        return point
    sheet(p["silk", "sheet"], at(True), gores * 2, 6)
    sheet(p["silk", "sheet"], at(False), gores * 2, 6, under=True)
    for i in range(gores):
        a = 2 * math.pi * i / gores
        s = 1 if math.sin(a) > 0 else -1
        beam(p["rope", "wires"], (r * math.cos(a), r * math.sin(a), -0.03), (0.0, s * 0.2, -2.55), 0.022, 0.022, up=(math.cos(a), math.sin(a), 0.2))
    p.done(0, flat=("wires",), smooth=("sheet",), open_=("sheet",))


def parachute():
    """The silk where it fell: a long slack heap, blown one way, its gathers running to the lines."""
    p = Parts("parachute")
    rng = random.Random(27)
    f = [rng.uniform(0, 6) for _ in range(6)]

    def at(u, v):
        a, r = -2 * math.pi * u, max(0.02, v)
        reach = 1 + 0.12 * math.sin(3 * a + f[0]) + 0.08 * math.sin(5 * a + f[1]) + 0.05 * math.sin(11 * a + f[2])
        x, y = 1.65 * reach * r * math.cos(a), 1.12 * reach * r * math.sin(a)
        heap = 0.46 * math.exp(-((x + 0.35) / 0.75) ** 2 - ((y - 0.1) / 0.5) ** 2) + 0.26 * math.exp(-((x - 0.7) / 0.5) ** 2 - ((y + 0.25) / 0.42) ** 2)
        gather = 0.085 * r * (1 - r ** 6) * math.sin(15 * a + 2.5 * math.sin(3 * r + f[3])) + 0.05 * math.sin(4 * x + 2 * y + f[4]) * (1 - r)
        return Vector((x, y, max(0.03, heap * (1 - r ** 3) + gather + 0.09) if r < 0.96 else -0.05))
    sheet(p["silk", "sheet"], at, 48, 11)
    for i in range(7):  # the lines, trailing off
        y = -0.3 + 0.1 * i
        pts = [Vector((1.3 + 0.32 * k, y * (1 - 0.16 * k) + 0.08 * math.sin(1.7 * k + f[i % 6]), 0.05)) for k in range(5)]
        for a, b in zip(pts, pts[1:]):
            beam(p["rope", "wires"], a, b, 0.025, 0.025)
    block(p["webbing"], (2.62, 0.02, -0.02), (0.34, 0.26, 0.12), 0.4)
    p.done(0.02, flat=("wires",), smooth=("sheet",), open_=("sheet",))


def charge():
    """A satchel charge: its flap down, strapped, the pencil and a turn of cord on top. Bigger than life, as the men are."""
    p = Parts("charge")
    block(p["satchel"], (0, 0, -0.04), (0.78, 0.52, 0.4))
    block(p["satchel"], (0, -0.02, 0.35), (0.82, 0.57, 0.07))
    block(p["satchel"], (0, -0.28, 0.16), (0.8, 0.05, 0.24))
    for x in (-0.22, 0.22):
        block(p["leather"], (x, -0.02, 0.39), (0.1, 0.62, 0.045))
        block(p["leather"], (x, -0.315, 0.02), (0.1, 0.04, 0.4))
        block(p["iron"], (x, -0.345, 0.16), (0.13, 0.03, 0.09))
    pts = [Vector((0.42 * math.cos(a), 0.1 + 0.36 * math.sin(a), 0.5 + 0.1 * math.sin(a))) for a in [math.pi * k / 8 for k in range(9)]]
    for a, b in zip(pts, pts[1:]):
        beam(p["webbing"], a, b, 0.09, 0.03)
    drum(p["steel"], (-0.02, 0.05, 0.47), (0.02, -0.2, 0.47), 0.035, sides=7)
    p.done(0.018)


PIECES = {
    "bridge": bridge, "bridge-wreck": bridge_wreck, "bridge-damaged": bridge_damaged, "engine": engine, "wagon": wagon, "dakota": dakota,
    "exchange": exchange, "exchange-wreck": exchange_wreck, "drums": drums, "drums-wreck": drums_wreck, "tarpaulin": tarpaulin, "tarpaulin-wreck": tarpaulin_wreck,
    "fueltank": fueltank, "fueltank-wreck": fueltank_wreck, "farmhouse": farmhouse, "barn": barn, "cottage": cottage, "lock": lock, "emplacement": emplacement,
    "pole": pole, "canopy": canopy, "parachute": parachute, "charge": charge,
}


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
