"""
Burn by Dawn - the plain models (ART-ISO.md): objects put together from the parts listed in
data/iso/terrain-art.json, and the leafy things, which are clouds of small leaves.
"""

import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

import look
from land import linear, mesh_of


# ---------------------------------------------------------------- parts

def _turned(options):
    return Matrix.Rotation(math.radians(options.get("turn", 0)), 4, "Z") @ Matrix.Rotation(math.radians(options.get("tilt", 0)), 4, "Y")


def _cone(bm, a, b, r1, r2, seg=16):
    a, b = Vector(a), Vector(b)
    d = b - a
    v = bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r1, radius2=max(r2, 0.001), depth=max(d.length, 0.001))["verts"]
    bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4(), verts=v)
    return v


def _ball(bm, at, size, sub=3):
    v = bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=0.5)["verts"]
    bmesh.ops.transform(bm, matrix=Matrix.Translation(at) @ Matrix.Diagonal((*size, 1)), verts=v)
    return v


def _shell(bm, rings, close=True):
    """Skin over rings of points, all the same length."""
    rows = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(rows[0])
    for a, b in zip(rows, rows[1:]):
        for i in range(n if close else n - 1):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if close:
        bm.faces.new(rows[0][::-1])
        bm.faces.new(rows[-1])
    return [v for r in rows for v in r]


