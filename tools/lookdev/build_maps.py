"""
Burn by Dawn - the maps in the iso look (ART-ISO.md, phase I0b).

Builds any of the five maps as a lit diorama, straight from the game's own data, with every
terrain and object as a plain model, and land running on past the map's edge. Also a scale
sheet: every object beside a man on a hex. Look-dev only: no rule reads any of it.

Headless, from the repo folder, never touching an open scene:
    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -noaudio --python-exit-code 1 --python tools/lookdev/build_maps.py -- --out docs/lookdev/maps
        --only france,airfield   just these (france, airfield, aqueduct, gunnerside, training, sheet)
        --night 0.93             how far through the night, 0 to 1 (default: each still's own)
        --scale 50               a smaller picture
        --vision                 no picture: print what each enemy sees, for tools/lookdev/check-vision.mjs
        --checks                 also the squint copy, the contrast per piece and the hidden hexes (checks.py)

land.py is the ground, models.py the objects and leaves, look.py the light and the film. The
hex maths is build_board.py's (phase I0's builder, which also keeps the blast).
"""

import json
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix, Vector, noise  # noqa: E402

import build_board as old  # noqa: E402
import look  # noqa: E402
from build_board import FACINGS, HEX, NEIGHBOURS, along, at, distance, lamp  # noqa: E402
from land import APOTHEM, Land, perlin, ridged, step  # noqa: E402
from models import Growth, Models, boulder_meshes  # noqa: E402

MAPS = {"france": "map.json", "airfield": "map-airfield.json", "aqueduct": "map-aqueduct.json", "gunnerside": "map-gunnerside.json", "training": "map-training.json"}
# the still's name, the map, how far through the night
STILLS = [("france", "france", 0.0), ("france_firstlight", "france", 0.93), ("airfield", "airfield", 0.0), ("aqueduct", "aqueduct", 0.0),
          ("gunnerside", "gunnerside", 0.0), ("training", "training", 0.0), ("sheet", None, 0.0)]
TORCH = (1.0, 0.74, 0.36)


def garrison_types(map_file):
    """data/enemies.json, with what the map's mission changes in it."""
    types = old.read("enemies.json")["types"]
    for mission in old.read("missions.json")["missions"]:
        if mission.get("map") == "data/" + map_file:
            for k, v in (mission.get("enemies") or {}).get("types", {}).items():
                types[k] = {**types.get(k, {}), **v}
    return types


