// What grows on the painted land (ART-ISO.md, Mood and palette: leaves are
// leaves; phase I5): trees, hedges, reeds, grass and stones, placed from the
// map as the stills place them (tools/lookdev/models.py Growth, build_maps.py
// grow). A tree is a cloud of small leaves; three of each kind are made and
// every tree is a copy of one, turned and tinted. The plain look keeps its
// solid blobs (ground.js). Art only: no rule reads it.
//
// A thing that must thin out to show what is behind it (`fade`) loses most of
// its leaves, not its strength: nothing here is ever see-through, so nothing
// has to be drawn in order.

import * as THREE from '../../vendor/three.module.min.js';
import { rowQStart } from '../hex.js';
import { isInPlay, terrainIdAt } from '../map.js';
import { createRng } from '../rng.js';
import { growth, materialColour, terrainLook } from './kit.js';
import { along, centreOf, perlin, smooth } from './land.js';
import { nightly } from './shade.js';

const FADED = 0.16; // the share of its leaves a thinned tree keeps
const MADE = 3; // of each kind
const RINGS = { north: 9, round: 5, fine: 1 }; // hexes past the edge that trees stand on, and how far they are drawn finely
const FAR = { share: 0.36, size: 1.55 }; // fewer, larger leaves out there
const HEART = '#1E2A18'; // the shade inside a crown
export const AFTER_MEN = 3; // what is drawn after the men: see men.js, how a man shows through cover
export const GRASS_LAYER = 1; // not in the water's mirror, where a blade is less than a pixel

const share = { value: 1 }; // of the leaves drawn: less on a slow machine

/** Leaves face as they are told, whichever side is seen; a dropped one shrinks to nothing. */
const LEAF = nightly(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), {
  key: 'leaf',
  uniforms: { uShare: share },
  vertexHead: 'attribute float aLeaf; uniform float uShare;\n#ifdef USE_INSTANCING\nattribute float aKeep;\n#endif',
  vertex: 'float keep_ = uShare;\n#ifdef USE_INSTANCING\nkeep_ *= aKeep;\n#endif\nif (aLeaf > keep_) transformed = vec3(0.0);',
  normal: 'normal = normalize(vNormal);',
});

/** Thinner growth for a machine that cannot keep up. */
export function thinLeaves(on) {
  share.value = on ? 0.55 : 1;
}

class Mesher {
  constructor() { Object.assign(this, { at: [], face: [], colour: [], leaf: [] }); }

  corner(p, n, c, id) {
    this.at.push(p[0], p[1], p[2]);
    this.face.push(n[0], n[1], n[2]);
    this.colour.push(c[0], c[1], c[2]);
    this.leaf.push(id);
  }

  /** A leaf at p (y up), facing about `face`, `size` from its middle to its tip. */
  add(p, face, size, colour, rnd) {
    const lay = unit(face.map((v) => v * 0.75 + rnd.normal() * 0.55)); // near the crown's skin, not on it
    const u = unit(cross(lay, [rnd.normal(), rnd.normal(), rnd.normal()])), w = cross(lay, u);
    const tip = (a, b) => p.map((v, i) => v + u[i] * a * size + w[i] * b * size * 0.62);
    const id = rnd.next(), [a, b, c, d] = [tip(-1, 0), tip(-0.1, 1), tip(1, 0), tip(-0.1, -1)];
    for (const q of [a, b, c, a, c, d]) this.corner(q, face, colour, id);
  }

  /** A solid of the same kind: a trunk (always kept) or the shade inside a crown (first to go). */
  solid(geometry, matrix, colour, id) {
    const g = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(matrix);
    const p = g.attributes.position, n = g.attributes.normal, c = new THREE.Color(colour).toArray();
    for (let i = 0; i < p.count; i++) this.corner([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], c, id);
  }

