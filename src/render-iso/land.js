// The painted land of the isometric board (ART-ISO.md, The ground; phase I5):
// one rolling ground grown from the map, with banks, worn roads, a railway
// bank and farm fields, running on past the edge. The method and the numbers
// are the stills', tools/lookdev/land.py, so the game's France is the stills'.
// The plain look (`?light=plain`) keeps its prisms (ground.js) and never
// comes here. Art only: no rule reads a height.
//
// Here x is east and y NORTH, in metres, with hex (0, 0) at the origin, as the
// stills have it; the board's world is x east, z south, its middle at the
// origin. `shape.off` is that middle, and only `height` and `mesh` cross over.

import * as THREE from '../../vendor/three.module.min.js';
import { NEIGHBOR_DIRS, hexLine, rowQStart } from '../hex.js';
import { hexKey, inBounds, isInPlay, terrainIdAt } from '../map.js';
import { hedgeTree, railTrack } from '../render/board.js';
import { HEX } from './camera.js';
import { LIGHT, mapLook, terrainLook, waterLevel } from './kit.js';
import { nightly } from './shade.js';

const R3 = Math.sqrt(3);
const APOTHEM = (HEX * R3) / 2;
const FRAME = { side: 70, north: 46, south: 26 }; // metres of ground past the board
const NEAR = 5; // metres past the board drawn as finely as the board
const STEP = { near: 0.13, far: 0.52 }; // metres between the points worked out
const DECK = 0.02; // a bridge's, and a lock's, over the water

// --- noise ------------------------------------------------------------------------

export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function hash(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 2147483647)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) & 0xffffff;
}

const TURNS = 4096;
const COS = Float32Array.from({ length: TURNS }, (_, i) => Math.cos((i * 2 * Math.PI) / TURNS));
const SIN = Float32Array.from({ length: TURNS }, (_, i) => Math.sin((i * 2 * Math.PI) / TURNS));

export function perlin(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash(ix, iy, seed) >> 12, b = hash(ix + 1, iy, seed) >> 12, c = hash(ix, iy + 1, seed) >> 12, d = hash(ix + 1, iy + 1, seed) >> 12;
  const top = (COS[a] * fx + SIN[a] * fy) * (1 - u) + (COS[b] * (fx - 1) + SIN[b] * fy) * u;
  const low = (COS[c] * fx + SIN[c] * (fy - 1)) * (1 - u) + (COS[d] * (fx - 1) + SIN[d] * (fy - 1)) * u;
  return (top * (1 - v) + low * v) * 1.5;
}

function fbm(x, y, octaves, seed) {
  let sum = 0;
  for (let i = 0, k = 1; i < octaves; i++, k *= 2) sum += perlin(x * k, y * k, seed + i) / k;
  return sum;
}

function ridged(x, y, octaves, seed) {
  let sum = 0;
  for (let i = 0, k = 1; i < octaves; i++, k *= 2) sum += (1 - 2 * Math.abs(perlin(x * k, y * k, seed + i))) / k;
  return sum / 1.6;
}

// --- hexes ------------------------------------------------------------------------

const centreOf = (q, r) => [HEX * R3 * (q + r / 2), -HEX * 1.5 * r];

function hexOf(x, y) {
  const fr = -y / (HEX * 1.5), fq = x / (HEX * R3) - fr / 2, fs = -fq - fr;
  let q = Math.round(fq), r = Math.round(fr);
  const s = Math.round(fs), dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return [q, r];
}

// --- lines on the land ------------------------------------------------------------------

/** Points every `step` metres down a line: [x, y, the way it runs dx, dy]. */
export function along(line, step) {
  const out = [];
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay, long = Math.hypot(dx, dy);
    if (!long) continue;
    for (; carry <= long; carry += step) out.push([ax + (dx * carry) / long, ay + (dy * carry) / long, dx / long, dy / long]);
    carry -= long;
  }
  return out;
}

/** A line through a hex's centre to each neighbour it joins: the straightest pair as one bend, any other meeting it in a T. */
function bends(c, others) {
  const mids = others.map((o) => [(c[0] + o[0]) / 2, (c[1] + o[1]) / 2]);
  const straight = (a, b) => Array.from({ length: 9 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8]);
  if (mids.length < 2) return mids.map((m) => straight(c, m));
  let pair = null, least = Infinity;
  mids.forEach((a, i) => mids.slice(i + 1).forEach((b) => {
    const dot = (a[0] - c[0]) * (b[0] - c[0]) + (a[1] - c[1]) * (b[1] - c[1]);
    if (dot < least - 1e-6) { least = dot; pair = [a, b]; }
  }));
  const [a, b] = pair;
  const bend = Array.from({ length: 13 }, (_, i) => {
    const t = i / 12, k = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
    return [k[0] * a[0] + k[1] * c[0] + k[2] * b[0], k[0] * a[1] + k[1] * c[1] + k[2] * b[1]];
  });
  return [bend, ...mids.filter((m) => m !== a && m !== b).map((m) => straight(bend[6], m))];
}