def part(bm, shape, args, o):
    """One part, at its own place. What each shape takes is in terrain-art.json's _models."""
    if shape in ("box", "roof"):
        at, (w, d, h) = Vector(args[0]), args[1]
        if shape == "box":
            v = bmesh.ops.create_cube(bm, size=1)["verts"]
            bmesh.ops.transform(bm, matrix=Matrix.Translation(at) @ _turned(o) @ Matrix.Diagonal((w, d, h, 1)) @ Matrix.Translation((0, 0, 0.5)), verts=v)
        else:      # the slabs overhang, with a little thickness at the eaves
            e = 0.12
            ring = [(-d / 2, 0), (-d / 2, e), (0, h + e), (d / 2, e), (d / 2, 0), (0, h - 0.02)]
            v = _shell(bm, [[(x, y, z) for y, z in ring] for x in (-w / 2, w / 2)])
            bmesh.ops.transform(bm, matrix=Matrix.Translation(at) @ _turned(o), verts=v)
            gab = [bm.verts.new(p) for x in (-w / 2 + 0.2, w / 2 - 0.2) for p in ((x, -d / 2 + 0.25, 0), (x, d / 2 - 0.25, 0), (x, 0, h * 0.93))]
            for f in ((0, 1, 2), (3, 5, 4), (0, 3, 4, 1)):
                bm.faces.new([gab[i] for i in f])
            bmesh.ops.transform(bm, matrix=Matrix.Translation(at) @ _turned(o), verts=gab)
            v += gab
    elif shape == "drum":
        at, r, h = Vector(args[0]), args[1], args[2]
        r2 = args[3] if len(args) > 3 else r
        axis = {"x": Vector((1, 0, 0)), "y": Vector((0, 1, 0))}.get(o.get("axis"))
        if axis:
            v = _cone(bm, Vector((0, 0, 0)) - axis * h / 2, axis * h / 2, r, r2, 22)
            bmesh.ops.transform(bm, matrix=Matrix.Translation(at) @ Matrix.Diagonal((1, 1, o.get("flat", 1), 1)) @ _turned(o), verts=v)
        else:
            v = _cone(bm, (0, 0, 0), (0, 0, h), r, r2, o.get("sides", 20))
            bmesh.ops.transform(bm, matrix=Matrix.Translation(at) @ _turned(o), verts=v)
    elif shape == "ball":
        v = _ball(bm, args[0], args[1])
    elif shape == "limb":
        a, b, r1, r2 = args[:4]
        v = _cone(bm, a, b, r1, r2, 14) + _ball(bm, a, (r1 * 2,) * 3, 2) + _ball(bm, b, (r2 * 2,) * 3, 2)
    elif shape == "lathe":
        y, z, line = args
        v = _shell(bm, [[(x, y + r * math.cos(a), z + r * math.sin(a) * o.get("flat", 1)) for a in (i * math.pi / 10 for i in range(20))] for x, r in line])
    elif shape == "plate":
        pts, thick = args
        off = Vector((0, thick / 2, 0)) if o.get("axis") == "y" else Vector((0, 0, thick / 2))
        v = _shell(bm, [[Vector(p) - off for p in pts], [Vector(p) + off for p in pts]])
    elif shape == "hull":
        (w, d, h), v = args[0], []
        rings = []
        for i in range(11):
            u = i / 5 - 1
            beam, lift = d / 2 * (1 - abs(u) ** 2.6) + 0.04, h * 0.30 * abs(u) ** 2
            rings.append([(u * w / 2, beam * math.sin(a), lift + h * (1 - math.cos(a)) * 0.95) for a in (k * math.pi / 2 / 4 for k in range(-4, 5))])
        v = _shell(bm, rings, close=False) + _shell(bm, [[(x * 0.95, y * 0.88, z + 0.06) for x, y, z in r] for r in rings], close=False)
    elif shape == "bags":      # a ring of sandbags, courses high, with a gap of so many degrees at the front
        r, courses, gap = args
        v = []
        for c in range(courses + 1):
            n = int(2 * math.pi * r / 0.62)
            for i in range(n):
                a = (i + 0.5 * (c % 2)) * 2 * math.pi / n
                if abs((math.degrees(a) + 90 + 180) % 360 - 180) < gap / 2:
                    continue
                b = _ball(bm, (0, 0, 0), (0.36, 0.70, 0.30), 2)
                rr = r + 0.03 * math.sin(i * 7.3 + c)
                bmesh.ops.transform(bm, matrix=Matrix.Translation((rr * math.cos(a), rr * math.sin(a), 0.13 + c * 0.24)) @ Matrix.Rotation(a, 4, "Z"), verts=b)
                v += b
    elif shape == "arches":    # a wall on arches, along x: [its length, how many, where they spring, its top, how thick, a pier's width, its foot]
        length, n, spring, top, thick, pier, foot = args
        v, bay = [], length / n
        half = (bay - pier) / 2

        def block(pts):
            return _shell(bm, [[(x, y, z) for x, z in pts] for y in (-thick / 2, thick / 2)])
        for i in range(n + 1):
            x = i * bay - length / 2
            v += block([(x - pier / 2, foot), (x + pier / 2, foot), (x + pier / 2, top), (x - pier / 2, top)])
            c = bmesh.ops.create_cube(bm, size=1)["verts"]      # the course the arch springs from
            bmesh.ops.transform(bm, matrix=Matrix.Translation((x, 0, spring - 0.1)) @ Matrix.Diagonal((pier + 0.22, thick + 0.22, 0.2, 1)), verts=c)
            v += c
            if i == n:
                break
            m, rise = x + bay / 2, min(half, top - spring - 0.45)
            arc = [(m - half * math.cos(a), spring + rise * math.sin(a)) for a in (k * math.pi / 14 for k in range(15))]
            for p, q in zip(arc, arc[1:]):
                v += block([p, q, (q[0], top), (p[0], top)])
    else:
        raise ValueError("no such shape: " + shape)
    return v


