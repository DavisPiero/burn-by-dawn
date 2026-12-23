"""The men, ours and the garrison, made once in Blender (ART-ISO.md, The France kit, part 3).

    "/Applications/Blender 5.2.app/Contents/MacOS/Blender" -b --factory-startup -noaudio \
        --python-exit-code 1 --python tools/iso/build_men.py

Works as build_france.py does, whose tools it borrows: it adds to
assets/Source/iso/men.blend the figures that are not in it yet, and touches
none that is there but by `-- --remake id,id`. Then: export.py -- men.

A figure faces along x, z is up, life size in metres, his feet at the origin.
The game makes him larger. Ours are hunched, as they are sneaking; the garrison
stands upright (the operator's, 23 Dec 2026).
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import build_france as kit  # noqa: E402
from build_france import Parts, block, drum  # noqa: E402

kit.MASTER = os.path.join(kit.REPO, "assets", "Source", "iso", "men.blend")
V = Vector


# --- a body ---------------------------------------------------------------------------

def ball(bm, at, size, detail=2):
    size = (size,) * 3 if isinstance(size, (int, float)) else size
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1, matrix=Matrix.Translation(at) @ Matrix.Diagonal((*size, 1)))


def limb(bm, points, radii, sides=9):
    """An arm or a leg: from joint to joint, each joint rounded."""
    for a, b, r, s in zip(points, points[1:], radii, radii[1:]):
        drum(bm, a, b, r, s, sides=sides)
    for p, r in zip(points, radii):
        ball(bm, p, r, 1)


def loft(bm, rings, sides=14, wave=0.0):
    """A trunk or a coat: rings of (middle, half its depth, half its width), closed at both ends."""
    made = []
    for i, (at, deep, wide) in enumerate(rings):
        a, b = V(rings[max(0, i - 1)][0]), V(rings[min(len(rings) - 1, i + 1)][0])
        front = V((0, 1, 0)).cross((b - a).normalized())
        ring = []
        for k in range(sides):
            t = 2 * math.pi * k / sides
            fold = 1 + (wave * math.sin(5 * t) if i == 0 else 0)
            ring.append(bm.verts.new(V(at) + front * math.cos(t) * deep * fold + V((0, 1, 0)) * math.sin(t) * wide * fold))
        made.append(ring)
    for p, q in zip(made, made[1:]):
        for k in range(sides):
            j = (k + 1) % sides
            bm.faces.new((p[k], p[j], q[j], q[k]))
    bm.faces.new(made[0][::-1])
    bm.faces.new(made[-1])


def bowl(bm, at, line, tilt=0.0, sides=16, stretch=1.1):
    """A helmet: (height, radius) from the brim up, longer than it is wide."""
    place = Matrix.Translation(at) @ Matrix.Rotation(tilt, 4, "Y") @ Matrix.Diagonal((stretch, 1, 1, 1)) @ kit.UP
    kit.lathe(bm, line, place, sides)


# --- weapons: `butt` to `muzzle` ---------------------------------------------------------

def rifle(p, butt, muzzle):
    a, b = V(butt), V(muzzle)
    along = b - a
    kit.beam(p["wood"], a, a + along * 0.28, 0.045, 0.12)
    kit.beam(p["wood"], a + along * 0.26, a + along * 0.8, 0.05, 0.065)
    drum(p["gunmetal", "round"], a + along * 0.3 + V((0, 0, 0.03)), b + V((0, 0, 0.02)), 0.018, sides=6)


def sten(p, butt, muzzle):
    a, b = V(butt), V(muzzle)
    along = b - a
    side = V((0, 0, 1)).cross(along).normalized()
    drum(p["gunmetal", "round"], a + along * 0.38, b, 0.032, sides=7)
    drum(p["gunmetal", "round"], a, a + along * 0.4, 0.02, sides=6)
    kit.beam(p["gunmetal"], a + V((0, 0, 0.03)), a + V((0, 0, -0.13)), 0.035, 0.035, up=(1, 0, 0))
    mag = a + along * 0.66
    kit.beam(p["gunmetal"], mag, mag + side * 0.24, 0.05, 0.035)


def bren(p, butt, muzzle):
    a, b = V(butt), V(muzzle)
    along = b - a
    kit.beam(p["wood"], a, a + along * 0.22, 0.06, 0.15)
    kit.beam(p["gunmetal"], a + along * 0.2, a + along * 0.56, 0.075, 0.11)
    drum(p["gunmetal", "round"], a + along * 0.55, b, 0.032, sides=7)
    drum(p["gunmetal", "round"], b - along * 0.05, b, 0.045, sides=7)
    # The curved magazine on top, which is what a Bren is known by.
    m = a + along * 0.45
    for t, u in ((0, 0.5), (0.5, 1)):
        at = lambda k: m + V((0.09 * k * k, 0, 0.05 + 0.27 * k))
        kit.beam(p["gunmetal"], at(t), at(u), 0.05, 0.1, up=(1, 0, 0))
    for s in (-1, 1):  # the bipod, folded forward
        drum(p["gunmetal", "round"], a + along * 0.78, a + along * 0.98 + V((0, s * 0.05, -0.1)), 0.014, sides=5)


# --- ours ----------------------------------------------------------------------------------

def trooper(name, weapon, stout=1.0, low=0.0):
    """Hunched and stepping forward, knees bent, his head up and looking where he goes. `low`: metres lower than the rest."""
    p = Parts(name)
    hip = V((-0.12, 0, 0.8 - low))
    neck = V((0.25, 0, 1.27 - low))
    w = stout
    # Legs: the left one forward, the right pushing off its toe.
    for side, knee, ankle, toe in ((1, V((0.33, 0.15, 0.5 - low * 0.5)), V((0.2, 0.15, 0.1)), 0.0), (-1, V((0.05, -0.15, 0.4 - low * 0.5)), V((-0.42, -0.15, 0.17)), -0.5)):
        limb(p["trousers", "round"], [hip + V((0, side * 0.1, 0)), knee, ankle], [0.13 * w, 0.095 * w, 0.075])
        foot = Matrix.Translation(ankle) @ Matrix.Rotation(-toe, 4, "Y")
        ball(p["boot", "round"], foot @ V((0.07, 0, -0.045)), (0.15, 0.062, 0.062))
        drum(p["boot", "round"], foot @ V((0, 0, -0.06)), foot @ V((-0.01, 0, 0.09)), 0.075, 0.085, sides=9)
    # The smock, its skirt over the thighs; the back rounded.
    back = V((-0.07, 0, 0.08))
    loft(p["smock", "round"], [(hip + V((0.03, 0, -0.14)), 0.2 * w, 0.23 * w), (hip + V((0, 0, 0.02)), 0.19 * w, 0.215 * w),
                               (hip.lerp(neck, 0.4) + back, 0.17 * w, 0.2 * w), (hip.lerp(neck, 0.75) + back, 0.175 * w, 0.235 * w), (neck + V((-0.03, 0, 0.03)), 0.1, 0.11)], wave=0.05)
    # Webbing: a belt, braces, two pouches.
    loft(p["webbing", "round"], [(hip + V((0.02, 0, 0.03)), 0.2 * w, 0.225 * w), (hip + V((0.045, 0, 0.085)), 0.197 * w, 0.223 * w)])
    chest = hip.lerp(neck, 0.55) + V((0.13, 0, -0.1))
    for s in (-1, 1):
        ball(p["webbing", "round"], chest + V((0.01, s * 0.1, 0)), (0.06, 0.055, 0.085), 1)
    # Head and helmet, netted and stuck with scrim.
    head = neck + V((0.13, 0, 0.17))
    drum(p["skin", "round"], neck + V((-0.01, 0, 0)), head, 0.06, sides=8)
    ball(p["skin", "round"], head, (0.1, 0.085, 0.12))
    crown = head + V((-0.01, 0, 0.035))
    bowl(p["helmet", "round"], crown, [(-0.015, 0.1), (-0.02, 0.15), (0.03, 0.148), (0.09, 0.125), (0.135, 0.075), (0.15, 0)], tilt=-0.12)
    rng = kit.random.Random(len(name) * 7)
    for i in range(17):
        a, up = rng.uniform(0, 6.28), rng.uniform(0.0, 0.12)
        r = 0.15 * math.sqrt(max(0.05, 1 - (up / 0.16) ** 2))
        kit.lump(p["khaki" if i % 3 else "leaf", "scrim"], crown + V((1.1 * r * math.cos(a), r * math.sin(a), up)), (0.07, 0.07, 0.035), rng, 0.3)
    # Both hands on the weapon, held low across him.
    grip, fore, butt, muzzle = V((0.3, -0.13, 0.88 - low)), V((0.58, 0.02, 0.86 - low)), V((0.04, -0.21, 0.92 - low)), V((0.92, 0.16, 0.83 - low))
    long = {"rifle": 0.18, "bren": 0.24, "sten": -0.12}[weapon]
    muzzle += (muzzle - butt).normalized() * long
    {"rifle": rifle, "bren": bren, "sten": sten}[weapon](p, butt, muzzle)
    shoulder = hip.lerp(neck, 0.82) + back * 0.6
    for s, elbow, hand in ((-1, V((0.06, -0.33, 0.86 - low)), grip), (1, V((0.34, 0.27, 0.8 - low)), fore)):
        limb(p["smock", "round"], [shoulder + V((0, s * 0.21 * w, 0)), elbow, hand + V((-0.05, s * 0.03, 0.0))], [0.09 * w, 0.075 * w, 0.055])
        ball(p["skin", "round"], hand, (0.055, 0.045, 0.045), 1)
    return p, hip, neck, head, crown


def finish(p):
    p.done(0.008, flat=("round", "scrim", "leaves"), smooth=("round", "scrim"))


def leader():
    """Sten, map case on his hip, chevrons, field glasses."""
    p, hip, neck, head, crown = trooper("leader", "sten")
    block(p["leather"], hip + V((0.0, 0.25, -0.22)), (0.26, 0.06, 0.24), 0.0, (0, 0.1))
    drum(p["leather", "round"], hip + V((0.0, 0.24, 0.0)), neck + V((-0.06, -0.12, 0.05)), 0.016, sides=5)
    for s in (-1, 1):
        for k in range(3):
            at = V((0.02, s * 0.3, 1.0 - 0.045 * k))
            for t in (-1, 1):
                kit.beam(p["chalk"], at, at + V((0.05 * t, 0, 0.04)), 0.03, 0.022, up=(0, 1, 0))
    finish(p)


def sapper():
    """Sten, and a great pack of explosive on his back, a coil of cord on it."""
    p, hip, neck, head, crown = trooper("sapper", "sten")
    turn = Matrix.Translation(hip.lerp(neck, 0.56) + V((-0.25, 0, 0.17))) @ Matrix.Rotation(0.72, 4, "Y")
    for size, up in (((0.24, 0.42, 0.5), -0.25), ((0.27, 0.45, 0.09), 0.2)):
        bmesh.ops.create_cube(p["satchel"], size=1, matrix=turn @ Matrix.Translation((0, 0, up + size[2] / 2)) @ Matrix.Diagonal((*size, 1)))
    for y in (-0.12, 0.12):
        bmesh.ops.create_cube(p["leather"], size=1, matrix=turn @ Matrix.Translation((-0.01, y, 0.02)) @ Matrix.Diagonal((0.29, 0.045, 0.56, 1)))
    ring = [turn @ V((-0.16, 0.13 * math.cos(a), 0.0 + 0.13 * math.sin(a))) for a in [2 * math.pi * k / 10 for k in range(11)]]
    for a, b in zip(ring, ring[1:]):
        drum(p["chalk", "round"], a, b, 0.032, sides=6)
    finish(p)


def scout():
    """The lowest of them, a rifle, field glasses, leaves in his helmet."""
    p, hip, neck, head, crown = trooper("scout", "rifle", stout=0.92, low=0.07)
    chest = hip.lerp(neck, 0.72) + V((0.2, 0, -0.06))
    for s in (-1, 1):
        drum(p["lampblack", "round"], chest + V((-0.03, s * 0.045, 0.03)), chest + V((0.09, s * 0.05, -0.05)), 0.036, 0.045, sides=8)
    for i, (a, tall) in enumerate(((0.3, 0.12), (2.7, 0.15), (1.6, 0.1), (-1.9, 0.13))):
        foot = crown + V((0.08 * math.cos(a), 0.08 * math.sin(a), 0.1))
        top = foot + V((0.1 * math.cos(a), 0.1 * math.sin(a), tall))
        drum(p["bark", "round"], foot, top, 0.01, 0.006, sides=4)
        for k in (0.4, 1.0):
            q = foot.lerp(top, k)
            for s in (-1, 1):
                ball(p["leaf", "round"], q + V((s * 0.05 * math.sin(a), -s * 0.05 * math.cos(a), 0.02)), (0.06, 0.045, 0.02), 1)
    finish(p)


def gunner():
    """The broadest, a Bren, spare magazines slung."""
    p, hip, neck, head, crown = trooper("gunner", "bren", stout=1.17)
    for s in (-1, 1):
        block(p["webbing"], hip + V((0.02, s * 0.27, -0.12)), (0.2, 0.11, 0.22))
    pack = Matrix.Translation(hip.lerp(neck, 0.5) + V((-0.26, 0, 0.13))) @ Matrix.Rotation(0.72, 4, "Y")
    bmesh.ops.create_cube(p["webbing"], size=1, matrix=pack @ Matrix.Diagonal((0.13, 0.3, 0.27, 1)))
    finish(p)


# --- the garrison ----------------------------------------------------------------------------

def soldier(p, at=(0, 0), slung=True, torch=True, turn=0.0):
    """Upright in his greatcoat, a rifle slung or held, a torch in his hand."""
    q = Parts("soldier")
    q.meshes = {}
    for side, x in ((1, 0.07), (-1, -0.07)):
        ball(q["boot", "round"], (x + 0.06, side * 0.1, 0.05), (0.15, 0.065, 0.06))
        drum(q["boot", "round"], (x, side * 0.1, 0.03), (x, side * 0.1, 0.5), 0.08, 0.1, sides=9)
    loft(q["greatcoat", "round"], [(V((0, 0, 0.4)), 0.27, 0.29), (V((0, 0, 0.72)), 0.21, 0.235), (V((0, 0, 0.98)), 0.16, 0.19),
                                   (V((0.01, 0, 1.22)), 0.17, 0.22), (V((0, 0, 1.4)), 0.14, 0.215), (V((0, 0, 1.5)), 0.09, 0.09)], wave=0.07)
    loft(q["leather", "round"], [(V((0, 0, 0.96)), 0.178, 0.208), (V((0, 0, 1.02)), 0.178, 0.208)])
    ball(q["skin", "round"], (0.03, 0, 1.6), (0.098, 0.085, 0.12))
    drum(q["greatcoat", "round"], (0, 0, 1.44), (0.01, 0, 1.55), 0.1, 0.105, sides=10)
    # The helmet: a deep skirt flared over the ears and neck.
    bowl(q["stahlhelm", "round"], (0.015, 0, 1.64), [(-0.06, 0.13), (-0.07, 0.172), (-0.02, 0.146), (0.05, 0.138), (0.11, 0.105), (0.145, 0.055), (0.152, 0)], tilt=0.03, stretch=1.14)
    drum(q["leather", "round"], (-0.17, -0.1, 0.92), (-0.17, 0.1, 0.92), 0.075, sides=9)
    if slung:
        rifle(q, (-0.17, -0.2, 0.72), (-0.13, -0.13, 1.92))
        drum(q["leather", "round"], (0.12, -0.17, 1.3), (-0.08, -0.17, 1.47), 0.014, sides=5)
        hands = ((-1, V((0.03, -0.31, 1.13)), V((0.17, -0.2, 1.24))),)
    else:
        rifle(q, (0.08, -0.24, 0.9), (0.4, 0.42, 1.36))
        hands = ((-1, V((-0.02, -0.33, 1.08)), V((0.18, -0.12, 1.0))),)
    lamp = V((0.42, 0.2, 1.1)) if torch else V((0.3, 0.17, 1.2))
    for s, elbow, hand in (*hands, (1, V((0.08, 0.32, 1.1)), lamp)):
        limb(q["greatcoat", "round"], [V((0, s * 0.2, 1.37)), elbow, hand], [0.088, 0.077, 0.062])
        ball(q["leather", "round"], hand + V((0.03, 0, 0)), 0.05, 1)
    if torch:
        drum(q["lampblack", "round"], lamp + V((0.03, 0, 0.0)), lamp + V((0.17, 0, -0.02)), 0.032, 0.05, sides=8)
        drum(q["window", "round"], lamp + V((0.17, 0, -0.02)), lamp + V((0.18, 0, -0.022)), 0.043, sides=8)
    place = Matrix.Translation((*at, 0)) @ Matrix.Rotation(turn, 4, "Z")
    for key, bm in q.meshes.items():
        mesh = bpy.data.meshes.new("carried")
        bmesh.ops.transform(bm, matrix=place, verts=bm.verts)
        bm.to_mesh(mesh)
        bm.free()
        p[key].from_mesh(mesh)
        bpy.data.meshes.remove(mesh)
    bpy.data.collections.remove(q.piece.collection)


def sentry():
    p = Parts("sentry")
    soldier(p)
    finish(p)


def patrol():
    """Two, abreast and a little out of step: one with the torch, one with his rifle ready."""
    p = Parts("patrol")
    soldier(p, (0.14, 0.33))
    soldier(p, (-0.16, -0.36), slung=False, torch=False, turn=-0.12)
    finish(p)


kit.PIECES = {"leader": leader, "sapper": sapper, "scout": scout, "gunner": gunner, "sentry": sentry, "patrol": patrol}

if __name__ == "__main__":
    kit.main()
