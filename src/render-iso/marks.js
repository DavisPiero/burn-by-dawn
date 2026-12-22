// What a target's fate leaves standing on the lit isometric board (ART-ISO.md,
// What the paper graphics became): the telephone wires, whole or parted, the
// ground burnt where a charge went off, and the card that says DESTROYED or
// LINE CUT. Made once with the board, then only shown or hidden. Its numbers
// are data/iso/terrain-art.json's `marks`; the plain look keeps paper's.

import * as THREE from '../../vendor/three.module.min.js';
import { PALETTE, TYPE } from '../render/theme.js';
import { HEX } from './camera.js';
import { drape } from './decals.js';
import { Baker, MARKS, PLAIN, mapLook, materialColour } from './kit.js';
import { nightly } from './shade.js';

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

// --- the wires --------------------------------------------------------------------

const ROUND = new THREE.CylinderGeometry(1, 1, 1, 5);
const UP = new THREE.Vector3(0, 1, 0);

/** A wire through its points, as a chain of short rods. */
function strand(baker, points) {
  for (let i = 1; i < points.length; i++) {
    const along = points[i].clone().sub(points[i - 1]);
    baker.add(ROUND, new THREE.Matrix4().compose(points[i - 1].clone().add(points[i]).multiplyScalar(0.5),
      new THREE.Quaternion().setFromUnitVectors(UP, along.clone().normalize()), new THREE.Vector3(MARKS.wire.thick, along.length() * 1.02, MARKS.wire.thick)), MARKS.wire.colour);
  }
}

/** From a to b, hanging `sag` of its length at the middle. */
function hung(a, b, sag) {
  const drop = a.distanceTo(b) * sag, n = 12;
  return Array.from({ length: n + 1 }, (_, i) => a.clone().lerp(b, i / n).setY(a.y + (b.y - a.y) * (i / n) - 4 * drop * (i / n) * (1 - i / n)));
}

/** What is left on the post at a when the wire toward b has parted: out a little, then straight down, not quite to the ground. */
function parted(a, b, floor, reach) {
  const out = b.clone().sub(a).setY(0).normalize(), long = a.y - floor - 0.25, n = 8;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return a.clone().addScaledVector(out, reach * (1 - (1 - t) ** 2.2)).setY(a.y - long * t ** 1.5);
  });
}

function buildWires(map, view, targets) {
  const look = mapLook(map), made = new Map();
  for (const [id, { rack, poles, line = [] }] of Object.entries(look.wires ?? {})) {
    const o = map.objectives.find((one) => one.id === id), target = targets.get(id);
    if (!o || !target) continue;
    const at = o.hexes.map(([q, r]) => view.ground(q, r)), floor = at[0].y;
    const mid = { x: mean(at.map((p) => p.x)), z: mean(at.map((p) => p.z)) };
    const { offset, arm, high } = MARKS.wire.pole;
    const poleTop = ([q, r], side) => { const g = view.ground(q, r); return new THREE.Vector3(g.x + offset[0] + 0.08, g.y + high, g.z + offset[1] + side * arm); };
    const whole = new Baker(), cut = new Baker(), stubs = new Baker(), breaks = [];
    for (const pole of poles) {
      const near = poleTop(pole, 0);
      for (const side of [-1, 1]) {
        const a = poleTop(pole, side);
        const b = new THREE.Vector3(mid.x + rack[0] + (Math.sign(near.x - mid.x - rack[0]) || 1) * rack[3] * (side > 0 ? 1 : 0.35), floor + rack[1], mid.z + rack[2]);
        strand(whole, hung(a, b, MARKS.wire.sag));
        const [here, there] = [parted(a, b, floor, 0.55 + side * 0.2), parted(b, a, floor + 1.6, 0.75 + side * 0.3)];
        strand(stubs, here);
        strand(cut, there);
        if (side > 0) breaks.push(a.clone().lerp(b, 0.5).setY(mean([a.y, b.y]) - 0.4));
      }
    }
    // The line that runs on from pole to pole is not the exchange's to lose.
    const on = new Baker();
    line.slice(1).forEach((pole, i) => { for (const side of [-1, 1]) strand(on, hung(poleTop(line[i], side), poleTop(pole, side), MARKS.wire.sag)); });
    made.set(id, { whole: whole.mesh(), cut: cut.mesh(), stubs: stubs.mesh(), on: on.mesh(), breaks });
  }
  return made;
}

// --- the burnt ground --------------------------------------------------------------

const BURNT = PLAIN ? null : nightly(new THREE.MeshLambertMaterial({ color: MARKS.scorch.colour, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -10 }), {
  key: 'burnt',
  vertexHead: 'attribute vec2 burnt; varying vec2 vBurnt;',
  vertex: 'vBurnt = burnt;',
  head: /* glsl */`
    varying vec2 vBurnt;
    float grit(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float smoke(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(grit(i), grit(i + vec2(1, 0)), f.x), mix(grit(i + vec2(0, 1)), grit(i + vec2(1, 1)), f.x), f.y); }`,
  // Black at the middle, thrown out in rays, and gone before the hex's edge.
  colour: /* glsl */`
    float far = length(vBurnt), round_ = atan(vBurnt.y, vBurnt.x);
    float rays = smoke(vec2(round_ * 3.2 + 20.0, 1.0 + far * 0.35) + floor(vWorld.xz * 0.05)) * 0.6 + smoke(vWorld.xz * 2.3) * 0.4;
    float reach = ${MARKS.scorch.reach.toFixed(2)} * (0.62 + 0.55 * rays);
    diffuseColor.a = ${MARKS.scorch.strength.toFixed(2)} * (1.0 - smoothstep(reach * 0.35, reach, far)) * (0.82 + 0.18 * smoke(vWorld.xz * 6.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 3.2, smoothstep(0.55, 0.9, smoke(vWorld.xz * 4.1)) * 0.5);`,
});