class Models:
    """Each object's mesh is made once and stood wherever it is wanted."""

    def __init__(self, art, coll):
        self.art, self.coll, self.made = art, coll, {}

    def mesh(self, name):
        if name in self.made:
            return self.made[name]
        spec = self.art["models"][name]
        me = self.join(name, spec["parts"])
        self.made[name] = me
        return me

    def join(self, name, parts, bevel=0.035):
        by = {}
        for shape, material, *args in parts:
            o = args.pop() if isinstance(args[-1], dict) else {}
            bm = by.setdefault(material, bmesh.new())
            part(bm, shape, args, o)
            if o.get("mirror"):
                twin, tmp = bmesh.new(), bpy.data.meshes.new("BBD_tmp")
                part(twin, shape, args, o)
                bmesh.ops.transform(twin, matrix=Matrix.Diagonal((1, -1, 1, 1)), verts=twin.verts[:])
                bmesh.ops.reverse_faces(twin, faces=twin.faces[:])
                twin.to_mesh(tmp)
                twin.free()
                bm.from_mesh(tmp)
                bpy.data.meshes.remove(tmp)
        whole, me = bmesh.new(), bpy.data.meshes.new("BBD_" + name)
        for i, (material, bm) in enumerate(by.items()):
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            for f in bm.faces:
                f.material_index = i
                f.smooth = True
            tmp = bpy.data.meshes.new("BBD_tmp")
            bm.to_mesh(tmp)
            bm.free()
            whole.from_mesh(tmp)
            bpy.data.meshes.remove(tmp)
            me.materials.append(look.surface(self.art, material))
        whole.to_mesh(me)
        whole.free()
        me.set_sharp_from_angle(angle=math.radians(38))
        if bevel:      # an edge that catches the light is most of what makes a model look real
            ob = bpy.data.objects.new("BBD_tmp", me)
            self.coll.objects.link(ob)
            b = ob.modifiers.new("edge", "BEVEL")
            b.width, b.segments, b.limit_method, b.angle_limit = bevel, 2, "ANGLE", math.radians(50)
            b.harden_normals = True
            bpy.context.view_layer.update()
            done = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
            done.name = "BBD_" + name
            bpy.data.objects.remove(ob)
            bpy.data.meshes.remove(me)
            me = done
        return me

    def put(self, name, at, turn=0.0, scale=1.0, mesh=None):
        me = mesh or self.mesh(name)
        if self.art["models"].get(name, {}).get("scale") == "piece":
            scale *= self.art["unit"]["pieceScale"]
        ob = bpy.data.objects.new("BBD_" + name, me)
        ob.location, ob.rotation_euler, ob.scale = at, (0, 0, turn), (scale,) * 3
        self.coll.objects.link(ob)
        return ob


# ---------------------------------------------------------------- leaves