/** A line that leaves the map and wanders off into the country, a smooth curve through a point every 9 m. */
function wanderOff(start, [ox, oy]) {
  const points = Array.from({ length: 9 }, (_, k) => {
    const far = k * 9, side = 5 * Math.min(far / 20, 1) * perlin(start[0] * 0.37 + k * 0.43, start[1] * 0.31 + 7, 301);
    return [start[0] + ox * far - oy * side, start[1] + oy * far + ox * side];
  });
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)));
  return curve.getPoints(90).map((p) => [p.x, p.y]);
}

/** The railway from hex to hex, run on out of sight at both ends, as the train takes it (railTrack). */
function railOf(map) {
  const stops = (map.railway ?? []).map(([q, r]) => ({ q, r })), line = [];
  for (let i = 1; i < stops.length; i++) for (const h of hexLine(stops[i - 1], stops[i])) if (!line.some((l) => l.q === h.q && l.r === h.r)) line.push(h);
  if (line.length < 2) return { hexes: new Set(), line: null };
  const track = railTrack({ ...map, hexSize: HEX }, line).map((p) => [p.x, -p.y]);
  const on = (a, b) => {
    const long = Math.hypot(a[0] - b[0], a[1] - b[1]);
    return [a[0] + ((a[0] - b[0]) * 75) / long, a[1] + ((a[1] - b[1]) * 75) / long];
  };
  return {
    hexes: new Set(line.map((h) => hexKey(h.q, h.r))),
    line: [on(track[0], track[1]), ...track, ...(map.railwayStops ? [] : [on(track.at(-1), track.at(-2))])],
  };
}

function roadsOf(map, onRail) {
  const idAt = (q, r) => (isInPlay(map, q, r) ? terrainIdAt(map, q, r) : null);
  const near = ({ q, r }) => NEIGHBOR_DIRS.map((d) => ({ q: q + d.q, r: r + d.r }));
  const key = (h) => hexKey(h.q, h.r);
  // Not along the railway's own hexes; and where two could carry a road over the line, only the one that joins both sides does.
  const ways = (h) => near(h).filter((n) => ['track', 'lock'].includes(idAt(n.q, n.r)) && !(onRail.has(key(h)) && onRail.has(key(n))));
  const tracks = [];
  for (let r = 0; r < map.height; r++) for (let i = 0; i < map.width; i++) if (idAt(rowQStart(r) + i, r) === 'track') tracks.push({ q: rowQStart(r) + i, r });
  const crossing = tracks.filter((h) => onRail.has(key(h)));
  const spare = new Set(crossing.filter((h) => near(h).some((n) => crossing.some((c) => key(c) === key(n)) && ways(n).length > ways(h).length)).map(key));
  const runs = [];
  for (const h of tracks) {
    if (spare.has(key(h))) continue;
    const c = centreOf(h.q, h.r);
    const joined = ways(h).filter((n) => !spare.has(key(n))).map((n) => centreOf(n.q, n.r));
    const off = near(h).filter((n) => !isInPlay(map, n.q, n.r)).map((n) => centreOf(n.q, n.r));
    if (joined.length === 1 && off.length) {
      // It meets the edge and runs off it, the way it was going.
      const [a] = joined;
      const dot = (e) => (e[0] - c[0]) * (a[0] - c[0]) + (e[1] - c[1]) * (a[1] - c[1]);
      const out = off.sort((x, y) => dot(x) - dot(y))[0];
      joined.push(out);
      const edge = [(c[0] + out[0]) / 2, (c[1] + out[1]) / 2], long = Math.hypot(out[0] - c[0], out[1] - c[1]);
      runs.push(wanderOff(edge, [(out[0] - c[0]) / long, (out[1] - c[1]) / long]));
    }
    runs.push(...bends(c, joined));
  }
  return runs;
}

function hedgesOf(map) {
  const runs = [];
  const tree = hedgeTree(map);
  const all = [];
  for (let r = 0; r < map.height; r++) {
    for (let i = 0; i < map.width; i++) {
      const q = rowQStart(r) + i;
      if (isInPlay(map, q, r) && terrainIdAt(map, q, r) === 'hedgerow') all.push([q, r]);
    }
  }
  for (const [q, r] of all) {
    const c = centreOf(q, r);
    const others = (tree.get(hexKey(q, r)) ?? []).map((d) => centreOf(q + NEIGHBOR_DIRS[d].q, r + NEIGHBOR_DIRS[d].r));
    const got = bends(c, others);
    runs.push(...(got.length ? got : [[[c[0] - 1.8, c[1]], c, [c[0] + 1.8, c[1]]]]));
    if (others.length === 1) {
      const long = Math.hypot(c[0] - others[0][0], c[1] - others[0][1]);
      runs.push([c, [c[0] + ((c[0] - others[0][0]) * 1.5) / long, c[1] + ((c[1] - others[0][1]) * 1.5) / long]]);
    }
    if (r === 0 || r === map.height - 1) runs.push(wanderOff(c, [0, r === 0 ? 1 : -1]).slice(0, 60));
  }
  return runs;
}