function burn(view, { q, r }) {
  const at = drape(view, q, r, 0.04), g = view.ground(q, r), from = [], up = [];
  for (let i = 0; i < at.length; i += 3) { from.push(at[i] - g.x, at[i + 2] - g.z); up.push(0, 1, 0); }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(up, 3));
  geometry.setAttribute('burnt', new THREE.Float32BufferAttribute(from, 2));
  const mesh = new THREE.Mesh(geometry, BURNT);
  mesh.receiveShadow = true;
  return mesh;
}

// --- the cards ---------------------------------------------------------------------

/** The stamp's words, printed on card: paper's colours and letter (theme.js). */
function print(words) {
  const [w, h] = [1024, Math.round((1024 * MARKS.card.high) / MARKS.card.wide)];
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const c = canvas.getContext('2d');
  c.fillStyle = PALETTE.paper; c.fillRect(0, 0, w, h);
  c.strokeStyle = PALETTE.red; c.lineWidth = h * 0.075; c.strokeRect(h * 0.1, h * 0.1, w - h * 0.2, h * 0.8);
  c.fillStyle = PALETTE.red; c.textAlign = 'center'; c.textBaseline = 'middle';
  // As large as fits between the rules.
  let size = h * 0.62;
  const fit = () => { c.font = `${size}px ${TYPE.slab}`; return c.measureText(words).width; };
  while (fit() > w - h * 0.55 && size > 10) size -= 2;
  c.fillText(words, w / 2, h * 0.53);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function buildCard(words) {
  const { wide, high, thick, foot, lean, glow, turn } = MARKS.card;
  const map = print(words), face = nightly(new THREE.MeshLambertMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: glow }));
  const edge = nightly(new THREE.MeshLambertMaterial({ color: PALETTE.paper }));
  const wood = nightly(new THREE.MeshLambertMaterial({ color: materialColour('wood') }));
  const board = new THREE.Mesh(new THREE.BoxGeometry(wide, high, thick), [edge, edge, edge, edge, face, edge]);
  board.position.y = foot + high / 2;
  const group = new THREE.Group(), leaning = new THREE.Group();
  leaning.add(board);
  for (const side of [-1, 1]) {
    const stake = new THREE.Mesh(new THREE.BoxGeometry(0.2, foot + high * 0.8 + 1.4, 0.16), wood);
    stake.position.set(side * wide * 0.32, (foot + high * 0.8 - 1.4) / 2, -(thick + 0.16) / 2);
    leaning.add(stake);
  }
  leaning.traverse((m) => { m.castShadow = m.receiveShadow = Boolean(m.isMesh); });
  leaning.rotation.set(-lean, 0, turn);
  group.add(leaning);
  group.visible = false;
  return group;
}

/** Where a target's card stands: the map's own place, [q, r, x, z] with x and z in metres, or before its nearest hex. */
function cardPlace(map, view, o) {
  const [q, r, x, z] = mapLook(map).cards?.[o.id] ?? [...[...o.hexes].sort((a, b) => b[1] - a[1])[0], 0, HEX * 1.1];
  const g = view.ground(q, r);
  return new THREE.Vector3(g.x + x, view.lie(g, x, z), g.z + z);
}

// --- all of them --------------------------------------------------------------------

export function buildMarks(map, view, targets) {
  const group = new THREE.Group(), wires = buildWires(map, view, targets), cards = new Map(), burnt = new Map();
  for (const w of wires.values()) group.add(w.whole, w.cut, w.stubs, w.on);
  const cardFor = (o) => {
    const key = `${o.id}/${Boolean(o.cut)}`;
    if (!cards.has(key)) {
      const card = buildCard(o.cut ? 'LINE CUT' : 'DESTROYED');
      card.position.copy(cardPlace(map, view, map.objectives.find((one) => one.id === o.id)));
      cards.set(key, card);
      group.add(card);
    }
    return cards.get(key);
  };
  return {
    group,
    wired: new Set(wires.keys()),
    /** Where each of a target's wires parts, for the sparks; empty where it has none. */
    breaks: (id) => wires.get(id)?.breaks ?? [],
    show(state) {
      for (const card of cards.values()) card.visible = false;
      for (const o of state.objectives) {
        const w = wires.get(o.id);
        if (w) {
          w.whole.visible = !o.destroyed;
          w.stubs.visible = o.destroyed;
          w.cut.visible = o.destroyed && Boolean(o.cut); // blown, the roof they hung from is gone
        }
        if (o.destroyed) cardFor(o).visible = true;
      }
      for (const mesh of burnt.values()) mesh.visible = false;
      for (const h of state.scorched ?? []) {
        const key = `${h.q},${h.r}`;
        if (!burnt.has(key)) { burnt.set(key, burn(view, h)); group.add(burnt.get(key)); }
        burnt.get(key).visible = true;
      }
    },
    discard() {
      group.traverse((m) => {
        if (!m.isMesh || m.geometry === ROUND) return;
        m.geometry.dispose();
        for (const one of [m.material].flat()) if (one.map) { one.map.dispose(); one.dispose(); }
      });
    },
  };
}