class Growth:
    """Every leaf, needle and blade on the map, as one mesh. In the game each kind is one instanced draw."""

    def __init__(self, art, rng):
        self.art, self.rng, self.lots, self.kinds = art, rng, [], {}
        self.wood, self.core = bmesh.new(), bmesh.new()

    def template(self, kind):
        """Three of each kind: leaves as (place, which way it faces, size, colour)."""
        if kind in self.kinds:
            return self.kinds[kind]
        g, out = self.art["growth"][kind], []
        a, b = linear(g["a"]), linear(g["b"])
        for _ in range(3):
            r = self.rng
            n, H, R = g["leaves"], g["height"], g["crown"]
            if kind == "pine":
                u = r.random(n) ** 0.75
                tier = (u * 7) % 1
                z = H * (0.10 + 0.90 * (1 - u))
                rad = R * u ** 0.9 * (0.55 + 0.55 * tier) * (0.8 + 0.3 * r.random(n))
                t = r.random(n) * 2 * math.pi
                p = np.stack([rad * np.cos(t), rad * np.sin(t), z - rad * 0.22], -1)
                f = np.stack([np.cos(t), np.sin(t), np.full(n, 0.85)], -1)
                c = a + (b - a) * np.clip(0.25 + 0.75 * rad / (R * np.maximum(u, 0.1)) * r.random(n), 0, 1)[:, None]
                snowy = (r.random(n) < g["snow"]) & (rad > 0.35 * R * u)
                c = np.where(snowy[:, None], linear("#CBD5DE"), c)
            else:
                lumps = 11 if H > 2 else 4
                d = r.normal(size=(lumps, 3))
                d /= np.linalg.norm(d, axis=1)[:, None]
                d[:, 2] = d[:, 2] * 0.75 + 0.12
                squash = np.array([1, 1, 0.80])
                heart = np.array([0, 0, H - R * 0.85 if H > 1 else H * 0.5])
                mid = heart + d * R * 0.62 * squash
                size = R * r.uniform(0.40, 0.60, lumps)
                k = r.integers(0, lumps, n)
                v = r.normal(size=(n, 3))
                v /= np.linalg.norm(v, axis=1)[:, None]
                v[:, 2] = np.where(v[:, 2] < -0.3, -v[:, 2], v[:, 2])
                p = mid[k] + v * size[k][:, None] * r.uniform(0.82, 1.06, n)[:, None]
                whole = (p - heart) / R
                f = v * 0.6 + whole * 0.7
                far = np.clip(np.linalg.norm(whole, axis=1), 0, 1.2)
                c = (a + (b - a) * r.random(n)[:, None]) * (0.45 + 0.50 * far + 0.18 * whole[:, 2])[:, None]
                c = c * r.uniform(0.82, 1.15, lumps)[k][:, None]
            f = f / np.linalg.norm(f, axis=1)[:, None]
            out.append((p, f, g["leaf"] * r.uniform(0.7, 1.35, n), np.clip(c, 0, 1)))
        self.kinds[kind] = out
        return out

    def plant(self, kind, at, scale=1.0):
        p, f, s, c = self.template(kind)[self.rng.integers(3)]
        t = self.rng.random() * 2 * math.pi
        turn = np.array([[math.cos(t), math.sin(t), 0], [-math.sin(t), math.cos(t), 0], [0, 0, 1]])
        tint = self.rng.uniform(0.86, 1.14, 3) ** np.array([1, 0.6, 1])
        self.lots.append((p @ turn * scale + np.array(at), f @ turn, s * scale ** 0.5, c * tint))
        g = self.art["growth"][kind]
        H, R = g["height"] * scale, g["crown"] * scale
        foot = Vector(at) - Vector((0, 0, 0.2))
        if kind == "pine":
            _cone(self.wood, foot, foot + Vector((0, 0, H * 0.9)), 0.13 * scale, 0.02, 8)
        elif H > 1.2:
            lean = Vector((self.rng.uniform(-0.2, 0.2), self.rng.uniform(-0.2, 0.2), 0)) * scale
            fork = foot + Vector((0, 0, H * 0.50)) + lean
            w = 0.055 * H
            _cone(self.wood, foot, fork, w, w * 0.65, 8)
            for k in range(3):
                a = t + k * 2.1
                _cone(self.wood, fork, fork + Vector((math.cos(a) * R * 0.55, math.sin(a) * R * 0.55, H * 0.27)), w * 0.55, w * 0.2, 6)
            _ball(self.core, Vector(at) + lean + Vector((0, 0, H - R * 0.85)), (R * 1.25, R * 1.25, R * 1.0), 2)

    def hedge(self, runs, land):
        """A hedge flows along its line: a dark heart, and leaves all over it."""
        from build_board import along
        g = self.art["growth"]["hedge"]
        a, b, r = linear(g["a"]), linear(g["b"]), self.rng
        for run in runs:
            for p, d in along(run, 0.26):
                w = 1 + 0.34 * noise.noise(Vector((p.x * 0.55, p.y * 0.55, 1.7))) + 0.16 * noise.noise(Vector((p.x * 1.9, p.y * 1.9, 4.1)))
                wide, tall = g["crown"] * w, g["height"] * (0.75 + 0.35 * w)
                side = Vector((-d.y, d.x, 0))
                c = p + side * 0.2 * noise.noise(Vector((p.x * 0.7, p.y * 0.7, 9)))
                z = float(land.z(c.x, c.y))
                _ball(self.core, (c.x, c.y, z + tall * 0.40), (wide * 1.5, wide * 1.5, tall * 0.95), 1)
                n = 34
                v = r.normal(size=(n, 3))
                v /= np.linalg.norm(v, axis=1)[:, None]
                v[:, 2] = np.abs(v[:, 2]) * 1.0 - 0.12
                at = np.array([c.x, c.y, z + tall * 0.42]) + v * np.array([wide, wide, tall * 0.62]) * r.uniform(0.82, 1.08, n)[:, None]
                col = (a + (b - a) * r.random(n)[:, None]) * (0.62 + 0.45 * np.clip(v[:, 2], 0, 1))[:, None] * r.uniform(0.85, 1.12)
                self.lots.append((at, v, g["leaf"] * r.uniform(0.7, 1.4, n), col))

    def blades(self, at, tall, colour, spread=0.07, per=4):
        """Tufts: a few upright blades at each of these places."""
        n = len(at) * per
        r = self.rng
        at, tall, colour = (np.repeat(x, per, 0) for x in (at, tall, colour))
        lean = r.normal(0, 0.30, (n, 3))
        lean[:, 2] = 1
        up = lean / np.linalg.norm(lean, axis=1)[:, None]
        foot = at + np.concatenate([r.normal(0, spread, (n, 2)), np.zeros((n, 1))], 1)
        t = r.random(n) * 2 * math.pi
        side = np.stack([np.cos(t), np.sin(t), np.zeros(n)], -1) * (tall * 0.13 + 0.012)[:, None]
        co = np.stack([foot - side, foot + side, foot + up * tall[:, None]], 1)
        self.grass = getattr(self, "grass", []) + [(co, np.tile([0.0, 0.0, 1.0], (n, 1)), colour * r.uniform(0.8, 1.25, n)[:, None])]

    def build(self, coll):
        r = self.rng
        if self.lots:
            p, f, s, c = (np.concatenate([lot[i] for lot in self.lots]) for i in range(4))
            n = len(p)
            lay = f * 0.75 + r.normal(0, 0.55, (n, 3))      # each leaf lies near the crown's skin, not on it
            lay /= np.linalg.norm(lay, axis=1)[:, None]
            u = np.cross(lay, r.normal(size=(n, 3)))
            u /= np.linalg.norm(u, axis=1)[:, None]
            w = np.cross(lay, u)
            u, w = u * s[:, None], w * s[:, None] * 0.62
            co = np.stack([p - u, p - u * 0.1 + w, p + u, p - u * 0.1 - w], 1).reshape(-1, 3)
            mesh_of("leaves", coll, look.leaf(), co, np.arange(n * 4).reshape(n, 4), {"leaf_colour": np.repeat(c, 4, 0), "leaf_normal": np.repeat(f, 4, 0)})
        if getattr(self, "grass", None):
            co, f, c = (np.concatenate([g[i] for g in self.grass]) for i in range(3))
            n = len(co)
            shade = np.tile([0.62, 0.62, 1.18], n)[:, None]      # darker at the root
            mesh_of("grass", coll, look.leaf(), co.reshape(-1, 3), np.arange(n * 3).reshape(n, 3), {"leaf_colour": np.repeat(c, 3, 0) * shade, "leaf_normal": np.repeat(f, 3, 0)})
        for name, bm, material in (("trunks", self.wood, "bark"), ("hearts", self.core, "leafheart")):
            if not bm.verts:
                bm.free()
                continue
            for face in bm.faces:
                face.smooth = True
            me = bpy.data.meshes.new("BBD_" + name)
            bm.to_mesh(me)
            bm.free()
            me.materials.append(look.surface(self.art, material))
            coll.objects.link(bpy.data.objects.new("BBD_" + name, me))


def boulder_meshes(models, material, rng, n=5):
    """A few stones, each broken its own way."""
    out = []
    for i in range(n):
        bm = bmesh.new()
        v = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.5)["verts"]
        off = Vector((i * 17.3, i * 5.1, 2))
        for p in v:
            c = noise.cell(p.co * 2.3 + off)
            p.co *= 0.82 + 0.32 * noise.noise(p.co * 2.0 + off) + 0.16 * c
            p.co.z *= 0.78
        for f in bm.faces:
            f.smooth = False
        me = bpy.data.meshes.new(f"BBD_{material}_{i}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(look.surface(models.art, material))
        out.append(me)
    return out
