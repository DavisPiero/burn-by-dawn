"""
Burn by Dawn - three checks on a finished still, so a note need not be judged by eye each time
(phase I3b). Look-dev only: no rule reads any of it. build_maps.py calls it with --checks.

  squint    the still at an eighth of its size, blurred and grey, shown at half size: what reads at
            a glance. <name>_squint.jpg
  contrast  for every man, enemy and objective, its brightness against the ground in a ring just
            round it, as a ratio (the WCAG sum, on the graded frame). Under BAR is flagged.
  hidden    for every hex on the board, the share of it the camera cannot see past the buildings,
            trees and hills standing on other ground (a wood hidden by its own trees is by design).
            Over HIDDEN is flagged.

Both numbers go to <name>_checks.txt, and <name>_checks.jpg is the still with the hidden hexes
tinted red and the pieces under the bar ringed yellow.
"""

import math
import os

import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

from build_board import HEX, at

BAR = 3.0            # the contrast a piece needs against its ground, the usual minimum for what must be seen
HIDDEN = 0.5         # a hex more hidden than this is flagged
RING = 6             # the ring round a piece, in pixels at full size
SQUINT = 8           # the squint copy is this many times smaller
LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)


def load(path):
    """An image file as rows from the top, RGB, 0 to 1 as stored (sRGB)."""
    im = bpy.data.images.load(path)
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    bpy.data.images.remove(im)
    return px.reshape(h, w, 4)[::-1, :, :3].copy()


def save(rgb, path):
    h, w = rgb.shape[:2]
    im = bpy.data.images.new("BBD_check", w, h)
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = np.clip(rgb, 0, 1)
    im.pixels.foreach_set(px[::-1].reshape(-1))
    im.filepath_raw, im.file_format = path, "JPEG"
    im.save(quality=92)
    bpy.data.images.remove(im)


def linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def blur(a, n):
    """A box blur n pixels wide, edges held."""
    for axis in (0, 1):
        pad = np.pad(a, [(n // 2, n - 1 - n // 2) if i == axis else (0, 0) for i in range(a.ndim)], mode="edge")
        c = np.cumsum(pad, axis=axis, dtype=np.float64)
        c = np.concatenate([np.zeros_like(np.take(c, [0], axis=axis)), c], axis=axis)
        a = ((np.take(c, range(n, c.shape[axis]), axis=axis) - np.take(c, range(0, c.shape[axis] - n), axis=axis)) / n).astype(np.float32)
    return a


def squint(rgb, path):
    h, w = rgb.shape[:2]
    h8, w8 = h // SQUINT, w // SQUINT
    grey = rgb[:h8 * SQUINT, :w8 * SQUINT] @ LUMA
    small = grey.reshape(h8, SQUINT, w8, SQUINT).mean(axis=(1, 3))
    big = blur(np.kron(small, np.ones((4, 4), np.float32)), 4)      # shown at half size, so it can be seen
    save(np.repeat(big[..., None], 3, axis=2), path)


# ---------------------------------------------------------------- rays

class Eye:
    def __init__(self, w, h):
        sc = bpy.context.scene
        self.sc, self.cam, self.w, self.h = sc, sc.camera, w, h
        self.dg = bpy.context.evaluated_depsgraph_get()
        self.origin = self.cam.matrix_world.translation.copy()
        tr, br, bl, tl = self.cam.data.view_frame(scene=sc)
        self.tl, self.across, self.down = tl, tr - tl, bl - tl
        seen = {"BBD_Water", "BBD_Light"}
        self.skip = {ob for c in bpy.data.collections if c.name in seen for ob in c.all_objects}

    def cast(self, origin, d, far, skip=(), where=False, face=False):
        """The first object hit along a ray, past water, lamps and what skip names (and where it was hit,
        or the name of the material it was hit on)."""
        while far > 0:
            hit, at_, _, i, ob, _ = self.sc.ray_cast(self.dg, origin, d, distance=far)
            if not hit:
                break
            if ob.original not in self.skip and ob.original not in skip:
                if face:
                    me = ob.data
                    polys = getattr(me, "polygons", ())
                    m = me.materials[polys[i].material_index] if i < len(polys) and me.materials else None
                    return ob.original, (m.name if m else "")
                return (ob.original, at_) if where else ob.original
            step = (at_ - origin).length + 0.01
            origin, far = at_ + d * 0.01, far - step
        return (None, None) if where or face else None

    def through(self, x, y):
        p = self.cam.matrix_world @ (self.tl + self.across * ((x + 0.5) / self.w) + self.down * ((y + 0.5) / self.h))
        return (p - self.origin).normalized()

    def pixel(self, p):
        v = world_to_camera_view(self.sc, self.cam, Vector(p))
        return v.x * self.w, (1 - v.y) * self.h


# ---------------------------------------------------------------- the checks

def hidden(board, eye, skip):
    """For each hex on the board, the share of seven points on it that something stands in front of."""
    out = {}
    centres = {h: at(*h) for h in board.land.all}

    def nearest(p):
        return min(centres, key=lambda h: (centres[h].x - p.x) ** 2 + (centres[h].y - p.y) ** 2)
    for h in board.land.all:
        if board.off(h):
            continue
        c = at(*h)
        points = [(c.x, c.y)] + [(c.x + 0.55 * HEX * math.cos(math.radians(30 + 60 * k)), c.y + 0.55 * HEX * math.sin(math.radians(30 + 60 * k))) for k in range(6)]
        blocked, own, by = 0, 0, {}
        for x, y in points:
            p = Vector((x, y, float(board.land.z(x, y)) + 0.05))
            d = p - eye.origin
            ob, where = eye.cast(eye.origin, d.normalized(), d.length - 0.5, skip, where=True)
            if ob and board.land.all.get(nearest(where)) != board.land.all[h]:      # a wood is hidden by its own trees by design: only what stands on other ground counts
                blocked += 1
                name = ob.name.split(".")[0].replace("BBD_", "")
                by[name] = by.get(name, 0) + 1
            elif ob:
                own += 1
        out[h] = (blocked / len(points), max(by, key=by.get) if by else "", own / len(points))
    return out


def contrast(board, eye, lum):
    """Each piece against a ring of the ground round it, as a ratio: the figure (the man, the car, the
    building) and, apart, the counter he stands on. Averaged together, a bright rim and a dark man
    came out the ground's own brightness."""
    mine = {ob: i for i, (_, obs) in enumerate(board.pieces) for ob in obs}
    ring = max(2, round(RING * eye.w / 1600))
    rows = []

    def ratio(a, b):
        return (max(a, b) + 0.05) / (min(a, b) + 0.05)
    for what, obs in board.pieces:
        body = [ob for ob in obs if not ob.name.startswith("BBD_bulb")]
        figure = {ob for ob in body if not ob.name.startswith("BBD_rim")}
        if not figure:
            continue
        corners = [eye.pixel(ob.matrix_world @ Vector(b)) for ob in body for b in ob.bound_box]
        x0, x1 = max(int(min(p[0] for p in corners)) - ring, 0), min(int(max(p[0] for p in corners)) + ring + 1, eye.w)
        y0, y1 = max(int(min(p[1] for p in corners)) - ring, 0), min(int(max(p[1] for p in corners)) + ring + 1, eye.h)
        if x1 <= x0 or y1 <= y0:
            continue
        step = 1 if (x1 - x0) * (y1 - y0) < 20000 else 2
        kind = np.zeros((y1 - y0, x1 - x0), np.int8)      # 0 ground, 1 the figure, 3 its counter's rim, 4 its face, 2 another piece or a lamp
        for y in range(y0, y1, step):
            for x in range(x0, x1, step):
                ob, mat = eye.cast(eye.origin, eye.through(x, y), 2000, face=True)
                k = 1 if ob in figure else (4 if "chitpaper" in mat else 3) if ob in body else 2 if ob in mine or (ob and ob.name.startswith("BBD_bulb")) else 0
                kind[y - y0:y - y0 + step, x - x0:x - x0 + step] = k
        here = lum[y0:y1, x0:x1]
        seen = (kind == 1) | (kind >= 3)
        if not (kind == 1).any():
            rows.append((what, None, None, None, 0, 0, 0))
            continue
        round_ = (blur(seen.astype(np.float32), 2 * ring + 1) > 0) & (kind == 0)
        a = float(here[kind == 1].mean())
        g = float(here[round_].mean()) if round_.any() else a
        counter = kind >= 3
        rim = ratio(float(here[counter].mean()), g) if counter.any() else None
        within = ratio(a, float(here[kind == 4].mean())) if (kind == 4).any() else None
        rows.append((what, ratio(a, g), rim, within, a, g, int((kind == 1).sum())))
    return rows


def hexagon(eye, h, shape):
    """The hex as the camera sees it: a slice of the picture and a mask over that slice."""
    c = at(*h)
    poly = [eye.pixel((c.x + HEX * math.cos(math.radians(30 + 60 * k)), c.y + HEX * math.sin(math.radians(30 + 60 * k)), float(eye.z(c.x, c.y)))) for k in range(6)]
    x0, x1 = max(int(min(p[0] for p in poly)), 0), min(int(max(p[0] for p in poly)) + 1, shape[1])
    y0, y1 = max(int(min(p[1] for p in poly)), 0), min(int(max(p[1] for p in poly)) + 1, shape[0])
    ys, xs = np.mgrid[y0:y1, x0:x1]
    area = sum(poly[k][0] * poly[(k + 1) % 6][1] - poly[(k + 1) % 6][0] * poly[k][1] for k in range(6))
    inside = np.ones(ys.shape, bool)
    for k in range(6):
        (ax, ay), (bx, by) = poly[k], poly[(k + 1) % 6]
        inside &= ((bx - ax) * (ys - ay) - (by - ay) * (xs - ax)) * area >= 0
    return (slice(y0, y1), slice(x0, x1)), inside


def run(board, still):
    """Every check on the graded still at path `still` (a .jpg)."""
    base = still.rsplit(".", 1)[0]
    rgb = load(still)
    h, w = rgb.shape[:2]
    squint(rgb, base + "_squint.jpg")
    eye = Eye(w, h)
    eye.z = board.land.z
    lum = linear(rgb) @ LUMA
    pieces = {ob for _, obs in board.pieces for ob in obs}
    hid = hidden(board, eye, pieces)
    rows = contrast(board, eye, lum)

    marked = rgb.copy()
    for hx, (share, *_) in hid.items():
        if share > HIDDEN:
            box, m = hexagon(eye, hx, (h, w))
            tint = 0.3 + 0.4 * share
            part = marked[box]
            part[m] = part[m] * (1 - tint) + np.array([0.95, 0.1, 0.08]) * tint
    for what, ratio, *_ in rows:
        if ratio is not None and ratio >= BAR:
            continue
        obs = [ob for wh, o in board.pieces if wh == what for ob in o]
        pts = [eye.pixel(ob.matrix_world @ Vector(b)) for ob in obs for b in ob.bound_box]
        cx, cy = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        r = max(max(abs(p[0] - cx), abs(p[1] - cy)) for p in pts) + 6
        ys, xs = np.mgrid[0:h, 0:w]
        d = np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2)
        marked[(d > r) & (d < r + 2.5)] = (1.0, 0.85, 0.1)
    save(marked, base + "_checks.jpg")

    lines = [f"{os.path.basename(still)}  {w}x{h}", "", f"CONTRAST  against the ground round it (bar {BAR:.0f}:1; brightness 0 to 1, linear)",
             "  figure: the man (car, building) against the ground; counter: his counter against the ground;",
             "  within: the man against his counter's face",
             f"  {'':6}  {'figure':>8}  {'counter':>8}  {'within':>8}  {'':28} {'figure':>6}  {'ground':>6}"]
    for what, fig, rim, within, a, b, n in sorted(rows, key=lambda r: (r[1] is not None, r[1] or 0)):
        if fig is None:
            lines.append(f"  {'HIDDEN':6}  {what}: not seen at all")
        else:
            counter = f"{rim:6.2f}:1" if rim else f"{'':8}"
            inner = f"{within:6.2f}:1" if within else f"{'':8}"
            lines.append(f"  {'LOW' if fig < BAR else 'ok':6}  {fig:6.2f}:1  {counter}  {inner}  {what:28} {a:6.3f}  {b:6.3f}  {n} px")
    flagged = sorted(((s, hx, by) for hx, (s, by, _) in hid.items() if s > HIDDEN), reverse=True)
    some = sum(1 for s, _, _ in hid.values() if 0 < s <= HIDDEN)
    own = sum(1 for _, _, o in hid.values() if o > HIDDEN)
    lines += ["", f"HIDDEN HEXES  {len(flagged)} of {len(hid)} more than {HIDDEN:.0%} hidden by what stands on another hex, {some} partly",
              f"  (and {own} more than half hidden by their own kind, as a wood by its trees: not counted)"]
    for s, hx, by in flagged:
        lines.append(f"  {hx[0]},{hx[1]}  {s:.0%} hidden, mostly by {by}  ({board.cells.get(hx, board.land.all.get(hx))})")
    with open(base + "_checks.txt", "w") as f:
        f.write("\n".join(lines) + "\n")
    low = sum(1 for r in rows if r[1] is None or r[1] < BAR)
    return f"{low} of {len(rows)} pieces under {BAR:.0f}:1, {len(flagged)} hexes more than {HIDDEN:.0%} hidden"