// --- the shape of it --------------------------------------------------------------------

const NUMBERS = ['h', 'roll', 'crags', 'grass', 'rock', 'gloss', 'made', 'wet', 'marsh']; // then its two colours
const linear = (hex) => new THREE.Color(hex).toArray();

class Shape {
  constructor(map) {
    const look = mapLook(map);
    Object.assign(this, { map, look, cells: [] });
    const ids = new Map(); // terrain id -> its row in the table
    this.table = [];
    const rowFor = (id) => {
      if (!ids.has(id)) {
        const t = terrainLook(id, look);
        ids.set(id, this.table.length);
        this.table.push([...NUMBERS.map((n) => (n === 'wet' ? Number(t.water === 'water') : n === 'marsh' ? Number(t.water === 'marsh') : Number(t[n] ?? 0))), ...linear(t.a), ...linear(t.b)]);
      }
      return ids.get(id);
    };
    this.open = rowFor(look.open);
    for (let r = 0; r < map.height; r++) for (let i = 0; i < map.width; i++) if (isInPlay(map, rowQStart(r) + i, r)) this.cells.push([rowQStart(r) + i, r]);
    const mids = this.cells.map(([q, r]) => centreOf(q, r));
    const [xs, ys] = [mids.map((m) => m[0]), mids.map((m) => m[1])];
    this.lo = [Math.min(...xs) - APOTHEM, Math.min(...ys) - HEX];
    this.hi = [Math.max(...xs) + APOTHEM, Math.max(...ys) + HEX];
    this.off = { x: (this.lo[0] + this.hi[0]) / 2, y: (this.lo[1] + this.hi[1]) / 2 };

    // Each row's in-play columns, so land past the edge is its nearest hex's.
    this.rows = Array.from({ length: map.height }, (_, r) => {
      const mine = this.cells.filter((c) => c[1] === r).map((c) => c[0]);
      return [Math.min(...mine), Math.max(...mine)];
    });
    this.edge = (q, r) => {
      const rr = Math.min(map.height - 1, Math.max(0, r));
      const slid = q + Math.round((r - rr) / 2); // the same place across the board, in the nearest row
      return [Math.min(this.rows[rr][1], Math.max(this.rows[rr][0], slid)), rr];
    };
    this.onMap = (q, r) => inBounds(map, q, r) && isInPlay(map, q, r);
    const idAt = (q, r) => terrainIdAt(map, q, r);
    /** What a hex past the edge is: the edge's land less what men built, and a road's verge is open country. */
    this.wildId = (q, r) => {
      const id = this.onMap(q, r) ? idAt(q, r) : idAt(...this.edge(q, r));
      return id === 'track' ? look.open : terrainLook(id, look).beyond ?? id;
    };
    const cache = new Map(), wild = new Map();
    const remember = (store, make) => (q, r) => {
      const k = q * 1000 + r;
      let v = store.get(k);
      if (v === undefined) store.set(k, v = make(q, r));
      return v;
    };
    this.rowOf = remember(cache, (q, r) => rowFor(this.onMap(q, r) ? idAt(q, r) : this.wildId(q, r)));
    this.wildRow = remember(wild, (q, r) => rowFor(this.wildId(q, r)));

    const rail = railOf(map);
    this.rail = rail.line;
    this.roads = roadsOf(map, rail.hexes);
    this.hedges = hedgesOf(map);

    // The far ground in one coarse sheet, and the board's own over it, finely.
    const box = (margin) => [this.lo[0] - margin, this.hi[0] + margin, this.lo[1] - margin, this.hi[1] + margin];
    const [x0, x1, y0, y1] = box(NEAR);
    this.near = this.sheet(x0, x1, y0, y1, STEP.near);
    this.far = this.sheet(this.off.x - FRAME.side, this.off.x + FRAME.side, this.lo[1] - FRAME.south, this.hi[1] + FRAME.north, STEP.far);
  }

  /** How far past the board a point is. */
  past(x, y) {
    return Math.hypot(Math.max(this.lo[0] - x, x - this.hi[0], 0), Math.max(this.lo[1] - y, y - this.hi[1], 0));
  }

  /** Where a point past the edge takes its land from: the edge's, swayed further the further out. */
  wander(x, y, far) {
    const sway = smooth(0, 14, far);
    const px = x + (sway ? sway * (5.5 * perlin(y / 19, x / 60, 201) + 1.2 * perlin(y / 6, x / 9, 203)) : 0);
    const py = y + (sway ? sway * (5.5 * perlin(x / 19, y / 60, 205) + 1.2 * perlin(x / 6, y / 9, 207)) : 0);
    return [
      Math.min(this.hi[0] - APOTHEM, Math.max(this.lo[0] + APOTHEM, px)), Math.min(this.hi[1] - HEX, Math.max(this.lo[1] + HEX, py)),
    ];
  }

