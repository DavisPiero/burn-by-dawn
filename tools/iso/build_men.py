"""The men, ours and the garrison, made once in Blender (ART-ISO.md, The France kit, part 3).

    "/Applications/Blender 5.2.app/Contents/MacOS/Blender" -b --factory-startup -noaudio \
        --python-exit-code 1 --python tools/iso/build_men.py

Works as build_france.py does, whose tools it borrows: it adds to
assets/Source/iso/men.blend the figures that are not in it yet, and touches
none that is there but by `-- --remake id,id`. Then: export.py -- men.

A figure faces along x, z is up, life size in metres, his feet at the origin.
The game makes him larger. Ours are hunched, as they are sneaking; the garrison
stands upright (the operator's, 23 Dec 2026). They are a little thick for their
height, as model soldiers are: true to life, necks and arms vanish at this size.

A man is joints (a POSE) that flesh is hung on (`body`), then his kit, which is
placed on his back and chest wherever the pose has put them.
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

def ball(bm, at, size, detail=2, turn=None):
    size = (size,) * 3 if isinstance(size, (int, float)) else size
    m = Matrix.Translation(at) @ (turn or Matrix.Identity(4)) @ Matrix.Diagonal((*size, 1))
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1, matrix=m)


def limb(bm, points, radii, sides=10):
    """An arm or a leg: from joint to joint, each joint rounded."""
    for a, b, r, s in zip(points, points[1:], radii, radii[1:]):
        drum(bm, a, b, r, s, sides=sides)
    for q, r in zip(points, radii):
        ball(bm, q, r)


def frame(at, up, side):
    """Axes at a point: x to the front, y to his left, z along `up`."""
    z = V(up).normalized()
    x = V(side).cross(z).normalized()
    y = z.cross(x)
    return Matrix.Translation(at) @ Matrix((x, y, z)).transposed().to_4x4()


def loft(bm, place, rings, sides=16, wave=0.0):
    """A trunk or a coat in `place`: rings of (height, how far forward, half its depth, half its width), closed at both ends."""
    made = []
    for i, (z, out, deep, wide) in enumerate(rings):
        ring = []
        for k in range(sides):
            t = 2 * math.pi * k / sides
            fold = 1 + (wave * math.sin(5 * t) if i == 0 else 0)
            ring.append(bm.verts.new(place @ V((out + math.cos(t) * deep * fold, math.sin(t) * wide * fold, z))))
        made.append(ring)
    for a, b in zip(made, made[1:]):
        for k in range(sides):
            j = (k + 1) % sides
            bm.faces.new((a[k], a[j], b[j], b[k]))
    bm.faces.new(made[0][::-1])
    bm.faces.new(made[-1])


def bowl(bm, place, line, sides=18, stretch=1.12):
    """A helmet: (height, radius) from the brim up, longer than it is wide."""
    kit.lathe(bm, line, place @ Matrix.Diagonal((stretch, 1, 1, 1)) @ kit.UP, sides)


def slab(bm, place, at, size, tilt=0.0):
    """A box in `place`, its middle at `at`."""
    bmesh.ops.create_cube(bm, size=1, matrix=place @ Matrix.Translation(at) @ Matrix.Rotation(tilt, 4, "Y") @ Matrix.Diagonal((*size, 1)))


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


# --- poses: joints, left first ------------------------------------------------------------------

POSES = {
    # Creeping forward: knees bent, back low, head up and drawn into his shoulders.
    "sneak": dict(hip=(-0.1, 0, 0.79), neck=(0.15, 0, 1.25), head=(0.265, 0, 1.4), gaze=(1, 0, -0.05),
                  knees=((0.24, 0.17, 0.5), (0.06, -0.17, 0.4)), ankles=((0.17, 0.17, 0.11), (-0.34, -0.17, 0.17)), toes=((1, 0, 0), (0.85, 0, -0.5)),
                  elbows=((0.33, 0.33, 0.93), (-0.06, -0.38, 0.93)), hands=((0.5, 0.05, 0.93), (0.25, -0.17, 0.92)), gun=((-0.02, -0.2, 0.98), (0.84, 0.14, 0.92))),
    # Flat on his belly, one knee drawn up, his weapon before him.
    "hidden": dict(hip=(-0.3, 0, 0.17), neck=(0.22, 0, 0.27), head=(0.4, 0, 0.35), gaze=(1, 0, 0.05),
                   knees=((-0.44, 0.42, 0.11), (-0.72, -0.17, 0.11)), ankles=((-0.8, 0.38, 0.09), (-1.08, -0.24, 0.09)), toes=((-0.8, 0.5, 0), (-0.9, -0.4, 0)),
                   elbows=((0.36, 0.33, 0.09), (0.24, -0.38, 0.09)), hands=((0.6, 0.08, 0.13), (0.45, -0.14, 0.13)), gun=((0.22, -0.17, 0.2), (1.02, 0.04, 0.19))),
    # Down on one knee, bent over the arm he holds to his side; his weapon lies by him.
    "wounded": dict(hip=(-0.16, 0, 0.42), neck=(0.06, 0, 0.9), head=(0.2, 0.03, 1.02), gaze=(0.85, 0.1, -0.5),
                    knees=((0.27, 0.19, 0.46), (0.17, -0.2, 0.11)), ankles=((0.22, 0.19, 0.11), (-0.26, -0.2, 0.09)), toes=((1, 0, 0), (-1, 0, -0.1)),
                    elbows=((0.12, 0.36, 0.66), (0.14, -0.38, 0.6)), hands=((0.24, 0.02, 0.6), (0.36, -0.24, 0.42)), gun=((-0.2, -0.52, 0.05), (0.55, -0.45, 0.05))),
    # On his back, arms thrown out.
    "fallen": dict(hip=(-0.2, 0, 0.16), neck=(0.34, 0.03, 0.17), head=(0.52, 0.07, 0.15), gaze=(0.1, 0.55, 1), side=(0, -1, 0),
                   knees=((-0.6, -0.24, 0.24), (-0.64, 0.14, 0.12)), ankles=((-0.94, -0.12, 0.1), (-1.06, 0.27, 0.09)), toes=((-0.2, -0.6, 0.8), (-0.2, 0.7, 0.7)),
                   elbows=((0.3, -0.5, 0.08), (0.12, 0.48, 0.09)), hands=((0.56, -0.68, 0.06), (-0.14, 0.62, 0.06)), gun=((-0.3, 0.86, 0.05), (0.45, 0.74, 0.05))),
    # Under his canopy, knees together, reaching up to the lines.
    "jumper": dict(hip=(-0.03, 0, 0.94), neck=(0, 0, 1.47), head=(0.04, 0, 1.65), gaze=(1, 0, -0.3),
                   knees=((0.13, 0.08, 0.52), (0.13, -0.08, 0.52)), ankles=((-0.02, 0.08, 0.12), (-0.02, -0.08, 0.12)), toes=((1, 0, -0.35), (1, 0, -0.35)),
                   elbows=((0.08, 0.4, 1.5), (0.08, -0.4, 1.5)), hands=((0.02, 0.27, 1.8), (0.02, -0.27, 1.8)), gun=((0.2, -0.1, 0.85), (0.2, 0.12, 1.4))),
    # Pinned: down behind his knee, a hand to his helmet.
    "pinned": dict(hip=(-0.2, 0, 0.36), neck=(0.12, 0, 0.8), head=(0.27, 0, 0.88), gaze=(0.85, 0, -0.55),
                   knees=((0.24, 0.2, 0.46), (0.16, -0.2, 0.11)), ankles=((0.18, 0.2, 0.1), (-0.28, -0.2, 0.09)), toes=((1, 0, 0), (-1, 0, -0.1)),
                   elbows=((0.36, 0.38, 0.86), (0.12, -0.4, 0.54)), hands=((0.3, 0.17, 1.03), (0.36, -0.24, 0.4)), gun=((0.05, -0.32, 0.22), (0.8, -0.1, 0.72))),
}


def body(p, pose, w=1.0, ours=True, gun=None):
    """Flesh and clothes on a pose. `w`: how broad he is. Gives his trunk's axes, its length, and his head's axes."""
    J = {k: V(v) if isinstance(v[0], (int, float)) else [V(o) for o in v] for k, v in POSES[pose].items()}
    side, coat = J.get("side", V((0, 1, 0))), "smock" if ours else "greatcoat"
    trunk = frame(J["hip"], J["neck"] - J["hip"], side)
    long = (J["neck"] - J["hip"]).length
    at = lambda x, y, z: trunk @ V((x, y, z))
    for s, knee, ankle, toe in zip((1, -1), J["knees"], J["ankles"], J["toes"]):
        limb(p["trousers" if ours else coat, "round"], [at(0, s * 0.1, 0), knee, ankle], [0.145 * w, 0.115 * w, 0.09 * (0.5 + w / 2)])
        foot = frame(ankle, toe, side)  # z along the toe
        down = -1 if foot.to_3x3().col[0].z > 0 else 1  # the sole's side of the ankle
        ball(p["boot", "round"], foot @ V((0.035 * down, 0, 0.075)), (0.068, 0.078, 0.165), turn=foot.to_3x3().to_4x4())
        ball(p["boot", "round"], ankle, 0.092)
    if ours:
        rings = [(-0.2, 0.04, 0.2 * w, 0.235 * w), (-0.02, 0.01, 0.19 * w, 0.22 * w), (0.3 * long, 0, 0.175 * w, 0.21 * w), (0.68 * long, -0.02, 0.185 * w, 0.245 * w),
                 (0.9 * long, -0.01, 0.16 * w, 0.225 * w), (1.05 * long, 0.01, 0.12, 0.14)]
    else:
        rings = [(-0.3, 0.1, 0.27, 0.3), (-0.02, 0.02, 0.2, 0.235), (0.3 * long, 0, 0.175, 0.21), (0.68 * long, -0.02, 0.18, 0.24), (0.9 * long, -0.01, 0.16, 0.22), (1.05 * long, 0.01, 0.11, 0.13)]
    loft(p[coat, "round"], trunk, rings, wave=0.05)
    belt = "webbing" if ours else "leather"
    loft(p[belt, "round"], trunk, [(0.02, 0.01, 0.197 * w, 0.228 * w), (0.085, 0.01, 0.195 * w, 0.226 * w)])
    if ours:
        for s in (-1, 1):  # braces, over the shoulder and down the back; a pouch each side
            line = [at(0.2 * w, s * 0.1, 0.05), at(0.175 * w, s * 0.12, 0.6 * long), at(0.02, s * 0.13, 1.0 * long), at(-0.21 * w, s * 0.1, 0.62 * long), at(-0.18 * w, s * 0.05, 0.05)]
            for a, b in zip(line, line[1:]):
                drum(p["webbing", "round"], a, b, 0.022, sides=6)
            slab(p["webbing"], trunk, (0.2 * w, s * 0.115, 0.34 * long), (0.09, 0.12, 0.17))
    # A thick neck, sunk in a rolled collar.
    throat = at(0.01, 0, 0.93 * long)
    drum(p["skin", "round"], throat, J["head"], 0.092, 0.088, sides=12)
    ball(p[coat, "round"], at(0.0, 0, 1.03 * long), (0.145 * (0.5 + w / 2), 0.155 * (0.5 + w / 2), 0.075), turn=trunk.to_3x3().to_4x4())
    gaze = J["gaze"].normalized()
    look = frame(J["head"], gaze.cross(side) if abs(gaze.dot(side)) < 0.9 else V((0, 0, 1)), side)
    ball(p["skin", "round"], J["head"], (0.112, 0.1, 0.13), turn=look.to_3x3().to_4x4())
    ball(p["skin", "round"], look @ V((0.105, 0, -0.02)), 0.026, 1)
    drum(p["leather", "round"], look @ V((0.02, 0.098, 0.02)), look @ V((0.06, 0, -0.125)), 0.013, sides=5)
    drum(p["leather", "round"], look @ V((0.02, -0.098, 0.02)), look @ V((0.06, 0, -0.125)), 0.013, sides=5)
    crown = look @ Matrix.Translation((-0.012, 0, 0.04))
    if ours:
        bowl(p["helmet", "round"], crown, [(-0.03, 0.115), (-0.035, 0.158), (0.02, 0.166), (0.08, 0.146), (0.13, 0.095), (0.152, 0)])
        rng = kit.random.Random(5)
        for i in range(20):
            a, up = rng.uniform(0, 6.28), rng.uniform(-0.01, 0.12)
            r = 0.165 * math.sqrt(max(0.05, 1 - (up / 0.16) ** 2))
            kit.lump(p["khaki" if i % 3 else "leaf", "scrim"], crown @ V((1.12 * r * math.cos(a), r * math.sin(a), up)), (0.075, 0.075, 0.035), rng, 0.3)
    else:
        bowl(p["stahlhelm", "round"], crown, HELMET, stretch=1.14)
        drum(p["leather", "round"], at(-0.21, -0.1, -0.02), at(-0.21, 0.1, -0.02), 0.075, sides=9)
    for s, elbow, hand in zip((1, -1), J["elbows"], J["hands"]):
        limb(p[coat, "round"], [at(-0.01, s * 0.215 * w, 0.87 * long), elbow, hand.lerp(elbow, 0.16)], [0.112 * w, 0.092 * w, 0.075])
        ball(p["skin" if ours else "leather", "round"], hand, 0.064)
    if gun:
        butt, muzzle = J["gun"]
        muzzle = butt + (muzzle - butt).normalized() * {"rifle": 1.08, "bren": 1.14, "sten": 0.76}[gun]
        {"rifle": rifle, "bren": bren, "sten": sten}[gun](p, butt, muzzle)
    return trunk, long, look, crown, J


HELMET = [(-0.07, 0.14), (-0.08, 0.184), (-0.025, 0.156), (0.05, 0.148), (0.11, 0.113), (0.15, 0.058), (0.157, 0)]


def finish(p, tall=1.0):
    for bm in p.meshes.values():
        bmesh.ops.scale(bm, vec=(tall,) * 3, verts=bm.verts)
    p.done(0.008, flat=("round", "scrim"), smooth=("round", "scrim"))


# --- ours: what each carries -------------------------------------------------------------------

def leader_kit(p, w, trunk, long, look, crown, J):
    """A map case at his hip, field glasses, a sergeant's chevrons."""
    slab(p["leather"], trunk, (0.02, 0.27, -0.12), (0.25, 0.07, 0.24))
    drum(p["leather", "round"], trunk @ V((0, 0.25, 0.0)), trunk @ V((-0.03, -0.14, 0.98 * long)), 0.017, sides=5)
    glasses(p, trunk, long, w)
    for s, elbow in zip((1, -1), J["elbows"]):
        top = trunk @ V((-0.01, s * 0.215, 0.87 * long))
        arm = frame(top.lerp(elbow, 0.45), top - elbow, trunk.to_3x3() @ V((0, 1, 0)))
        for k in range(3):
            for t in (-1, 1):
                a = arm @ V((0, s * 0.112, 0.045 * k - 0.05))
                kit.beam(p["chalk"], a, arm @ V((0.055 * t, s * 0.1, 0.045 * k - 0.01)), 0.026, 0.024)


