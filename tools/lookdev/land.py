"""
Burn by Dawn - the land (ART-ISO.md): one sculpted sheet of ground for a whole map.

Every hex's height, colours and surface come from data/iso/terrain-art.json by terrain id,
and melt into their neighbours'. The sheet runs on past the map's edge. Nothing here is a rule.
"""

import math

import bpy
import numpy as np

from build_board import HEX, NEIGHBOURS, along, at, row_q_start

APOTHEM = HEX * math.sqrt(3) / 2
BEYOND = 12             # hexes of land laid past the map's edge
FRAME = (70, 46, 26)    # metres of ground past the board's middle row: each side, north of the board, south of it
EDGES = [(1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1)]      # neighbours by the direction they lie in, 60 degrees apart
EDGE_N = np.array([(math.cos(math.radians(60 * k)), math.sin(math.radians(60 * k))) for k in range(6)])


def linear(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def _hash(ix, iy, seed):
    h = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + seed * 2147483647) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFF) / 0xFFFFFF


def perlin(x, y, seed=0):
    ix, iy = np.floor(x), np.floor(y)
    fx, fy = x - ix, y - iy
    u, v = fx * fx * fx * (fx * (fx * 6 - 15) + 10), fy * fy * fy * (fy * (fy * 6 - 15) + 10)

    def corner(dx, dy):
        a = _hash(ix + dx, iy + dy, seed) * 2 * math.pi
        return np.cos(a) * (fx - dx) + np.sin(a) * (fy - dy)
    top = corner(0, 0) * (1 - u) + corner(1, 0) * u
    low = corner(0, 1) * (1 - u) + corner(1, 1) * u
    return (top * (1 - v) + low * v) * 1.5


def fbm(x, y, octaves=4, seed=0):
    return sum(perlin(x * 2 ** i, y * 2 ** i, seed + i) / 2 ** i for i in range(octaves))


def ridged(x, y, octaves=4, seed=0):
    return sum((1 - 2 * np.abs(perlin(x * 2 ** i, y * 2 ** i, seed + i))) / 2 ** i for i in range(octaves)) / 1.6