  /** The kind of land drawn at a point past the edge. */
  wildAt(x, y) {
    return this.wildId(...hexOf(...this.wander(x, y, this.past(x, y))));
  }

  /** Each hex's numbers melted into the next hex's: level in the middle, changing over at the edge. Added into `out`, times `share`. */
  melt(x, y, sharp, row, out, share) {
    const [q, r] = hexOf(x, y);
    const own = row(q, r);
    let same = true;
    for (const d of NEIGHBOR_DIRS) if (row(q + d.q, r + d.r) !== own) { same = false; break; }
    if (same) {
      const t = this.table[own];
      for (let i = 0; i < t.length; i++) out[i] += t[i] * share;
      return;
    }
    const weights = [], rows = [];
    let total = 0;
    for (let n = -1; n < 6; n++) {
      const a = n < 0 ? q : q + NEIGHBOR_DIRS[n].q, b = n < 0 ? r : r + NEIGHBOR_DIRS[n].r;
      const [cx, cy] = centreOf(a, b);
      const w = (((x - cx) ** 2 + (y - cy) ** 2) / HEX ** 2 + 0.02) ** (-sharp / 2);
      total += w;
      weights.push(w);
      rows.push(this.table[row(a, b)]);
    }
    for (let n = 0; n < 7; n++) {
      const t = rows[n], w = (weights[n] / total) * share;
      for (let i = 0; i < t.length; i++) out[i] += t[i] * w;
    }
  }

  /** Past the map's edge the hexes are forgotten: the edge's land is drawn straight out from it, wandering as a real bank or wood does. */
  blend(x, y, sharp, out) {
    out.fill(0);
    const [q, r] = hexOf(x, y);
    const far = this.past(x, y);
    const k = this.onMap(q, r) ? 0 : 0.35 + 0.65 * smooth(0, 4, far);
    if (k < 1) this.melt(x, y, sharp, this.rowOf, out, 1 - k);
    if (k > 0) this.melt(...this.wander(x, y, far), 5, this.wildRow, out, k);
    return out;
  }

  /** How far each point of a sheet is from the nearest of these lines, up to `reach`. */
  distance(sheet, lines, reach) {
    const { nx, ny, x0, y0, step } = sheet;
    const d = new Float32Array(nx * ny).fill(reach);
    const n = Math.ceil(reach / step);
    for (const line of lines) {
      for (const [px, py] of along(line, Math.max(0.16, step / 2))) {
        const i = Math.round((px - x0) / step), j = Math.round((py - y0) / step);
        for (let b = Math.max(0, j - n); b <= Math.min(ny - 1, j + n); b++) {
          for (let a = Math.max(0, i - n); a <= Math.min(nx - 1, i + n); a++) {
            const far = Math.hypot(x0 + a * step - px, y0 + b * step - py);
            if (far < d[b * nx + a]) d[b * nx + a] = far;
          }
        }
      }
    }
    return d;
  }

  sheet(x0, x1, y0, y1, step) {
    // An odd number of points each way, so every second one makes a mesh that reaches both ends.
    const nx = 2 * Math.ceil((x1 - x0) / step / 2) + 1, ny = 2 * Math.ceil((y1 - y0) / step / 2) + 1;
    const s = { x0, y0, nx, ny, step };
    s.road = this.distance(s, this.roads, 3);
    s.rail = this.distance(s, this.rail ? [this.rail] : [], 4.5);
    this.sculpt(s);
    this.paint(s);
    return s;
  }