def glasses(p, trunk, long, w):
    for s in (-1, 1):
        drum(p["lampblack", "round"], trunk @ V((0.19 * w, s * 0.045, 0.72 * long)), trunk @ V((0.25 * w, s * 0.05, 0.5 * long)), 0.036, 0.047, sides=9)


def sapper_kit(p, w, trunk, long, look, crown, J):
    """A great pack of explosive on his back, a coil of cord on it."""
    slab(p["satchel"], trunk, (-0.31 * w, 0, 0.5 * long), (0.23, 0.42, 0.46))
    slab(p["satchel"], trunk, (-0.31 * w, 0, 0.5 * long + 0.25), (0.26, 0.45, 0.08))
    for y in (-0.12, 0.12):
        slab(p["leather"], trunk, (-0.32 * w, y, 0.5 * long + 0.02), (0.26, 0.045, 0.54))
    ring = [trunk @ V((-0.46 * w, 0.13 * math.cos(a), 0.45 * long + 0.13 * math.sin(a))) for a in [2 * math.pi * k / 12 for k in range(13)]]
    for a, b in zip(ring, ring[1:]):
        drum(p["chalk", "round"], a, b, 0.032, sides=6)


def scout_kit(p, w, trunk, long, look, crown, J):
    """Field glasses, a small pack."""
    glasses(p, trunk, long, w)
    slab(p["webbing"], trunk, (-0.24 * w, 0, 0.6 * long), (0.12, 0.26, 0.24))