  blade(foot, tall, lean, turn, colour) {
    const wide = tall * 0.13 + 0.012, side = [Math.cos(turn) * wide, 0, Math.sin(turn) * wide], up = unit([lean[0], 1, lean[1]]);
    const root = colour.map((v) => v * 0.62), top = colour.map((v) => v * 1.18), n = [0, 1, 0];
    this.corner(foot.map((v, i) => v - side[i]), n, root, 0);
    this.corner(foot.map((v, i) => v + side[i]), n, root, 0);
    this.corner(foot.map((v, i) => v + up[i] * tall), n, top, 0);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    for (const [name, list, n] of [['position', this.at, 3], ['normal', this.face, 3], ['color', this.colour, 3], ['aLeaf', this.leaf, 1]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
    return g;
  }

  mesh({ shadows = true, layer = 0 } = {}) {
    const mesh = new THREE.Mesh(this.geometry(), LEAF);
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.layers.set(layer);
    return mesh;
  }
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const linear = (hex) => new THREE.Color(hex).toArray();
const BALL = new THREE.IcosahedronGeometry(1, 1), LUMP = new THREE.IcosahedronGeometry(1, 0);
const placed = (x, y, z, sx, sy = sx, sz = sx) => new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(x, y, z);

function randoms(seed) {
  const rng = createRng(seed);
  const next = () => rng.next();
  const between = (lo, hi) => lo + (hi - lo) * next();
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { next, between, normal };
}

/** A limb from a to b, thinner at the end. */
function limb(into, a, b, r1, r2) {
  const from = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(from), long = way.length();
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize());
  into.solid(new THREE.CylinderGeometry(r2, r1, long, 6, 1, true), new THREE.Matrix4().compose(from.addScaledVector(way, 0.5), turn, new THREE.Vector3(1, 1, 1)), materialColour('bark'), 0);
}

const made = new Map(); // kept for the page's life, as the board is made again many times

/** One of a kind of tree or bush, its foot at the origin. */
function template(kind, n, far) {
  const key = `${kind}/${n}/${far}`;
  if (made.has(key)) return made.get(key);
  const g = growth(kind), rnd = randoms(4000 + n * 7 + kind.length * 101 + kind.charCodeAt(0));
  const H = g.height, R = g.crown, a = linear(g.a), b = linear(g.b), m = new Mesher();
  const lumps = H > 2 ? 11 : 4, heart = [0, H > 1 ? H - R * 0.85 : H * 0.5, 0];
  const clumps = Array.from({ length: lumps }, () => {
    const d = unit([rnd.normal(), rnd.normal(), rnd.normal()]);
    d[1] = d[1] * 0.75 + 0.12;
    return { at: [heart[0] + d[0] * R * 0.62, heart[1] + d[1] * R * 0.62 * 0.8, heart[2] + d[2] * R * 0.62], size: R * rnd.between(0.4, 0.6), tone: rnd.between(0.82, 1.15) };
  });
  const count = Math.round(g.leaves * (far ? FAR.share : 1));
  for (let i = 0; i < count; i++) {
    const clump = clumps[Math.floor(rnd.next() * lumps)], v = unit([rnd.normal(), rnd.normal(), rnd.normal()]);
    if (v[1] < -0.3) v[1] = -v[1];
    const out = clump.size * rnd.between(0.82, 1.06), p = clump.at.map((c, k) => c + v[k] * out), whole = p.map((c, k) => (c - heart[k]) / R);
    const face = unit(v.map((c, k) => c * 0.6 + whole[k] * 0.7)), mix = rnd.next();
    const lit = (0.45 + 0.5 * Math.min(1.2, Math.hypot(...whole)) + 0.18 * whole[1]) * clump.tone;
    m.add(p, face, g.leaf * rnd.between(0.7, 1.35) * (far ? FAR.size : 1), a.map((c, k) => clamp((c + (b[k] - c) * mix) * lit, 0, 1)), rnd);
  }
  if (H > 1.2) {
    const lean = [rnd.between(-0.2, 0.2), rnd.between(-0.2, 0.2)], fork = [lean[0], H * 0.5 - 0.2, lean[1]], wide = 0.055 * H, turn = rnd.next() * 6.28;
    limb(m, [0, -0.3, 0], fork, wide, wide * 0.65);
    if (!far) for (let k = 0; k < 3; k++) limb(m, fork, [fork[0] + Math.cos(turn + k * 2.1) * R * 0.55, fork[1] + H * 0.27, fork[2] + Math.sin(turn + k * 2.1) * R * 0.55], wide * 0.55, wide * 0.2);
    m.solid(BALL, placed(lean[0], H - R * 0.85, lean[1], R * 0.62, R * 0.5, R * 0.62), HEART, 0.9);
  }
  const geometry = m.geometry();
  made.set(key, geometry);
  return geometry;
}

/** A few stones, each broken its own way. */
const STONES = Array.from({ length: 5 }, (_, n) => {
  const g = new THREE.IcosahedronGeometry(0.5, 2), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const by = 0.86 + 0.34 * perlin(v.x * 2.3 + n * 17.3 + v.y, v.z * 2.3 + n * 5.1 - v.y * 0.7, 401);
    p.setXYZ(i, v.x * by, v.y * by * 0.78, v.z * by);
  }
  g.computeVertexNormals();
  return g;
});

/**
 * All that grows on a map's land. `baker` takes the stones. Returns { group,
 * talls: [{ q, r, high, mesh }] }: a hex's trees, whose `mesh.fade(on)` thins
 * them; the mesh itself is empty, as every tree of a kind is drawn at once.
 */
export function growLand(map, shape, look, baker) {
  const rnd = randoms(1941), group = new THREE.Group(), lots = new Map(), talls = new Map();
  const world = (x, y) => [x - shape.off.x, shape.off.y - y];
  const small = new Mesher(), grass = new Mesher(), hedges = new Mesher();
  const clump = (x, y) => smooth(-0.25, 0.3, perlin(x / 11, y / 11, 311));

  const plant = (kind, x, y, h, size, ring, q, r) => {
    const far = ring > RINGS.fine, key = `${kind}/${Math.floor(rnd.next() * MADE)}/${far}`;
    if (!lots.has(key)) lots.set(key, []);
    const [wx, wz] = world(x, y), turn = rnd.next() * 2 * Math.PI;
    const tint = [rnd.between(0.86, 1.14), rnd.between(0.86, 1.14) ** 0.6, rnd.between(0.86, 1.14)];
    const tree = { matrix: new THREE.Matrix4().makeRotationY(turn).scale(new THREE.Vector3(size, size, size)).setPosition(wx, h, wz), tint };
    lots.get(key).push(tree);
    const high = growth(kind).height * size;
    if (ring || high <= 1.5) return;
    const at = `${q},${r}`;
    if (!talls.has(at)) talls.set(at, { q, r, high: 0, trees: [] });
    const tall = talls.get(at);
    tall.high = Math.max(tall.high, high);
    tall.trees.push(tree);
  };

  for (let r = -RINGS.north; r < map.height + RINGS.round; r++) {
    for (let i = -RINGS.round; i < map.width + RINGS.round; i++) {
      const q = rowQStart(r) + i, on = isInPlay(map, q, r);
      const ring = on ? 0 : Math.max(1, -r, r - map.height + 1, -i, i - map.width + 1);
      const id = on ? terrainIdAt(map, q, r) : shape.wildId(q, r), terrain = terrainLook(id, look), [cx, cy] = centreOf(q, r);
      for (const [kind, count, spread, lo, hi] of terrain.grow ?? []) {
        for (let n = 0; n < count; n++) {
          let dx, dy;
          if (spread) {
            const a = ((n + rnd.next() * 0.8) * 2 * Math.PI) / count, d = spread * (0.55 + 0.45 * rnd.next());
            [dx, dy] = [d * Math.cos(a), d * Math.sin(a)];
          } else [dx, dy] = [[-1.25, -1.05], [1.25, -1.05], [-1.25, 1.05], [1.25, 1.05]][n % 4].map((v) => v + rnd.between(-0.2, 0.2));
          let x = cx + dx, y = cy + dy, size = rnd.between(lo, hi);
          if (ring) {
            // Past the edge things stand where the wandering ground is theirs; orchard trees thrown wider, in clumps.
            if (kind === 'apple') { x += rnd.normal() * (1 + 0.5 * ring); y += rnd.normal() * (1 + 0.5 * ring); }
            if (shape.wildAt(x, y) !== id || (kind === 'apple' && rnd.next() > 0.15 + 0.85 * clump(x, y))) continue;
          }
          const low = ['boulder', 'shrub', 'reeds'].includes(kind);
          if (shape.at('road', x, y) < (low ? 1.3 : 1.7) || shape.at('rail', x, y) < (low ? 1.9 : 2.6)) continue;
          if (kind === 'boulder') {
            const [wx, wz] = world(x, y), wide = size * 0.75 * 1.5;
            const turned = new THREE.Matrix4().makeRotationY(rnd.next() * 6.3).scale(new THREE.Vector3(wide, wide * rnd.between(0.7, 1.1), wide)).setPosition(wx, shape.at('height', x, y) + 0.12 * size, wz);
            baker.add(STONES[Math.floor(rnd.next() * STONES.length)], turned, materialColour('rock'), { shade: ring ? 0.5 : 0 });
          } else if (kind === 'reeds') {
            for (let k = 0; k < 16; k++) {
              const bx = x + rnd.normal() * 0.28, by = y + rnd.normal() * 0.28, tone = rnd.between(0.7, 1.4), [wx, wz] = world(bx, by), h = shape.at('height', bx, by) - 0.05;
              for (let b = 0; b < 2; b++) small.blade([wx + rnd.normal() * 0.05, h, wz + rnd.normal() * 0.05], rnd.between(0.5, 1) * size, [rnd.normal() * 0.3, rnd.normal() * 0.3], rnd.next() * 6.28, [0.17 * tone, 0.17 * tone, 0.07 * tone]);
            }
          } else if (growth(kind)) {
            // A tree before open ground stands lower and a little forward, so the hex behind it shows (the camera is to the south).
            const behind = [[q, r - 1], [q + 1, r - 1]].map(([a, b]) => (isInPlay(map, a, b) ? terrainIdAt(map, a, b) : null));
            if (!ring && growth(kind).height > 2 && behind.some((b) => b && b !== id)) { size *= 0.65; y -= 0.6; }
            plant(kind, x, y, shape.at('height', x, y) - 0.05, size, ring, q, r);
          }
        }
      }
    }
  }

  // A hedge flows along its line: a dark heart, and leaves all over it.
  const h = growth('hedge'), a = linear(h.a), b = linear(h.b);
  for (const run of shape.hedges) {
    for (const [px, py, dx, dy] of along(run, 0.26)) {
      const past = shape.past(px, py) > 6;
      const w = 1 + 0.34 * perlin(px * 0.55, py * 0.55, 321) + 0.16 * perlin(px * 1.9, py * 1.9, 322), wide = h.crown * w, tall = h.height * (0.75 + 0.35 * w);
      const sway = 0.2 * perlin(px * 0.7, py * 0.7, 323), cx = px - dy * sway, cy = py + dx * sway, [wx, wz] = world(cx, cy), y = shape.at('height', cx, cy);
      hedges.solid(LUMP, placed(wx, y + tall * 0.4, wz, wide * 0.78, tall * 0.5, wide * 0.78), HEART, 0);
      const tone = rnd.between(0.85, 1.12);
      for (let i = 0; i < (past ? 12 : 30); i++) {
        const v = unit([rnd.normal(), rnd.normal(), rnd.normal()]);
        v[1] = Math.abs(v[1]) - 0.12;
        const out = rnd.between(0.82, 1.08), mix = rnd.next(), lit = (0.62 + 0.45 * clamp(v[1], 0, 1)) * tone;
        hedges.add([wx + v[0] * wide * out, y + tall * (0.42 + v[1] * 0.62 * out), wz + v[2] * wide * out], v, h.leaf * rnd.between(0.7, 1.4) * (past ? 1.5 : 1), a.map((c, k) => (c + (b[k] - c) * mix) * lit), rnd);
      }
    }
  }

  // Tufts over the grass, on the board and just past it: farther out they are less than a pixel.
  const s = shape.near, paint = new THREE.Color();
  const tufts = Math.round((s.nx * s.ny * s.step ** 2) * (look.tufts ?? 0));
  for (let i = 0; i < tufts; i++) {
    const x = s.x0 + rnd.next() * (s.nx - 1) * s.step, y = s.y0 + rnd.next() * (s.ny - 1) * s.step;
    if (rnd.next() > shape.at('grass', x, y) * (Math.max(shape.at('wet', x, y), shape.at('marsh', x, y)) < 0.3 ? 1 : 0.35)) continue;
    const high = shape.at('height', x, y);
    if (high < -0.9) continue;
    const k = 4 * (Math.round((y - s.y0) / s.step) * s.nx + Math.round((x - s.x0) / s.step));
    paint.setRGB(s.colour[k] / 255, s.colour[k + 1] / 255, s.colour[k + 2] / 255, THREE.SRGBColorSpace);
    const [wx, wz] = world(x, y), tall = rnd.between(0.1, 0.27), dim = s.colour[k + 3] ? 1 : 0.6;
    for (let n = 0; n < 3; n++) {
      const tone = rnd.between(0.8, 1.25) * dim;
      grass.blade([wx + rnd.normal() * 0.07, high - 0.02, wz + rnd.normal() * 0.07], tall, [rnd.normal() * 0.3, rnd.normal() * 0.3], rnd.next() * 6.28, [paint.r * 1.12 * tone, paint.g * 1.16 * tone, paint.b * tone]);
    }
  }

  for (const [key, trees] of lots) {
    const [kind, n, far] = key.split('/');
    const geometry = template(kind, Number(n), far === 'true').clone();
    const keep = new THREE.InstancedBufferAttribute(new Float32Array(trees.length).fill(1), 1);
    geometry.setAttribute('aKeep', keep);
    const mesh = new THREE.InstancedMesh(geometry, LEAF, trees.length);
    trees.forEach((tree, i) => {
      mesh.setMatrixAt(i, tree.matrix);
      mesh.setColorAt(i, paint.setRGB(...tree.tint));
      Object.assign(tree, { keep, i });
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  const low = [small.mesh({ shadows: false }), grass.mesh({ shadows: false, layer: GRASS_LAYER })];
  for (const mesh of low) mesh.renderOrder = AFTER_MEN; // a blade before a man does not hide him, so he does not show through it
  group.add(hedges.mesh(), ...low);

  return {
    group,
    talls: [...talls.values()].map(({ q, r, high, trees }) => {
      const mesh = new THREE.Group();
      mesh.fade = (on) => {
        for (const { keep, i } of trees) {
          const to = on ? FADED : 1;
          if (Math.abs(keep.array[i] - to) > 0.001) { keep.array[i] = to; keep.needsUpdate = true; }
        }
      };
      return { q, r, high, mesh };
    }),
  };
}