  sculpt(s) {
    const { nx, ny, x0, y0, step } = s;
    const H = s.height = new Float32Array(nx * ny);
    s.wet = new Float32Array(nx * ny);
    s.marsh = new Float32Array(nx * ny);
    const b = new Float64Array(this.table[0].length);
    for (let j = 0, k = 0; j < ny; j++) {
      const y = y0 + j * step;
      for (let i = 0; i < nx; i++, k++) {
        const x = x0 + i * step;
        this.blend(x, y, 7, b);
        s.wet[k] = b[7];
        s.marsh[k] = b[8];
        let h = b[0] + b[1] * (0.20 * perlin(x / 8.5, y / 8.5, 3) + 0.05 * perlin(x / 2.7, y / 2.7, 9));
        if (b[2] > 0.001) {
          // It breaks in ledges.
          let crag = 1.15 * ridged(x / 7.5 + 0.3 * perlin(x / 4, y / 4, 23), y / 5.5, 4, 21);
          crag = 0.55 * crag + (0.45 * (Math.floor(crag * 4) + smooth(0.55, 1, crag * 4 - Math.floor(crag * 4)))) / 4;
          h += b[2] * (crag + 0.10 * ridged(x / 1.3, y / 1.3, 2, 27) - 0.35);
        }
        // A road is worn down between its verges, with two ruts and a crown; the railway stands on its bank.
        const road = s.road[k], rail = s.rail[k];
        if (road < 1.75) {
          const on = (1 - smooth(0.85, 1.75, road)) * 0.75;
          h = h * (1 - on) + on * (Math.min(0.5, Math.max(-0.4, h)) * 0.4 - 0.05) - 0.085 * Math.exp(-(((road - 0.46) / 0.14) ** 2));
        }
        if (rail < 3.6) {
          // Not across the water, where the bridge carries it.
          const bank = (1 - smooth(1.15, 3.6, rail)) * (1 - smooth(0.3, 0.6, b[7]));
          h = h * (1 - bank) + bank * (0.02 + 0.10 * (1 - smooth(0.95, 1.35, rail)) + 0.04 * (1 - smooth(0.8, 1, rail)) * perlin(x * 3, y * 3, 51));
        }
        // A low lip where open water begins, so it always ends against ground: a marsh lies lower than the canal.
        const lip = WATER.water + 0.14 - h;
        if (lip > 0 && b[7] > 0.01) h += lip * Math.exp(-(((b[7] - 0.12) / 0.07) ** 2));
        H[k] = h;
      }
    }
  }

  paint(s) {
    const { nx, ny, x0, y0, step, height: H, road, rail } = s;
    const { look } = this;
    const colour = s.colour = new Uint8Array(nx * ny * 4); // red, green, blue; and 0 past the board, half on it, full where the hexes are cut
    const lie = s.lie = new Uint8Array(nx * ny * 4); // which way it faces, east and south; how grassy; how stony
    s.grass = new Float32Array(nx * ny);
    const soft = blur(H, nx, ny, Math.max(1, Math.round(1.2 / step)));
    const cliffs = linear(look.cliff), warm = (hex) => linear(hex).map((v, n) => v * LIGHT.land.warm[n]), roads = warm(look.road), stones = warm('#7C746A');
    const encode = new THREE.Color();
    const b = new Float64Array(this.table[0].length);
    const at = NUMBERS.length;
    for (let j = 0, k = 0; j < ny; j++) {
      const y = y0 + j * step;
      for (let i = 0; i < nx; i++, k++) {
        const x = x0 + i * step;
        const wx = x + 0.9 * perlin(x / 2.3, y / 2.3, 61) + 0.25 * perlin(x * 1.6, y * 1.6, 62), wy = y + 0.9 * perlin(x / 2.3, y / 2.3, 71) + 0.25 * perlin(x * 1.6, y * 1.6, 72);
        this.blend(wx, wy, 11, b);
        const grass = b[3], rock = b[4], made = b[6];
        const t = smooth(-0.35, 0.45, fbm(x / 6.5, y / 6.5, 4, 81));
        const c = [0, 1, 2].map((n) => b[at + n] * (1 - t) + b[at + 3 + n] * t);
        const lay = (over, share) => { for (let n = 0; n < 3; n++) c[n] += (over[n] - c[n]) * share; };
        const scale = (by) => { for (let n = 0; n < 3; n++) c[n] *= by; };
        if (look.farmland && grass > 0.01) this.field(x, y, grass * (1 - made), lay, scale);

        const left = H[k - (i > 0)], right = H[k + (i < nx - 1)], down = H[k - (j > 0 ? nx : 0)], up = H[k + (j < ny - 1 ? nx : 0)];
        const gx = (right - left) / (step * ((i > 0) + (i < nx - 1))), gy = (up - down) / (step * ((j > 0) + (j < ny - 1)));
        // Steep ground shows what is under the turf.
        const steep = smooth(0.42, 0.95, Math.hypot(gx, gy) + 0.25 * perlin(x * 1.1, y * 1.1, 91));
        if (steep > 0) {
          const lit = 1 + 0.28 * fbm(x / 1.4, H[k] * 2.2 + y / 5, 3, 95);
          lay(cliffs.map((v) => v * lit), steep);
        }
        // The road: dirt, ruts, a thread of grass between.
        const dirt = road[k] < 1.6 ? 1 - smooth(0.75, 1.12, road[k] + 0.20 * perlin(x * 1.2, y * 1.2, 101)) : 0;
        if (dirt > 0) {
          const worn = (1 + 0.16 * fbm(x * 1.1, y * 1.1, 3, 105) - 0.30 * Math.exp(-(((road[k] - 0.46) / 0.14) ** 2))) * (1 - 0.28 * Math.exp(-((road[k] / 0.16) ** 2)) * grass);
          lay(roads.map((v) => v * worn), dirt);
        }
        const stone = rail[k] < 1.8 ? 1 - smooth(1.0, 1.35, rail[k] + 0.12 * perlin(x * 2, y * 2, 111)) : 0;
        if (stone > 0) {
          const lit = 1 + 0.35 * perlin(x * 4.5, y * 4.5, 115);
          lay(stones.map((v) => v * lit), stone);
        }
        // Hollows hold shade: what a dip is below the land round it.
        scale(Math.min(1.2, Math.max(0.6, 1 + 0.75 * Math.min(0.25, Math.max(-0.4, H[k] - soft[k])))));

        const bare = Math.max(dirt, stone, steep, made * 0.85);
        s.grass[k] = grass * (1 - bare);
        const [q, r] = hexOf(x, y);
        const on = this.onMap(q, r);
        encode.setRGB(...c.map((v) => Math.min(1, Math.max(0, v)))).convertLinearToSRGB();
        colour[4 * k] = encode.r * 255;
        colour[4 * k + 1] = encode.g * 255;
        colour[4 * k + 2] = encode.b * 255;
        colour[4 * k + 3] = !on ? 0 : 128 + 127 * (1 - this.table[this.rowOf(q, r)][7]) * (1 - 0.85 * Number(rail[k] < 1.4));
        const long = Math.hypot(gx, 1, gy);
        lie[4 * k] = 127.5 - (127.5 * gx) / long;
        lie[4 * k + 1] = 127.5 + (127.5 * gy) / long; // north is up here, and away from the player there
        lie[4 * k + 2] = 255 * s.grass[k];
        lie[4 * k + 3] = 255 * Math.min(1, Math.max(rock, steep, stone));
      }
    }
  }