def slight_kit(p, w, trunk, long, look, crown, J):
    """A sprig in his helmet, a bandolier."""
    drum(p["khaki", "round"], trunk @ V((0.16, 0.15, 0.12)), trunk @ V((0.12, -0.13, 0.95 * long)), 0.034, sides=7)
    foot = V((0.0, 0.05, 0.12))
    for lean, tall in (((-0.12, 0.05), 0.24), ((0.07, 0.09), 0.19), ((-0.02, -0.09), 0.17)):
        top = foot + V((*lean, tall))
        drum(p["bark", "round"], crown @ foot, crown @ top, 0.012, 0.008, sides=5)
        for k in (0.5, 0.78, 1.0):
            for s in (-1, 1):
                ball(p["leaf", "round"], crown @ (foot.lerp(top, k) + V((0.02 * s, 0.045 * s, 0.01))), (0.045, 0.055, 0.018), 1)


def gunner_kit(p, w, trunk, long, look, crown, J):
    """Magazine pouches at his belt, a blue scarf."""
    for s in (-1, 1):
        slab(p["webbing"], trunk, (0.04, s * 0.27 * w, -0.03), (0.2, 0.11, 0.22))
    slab(p["webbing"], trunk, (-0.24 * w, 0, 0.58 * long), (0.13, 0.32, 0.28))
    ball(p["scarf", "round"], trunk @ V((0.035, 0, 1.03 * long)), (0.14, 0.14, 0.07), turn=trunk.to_3x3().to_4x4())
    ball(p["scarf", "round"], trunk @ V((0.17, 0.02, 0.9 * long)), (0.05, 0.075, 0.085), turn=trunk.to_3x3().to_4x4())