class Board:
    def __init__(self, name):
        self.name, self.file = name, MAPS[name]
        self.m, self.terrain, self.types = old.read(self.file), old.read("terrain.json")["types"], garrison_types(self.file)
        self.cells = old.load_cells(self.m)
        with open(os.path.join(old.REPO, "data", "iso", "terrain-art.json")) as f:
            self.art = json.load(f)
        self.look = self.art["maps"][self.file]
        self.rng, self.nrng = random.Random(7), np.random.default_rng(7)
        self.land = Land(self.art, self.file, self.m, self.cells)
        self.objectives = {o["id"]: o for o in self.m["objectives"]}
        self.snow = "snowfield" in self.cells.values()

    # ---- helpers

    def off(self, h):
        """How many hexes past the map's edge this one is; 0 on it."""
        i = h[0] - old.row_q_start(h[1])
        return max(-i, i - self.land.wide + 1, -h[1], h[1] - self.land.deep + 1, 0)

    def of(self, kind, ring=0):
        return [h for h, t in self.land.all.items() if t == kind and self.off(h) <= ring]

    def on(self, h, dx=0.0, dy=0.0, lift=0.0):
        p = at(*h)
        return Vector((p.x + dx, p.y + dy, float(self.land.z(p.x + dx, p.y + dy)) + lift))

    def links(self, h, kinds):
        return [n for n in ((h[0] + a, h[1] + b) for a, b in NEIGHBOURS) if self.land.all.get(n) in kinds]

    def flow(self, kind, ring=3):
        """Lines through the hexes of a kind, joined as the paper board joins its hedges."""
        runs = []
        for h, near in old.hedge_tree({h: "hedgerow" for h in self.of(kind, ring)}).items():
            c = at(*h)
            got = old.bends(c, [at(*n) for n in near]) or [[c + Vector((x, 0, 0)) for x in (-1.8, 0, 1.8)]]
            if len(near) == 1:
                got.append([c, c + (c - at(*near[0])).normalized() * 1.5])
            runs += got
        return runs

    # ---- lines on the land

    def rail_line(self):
        pts = self.m.get("railway")
        if not pts:
            return None
        a, b, c = at(*pts[0]), at(*pts[1]), at(*pts[2])
        west = [Vector((a.x - 75, a.y, 0)), a]
        if self.m.get("railwayStops"):
            return west + old.curve([at(pts[1][0] - 2, pts[1][1]), at(pts[1][0] - 1, pts[1][1]), b.lerp(c, 0.5), c + Vector((1.2, 0, 0))], 10)
        end = at(*pts[-1])
        mid, ease = (b.x + c.x) / 2, []
        for i in range(21):
            t = i / 20
            ease.append(Vector((mid - 12 + 24 * t, b.y + (c.y - b.y) * t * t * (3 - 2 * t), 0)))
        return west + ease + [end, Vector((end.x + 75, end.y, 0))]

    def road_lines(self, rail):
        cells = dict(self.cells)
        near_rail = set()
        if rail:
            path = [p for p, _ in along(rail, 1.0)]
            near_rail = {h for h, t in cells.items() if t == "track" and min((p - at(*h)).length for p in path) < 1.2}
        kinds = {"track", "lock"} | (set() if rail and not self.snow else {"bridge"})

        def links(h, _):
            return [n for n in ((h[0] + a, h[1] + b) for a, b in NEIGHBOURS) if cells.get(n) in kinds]
        if rail and not self.snow:
            past = {h: "past" for h in self.land.all if self.off(h) == 1}      # so it is not given an end of its own there
            runs = old.road_runs({**cells, **past}, links, near_rail)
        else:      # joined as hedges are, so a wide place in the road is a bend and not a net of triangles
            way = old.hedge_tree({h: "hedgerow" for h, t in cells.items() if t in kinds})
            runs = [x for h, near in way.items() if cells[h] == "track" for x in old.bends(at(*h), [at(*n) for n in near])]
        for h, t in cells.items():      # and it goes on, off the map, as a country road does
            i, w, d = h[0] - old.row_q_start(h[1]), self.land.wide - 1, self.land.deep - 1
            out = Vector((0, 1, 0)) if h[1] == 0 else Vector((0, -1, 0)) if h[1] == d else Vector((-1, 0, 0)) if i == 0 else Vector((1, 0, 0)) if i == w else None
            if t != "track" or h in near_rail or out is None:
                continue
            if out.y and i in (0, w) and cells.get((h[0] + (1 if i == 0 else -1), h[1])) == "track":
                out = Vector((-1 if i == 0 else 1, 0, 0))      # at a corner it goes on the way it was going
                runs.append(self.wander(at(*h), out))
                continue
            side = [(h[0] - 1, h[1]), (h[0] + 1, h[1])] if out.y else [n for n in ((h[0] + a, h[1] + b) for a, b in NEIGHBOURS) if n[1] != h[1]]
            if any(cells.get(n) == "track" and (out.y or self.off((n[0] + int(out.x), n[1]))) for n in side):
                continue
            c = at(*h)
            runs.append(self.wander(c, out))
        for line in self.m.get("roadArt", []):
            hexes, (nx, ny) = (line["through"], line.get("nudge", (0, 0))) if isinstance(line, dict) else (line, (0, 0))
            pts = [at(*h) + Vector((nx * HEX, -ny * HEX, 0)) for h in hexes]
            if not isinstance(line, dict):      # it leaves the road it belongs to
                pts.insert(0, min((at(*h) for h, t in cells.items() if t == "track"), key=lambda p: (p - pts[0]).length))
            runs.append(old.curve(pts, 10))
            if self.off(tuple(hexes[-1])):      # it runs on out of sight
                runs.append(self.wander(pts[-1], (pts[-1] - pts[-2]).normalized()))
        return [r for r in runs if len(r) > 1]

    @staticmethod
    def wander(start, out):
        """A line that leaves the map and wanders off into the country."""
        side, pts = Vector((-out.y, out.x, 0)), []
        for k in range(9):
            far = k * 9.0
            pts.append(start + out * far + side * 5.0 * min(far / 20, 1) * noise.noise(Vector((start.x * 0.37, start.y * 0.31, k * 0.43))))
        return old.curve(pts, 12)

    # ---- building it

    def build(self, night, scene=""):
        old.clear()
        look.reset()
        self.dress, self.people, self.lights, ground, waters = (old.collection(n) for n in ("Dressing", "Pieces", "Light", "Ground", "Water"))
        self.pieces = []      # (what it is, its objects), for checks.py's contrast number
        land = self.land
        look.EDGE.update(centre=tuple(land.centre), half=tuple(land.half))
        rail = self.rail_line()
        self.roads = self.road_lines(rail)
        land.sculpt(self.roads, rail, self.flow("ravine"), self.flow("wadi"))
        self.shape_land()
        land.paint()
        watch = []
        for e in self.m["enemies"]:
            watch.append((e, *old.vision(self.cells, self.terrain, self.types, e)))
        land.torches([(at(*here), seen) for _, here, _, seen in watch])
        land.build(ground, look.ground(), look.water(), waters)

        self.models, self.growth = Models(self.art, self.dress), Growth(self.art, self.nrng)
        self.grow()
        self.build_lines(rail)
        self.build_places()
        self.build_bridges()
        self.build_objectives()
        self.models.coll = self.dress
        self.growth.build(self.dress)
        if scene == "train" and rail:
            self.build_train(rail)
        self.models.coll = self.people
        self.men()
        for e, here, facing, seen in watch:
            self.tag(f"{e['type']} {e['id']}", lambda a=(e, here, facing, seen): self.enemy(*a))
        self.models.coll = self.dress
        self.build_way_out()
        for i, (what, obs) in enumerate(self.pieces):      # a bridge or a dump is built with the dressing: find it by its hexes
            o = self.objectives.get(what.removeprefix("objective "))
            if o and not obs:
                spots = [at(*h) for h in o["hexes"]]
                near = [ob for ob in self.dress.objects if ob.location.length > 0.1 and min((Vector(ob.location[:2]) - p.to_2d()).length for p in spots) < HEX]
                self.pieces[i] = (what, near)
        wet = [at(*h) for h, t in self.cells.items() if land.kinds[t].get("water") in ("water", "stream") or t == "ice"]
        shine = (sum((p.x for p in wet)) / len(wet) - land.centre[0] if wet else 0, land.half[0] * 2 * 2.2)
        look.light_rig(self.lights, self.people, shine, waters)
        camera(self.lights, land.centre, land.half[0] * 2)
        look.set_night(night, self.look.get("exposure", 0), self.look.get("torch", 1))
        look.setup_render()

    def grow(self):
        land, rocks = self.land, {}
        grid = [(-1.25, -1.05), (1.25, -1.05), (-1.25, 1.05), (1.25, 1.05)]
        for h, t in sorted(land.all.items()):
            ring = self.off(h)
            if ring > (9 if h[1] < 0 else 5):
                continue
            grows = land.kinds[t].get("grow", [])
            if ring and t == self.look.get("open") and "wild" in self.look:
                grows = [self.look["wild"]]      # and some on the open ground out there, in the same clumps
            for kind, count, spread, lo, hi in grows:
                rows = self.rows(h) if kind == "olive" else None
                for i in range(len(rows) if rows is not None else count):
                    if rows is not None:
                        dx, dy = rows[i]
                    elif spread:
                        a, d = (i + self.rng.random() * 0.8) * 2 * math.pi / count, spread * (0.55 + 0.45 * self.rng.random())
                        dx, dy = d * math.cos(a), d * math.sin(a)
                    else:
                        dx, dy = (v + self.rng.uniform(-0.2, 0.2) for v in grid[i % 4])
                    p = at(*h)
                    x, y, size = p.x + dx, p.y + dy, self.rng.uniform(lo, hi)
                    if ring and kind in WILD and rows is None:
                        # Off the board scrub and orchard trees are thrown wider the further out, kept only where the
                        # wandering ground is still theirs, and gathered in clumps with bare ground between
                        x, y = x + self.rng.gauss(0, 1.0 + 0.5 * ring), y + self.rng.gauss(0, 1.0 + 0.5 * ring)
                        if land.wild_kind(x, y) != land.kinds[t]["beyond"]:
                            continue
                        clump = float(step(-0.25, 0.3, perlin(np.array([x / 11]), np.array([y / 11]), 311))[0])
                        if self.rng.random() > (clump ** 2 if grows is not land.kinds[t].get("grow") else 0.15 + 0.85 * clump):
                            continue
                    small = kind in ("boulder", "snowrock", "shrub", "scrub", "reeds")
                    if land.sample(land.road_d, x, y) < (1.3 if small else 1.7) or land.sample(land.rail_d, x, y) < (1.9 if small else 2.6):
                        continue
                    z = float(land.z(x, y))
                    if kind in ("boulder", "snowrock"):
                        material = "snowrock" if kind == "snowrock" else "stone" if t == "arch" else "rock"
                        if material not in rocks:
                            rocks[material] = boulder_meshes(self.models, material, self.rng)
                        ob = self.models.put(kind, (x, y, z + 0.12 * size), self.rng.random() * 6.3, size * 1.5, self.rng.choice(rocks[material]))
                        ob.scale.z *= self.rng.uniform(0.7, 1.1)
                    elif kind == "reeds":
                        n = 16
                        q = np.array([x, y, z - 0.05]) + np.concatenate([self.nrng.normal(0, 0.28, (n, 2)), np.zeros((n, 1))], 1)
                        self.growth.blades(q, self.nrng.uniform(0.5, 1.0, n) * size, np.tile([0.17, 0.17, 0.07], (n, 1)) * self.nrng.uniform(0.7, 1.4, (n, 1)), 0.05, 2)
                    else:
                        if rows is not None and ring:      # off the board the rows thin to the wild clumps
                            if land.wild_kind(x, y) != land.kinds[t]["beyond"] or self.rng.random() > float(step(-0.25, 0.3, perlin(np.array([x / 11]), np.array([y / 11]), 311))[0]):
                                continue
                        behind = [self.cells.get((h[0] + a, h[1] - 1)) for a in (0, 1)]
                        if ring == 0 and kind in ("pine", "broadleaf", "olive", "apple") and any(b not in (None, t) for b in behind):
                            # a tree before open ground stands lower and a little forward, so the hex behind it shows (the
                            # camera is to the south); lower still before ground that drops away, as a gorge's side does
                            sunk = min(land.kinds[b]["h"] for b in behind if b) < land.kinds[t]["h"] - 0.5
                            size, y = (size * 0.5, y - 0.8) if sunk else (size * 0.65, y - 0.6)
                            z = float(land.z(x, y))
                        self.growth.plant(kind, (x, y, z - 0.05), size)
        hedges = self.flow("hedgerow", 0)
        for h in self.of("hedgerow"):
            if h[1] in (0, land.deep - 1):
                hedges.append(self.wander(at(*h), Vector((0, 1 if h[1] == 0 else -1, 0)))[:60])
        self.growth.hedge(hedges, land)
        tufts = self.look.get("tufts", 0)
        if tufts:
            x0, x1, y0, y1 = land.x[0], land.x[-1], land.y[0], land.y[-1]
            n = int((x1 - x0) * (y1 - y0) * tufts)
            x, y = self.nrng.uniform(x0, x1, n), self.nrng.uniform(y0, y1, n)
            keep = self.nrng.random(n) < land.sample(land.grass, x, y) * (0.35 + 0.65 * (land.sample(land.wet, x, y) < 0.3))
            keep &= np.abs(land.sample(land.furrow, x, y)) < 0.05
            x, y = x[keep], y[keep]
            z = land.z(x, y)
            keep = z > -0.9
            x, y, z = x[keep], y[keep], z[keep]
            self.growth.blades(np.stack([x, y, z - 0.02], -1), self.nrng.uniform(0.10, 0.27, len(x)), land.sample(land.colour, x, y) * np.array([1.12, 1.16, 1.0]))

    def rows(self, h):
        """An olive grove's trees, planted in rows across the hillside, not four to a hex: the spots of one
        grid that fall in this hex, a few left out, as old groves have gaps."""
        c, out = at(*h), []
        for k in range(math.floor((c.y - HEX) / 4.5) - 1, math.ceil((c.y + HEX) / 4.5) + 2):
            for j in range(math.floor((c.x - HEX) / 2.6) - 1, math.ceil((c.x + HEX) / 2.6) + 2):
                x = j * 2.6 + 0.15 * math.sin(k * 1.7 + j * 0.9)
                y = k * 4.5 + 0.5 * math.sin(x / 11 + k) + 0.12 * math.cos(j * 2.1)
                q, r = self.land.nearest(np.array([x]), np.array([y]))
                if (int(q[0]), int(r[0])) == h and self.rng.random() < 0.88:
                    out.append((x - c.x, y - c.y))
        return out

    def shape_land(self):
        """What the board's own hexes do not say about the land: terraces stepped up behind tall walls, the
        ground rising to an aqueduct's ends, mountains past the north edge (each where the map asks)."""
        land, X, Y = self.land, self.land.X, self.land.Y
        rise = np.zeros(X.shape, np.float32)
        self.terraces = []
        for run in self.flow("terrace"):      # the ground north of a terrace wall is stepped up, as a terrace is
            pts = along(run, 0.4)
            if not pts:
                continue
            (a, da), (b, db) = pts[0], pts[-1]      # and it runs on past the hex, lower and lower, into the hillside
            pts = [(a - da * 0.4 * i, da, max(0.0, 1 - i * 0.4 / 3.0)) for i in range(8, 0, -1)] + [(p, d, 1.0) for p, d in pts] + [(b + db * 0.4 * i, db, max(0.0, 1 - i * 0.4 / 3.0)) for i in range(1, 9)]
            for p, d, keep in pts:
                n = Vector((-d.y, d.x, 0)) if d.x >= 0 else Vector((d.y, -d.x, 0))
                self.terraces.append((p, d, n, keep))
                i0, i1 = np.searchsorted(land.x, [p.x - 3.6, p.x + 3.6])
                j0, j1 = np.searchsorted(land.y, [p.y - 3.6, p.y + 3.6])
                sx, sy = X[j0:j1, i0:i1] - p.x, Y[j0:j1, i0:i1] - p.y
                s, u = sx * n.x + sy * n.y, sx * d.x + sy * d.y
                up = keep * TERRACE * step(-0.1, 0.12, s) * (1 - step(1.6, 3.4, s)) * (1 - step(0.25, 0.45, np.abs(u)))
                rise[j0:j1, i0:i1] = np.maximum(rise[j0:j1, i0:i1], up)
        for o in self.m["objectives"]:      # the ground rises to an aqueduct's ends, so it spans a valley
            if o["kind"] == "aqueduct":
                ends = [at(*o["hexes"][0]), at(*o["hexes"][-1])]
                mid, half = (ends[0] + ends[1]) / 2, (ends[1] - ends[0]).length / 2 + APOTHEM
                u, v = np.abs(X - mid.x), Y - mid.y
                up = 3.2 * step(half - 3.5, half + 2.5, u) * (1 - step(half + 8, half + 22, u)) * np.exp(-(v / 6.5) ** 2)
                rise = np.maximum(rise, up.astype(np.float32))
        hills = self.look.get("mountains")
        if hills:      # past the north edge the land climbs to mountains
            out = Y - land.hi[1]
            m = hills * step(6, 34, out + 4 * perlin(X / 13, Y / 13, 401)) * (0.55 + 0.45 * ridged(X / 17, Y / 11, 4, 403))
            m += 0.3 * hills * step(4, 30, np.abs(X - land.centre[0]) - land.half[0]) * step(-10, 20, out) * ridged(X / 9, Y / 9, 3, 405)
            rise += m.astype(np.float32)
        land.H += rise

    def build_lines(self, rail):
        """The railway's sleepers and rails, the wire, the terrace walls, the telephone line."""
        land, parts = self.land, []
        if rail:
            lo, hi = land.x[0], land.x[-1]
            ties = [(p, d) for p, d in along(rail, 0.74) if lo < p.x < hi]
            for p, d in ties:
                parts.append(["box", "wood", [p.x, p.y, 0.20], [0.27, 1.75, 0.10], {"turn": math.degrees(math.atan2(d.y, d.x))}])
            self.models.put("sleepers", (0, 0, 0), mesh=self.models.join("sleepers", parts, bevel=0))
            for s in (-0.52, 0.52):
                wire(self.dress, "rail", [[Vector((p.x - d.y * s, p.y + d.x * s, 0.37)) for p, d in ties]], 0.055, look.surface(self.art, "rail"))
        runs = self.flow("wire")
        if runs:
            coils, posts = [], []
            for run in runs:
                pts = along(run, 0.035)
                if len(pts) < 4:
                    continue
                # A triple concertina, as an airfield was fenced: two coils side by side on the sand and one on them,
                # each loop a little out of true, so it reads as wire and not as a spring
                for k, side, high, r in ((0, -0.5, 0.42, 0.44), (2, 0.5, 0.42, 0.44), (1, 0.0, 1.12, 0.40)):
                    coil = []
                    for i, (p, d) in enumerate(pts):
                        a = i * 0.33 + k
                        wob = 1 + 0.10 * math.sin(i * 0.071 + k * 2.3) + 0.06 * math.sin(i * 0.23 + k)
                        c = p + Vector((-d.y, d.x, 0)) * (side + r * wob * math.cos(a))
                        coil.append(Vector((c.x, c.y, float(land.z(p.x, p.y)) + high * wob + r * wob * math.sin(a))))
                    coils.append(coil)
                for p, d in along(run, 2.4):      # iron pickets, a pair across the wire
                    for side in (-0.75, 0.75):
                        q = p + Vector((-d.y, d.x, 0)) * side
                        z = float(land.z(q.x, q.y))
                        posts.append(["limb", "gunmetal", [q.x, q.y, z - 0.2], [q.x + 0.04, q.y, z + 1.45], 0.04, 0.035])
            wire(self.dress, "barbed", coils, 0.026, look.surface(self.art, "rail"))
            self.models.put("posts", (0, 0, 0), mesh=self.models.join("posts", posts, bevel=0))
        walls = []
        for k, (p, d, n, keep) in enumerate(self.terraces):      # a dry-stone wall holds each terrace up, its face to the valley
            if land.sample(land.road_d, p.x, p.y) < 1.2:
                continue
            turn = math.degrees(math.atan2(d.y, d.x))
            z = float(land.z(p.x - n.x * 0.5, p.y - n.y * 0.5))
            for c in range(round(5 * keep ** 0.7)):
                j = lambda s: self.rng.uniform(-s, s)      # noqa: E731
                walls.append(["box", "stone", [p.x + j(0.05), p.y + j(0.04), z - 0.2 + c * 0.34], [0.44 + j(0.08), 0.62 - c * 0.05 + j(0.05), 0.36 + j(0.04)], {"turn": turn + j(5)}])
            if keep and self.rng.random() < 0.10:
                self.growth.plant("shrub", (p.x + n.x * 0.9, p.y + n.y * 0.9, z + TERRACE * keep), self.rng.uniform(0.7, 1.3))
        if walls:
            self.models.put("walls", (0, 0, 0), mesh=self.models.join("walls", walls))
        poles = [self.on(h, 1.9, 1.2) for h in self.look.get("poles", [])]
        for i, p in enumerate(poles):
            self.models.put("pole", p, 0.2)
        for side in (-0.55, 0.55):
            line = [[a.lerp(b, k / 12) + Vector((0, side, 3.62 - 0.45 * math.sin(math.pi * k / 12))) for k in range(13)] for a, b in zip(poles, poles[1:])]
            if line:
                wire(self.dress, "telephone", line, 0.018, look.surface(self.art, "gunmetal"))

    def build_places(self):
        taken = {tuple(h) for o in self.m["objectives"] if o["kind"] in ("exchange", "signals") for h in o["hexes"]}
        put, rng = self.models.put, self.rng

        def lit(name, p, turn, watts=26):
            put(name, p, turn)
            spot = self.art["models"][name].get("lamp")
            if spot:
                lamp(self.lights, "window_" + name, "POINT", p + Matrix.Rotation(turn, 4, "Z") @ Vector(spot), (1.0, 0.62, 0.28), watts, 0.5, reach=7)
        kinds = self.look.get("farmhouse", ["farmhouse"])
        for i, h in enumerate(x for x in self.of("farmhouse") if x not in taken):
            lit(kinds[i % len(kinds)], self.on(h), math.radians((-9, 14, 4, -18, 9, -4)[i % 6]))
        for h in self.of("barracks"):
            lit("barracks", self.on(h), math.radians(rng.uniform(-8, 8)))
        for i, h in enumerate(x for x in self.of("camp") if x not in taken):
            if i % 4 == 2:
                lit("hut", self.on(h), math.radians(rng.uniform(-8, 8)), 18)
            else:
                turn = math.radians(rng.uniform(-14, 14) + 90)
                put("tent", self.on(h, -1.15, 0.3), turn)
                put("tent", self.on(h, 1.35, -0.2), turn)
        standing = {tuple(e.get("at") or e["route"][0]): e["facing"] for e in self.m["enemies"]}
        for h in self.of("emplacement"):
            d = at(*NEIGHBOURS[FACINGS.index(standing.get(h, "SW"))])
            put("emplacement", self.on(h), math.atan2(d.y, d.x))
        for h in self.of("lock"):
            put("lock", Vector((at(*h).x, at(*h).y, 0)))
        for h in self.of("duct"):
            put("duct", self.on(h))
        dumps = self.of("depot")
        for h, name in zip(dumps, ["bowser"] if "bowser" in self.objectives else ["drums", "tarpaulin", "fueltank"]):
            put(name, self.on(h), 0.25 if name == "bowser" else 0.08)
        # A pen is sandbagged on every side that does not open on its aircraft.
        bags = []
        for h in self.of("pen"):
            for a, b in NEIGHBOURS:
                if self.cells.get((h[0] + a, h[1] + b)) in ("aircraft", "pen", "strip"):
                    continue
                d = at(a, b).normalized()
                for c in range(4):
                    for i in range(5):
                        s = (i - 2 + 0.5 * (c % 2)) * 0.60
                        p = at(*h) + d * (2.15 - c * 0.07) + Vector((-d.y, d.x, 0)) * s
                        z = float(self.land.z(p.x, p.y))
                        bags.append(["box", "sandbag", [p.x, p.y, z - 0.04 + c * 0.27], [0.42, 0.62, 0.29], {"turn": math.degrees(math.atan2(d.y, d.x)) + self.rng.uniform(-5, 5)}])
        if bags:
            put("pens", (0, 0, 0), mesh=self.models.join("pens", bags, bevel=0.10))
        self.build_plant()

    def build_plant(self):
        """The plant's walls, each run of hexes one building."""
        left = set(self.of("plantWall"))
        while left:
            h = min(left, key=lambda x: (x[1], x[0]))
            run = [h]
            while (run[-1][0] + 1, h[1]) in left:
                run.append((run[-1][0] + 1, h[1]))
            left -= set(run)
            while run:
                n = min(len(run), 3 if len(run) != 4 else 2)
                block, run = run[:n], run[n:]
                # Cut low, as a model's cutaway (the operator's, 21 Dec): at full height (3.3 to 4.3 m) a wall hid
                # the hex behind it whole, from a camera 38 degrees up. Cut at about 1.6 m it hides a third of it.
                w, high = n * 2 * APOTHEM, (1.5, 1.75, 1.6)[(block[0][0] + block[0][1]) % 3]
                c = (at(*block[0]) + at(*block[-1])) / 2
                t = 0.26
                parts = [["box", "concrete", [0, 0, -0.4], [w, 4.4, 0.45]]]      # the floor, a step above the snow
                parts += [["box", "concrete", [0, s * (2.2 - t / 2), -0.4], [w, t, high + 0.4]] for s in (-1, 1)]
                parts += [["box", "concrete", [s * (w / 2 - t / 2), 0, -0.4], [t, 4.4, high + 0.4]] for s in (-1, 1)]
                parts += [["box", "snowroof", [0, s * (2.2 - t / 2), high], [w + 0.04, t + 0.06, 0.07]] for s in (-1, 1)]      # snow on the cut
                parts += [["box", "snowroof", [s * (w / 2 - t / 2), 0, high], [t + 0.06, 4.4, 0.07]] for s in (-1, 1)]
                bays = int(w / 1.7)
                for i in range(bays):      # the windows run up into the cut, lit from inside
                    x = (i + 0.5) * w / bays - w / 2
                    parts.append(["box", "window" if (i * 7 + n + block[0][0]) % 3 else "darkglass", [x, -2.2 - 0.02, 0.55], [0.8, 0.06, high - 0.6]])
                    if i:
                        parts.append(["box", "concrete", [x - w / bays / 2, -2.25, -0.2], [0.24, 0.16, high + 0.2]])
                for i in range(max(1, n * 2 - 1)):      # the machines inside, below the cut
                    x = (i + 0.5) * w / max(1, n * 2 - 1) - w / 2
                    if i % 2:
                        parts.append(["box", "gunmetal", [x, 0.3, 0.05], [1.3, 1.6, 0.85]])
                    else:
                        parts += [["drum", "steel", [x, 0.6, 0.05], 0.42, 1.15], ["drum", "steel", [x + 0.2, -0.8, 0.05], 0.3, 0.8]]
                self.models.put("plant", Vector((c.x, c.y, 0)), mesh=self.models.join("plant", parts))
                lamp(self.lights, "window_plant", "POINT", Vector((c.x, c.y, high + 0.6)), (1.0, 0.66, 0.32), 30 * n, 1.2, reach=7)

    def build_bridges(self):
        hexes = self.of("bridge")
        if not hexes:
            return
        a, b = at(*min(hexes)), at(*max(hexes))
        rail_bridge = bool(self.m.get("railway")) and not self.snow
        if len(hexes) == 1:      # it lies between the two roads that meet it, as near opposite as they come
            ways = [at(*n) - a for n in self.links(hexes[0], {"track"})]
            pair = min(((x, y) for x in ways for y in ways), key=lambda e: e[0].normalized().dot(e[1].normalized()))
            d = (pair[0] - pair[1]).normalized()
        else:
            d = (b - a).normalized()
        length = (b - a).length + 2 * APOTHEM + 0.7
        turn, c = math.atan2(d.y, d.x), (a + b) / 2
        parts = []
        if self.file == "map-aqueduct.json":
            parts = [["arches", "stone", length - 1.3, 1, -0.75, 0.10, 2.9, 1.3, -2.6], ["box", "stone", [0, 1.35, 0.08], [length + 0.8, 0.26, 0.62]], ["box", "stone", [0, -1.35, 0.08], [length + 0.8, 0.26, 0.62]]]
        elif self.snow:
            lift = 0.10
            parts = [["box", "wood", [0, 0, lift - 0.16], [length, 2.1, 0.16]]]
            for i in range(int(length / 0.5)):
                parts.append(["box", "wood", [(i + 0.5) * 0.5 - length / 2, 0, lift], [0.42, 2.2, 0.06]])
            for s in (-1.1, 1.1):
                for e in (-1, 1):
                    x = e * (length / 2 - 0.5)
                    parts += [["box", "stone", [x, s * 1.12, -2.6], [0.85, 0.75, 2.9]], ["box", "steel", [x, s * 1.12, 0.2], [0.32, 0.32, 3.2]], ["limb", "gunmetal", [x, s * 1.12, 3.3], [x + e * 2.6, s * 1.12, 0.1], 0.045, 0.045]]
                pts = [(x, 0.75 + 2.55 * (x / (length / 2 - 0.5)) ** 2) for x in np.linspace(-(length / 2 - 0.5), length / 2 - 0.5, 19)]
                for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
                    parts.append(["limb", "gunmetal", [x0, s * 1.12, z0], [x1, s * 1.12, z1], 0.05, 0.05])
                    parts.append(["limb", "gunmetal", [x1, s * 1.08, z1], [x1, s * 1.05, lift], 0.018, 0.018])
            for e in (-1, 1):
                parts.append(["box", "steel", [e * (length / 2 - 0.5), 0, 3.15], [0.26, 2.7, 0.26]])
        else:
            n, wide, high = (6, 3.3, 2.15) if rail_bridge else (3, 3.3, 1.5)
            bay, half = length / n, length / 2
            parts = [["box", "steel" if rail_bridge else "wood", [0, 0, -0.12], [length, wide - 0.2, 0.24]]]
            for s in (-wide / 2, wide / 2):
                parts += [["box", "steel", [0, s, -0.28], [length, 0.24, 0.42]], ["box", "steel", [0, s, high], [length - bay, 0.24, 0.24]]]
                for i in range(n):
                    x0, x1 = i * bay - half, (i + 1) * bay - half
                    top0, top1 = (high + 0.12 if 0 < i else 0.0), (high + 0.12 if i < n - 1 else 0.0)
                    parts.append(["limb", "steel", [x0 + bay / 2 * (i == 0) * 0, s, top0 if i == 0 else 0.0], [(x0 + x1) / 2, s, high + 0.12], 0.085, 0.085])
                    parts.append(["limb", "steel", [(x0 + x1) / 2, s, high + 0.12], [x1, s, 0.0], 0.085, 0.085])
                    if i:
                        parts.append(["limb", "steel", [x0, s, 0.0], [x0, s, high + 0.12], 0.06, 0.06])
            for i in range(n):      # braced across the top
                if rail_bridge:
                    x = (i + 0.5) * bay - half
                    parts.append(["box", "steel", [x, 0, high + 0.02], [0.14, wide, 0.16]])
            for x in ([-half + 0.7, -length / 6, length / 6, half - 0.7] if rail_bridge else [-half + 0.5, half - 0.5]):
                parts += [["box", "stone", [x, 0, -2.8], [1.15, wide + 0.5, 2.5]], ["box", "stone", [x, 0, -0.5], [1.4, wide + 0.8, 0.24]]]
        self.models.put("bridge", c, turn, mesh=self.models.join("bridge", parts))

    def build_objectives(self):
        # The objectives sit inside the pieces' collection, so the pieces' own light finds them too.
        goals = bpy.data.collections.new("BBD_Objectives")
        self.people.children.link(goals)
        self.models.coll = goals
        for o in self.m["objectives"]:
            self.tag("objective " + o["id"], lambda o=o: self.objective(o))

    def tag(self, what, make):
        """Make a piece and remember which objects it is made of."""
        before = set(self.people.all_objects)
        make()
        self.pieces.append((what, [ob for ob in self.people.all_objects if ob not in before]))

    def objective(self, o):
        put = self.models.put
        hexes = [tuple(h) for h in o["hexes"]]
        mid = sum((at(*h) for h in hexes), Vector()) / len(hexes)
        here = Vector((mid.x, mid.y, float(self.land.z(mid.x, mid.y))))
        if o["kind"] == "aircraft":
            north = self.cells.get((hexes[0][0], hexes[0][1] + 1)) == "strip"
            put(o["art"], here, math.radians((-90 if north else 90) + (12 if hexes[0][0] % 2 else -10)))
        elif o["kind"] == "bombStore":
            put("bombstore", here)
        elif o["kind"] == "signals":
            put("signals", here, 0.06)
            lamp(self.lights, "window_signals", "POINT", here + Vector(self.art["models"]["signals"]["lamp"]), (1.0, 0.64, 0.3), 26, 0.4, reach=6)
        elif o["kind"] == "telephone":
            put("junction", here, 0.1)
        elif o["kind"] == "exchange":
            put("exchange", here + Vector((0.2, 0, 0)))
            # The exchange is manned all night: each lit window throws its own warm patch on the ground before it,
            # a lamp burns over the door, and a little light hangs in the air round the house
            for part in self.art["models"]["exchange"]["parts"]:
                if part[0] == "box" and part[1] == "window":
                    (x, y, z), (w, _, tall) = part[2], part[3]
                    glass = here + Vector((0.2 + x, y - 0.08, z + tall / 2))
                    lamp(self.lights, "window_exchange", "SPOT", glass, (1.0, 0.58, 0.26), 260 if z < 1.5 else 150, max(w, tall) / 2,
                         aim=Vector((0, -1, -0.62)), cone=math.radians(95), blend=0.75, reach=10)
            door = here + Vector((2.3, -1.45, 1.85))
            put("doorlamp", door)
            lamp(self.lights, "door_exchange", "POINT", door + Vector((0, -0.12, -0.08)), (1.0, 0.66, 0.34), 60, 0.08, reach=8)
            lamp(self.lights, "glow_exchange", "POINT", here + Vector((0.6, -3.4, 2.6)), (1.0, 0.62, 0.30), 90, 2.5, reach=11, shadow=False)
        elif o["kind"] == "cellHall":
            for h in hexes:
                put("cell", self.on(h))
            for x in (-0.28, 0.28):
                lamp(self.lights, "window_hall", "POINT", here + Vector((x * 18, -0.2, 3.6)), (1.0, 0.78, 0.48), 95, 0.8, reach=12)
        elif o["kind"] == "aqueduct":
            w = len(hexes) * 2 * APOTHEM
            # Two tiers, as the great Roman ones were: the tall arches below, a row of small ones twice as many above
            low, top = 4.5, 6.9
            parts = [["arches", "stone", w, len(hexes), 1.75, low, 1.5, 1.05, -2.6], ["box", "stone", [0, 0, low], [w + 0.4, 1.7, 0.22]],
                     ["arches", "stone", w, len(hexes) * 2, low + 1.0, top, 1.25, 0.6, low + 0.2], ["box", "stone", [0, 0, top], [w + 1.3, 1.95, 0.22]],
                     ["box", "stone", [0, 0.72, top + 0.2], [w + 1.2, 0.28, 0.55]], ["box", "stone", [0, -0.72, top + 0.2], [w + 1.2, 0.28, 0.55]]]
            for s in (-1, 1):      # it runs into the hill at each end
                parts += [["box", "stone", [s * (w / 2 + 1.9), 0, -1.0], [3.0, 1.75, top + 1.1]], ["box", "stone", [s * (w / 2 + 4.6), 0, -1.0], [2.6, 1.6, top - 1.0]]]
            put("aqueduct", Vector((here.x, here.y, 0)), mesh=self.models.join("aqueduct", parts))

    def build_way_out(self):
        out = [tuple(h) for h in self.m["exfil"]]
        art, put = self.m.get("exfilArt"), self.models.put
        if art == "trucks":
            put("truck", self.on(out[0], 0.2, 0.3), 0.35)
            put("truck", self.on(out[1], 0.4, 0.2), 0.25)
        elif art == "boat":
            h = out[-1]
            p = self.on(h, 1.0, -0.2)
            put("boat", Vector((p.x, p.y, max(p.z, -1.0) - 0.08)), math.radians(118))
        elif art == "skiTrail":
            put("cairn", self.on(out[0], -0.8, 0.8))
            line = old.curve([at(*out[-1]), at(*out[1]), at(*out[0]), at(*out[0]) + Vector((14, 11, 0))], 14)
            tracks = [[Vector((p.x - d.y * s, p.y + d.x * s, float(self.land.z(p.x - d.y * s, p.y + d.x * s)) + 0.005)) for p, d in along(line, 0.4)] for s in (-0.22, 0.22)]
            wire(self.dress, "ski", tracks, 0.05, look.surface(self.art, "slate"))

    def build_train(self, rail):
        path = along(rail, 0.1)
        head = min(range(len(path)), key=lambda i: (path[i][0] - at(*old.TRAIN_HEAD)).length)
        for i in range(old.TRAIN_CARS):
            p, d = path[max(0, head - i * round(2 * APOTHEM / 0.1))]
            self.models.put("engine" if i == 0 else "wagon", Vector((p.x, p.y, 0.40)), math.atan2(d.y, d.x))
            if i == 0:
                lamp(self.lights, "headlamp", "SPOT", p + d * 2.9 + Vector((0, 0, 2.1)), (1.0, 0.92, 0.76), 9000, 0.15, aim=d * 6 + Vector((0, 0, -0.8)), cone=math.radians(44), blend=0.8, reach=44)

    # ---- people

    def stand(self, p, rim, chit="chitpaper", r=1.28):
        """The counter he stands on: what side he is, at a glance. A wide rim in his side's colour, an ink
        ring, and a paper face, so a dark man stands on a pale disc of his own whatever the ground."""
        me = self.models.made.get(rim) or self.models.join(rim, [["drum", rim, [0, 0, 0], r, 0.15], ["drum", "chitink", [0, 0, 0.10], r - 0.30, 0.08],
                                                                 ["drum", chit, [0, 0, 0.10], r - 0.38, 0.09]], bevel=0.03)
        self.models.made[rim] = me
        self.models.put(rim, p, mesh=me)
        return p + Vector((0, 0, 0.19))

    def men(self):
        if self.name == "france":
            spots = old.STICK
        else:      # the stick, gathered where the first run drops it
            run = self.m["dropRuns"][0]
            mid = at(*run["from"]).lerp(at(*run["to"]), 0.35)
            busy = {tuple(e.get("at") or e["route"][0]) for e in self.m["enemies"]} | {tuple(h) for o in self.m["objectives"] for h in o["hexes"]}
            free = [h for h, t in self.cells.items() if h not in busy and t not in ("farmhouse", "wood", "pines", "olives", "orchard", "wire", "ice", "hall", "duct", "arch", "gorgeSide") and (self.terrain[t]["moveCost"] or 99) <= 2 and 0 < h[1] < self.land.deep - 1]
            spots = []
            for h in sorted(free, key=lambda h: (at(*h) - mid).length):
                if all(distance(h, s) > 1 for s in spots) and len(spots) < 6:
                    spots.append(h)
        for i, h in enumerate(spots):
            def make(i=i, h=h):
                p = self.stand(self.on(h, lift=0.03), "rimblue" if i == 0 else "rimgreen")
                self.models.put("paratrooper", p, (-0.25, 0.1, -0.5, 0.3, -0.1, -0.7)[i])
            self.tag(f"man {h[0]},{h[1]}", make)
        # One of his chutes still lies where it fell, and a canister by it.
        p = self.on(spots[-1], 0.3, 4.2)
        self.models.put("parachute", p, 0.6, 0.85)
        p = self.on(spots[-2], -0.6, -3.6)
        self.models.put("canister", p, 0.5)

    def enemy(self, e, here, facing, seen):
        turn, side = math.atan2(facing.y, facing.x), Vector((-facing.y, facing.x, 0))
        p = self.on(here, lift=0.03)
        if self.land.all[here] == "bridge":
            p.z = 0.40 if self.name == "france" else 0.2
        if self.file == "map.json" and self.land.sample(self.land.rail_d, p.x, p.y) < 1.2:
            p.z = 0.40
        if e["type"] == "vehicle":
            top = self.stand(p, "rimred")
            self.models.put("car", top, turn, 1.0)
            hand = top + facing * 1.9 + Vector((0, 0, 0.9))
        else:
            top = self.stand(p, "rimred")
            if e["type"] == "sentry":
                self.models.put("soldier", top, turn)
            else:
                self.models.put("soldier", top + side * 0.52 + facing * 0.12, turn)
                self.models.put("soldier", top - side * 0.52 - facing * 0.12, turn + 0.15)
            hand = top + facing * 0.85 + Vector((0, 0, 1.75))
        # The torch. The light on the ground is the rules' own hexes (land.torches); the lamp itself
        # lights only what stands in the beam, never the ground, so it cannot say more than he sees.
        reach = max([(at(*h) - p).length for h in seen], default=HEX) + 1.0
        spot = lamp(self.lights, "torch_" + e["id"], "SPOT", hand, TORCH, 520, 0.08, aim=facing * 5 + Vector((0, 0, -0.7)), cone=math.radians(96), blend=0.7, reach=reach)
        spot.light_linking.receiver_collection = self.dress
        self.models.put("bulb", hand, mesh=self.models.made.setdefault("bulb", self.models.join("bulb", [["ball", "lampglow", [0, 0, 0], [0.2, 0.2, 0.2]]], bevel=0)))