  /** Open country in strips and pastures, as a Norman farm lies: each its own green, some mown, some sown. */
  field(x, y, share, lay, scale) {
    const size = 15;
    const gx = x * 0.96 + y * 0.28 + 1.6 * perlin(x / 13, y / 13, 121), gy = -x * 0.28 + y * 0.96 + 1.6 * perlin(x / 13, y / 13, 125);
    const iy = Math.floor(gy / (size * 0.62)), ix = Math.floor(gx / size + 0.5 * (((iy % 2) + 2) % 2));
    const kind = hash(ix, iy, 131) / 0xffffff, turn = hash(ix, iy, 137) / 0xffffff, shade = hash(ix, iy, 139) / 0xffffff;
    lay(kind < 0.34 ? FIELDS.deep : kind < 0.72 ? FIELDS.warm : FIELDS.straw, (0.16 + 0.30 * shade) * share);
    const a = turn < 0.5 ? 0.15 : 1.45;
    const rows = Math.sin(((x * Math.cos(a) + y * Math.sin(a)) * 2 * Math.PI) / (kind < 0.72 ? 2.4 : 1.1));
    scale(1 + rows * (kind < 0.34 ? 0.035 : kind < 0.72 ? 0.085 : 0.12) * share);
  }

  /** One of a sheet's fields at a point, between its four nearest; or null off the sheet. */
  read(s, field, x, y) {
    const i = (x - s.x0) / s.step, j = (y - s.y0) / s.step;
    if (i < 0 || j < 0 || i >= s.nx - 1 || j >= s.ny - 1) return null;
    const a = Math.floor(i), b = Math.floor(j), u = i - a, v = j - b, k = b * s.nx + a, f = s[field];
    return (f[k] * (1 - u) + f[k + 1] * u) * (1 - v) + (f[k + s.nx] * (1 - u) + f[k + s.nx + 1] * u) * v;
  }

  /** `height`, `road`, `rail`, `grass` or `wet` at a point; the far sheet's end past everything. */
  at(field, x, y) {
    return this.read(this.near, field, x, y) ?? this.read(this.far, field, x, y) ?? 0;
  }

  /** The ground a man, a colour or a line lies on, at a point of the board's world: the land, the water over it, or a deck over that. */
  surface(x, z) {
    const X = x + this.off.x, Y = this.off.y - z;
    const [q, r] = hexOf(X, Y);
    if (this.onMap(q, r)) {
      const id = terrainIdAt(this.map, q, r);
      if (id === 'bridge' || id === 'lock') return DECK;
    }
    const h = this.at('height', X, Y);
    return Math.max(h, this.at('wet', X, Y) > 0.12 ? WATER.water : this.at('marsh', X, Y) > 0.45 && this.at('wet', X, Y) < POOL ? WATER.marsh : -Infinity);
  }
}

const FIELDS = { warm: linear('#8F8C5C'), deep: linear('#586A48'), straw: linear('#A89A70') };
const POOL = 0.08; // a marsh's pools stop where its bank goes down to open water, or they would hang over it
const WATER = { water: waterLevel({ water: 'water' }), marsh: waterLevel({ water: 'marsh' }) };