def heavy_kit(p, w, trunk, long, look, crown, J):
    """The biggest of them, and the most to carry: a full pack with a roll on it, pouches, spare magazines."""
    for s in (-1, 1):
        slab(p["webbing"], trunk, (0.04, s * 0.27 * w, -0.03), (0.22, 0.12, 0.24))
    slab(p["webbing"], trunk, (-0.27 * w, 0, 0.5 * long), (0.2, 0.42, 0.4))
    drum(p["khaki", "round"], trunk @ V((-0.27 * w, -0.27, 0.5 * long + 0.27)), trunk @ V((-0.27 * w, 0.27, 0.5 * long + 0.27)), 0.088, sides=11)


# Four kinds of soldier, and two of them in two builds (the operator's: Nunn is the biggest, Barrow small and thin).
# Whose figure each is is data: data/iso/terrain-art.json, `figures`.
OURS = {
    "leader": ("sten", 1.04, 1.0, leader_kit), "sapper": ("sten", 1.0, 0.99, sapper_kit), "scout": ("rifle", 0.98, 1.01, scout_kit),
    "scout-slight": ("rifle", 0.82, 0.92, slight_kit), "gunner": ("bren", 1.06, 1.0, gunner_kit), "gunner-heavy": ("bren", 1.32, 1.08, heavy_kit),
}