WILD = ("scrub", "shrub", "apple")      # olives keep their rows, thinned the same way
TERRACE = 1.05       # how far a terrace stands above the ground below its wall      # what grows past the board's edge in clumps, not in the edge's columns


def wire(coll, name, lines, thick, material):
    cu = bpy.data.curves.new("BBD_" + name, "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution = "3D", thick, 1
    for pts in lines:
        s = cu.splines.new("POLY")
        s.points.add(len(pts) - 1)
        s.points.foreach_set("co", [v for p in pts for v in (p.x, p.y, p.z, 1)])
    cu.materials.append(material)
    coll.objects.link(bpy.data.objects.new("BBD_" + name, cu))


def camera(coll, centre, width, fill=0.575, lift=0.0):
    """From the south, 38 degrees above the board, through a long lens (ART-ISO.md, The camera)."""
    elev, lens = math.radians(38), 85
    cam = bpy.data.cameras.new("BBD_camera")
    cam.lens, cam.clip_start, cam.clip_end = lens, 5, 900
    ob = bpy.data.objects.new("BBD_camera", cam)
    dist = width * fill / math.tan(math.atan(18 / lens))
    ob.location = Vector((centre[0], centre[1] + lift, 0)) + Vector((0, -dist * math.cos(elev), dist * math.sin(elev)))
    ob.rotation_euler = (math.pi / 2 - elev, 0, 0)
    cam.dof.use_dof, cam.dof.focus_distance, cam.dof.aperture_fstop = True, dist, 0.35  # the play area sharp, the land past it soft
    coll.objects.link(ob)
    bpy.context.scene.camera = ob


def build_sheet():
    """Every object in terrain-art.json, each on a hex with a man beside it, and the leafy things."""
    old.clear()
    look.reset()
    with open(os.path.join(old.REPO, "data", "iso", "terrain-art.json")) as f:
        art = json.load(f)
    coll, lights = old.collection("Dressing"), old.collection("Light")
    models, growth = Models(art, coll), Growth(art, np.random.default_rng(3))
    names = ["exchange"] + [n for n in art["models"] if n not in ("paratrooper", "exchange")] + [k for k in art["growth"] if k != "hedge"]
    cols, dx, dy = 7, 10.6, 11.4
    rows = math.ceil(len(names) / cols)
    centre = ((cols - 1) * dx / 2, -(rows - 1) * dy / 2 - 1)
    look.EDGE.update(centre=centre, half=(cols * dx / 2, rows * dy / 2))
    models.put("mat", (*centre, -0.3), mesh=models.join("mat", [["box", "board", [0, 0, 0], [260, 220, 0.2]]], bevel=0))
    tile = models.join("tile", [["drum", "concrete", [0, 0, 0], HEX * 0.985, 0.1, HEX * 0.985, {"sides": 6, "turn": 30}]])
    for i, n in enumerate(names):
        p = Vector(((i % cols) * dx, -(i // cols) * dy, 0))
        models.put("tile", p - Vector((0, 0, 0.1)), mesh=tile)
        if n in art["growth"]:
            growth.plant(n, p, 1.0)
        elif n == "dakota":
            models.put(n, p + Vector((0, 0, 1.1)), 0.35)
        else:
            models.put(n, p, 0.35 if n in ("stuka", "ju52", "car", "jeep", "truck", "bowser", "boat", "engine", "wagon") else 0)
        models.put("paratrooper", p + Vector((-3.5, -2.2, -0.1)), -0.6)
        text = bpy.data.curves.new("BBD_label", "FONT")
        text.body, text.size, text.align_x = n, 1.15, "CENTER"
        text.materials.append(look.surface(art, "rimpaper"))
        ob = bpy.data.objects.new("BBD_label", text)
        ob.location = p + Vector((0.4, -4.4, -0.05))
        ob.rotation_euler = (math.radians(25), 0, 0)
        coll.objects.link(ob)
    growth.build(coll)
    look.light_rig(lights)
    camera(lights, centre, cols * dx, 0.60, lift=2.0)
    look.set_night(0.93)
    bpy.context.scene.view_settings.exposure = 0.75
    look.setup_render()


def main(argv):
    def option(flag, fallback=None):
        return argv[argv.index(flag) + 1] if flag in argv else fallback
    if "--vision" in argv:
        out = {}
        for name, f in MAPS.items():
            m, terrain, types = old.read(f), old.read("terrain.json")["types"], garrison_types(f)
            cells = old.load_cells(m)
            out[f] = {e["id"]: sorted(f"{q},{r}" for q, r in old.vision(cells, terrain, types, e)[2]) for e in m["enemies"]}
        print("VISION " + json.dumps(out))
        return
    folder = option("--out", "docs/lookdev/maps")
    folder = folder if os.path.isabs(folder) else os.path.join(old.REPO, folder)
    os.makedirs(folder, exist_ok=True)
    only = option("--only", "").split(",") if option("--only") else None
    for name, board, night in STILLS:
        if only and name not in only:
            continue
        night = float(option("--night", night))
        if board:
            current = Board(board)
            current.build(night, option("--scene", ""))
        else:
            build_sheet()
        sc = bpy.context.scene
        sc.render.resolution_percentage = int(option("--scale", 100))
        sc.render.filepath = os.path.join(folder, name + ".png")
        bpy.ops.render.render(write_still=True)
        still = look.grade(sc.render.filepath, night)
        print("STILL", still)
        if "--checks" in argv and board:
            import checks
            print("CHECKS", checks.run(current, still))
        os.remove(sc.render.filepath)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