function blur(a, nx, ny, n) {
  const pass = (from, count, lines, gap, jump) => {
    const to = new Float32Array(from.length);
    for (let l = 0; l < lines; l++) {
      const start = l * jump, get = (i) => from[start + Math.min(count - 1, Math.max(0, i)) * gap];
      let sum = 0;
      for (let i = -n; i <= n; i++) sum += get(i);
      for (let i = 0; i < count; i++) {
        to[start + i * gap] = sum / (2 * n + 1);
        sum += get(i + n + 1) - get(i - n);
      }
    }
    return to;
  };
  return pass(pass(a, nx, ny, 1, nx), ny, nx, nx, 1);
}

const shapes = new Map(); // kept for the page's life: a mission is set up again many times

/** The land of a map, worked out once. */
export function shapeLand(map) {
  if (!shapes.has(map.name)) shapes.set(map.name, new Shape(map));
  return shapes.get(map.name);
}

// --- as something to draw ------------------------------------------------------------------

// Four speckles in one small picture, laid over and over: far quicker than working them out at every point.
const GRAIN = (() => {
  const n = 128, data = new Uint8Array(n * n * 4);
  for (let i = 0; i < data.length; i++) data[i] = hash(i, i >> 7, 907) >> 16;
  const t = new THREE.DataTexture(data, n, n);
  Object.assign(t, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
  t.needsUpdate = true;
  return t;
})();

/** The ground's own grain, the hexes cut into it, and what lies past the board dimmed. Textures hold what is worked out above. */
function groundMaterial(shape, s) {
  const texture = (data, space) => {
    const t = new THREE.DataTexture(data, s.nx, s.ny);
    Object.assign(t, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, colorSpace: space });
    t.needsUpdate = true;
    return t;
  };
  const own = {
    uColour: { value: texture(s.colour, THREE.SRGBColorSpace) },
    uLie: { value: texture(s.lie, THREE.NoColorSpace) },
    uGrain: { value: GRAIN },
    uOff: { value: new THREE.Vector2(shape.off.x, shape.off.y) },
    uBox: { value: new THREE.Vector4(s.x0 - s.step / 2, s.y0 - s.step / 2, s.nx * s.step, s.ny * s.step) },
    uPastDim: { value: LIGHT.land.past },
  };
  const material = nightly(new THREE.MeshLambertMaterial(), {
    key: 'ground',
    uniforms: own,
    head: /* glsl */`
      uniform sampler2D uColour, uLie, uGrain; uniform vec2 uOff; uniform vec4 uBox; uniform float uPastDim;
      vec4 grain(vec2 p) { return texture2D(uGrain, p / 128.0); }
      // How far inside its hex a point is, and the way to the nearest side.
      vec3 hexSide(vec2 p) {
        float fr = p.y / ${(HEX * 1.5).toFixed(4)}, fq = p.x / ${(HEX * R3).toFixed(6)} - fr * 0.5;
        vec3 c = vec3(fq, fr, -fq - fr), n = floor(c + 0.5), d = abs(n - c);
        if (d.x > d.y && d.x > d.z) n.x = -n.y - n.z; else if (d.y > d.z) n.y = -n.x - n.z;
        vec2 o = p - vec2(${(HEX * R3).toFixed(6)} * (n.x + n.y * 0.5), ${(HEX * 1.5).toFixed(4)} * n.y);
        vec2 a = vec2(1, 0), b = vec2(0.5, 0.8660254), e = vec2(-0.5, 0.8660254);
        vec3 arm = vec3(dot(o, a), dot(o, b), dot(o, e)), far = abs(arm);
        if (far.x >= far.y && far.x >= far.z) return vec3(${APOTHEM.toFixed(6)} - far.x, a * sign(arm.x));
        if (far.y >= far.z) return vec3(${APOTHEM.toFixed(6)} - far.y, b * sign(arm.y));
        return vec3(${APOTHEM.toFixed(6)} - far.z, e * sign(arm.z));
      }`,
    colour: /* glsl */`
      vec2 place = vec2(vWorld.x + uOff.x, uOff.y - vWorld.z), uv_ = (place - uBox.xy) / uBox.zw;
      vec4 painted = texture2D(uColour, uv_), lie = texture2D(uLie, uv_);
      vec3 side = hexSide(vec2(place.x, -place.y));
      float groove = clamp(painted.a * 2.0 - 1.0, 0.0, 1.0) * (1.0 - smoothstep(0.02, 0.19, side.x));
      vec4 coarse = grain(place * 2.1), mid = grain(place * 5.3 + 40.0), fine = grain(place * vec2(7.5, 3.4) + 80.0), dust = grain(place * 11.0);
      float clods = 0.6 * coarse.r + 0.4 * mid.r, tone = 0.36 + 0.55 * clods + 0.75 * mix(dust.r, 0.6 * fine.r + 0.4 * dust.g, lie.b);
      diffuseColor.rgb = painted.rgb * tone * (1.0 - 0.42 * groove) * mix(uPastDim, 1.0, smoothstep(0.1, 0.4, painted.a));`,
    normal: /* glsl */`
      vec2 lean = lie.rg * 2.0 - 1.0;
      float rough = 0.16 + 0.34 * lie.a;
      lean += rough * (coarse.gb - 0.5) + 0.22 * (dust.ba - 0.5);
      lean += side.yz * groove * 0.55;
      normal = normalize((viewMatrix * vec4(normalize(vec3(lean.x, sqrt(max(0.05, 1.0 - dot(lean, lean))), lean.y)), 0.0)).xyz);`,
  });
  material.discard = () => { own.uColour.value.dispose(); own.uLie.value.dispose(); material.dispose(); };
  return material;
}