def ours(name, pose):
    gun, w, tall, carry = OURS[name]

    def make():
        p = Parts(name if pose == "sneak" else f"{name}-{pose}")
        made = body(p, pose, w, gun=gun)
        carry(p, w, *made)
        if pose == "wounded":  # a field dressing round the arm he was hit in
            top, elbow = made[0] @ V((-0.01, -0.215 * w, 0.87 * made[1])), made[4]["elbows"][1]
            drum(p["chalk", "round"], top.lerp(elbow, 0.35), top.lerp(elbow, 0.75), 0.113 * w, 0.106 * w, sides=11)
        finish(p, tall)
    return make


def fallen():
    p = Parts("fallen")
    body(p, "fallen", gun="rifle")
    finish(p)


def jumper():
    p = Parts("jumper")
    trunk, long, *_ = body(p, "jumper")
    slab(p["webbing"], trunk, (-0.24, 0, 0.55 * long), (0.16, 0.36, 0.44))
    finish(p)


# --- the garrison ----------------------------------------------------------------------------

def soldier(q, ready=False, torch=True):
    """Upright in his greatcoat, his rifle slung, or ready across him; a torch in his hand."""
    for side, x in ((1, 0.07), (-1, -0.07)):
        ball(q["boot", "round"], (x + 0.06, side * 0.1, 0.055), (0.155, 0.07, 0.065))
        drum(q["boot", "round"], (x, side * 0.1, 0.03), (x, side * 0.1, 0.5), 0.085, 0.105, sides=10)
    here = Matrix.Identity(4)
    loft(q["greatcoat", "round"], here, [(0.38, 0, 0.28, 0.3), (0.72, 0, 0.215, 0.245), (0.98, 0, 0.17, 0.2), (1.22, 0.01, 0.18, 0.235), (1.39, 0, 0.155, 0.225), (1.5, 0, 0.105, 0.12)], wave=0.07)
    loft(q["leather", "round"], here, [(0.96, 0, 0.188, 0.216), (1.03, 0, 0.188, 0.216)])
    drum(q["skin", "round"], (0.01, 0, 1.42), (0.03, 0, 1.6), 0.09, sides=11)
    ball(q["greatcoat", "round"], (0, 0, 1.49), (0.135, 0.145, 0.065))
    ball(q["skin", "round"], (0.035, 0, 1.62), (0.11, 0.098, 0.13))
    ball(q["skin", "round"], (0.14, 0, 1.6), 0.025, 1)
    bowl(q["stahlhelm", "round"], Matrix.Translation((0.02, 0, 1.66)), HELMET, stretch=1.14)
    drum(q["leather", "round"], (-0.19, -0.1, 0.92), (-0.19, 0.1, 0.92), 0.078, sides=9)
    if ready:
        rifle(q, (0.06, -0.26, 0.92), (0.4, 0.4, 1.38))
        right = (V((-0.04, -0.37, 1.08)), V((0.19, -0.15, 1.02)))
    else:
        rifle(q, (-0.19, -0.2, 0.72), (-0.15, -0.13, 1.92))
        drum(q["leather", "round"], (0.15, -0.17, 1.28), (-0.08, -0.17, 1.46), 0.015, sides=5)
        right = (V((0.02, -0.36, 1.12)), V((0.2, -0.2, 1.24)))
    lamp = V((0.43, 0.2, 1.1)) if torch else V((0.29, 0.17, 1.22))
    for s, elbow, hand in ((-1, *right), (1, V((0.08, 0.36, 1.1)), lamp)):
        limb(q["greatcoat", "round"], [V((0, s * 0.215, 1.36)), elbow, hand.lerp(elbow, 0.14)], [0.108, 0.09, 0.076])
        ball(q["leather", "round"], hand, 0.06)
    if torch:
        drum(q["lampblack", "round"], lamp + V((0.03, 0, 0)), lamp + V((0.17, 0, -0.02)), 0.034, 0.053, sides=9)
        drum(q["window", "round"], lamp + V((0.17, 0, -0.02)), lamp + V((0.18, 0, -0.022)), 0.046, sides=9)