class Land:
    def __init__(self, art, map_name, m, cells, cell_size=0.13):
        self.art, self.look, self.m, self.cells = art, art["maps"][map_name], m, cells
        self.levels = art["unit"]
        self.kinds = {t: self.lie(t) for t in art["terrain"]}
        self.wide, self.deep = m["width"], m["height"]
        self.all = self.run_on()
        self.ids = sorted(art["terrain"])
        pts = [at(*h) for h in cells]
        self.lo = np.array([min(p.x for p in pts) - APOTHEM, min(p.y for p in pts) - HEX])
        self.hi = np.array([max(p.x for p in pts) + APOTHEM, max(p.y for p in pts) + HEX])
        self.centre, self.half = (self.lo + self.hi) / 2, (self.hi - self.lo) / 2
        self.step = cell_size
        side, north, south = FRAME
        self.x = np.arange(self.centre[0] - side, self.centre[0] + side, cell_size)
        self.y = np.arange(self.lo[1] - south, self.hi[1] + north, cell_size)
        self.X, self.Y = np.meshgrid(self.x, self.y)

    def lie(self, t):
        """How a terrain lies and looks on this map: its own entry, and what the map changes in it."""
        over = self.look.get("terrain", {}).get(t, {})
        return {**self.art["terrain"][over.get("as", t)], **{k: v for k, v in over.items() if k != "as"}, "beyond": self.art["terrain"][t].get("beyond", t)}

    def run_on(self):
        """The map's cells, and what lies past its edge: the edge's own land carried on, less what men built."""
        out = {}
        for r in range(-BEYOND, self.deep + BEYOND):
            for i in range(-BEYOND, self.wide + BEYOND):
                h = (row_q_start(r) + i, r)
                if h in self.cells:
                    out[h] = self.cells[h]
                    continue
                rr, ii = min(max(r, 0), self.deep - 1), min(max(i, 0), self.wide - 1)
                t = self.cells[(row_q_start(rr) + ii, rr)]
                out[h] = self.kinds[t]["beyond"]
                if t == "track":      # a road runs off the map where it crosses the edge, not where it lies along it
                    side = [(rr, ii - 1), (rr, ii + 1)] if rr != r else [(rr - 1, ii), (rr + 1, ii)]
                    if ii != i and rr != r or any(self.cells.get((row_q_start(a) + b, a)) == "track" for a, b in side):
                        out[h] = self.look["open"]
        return out

    # ---- which hex, and how much of each neighbour

    def nearest(self, X, Y):
        fr = -Y / (HEX * 1.5)
        fq = X / (HEX * math.sqrt(3)) - fr / 2
        fs = -fq - fr
        q, r, s = np.round(fq), np.round(fr), np.round(fs)
        dq, dr, ds = np.abs(q - fq), np.abs(r - fr), np.abs(s - fs)
        bad_q = (dq > dr) & (dq > ds)
        bad_r = ~bad_q & (dr > ds)
        return np.where(bad_q, -r - s, q).astype(int), np.where(bad_r, -q - s, r).astype(int)

    def lookup(self, table, q, r, outside=0):
        """table: {hex: value} as an array read at q, r."""
        if not hasattr(self, "_span"):
            qs, rs = [h[0] for h in self.all], [h[1] for h in self.all]
            self._span = (min(qs), min(rs), max(qs) - min(qs) + 1, max(rs) - min(rs) + 1)
        q0, r0, nq, nr = self._span
        grid = np.full((nq, nr), outside, dtype=float)
        for (a, b), v in table.items():
            grid[a - q0, b - r0] = v
        return grid[np.clip(q - q0, 0, nq - 1), np.clip(r - r0, 0, nr - 1)]

    def blend(self, X, Y, columns, sharp):
        """Each hex's numbers (columns per terrain id), melted into the next hex's: level in the middle,
        changing over at the edge. Past the map's edge the hexes are forgotten: the edge's land is drawn
        straight out from it, wandering as a real bank or wood does."""
        on_map = self.melt(X, Y, columns, sharp, {h: self.ids.index(t) for h, t in self.all.items()})
        lo, hi = self.lo + np.array([APOTHEM, HEX]), self.hi - np.array([APOTHEM, HEX])
        out_x, out_y = np.maximum(np.maximum(self.lo[0] - X, X - self.hi[0]), 0), np.maximum(np.maximum(self.lo[1] - Y, Y - self.hi[1]), 0)
        far = np.hypot(out_x, out_y)
        q, r = self.nearest(X, Y)
        k = np.where(self.lookup({h: 1 for h in self.cells}, q, r) > 0.5, 0, 0.35 + 0.65 * step(0, 4, far))
        px, py = self.wander(X, Y, far)
        wild = {h: self.ids.index(self.kinds[t]["beyond"]) for h, t in self.all.items()}
        for h, t in self.all.items():      # a road's verge is open country out there
            if t == "track":
                wild[h] = self.ids.index(self.look["open"])
        return on_map * (1 - k[..., None]) + self.melt(px, py, columns, 5, wild) * k[..., None]

    def wander(self, X, Y, far=None):
        """Where a point past the edge takes its land from: the edge's, swayed further the further out."""
        lo, hi = self.lo + np.array([APOTHEM, HEX]), self.hi - np.array([APOTHEM, HEX])
        if far is None:
            far = np.hypot(np.maximum(np.maximum(self.lo[0] - X, X - self.hi[0]), 0), np.maximum(np.maximum(self.lo[1] - Y, Y - self.hi[1]), 0))
        sway = step(0, 14, far)
        px = np.clip(X + sway * (5.5 * perlin(Y / 19, X / 60, 201) + 1.2 * perlin(Y / 6, X / 9, 203)), lo[0], hi[0])
        py = np.clip(Y + sway * (5.5 * perlin(X / 19, Y / 60, 205) + 1.2 * perlin(X / 6, Y / 9, 207)), lo[1], hi[1])
        return px, py

    def wild_kind(self, x, y):
        """The kind of land drawn at a point past the edge, as blend() draws it."""
        px, py = self.wander(np.array([x]), np.array([y]))
        q, r = self.nearest(px, py)
        return self.kinds[self.all[(int(q[0]), int(r[0]))]]["beyond"]

    def melt(self, X, Y, columns, sharp, index):
        q, r = self.nearest(X, Y)
        total, out = np.zeros(X.shape), np.zeros((*X.shape, columns.shape[1]), dtype=np.float32)
        for dq, dr in [(0, 0)] + NEIGHBOURS:
            a, b = q + dq, r + dr
            cx, cy = HEX * math.sqrt(3) * (a + b / 2), -HEX * 1.5 * b
            w = 1 / (((X - cx) ** 2 + (Y - cy) ** 2) / HEX ** 2 + 0.02) ** (sharp / 2)
            t = self.lookup(index, a, b).astype(int)
            out += (w[..., None] * columns[t]).astype(np.float32)
            total += w
        return out / total[..., None]

    def column(self, key, fallback=0.0):
        return [float(self.kinds[t].get(key, fallback)) for t in self.ids]

    def near(self, runs, reach):
        """How far each point of the ground is from the nearest of these lines, up to `reach`."""
        d = np.full(self.X.shape, float(reach), dtype=np.float32)
        n = int(reach / self.step) + 1
        for run in runs:
            for p, _ in along(run, 0.16):
                i, j = int((p.x - self.x[0]) / self.step), int((p.y - self.y[0]) / self.step)
                a, b, c, e = max(j - n, 0), j + n, max(i - n, 0), i + n
                if b <= 0 or e <= 0 or a >= len(self.y) or c >= len(self.x):
                    continue
                d[a:b, c:e] = np.minimum(d[a:b, c:e], np.hypot(self.X[a:b, c:e] - p.x, self.Y[a:b, c:e] - p.y))
        return d

    # ---- the shape of it

    def sculpt(self, roads, rail, streams, gullies):
        X, Y = self.X, self.Y
        cols = np.array([self.column("h"), self.column("roll"), self.column("crags"), self.column("dunes"), self.column("water_bed")]).T
        self.q, self.r = self.nearest(X, Y)
        dx, dy = X - HEX * math.sqrt(3) * (self.q + self.r / 2), Y + HEX * 1.5 * self.r
        arms = dx[..., None] * EDGE_N[:, 0] + dy[..., None] * EDGE_N[:, 1]
        self.edge_k, self.edge_d = arms.argmax(-1), APOTHEM - arms.max(-1)
        self.inside = self.lookup({h: 1 for h in self.cells}, self.q, self.r) > 0.5
        b = self.blend(X, Y, cols, 7)
        h = b[..., 0].copy()
        h += b[..., 1] * (0.20 * perlin(X / 8.5, Y / 8.5, 3) + 0.05 * perlin(X / 2.7, Y / 2.7, 9))
        crag = 1.15 * ridged(X / 7.5 + 0.3 * perlin(X / 4, Y / 4, 23), Y / 5.5, 4, 21)
        crag = 0.55 * crag + 0.45 * (np.floor(crag * 4) + step(0.55, 1.0, crag * 4 % 1.0)) / 4      # it breaks in ledges
        h += b[..., 2] * (crag + 0.10 * ridged(X / 1.3, Y / 1.3, 2, 27) - 0.35)
        wind = X * 0.8 + Y * 0.6 + 2.2 * perlin(X / 9, Y / 9, 31)
        crest = (wind / 4.6) % 1.0
        h += b[..., 3] * (0.85 * np.where(crest < 0.72, step(0, 0.72, crest), 1 - step(0.72, 1.0, crest)) * (0.65 + 0.5 * perlin(X / 11, Y / 11, 37)) - 0.2)
        self.road_d, self.rail_d = self.near(roads, 3.0), self.near([rail] if rail else [], 4.5)
        self.stream_d = self.near(streams, 2.5)
        self.gully_d = self.near(gullies, 2.5)
        wob = 0.16 * perlin(X / 1.7, Y / 1.7, 41)
        h -= 0.55 * (1 - step(0.45, 1.15, self.stream_d + wob)) + 0.35 * (1 - step(0.4, 1.5, self.gully_d + wob))
        # A road is worn down between its verges, with two ruts and a crown; the railway stands on its bank.
        on_road = 1 - step(0.85, 1.75, self.road_d)
        h = h * (1 - on_road * 0.75) + on_road * 0.75 * (np.clip(h, -0.4, 0.5) * 0.4 - 0.05)
        self.rut = np.exp(-((self.road_d - 0.46) / 0.14) ** 2)
        h -= 0.085 * self.rut
        bank = 1 - step(1.15, 3.6, self.rail_d)
        h = h * (1 - bank) + bank * 0.12
        h += 0.10 * (1 - step(0.95, 1.35, self.rail_d)) + 0.05 * (1 - step(0.8, 1.0, self.rail_d)) * perlin(X * 3, Y * 3, 51)
        # The hex is cut into the ground as a fine chamfer: the grid, and only where a man may tread it.
        wet = self.lookup({c: 1 for c, t in self.all.items() if self.kinds[t].get("water") == "water"}, self.q, self.r)
        self.groove = np.where(self.inside, 1 - step(0.02, 0.17, self.edge_d), 0) * (1 - 0.85 * (self.rail_d < 1.4)) * (1 - wet)
        h -= 0.065 * self.groove
        # Ice lies flat across the bottom of what it fills.
        self.icy = np.zeros(X.shape, bool)
        if "frozen" in self.kinds["ice"] and "ice" in self.cells.values():
            here = self.blend(X, Y, np.array([[1.0 if t == "ice" else 0 for t in self.ids]]).T, 5)[..., 0]
            self.icy = (here > 0.25) & (h < self.kinds["ice"]["frozen"])
            h = np.where(self.icy, self.kinds["ice"]["frozen"] - 0.03 * self.groove, h)
        self.H = h.astype(np.float32)

    def z(self, x, y):
        i = np.clip((np.asarray(x) - self.x[0]) / self.step, 0, len(self.x) - 2)
        j = np.clip((np.asarray(y) - self.y[0]) / self.step, 0, len(self.y) - 2)
        a, b = i.astype(int), j.astype(int)
        u, v = i - a, j - b
        H = self.H
        return (H[b, a] * (1 - u) + H[b, a + 1] * u) * (1 - v) + (H[b + 1, a] * (1 - u) + H[b + 1, a + 1] * u) * v

    def sample(self, field, x, y):
        i = np.clip(((np.asarray(x) - self.x[0]) / self.step).astype(int), 0, len(self.x) - 1)
        j = np.clip(((np.asarray(y) - self.y[0]) / self.step).astype(int), 0, len(self.y) - 1)
        return field[j, i]

    # ---- its colour

    def paint(self):
        X, Y = self.X, self.Y
        wx, wy = X + 0.9 * perlin(X / 2.3, Y / 2.3, 61) + 0.25 * perlin(X * 1.6, Y * 1.6, 62), Y + 0.9 * perlin(X / 2.3, Y / 2.3, 71) + 0.25 * perlin(X * 1.6, Y * 1.6, 72)
        a = np.array([linear(self.kinds[t]["a"]) for t in self.ids])
        b = np.array([linear(self.kinds[t]["b"]) for t in self.ids])
        masks = np.array([self.column(k) for k in ("grass", "rock", "snow", "gloss", "sand", "furrows", "made")]).T
        mix = self.blend(wx, wy, np.hstack([a, b, masks]), 11)
        A, B = mix[..., :3], mix[..., 3:6]
        grass, rock, snow, gloss, sand, furrows, made = (mix[..., 6 + i] for i in range(7))
        t = step(-0.35, 0.45, fbm(X / 6.5, Y / 6.5, 4, 81))[..., None]
        colour = A * (1 - t) + B * t
        if self.look.get("farmland"):
            colour = self.fields(colour, grass, made)
        # Furrows, and the wind's ripples on sand.
        self.furrow = np.sin((X * 0.35 + Y * 0.94) * 2 * math.pi / 0.62) * furrows
        self.H += (0.05 * self.furrow).astype(np.float32)
        colour = colour * (1 + 0.22 * self.furrow)[..., None]
        # Steep ground shows what is under the turf.
        gy, gx = np.gradient(self.H, self.step)
        steep = step(0.42, 0.95, np.hypot(gx, gy) + 0.25 * perlin(X * 1.1, Y * 1.1, 91)) * (1 - self.groove) * (1 - np.maximum(sand * 0.7, snow ** 2 * 0.9))
        cliff = linear(self.look["cliff"]) * (1 + 0.28 * fbm(X / 1.4, self.H * 2.2 + Y / 5, 3, 95))[..., None]
        colour = colour * (1 - steep[..., None]) + cliff * steep[..., None]
        # Snow lies on the ledges.
        ledge = step(0.3, 0.75, snow) * (1 - steep)
        colour = colour * (1 - 0.35 * ledge[..., None]) + linear("#D9E0E7") * 0.35 * ledge[..., None]
        # The road: dirt, ruts, a thread of grass between.
        edge = self.road_d + 0.20 * perlin(X * 1.2, Y * 1.2, 101)
        dirt = 1 - step(0.75, 1.12, edge)
        road = linear(self.look["road"]) * (1 + 0.16 * fbm(X * 1.1, Y * 1.1, 3, 105) - 0.30 * self.rut)[..., None]
        road = road * (1 - 0.28 * np.exp(-(self.road_d / 0.16) ** 2) * grass)[..., None]
        colour = colour * (1 - dirt[..., None]) + road * dirt[..., None]
        stone = 1 - step(1.0, 1.35, self.rail_d + 0.12 * perlin(X * 2, Y * 2, 111))
        colour = colour * (1 - stone[..., None]) + linear("#7C746A") * (1 + 0.35 * perlin(X * 4.5, Y * 4.5, 115))[..., None] * stone[..., None]
        # Damp at the water's edge, and the bed going dark below it.
        level = self.levels["waterLevel"]
        wet = self.blend(X, Y, np.array([[1.0 if self.kinds[t].get("water") else 0 for t in self.ids]]).T, 5)[..., 0]
        damp = (1 - step(level + 0.05, level + 0.55, self.H)) * step(0.15, 0.4, wet)
        colour = colour * (1 - 0.45 * damp)[..., None]
        if self.icy.any():
            frost = step(-0.1, 0.5, fbm(X / 1.6, Y / 1.6, 4, 151))[..., None]
            ice = linear(self.kinds["ice"]["a"]) * (1 - frost) + linear("#869CA9") * frost
            colour = np.where(self.icy[..., None], ice, colour)
            gloss, snow, rock = np.where(self.icy, 0.95 - 0.6 * frost[..., 0], gloss), np.where(self.icy, 0, snow), np.where(self.icy, 0, rock)
        # Hollows hold shade: what a dip is below the land round it.
        soft = self.blur(self.H, 9)
        colour = colour * np.clip(1 + 0.75 * np.clip(self.H - soft, -0.4, 0.25), 0.6, 1.2)[..., None]
        colour = colour * (1 - 0.40 * self.groove)[..., None]
        self.bare = np.maximum(np.maximum(dirt, stone), np.maximum(steep, made * 0.85))
        self.colour = np.clip(colour, 0, 1).astype(np.float32)
        self.masks = np.stack([grass * (1 - self.bare), np.maximum(np.maximum(rock, steep * ~self.icy), stone), snow * (1 - steep), np.maximum(gloss, damp * 0.55)], -1).astype(np.float32)
        self.grass = (grass * (1 - self.bare)).astype(np.float32)
        self.wet = wet

    def fields(self, colour, grass, made):
        """Open country in strips and pastures, as a Norman or a Cheshire farm lies: each its own green, some mown, some sown."""
        X, Y = self.X, self.Y
        size = 15.0
        gx, gy = X * 0.96 + Y * 0.28, -X * 0.28 + Y * 0.96
        gx, gy = gx + 1.6 * perlin(X / 13, Y / 13, 121), gy + 1.6 * perlin(X / 13, Y / 13, 125)
        ix, iy = np.floor(gx / size + 0.5 * (np.floor(gy / (size * 0.62)) % 2)), np.floor(gy / (size * 0.62))
        kind, turn, shade = _hash(ix, iy, 131), _hash(ix, iy, 137), _hash(ix, iy, 139)
        warm, deep, straw = linear("#8F8C5C"), linear("#586A48"), linear("#A89A70")
        pick = np.where((kind < 0.34)[..., None], deep, np.where((kind < 0.72)[..., None], warm, straw))
        amount = (0.16 + 0.30 * shade) * grass * (1 - made)
        colour = colour * (1 - amount[..., None]) + pick * amount[..., None]
        a = np.where(turn < 0.5, 0.15, 1.45)
        rows = np.sin((X * np.cos(a) + Y * np.sin(a)) * 2 * math.pi / np.where(kind < 0.72, 2.4, 1.1))
        strong = np.where(kind < 0.34, 0.035, np.where(kind < 0.72, 0.085, 0.12))
        return colour * (1 + rows * strong * grass * (1 - made))[..., None]

    @staticmethod
    def blur(a, n):
        k = np.ones(2 * n + 1) / (2 * n + 1)
        for axis in (0, 1):
            p = np.pad(a, [(n, n) if i == axis else (0, 0) for i in (0, 1)], mode="edge")
            c = np.cumsum(np.insert(p, 0, 0, axis=axis), axis=axis, dtype=np.float64)
            a = (np.take(c, range(2 * n + 1, c.shape[axis]), axis) - np.take(c, range(0, c.shape[axis] - 2 * n - 1), axis)) * k[0]
        return a

    def torches(self, watchers):
        """What the garrison sees, as light on the ground: [(where he stands, [hexes])]. Exactly those
        hexes, strongest near him, and a thin bright edge where his sight ends."""
        glow, line = np.zeros(self.X.shape, np.float32), np.zeros(self.X.shape, np.float32)
        for p, seen in watchers:
            if not seen:
                continue
            lit = self.lookup({h: 1 for h in seen}, self.q, self.r) > 0.5
            d = np.hypot(self.X - p.x, self.Y - p.y)
            ends = np.zeros(self.X.shape, bool)
            for k, (a, b) in enumerate(EDGES):
                over = self.lookup({h: 1 for h in seen}, self.q + a, self.r + b) > 0.5
                ends |= lit & (self.edge_k == k) & ~over
            # It dies to nothing just inside the last edge, so the cut is clean on a bank as on the flat.
            fade = np.where(ends, step(0.03, 0.24, self.edge_d), 1)
            glow = np.maximum(glow, np.where(lit, 0.035 + 0.965 * np.clip(1 - d / (HEX * 5.6), 0, 1) ** 2.2, 0) * fade)
            line = np.maximum(line, np.where(ends, step(0.04, 0.13, self.edge_d) * (1 - step(0.15, 0.27, self.edge_d)), 0))
        glow, line = self.blur(glow, 1), self.blur(line, 1)
        self.torch = np.stack([glow, line, (~self.inside).astype(np.float32)], -1).astype(np.float32)

    # ---- as meshes

    def sheet(self, name, coll, material, Z, keep=None):
        ny, nx = Z.shape
        idx = np.arange(ny * nx).reshape(ny, nx)
        quad = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
        co = np.stack([self.X, self.Y, Z], -1).reshape(-1, 3)
        layers = {"land_colour": self.colour, "land_masks": self.masks, "land_torch": self.torch}
        layers = {k: v.reshape(ny * nx, -1) for k, v in layers.items()}
        if keep is not None:
            ok = keep.reshape(-1)
            quad = quad[ok[quad].any(1)]
            used, quad = np.unique(quad, return_inverse=True)
            quad = quad.reshape(-1, 4)
            co, layers = co[used], {k: v[used] for k, v in layers.items()}
        return mesh_of(name, coll, material, co, quad, layers)

    def build(self, coll, ground, water, waters):
        self.sheet("ground", coll, ground, self.H)
        for name, level in (("water", self.levels["waterLevel"]), ("marsh", self.levels["marshLevel"]), ("stream", self.levels["streamLevel"])):
            here = self.blend(self.X, self.Y, np.array([[1.0 if self.kinds[t].get("water") == name else 0 for t in self.ids]]).T, 5)[..., 0]
            keep = (here > (0.12 if name == "water" else 0.45)) & (self.H < level + 0.08)
            if keep.sum() < 50:
                continue
            depth = np.clip((level - self.H) / 0.9, 0, 1)
            kept, self.masks = self.masks, np.stack([depth, depth * 0, depth * 0, depth * 0 + 1], -1).astype(np.float32)
            self.sheet(name, waters, water, np.full(self.H.shape, level, np.float32), keep)
            self.masks = kept


def mesh_of(name, coll, material, co, faces, layers=None, smooth=True):
    """A mesh straight from arrays: a million points in a second."""
    me = bpy.data.meshes.new("BBD_" + name)
    n, k = faces.shape
    me.vertices.add(len(co))
    me.vertices.foreach_set("co", np.asarray(co, np.float32).reshape(-1))
    me.loops.add(n * k)
    me.loops.foreach_set("vertex_index", np.asarray(faces, np.int32).reshape(-1))
    me.polygons.add(n)
    me.polygons.foreach_set("loop_start", np.arange(0, n * k, k, dtype=np.int32))
    me.update(calc_edges=True)
    for key, v in (layers or {}).items():
        layer = me.attributes.new(key, "FLOAT_VECTOR" if v.shape[1] == 3 else "FLOAT_COLOR", "POINT")
        layer.data.foreach_set("vector" if v.shape[1] == 3 else "color", v.astype(np.float32).reshape(-1))
    if smooth:
        me.shade_smooth()
    me.materials.append(material)
    ob = bpy.data.objects.new("BBD_" + name, me)
    coll.objects.link(ob)
    return ob