/** A sheet as a mesh, a point every second one worked out; `hole` leaves out what a finer sheet covers. */
function ground(shape, s, hole = null) {
  const every = hole ? 1 : 2;
  const nx = (s.nx - 1) / every + 1, ny = (s.ny - 1) / every + 1;
  const at = new Float32Array(nx * ny * 3), face = new Float32Array(nx * ny * 3), index = [];
  const covered = (x, y, by) => hole && x > hole.x0 + by && x < hole.x0 + (hole.nx - 1) * hole.step - by && y > hole.y0 + by && y < hole.y0 + (hole.ny - 1) * hole.step - by;
  for (let j = 0, k = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++, k++) {
      const from = j * every * s.nx + i * every;
      const x = s.x0 + i * every * s.step, y = s.y0 + j * every * s.step;
      // Under the finer sheet's rim, a little lower, so there is no gap between the two.
      at.set([x - shape.off.x, s.height[from] - (covered(x, y, 0) ? 0.12 : 0), shape.off.y - y], 3 * k);
      const fx = s.lie[4 * from] / 127.5 - 1, fz = s.lie[4 * from + 1] / 127.5 - 1;
      face.set([fx, Math.sqrt(Math.max(0.05, 1 - fx * fx - fz * fz)), fz], 3 * k);
      if (i === nx - 1 || j === ny - 1 || covered(x, y, 1.2)) continue;
      index.push(k, k + 1, k + nx + 1, k, k + nx + 1, k + nx);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(at, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(face, 3));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, groundMaterial(shape, s));
  mesh.castShadow = !hole;
  mesh.receiveShadow = true;
  return mesh;
}

/** Where water lies over the land: a flat sheet a level, wherever the ground dips under it, with how near the shore each point is. */
function waters(shape) {
  const levels = new Map();
  for (const [field, least] of [['wet', 0.12], ['marsh', 0.45]]) {
    const level = field === 'wet' ? WATER.water : WATER.marsh;
    const at = [], shore = [], index = [];
    const { near } = shape;
    const inNear = (x, y) => x > near.x0 && x < near.x0 + (near.nx - 1) * near.step && y > near.y0 && y < near.y0 + (near.ny - 1) * near.step;
    for (const s of [near, shape.far]) {
      const every = s === near ? 2 : 1, ids = new Map();
      const point = (i, j) => {
        const k = j * s.nx + i;
        if (!ids.has(k)) {
          ids.set(k, shore.length);
          at.push(s.x0 + i * s.step - shape.off.x, s.y0 + j * s.step - shape.off.y, 0); // the plane's own x and y (water.js lays it flat)
          shore.push(1 - Math.min(1, Math.max(0, (level - s.height[k]) / 0.9)));
        }
        return ids.get(k);
      };
      const under = (i, j) => s[field][j * s.nx + i] > least && (field === 'wet' || s.wet[j * s.nx + i] < POOL) && s.height[j * s.nx + i] < level + 0.08;
      for (let j = 0; j + every < s.ny; j += every) {
        for (let i = 0; i + every < s.nx; i += every) {
          if (s !== near && inNear(s.x0 + i * s.step, s.y0 + j * s.step) && inNear(s.x0 + (i + 1) * s.step, s.y0 + (j + 1) * s.step)) continue;
          if (!under(i, j) && !under(i + every, j) && !under(i, j + every) && !under(i + every, j + every)) continue;
          const [a, b, c, d] = [point(i, j), point(i + every, j), point(i + every, j + every), point(i, j + every)];
          index.push(a, b, c, a, c, d);
        }
      }
    }
    if (!index.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute('shore', new THREE.Float32BufferAttribute(shore, 1));
    g.setIndex(index);
    levels.set(level, g);
  }
  return levels;
}

/** The land, drawn: { group, water: Map(level -> geometry), discard() }. */
export function buildLand(shape) {
  const group = new THREE.Group();
  group.add(ground(shape, shape.near), ground(shape, shape.far, shape.near));
  return { group, water: waters(shape), discard: () => { for (const mesh of group.children) mesh.material.discard(); } };
}

export { centreOf, hexOf };