def pinned(q, **_):
    body(q, "pinned", ours=False, gun="rifle")


def squad(name, make, places):
    """Several on one base: (x, y, turn, more for `make`)."""
    def build():
        p = Parts(name)
        for x, y, turn, more in places:
            q = Parts("one of them")
            make(q, **more)
            place = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(turn, 4, "Z")
            for key, bm in q.meshes.items():
                bmesh.ops.transform(bm, matrix=place, verts=bm.verts)
                mesh = bpy.data.meshes.new("carried")
                bm.to_mesh(mesh)
                bm.free()
                p[key].from_mesh(mesh)
                bpy.data.meshes.remove(mesh)
            bpy.data.collections.remove(q.piece.collection)
        finish(p)
    return build


def fallen_enemy():
    p = Parts("fallen-enemy")
    body(p, "fallen", ours=False, gun="rifle")
    finish(p)


TWO = [(0.14, 0.34, 0.0, {}), (-0.16, -0.37, -0.12, {"ready": True, "torch": False})]
THREE = [(0.34, 0.05, 0.0, {}), (-0.2, 0.5, 0.1, {"ready": True, "torch": False}), (-0.24, -0.48, -0.12, {"ready": True, "torch": False})]

kit.PIECES = {
    **{name if pose == "sneak" else f"{name}-{pose}": ours(name, pose) for name in OURS for pose in ("sneak", "hidden", "wounded")},
    "fallen": fallen, "jumper": jumper, "fallen-enemy": fallen_enemy,
    "sentry": squad("sentry", soldier, [(0, 0, 0, {})]), "sentry-pinned": squad("sentry-pinned", pinned, [(0, 0, 0, {})]),
    "patrol": squad("patrol", soldier, TWO), "patrol-pinned": squad("patrol-pinned", pinned, TWO),
    "reserve": squad("reserve", soldier, THREE), "reserve-pinned": squad("reserve-pinned", pinned, THREE),
}

if __name__ == "__main__":
    kit.main()
