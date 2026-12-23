// The men as figures (ART-ISO.md, The France kit, part 3), ours and the
// garrison's: a model on a base, facing as he looks, and on the sheet at his
// feet a plate with what his paper counter says. Reads state, decides nothing
// (CLAUDE.md rule 7). The plain look and any map without figures keep counters.
//
// Which figure a man is comes from his role and rank, or a build given him in
// data/iso/terrain-art.json (rule 6); his plate and portrait say who he is.
//
// How a man shows through cover: the world is drawn first, then his flat shape
// wherever something already stands before him, then the man himself over it,
// and last the grass, which hides nobody.

import * as THREE from '../../vendor/three.module.min.js';
import { NEIGHBOR_DIRS, axialToPixel } from '../hex.js';
import { el, text } from '../render/counters.js';
import { COUNTER, ENEMY, KNIFE_SPLAT, PALETTE, SUPPRESSED, TARGET, portraitId } from '../render/theme.js';
import { FAINT, FIGURES, UNIFORM, figureOf, materialColour, painted, silhouette } from './kit.js';
import { GRASS_LAYER } from './leaves.js';
import { nightly } from './shade.js';

const SIZE = FIGURES.size;
const BASE = { radius: 1.5, face: 1.22, high: 0.2 };
export const FORWARD = 0.35; // metres toward the player from his hex's middle, so that the plate of a man behind clears his head
const DRAWN = { shape: 1, man: 2 }; // after the world, before the grass (leaves.js, AFTER_MEN)

const RIM = new THREE.CylinderGeometry(BASE.radius, BASE.radius + 0.08, BASE.high, 36);
const FACE = new THREE.CylinderGeometry(BASE.face, BASE.face, 0.04, 36);
const paints = new Map(), flats = new Map(), shapes = new Map();

function paint(id, glow) {
  if (!paints.has(id)) {
    const color = materialColour(id);
    paints.set(id, new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: glow }));
  }
  return paints.get(id);
}

/** Radians anticlockwise from east, as painted() turns, for one of the six ways to face. */
export function turnOf(facing) {
  return turnAlong({ q: 0, r: 0 }, NEIGHBOR_DIRS[facing]);
}

/** ... and for going from one hex to another. */
export function turnAlong(a, b) {
  const from = axialToPixel(a.q, a.r, 1), to = axialToPixel(b.q, b.r, 1);
  return Math.atan2(from.y - to.y, to.x - from.x);
}

/** How he stands, by what has befallen him. */
export function poseOf(piece) {
  if (!piece.role) return piece.suppressed ? '-pinned' : '';
  if (piece.hidden) return '-hidden';
  return piece.hits > 0 && !piece.stabilised ? '-wounded' : '';
}

/** A model of a man, larger than life, his feet at the origin; null where there is none. */
function modelOf(id, skin = UNIFORM) {
  const model = painted(id, { x: 0, y: 0, z: 0 }, 0, skin);
  model?.scale.setScalar(SIZE);
  return model;
}

/**
 * The figure on his base: { body, flat, turn(radians) }, both at the origin, or null
 * where he has no model. `flat` is what lies on the ground round him, for the
 * overlay: the rings asked for by name, and for an enemy which way he looks.
 */
export function figure(piece, { rings = [], next = null } = {}) {
  const model = modelOf(figureOf(piece) + poseOf(piece));
  if (!model) return null;
  const rimmed = !piece.role ? 'rimred' : piece.leader ? 'rimblue' : 'rimgreen';
  const body = new THREE.Group(), flat = new THREE.Group();
  const rim = new THREE.Mesh(RIM, paint(rimmed, 0.25)), face = new THREE.Mesh(FACE, paint('chitpaper', 0.1));
  rim.position.y = BASE.high / 2;
  face.position.y = model.position.y = BASE.high;
  rim.castShadow = rim.receiveShadow = face.receiveShadow = true;
  for (const mesh of [rim, face, ...model.children]) mesh.renderOrder = DRAWN.man;
  for (const mesh of [...model.children]) {
    const shape = new THREE.Mesh(mesh.geometry, silhouette(rimmed));
    shape.renderOrder = DRAWN.shape;
    shape.layers.set(GRASS_LAYER); // nor is it in the water's mirror
    model.add(shape);
  }
  body.add(rim, face, model);
  for (const name of rings) flat.add(...ringOf(name));
  const looks = piece.role ? null : pointer(false);
  if (looks) {
    flat.add(looks);
    if (next !== null && next !== piece.facing) {
      const then = pointer(true);
      then.rotation.y = turnOf(next);
      flat.add(then);
    }
  }
  return { body, flat, turn(radians) { model.rotation.y = radians; if (looks) looks.rotation.y = radians; } };
}

// --- what lies round him, in the print's own flat colours ----------------------------------------

function flatPaint(colour) {
  if (!flats.has(colour)) flats.set(colour, new THREE.MeshBasicMaterial({ color: colour, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -30 }));
  return flats.get(colour);
}

function flatMesh(key, make, colour, order) {
  if (!shapes.has(key)) shapes.set(key, make().rotateX(-Math.PI / 2));
  const mesh = new THREE.Mesh(shapes.get(key), flatPaint(colour));
  mesh.position.y = BASE.high + 0.03;
  mesh.renderOrder = 500 + order;
  return mesh;
}

// from, wide: metres out from his base's edge. dashes: how many, or whole. As the frames and rings round the paper counters.
const RINGS = {
  picked: { from: 0.1, wide: 0.34, colour: PALETTE.paper, casing: PALETTE.red },
  hover: { from: 0.1, wide: 0.26, colour: ENEMY.hoverStroke, casing: ENEMY.hoverCasing, dashes: 14 },
  aid: { from: 0.12, wide: 0.32, colour: TARGET.stroke, casing: TARGET.casing },
  hears: { from: 0.56, wide: 0.22, colour: TARGET.hearsStroke, casing: PALETTE.paper, dashes: 22 },
};

function ringOf(name) {
  const { from, wide, colour, casing, dashes } = RINGS[name], inner = BASE.radius + from;
  const band = (a, b) => () => new THREE.RingGeometry(a, b, 56);
  const dashed = () => {
    const at = [], step = (2 * Math.PI) / dashes, n = 4;
    for (let i = 0; i < dashes; i++) {
      for (let k = 0; k < n; k++) {
        const [a, b] = [k, k + 1].map((x) => (i + (0.62 * x) / n) * step), p = (r, t) => [r * Math.cos(t), r * Math.sin(t), 0];
        at.push(...p(inner, a), ...p(inner + wide, a), ...p(inner + wide, b), ...p(inner, a), ...p(inner + wide, b), ...p(inner, b));
      }
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  };
  return [flatMesh(`${name}/casing`, band(inner - 0.09, inner + wide + 0.09), casing, 0), flatMesh(name, dashes ? dashed : band(inner, inner + wide), colour, 1)];
}

/** Which way an enemy looks: a red arrowhead past his base; which way he will next turn, a pale one edged in red. */
function pointer(next) {
  const head = (grow) => () => {
    const x = BASE.radius + 0.1, w = 0.72;
    return new THREE.ShapeGeometry(new THREE.Shape([[x - grow, w + grow * 1.7], [x + 0.95 + grow * 1.6, 0], [x - grow, -w - grow * 1.7]].map(([a, b]) => new THREE.Vector2(a, b))));
  };
  const group = new THREE.Group();
  group.add(flatMesh('looks/edge', head(0.13), next ? ENEMY.facingFill : PALETTE.paper, next ? 2 : 4), flatMesh('looks', head(0), next ? PALETTE.paper : ENEMY.facingFill, next ? 3 : 5));
  return group;
}

// --- the fallen, and a figure that is only an idea --------------------------------------------------

const FALLEN = { x: 0.2, z: 0.95 }; // metres from the hex's middle, so that a man standing there is seen

/** Those who fell in a hex, laid on its ground: { group, stain }, `stain` only where a knife did it; null with no model. */
export function fallen(board, body, many = 1) {
  const g = board.ground(body.q, body.r), group = new THREE.Group();
  for (let i = 0; i < many; i++) {
    const model = modelOf(body.enemyId ? 'fallen-enemy' : 'fallen');
    if (!model) return null;
    const x = FALLEN.x + i * 0.5, z = FALLEN.z - i * 1.9;
    model.position.set(g.x + x, board.lie(g, x, z), g.z + z);
    // Each lies his own way, the same every time.
    model.rotation.y = ((body.q * 7 + body.r * 13 + i * 5) % 12) * 0.12 - 0.7 + i * 2.6;
    for (const mesh of model.children) mesh.renderOrder = DRAWN.man;
    group.add(model);
  }
  let stain = null;
  if (body.knifed) {
    stain = new THREE.Mesh(STAIN(), BLOOD());
    stain.position.set(g.x + FALLEN.x + 0.5, board.lie(g, FALLEN.x + 0.5, FALLEN.z) + 0.05, g.z + FALLEN.z);
    stain.receiveShadow = true;
    group.add(stain);
  }
  return { group, stain };
}

/** How far a stain has spread, 0 to 1, so many milliseconds after the knife. */
export function spreadAt(elapsed) {
  const k = Math.min(1, elapsed / (KNIFE_SPLAT.ms * KNIFE_SPLAT.spreadShare));
  return KNIFE_SPLAT.fromScale + (1 - KNIFE_SPLAT.fromScale) * (1 - (1 - k) ** 3);
}

function STAIN() {
  if (!shapes.has('stain')) {
    const n = 40, edge = Array.from({ length: n }, (_, i) => {
      const a = (2 * Math.PI * i) / n, r = FIGURES.stain * (1 + 0.16 * Math.sin(3 * a + 1) + 0.1 * Math.sin(7 * a) + 0.06 * Math.sin(13 * a + 2));
      return new THREE.Vector2(r * Math.cos(a), 0.8 * r * Math.sin(a));
    });
    shapes.set('stain', new THREE.ShapeGeometry(new THREE.Shape(edge)).rotateX(-Math.PI / 2));
  }
  return shapes.get('stain');
}

function BLOOD() {
  if (!paints.has('blood')) paints.set('blood', nightly(new THREE.MeshLambertMaterial({ color: materialColour('blood'), transparent: true, opacity: 0.86, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -20 })));
  return paints.get('blood');
}

/** A man as a faint figure, with no base: { body, turn }, or null. */
export function faint(unit) {
  const model = modelOf(figureOf(unit), FAINT);
  if (!model) return null;
  const body = new THREE.Group();
  for (const mesh of model.children) { mesh.castShadow = false; mesh.renderOrder = 900; }
  body.add(model);
  return { body, turn(radians) { model.rotation.y = radians; } };
}

// --- plates, in the counters' own units: COUNTER.drawn is four fifths of a hex ---------------

const PLATE = { wide: 72, name: 14.5, points: 8.5, top: 3.5, letter: 12.5, face: 27, number: 11 };

const dot = (cx, cy, r, attrs) => el('circle', { cx, cy, r, ...attrs });
const box = (x, y, width, height, attrs) => el('rect', { x, y, width, height, ...attrs });

/** One of ours: his face, his number, his name, his points and charges; (0, 0) is the middle of his base. */
export function manPlate(unit, number, picked) {
  const { wide, name, points, top, face } = PLATE, right = wide / 2, high = name + points;
  const left = -wide / 2 + face;
  const edge = picked ? COUNTER.selectedStroke : unit.ap === 0 ? COUNTER.spentEdge : PALETTE.ink, line = picked ? 3 : 1.6;
  const g = el('g', {}, [
    box(left, top, right - left, high, { fill: PALETTE.ink }),
    box(left, top, right - left, name, { fill: unit.leader ? PALETTE.leader : PALETTE.green }),
    box(left, top, PLATE.number, name, { fill: COUNTER.numberFill }),
    text(String(number), { x: left + PLATE.number / 2, y: top + name / 2 + 0.8, 'font-size': PLATE.letter, 'font-weight': 'bold', fill: COUNTER.numberText }),
  ]);
  const from = left + PLATE.number + 1, to = right - 1;
  const size = Math.min(PLATE.letter, (to - from) / (unit.shortName.length * COUNTER.nameAspect));
  g.append(text(unit.shortName, { x: (from + to) / 2, y: top + name / 2 + 0.8, 'font-size': size.toFixed(2), 'font-weight': 'bold', fill: COUNTER.nameFill }));
  const pool = Math.max(unit.apMax, unit.ap), orders = pool - (unit.commandBonus ?? 0), y = top + name + points / 2;
  const gap = Math.min(7, (right - left - 6 - unit.charges * 7.4) / pool);
  for (let i = 0; i < pool; i++) {
    const has = i < unit.ap, fill = i >= orders ? COUNTER.apOrdersFill : COUNTER.apFill;
    g.append(dot(left + 5 + i * gap, y, 2.5, { fill: has ? fill : 'none', stroke: fill, 'stroke-width': 0.9, opacity: has ? 1 : COUNTER.apSpentOpacity }));
  }
  for (let i = 0; i < unit.charges; i++) g.append(dot(right - 5 - i * 7.4, y, 3, { fill: COUNTER.chargeDots.fill, stroke: PALETTE.paper, 'stroke-width': 0.9 }));
  g.append(box(left, top, right - left, high, { rx: 1, fill: 'none', stroke: edge, 'stroke-width': line }));
  const at = [-wide / 2, top + high - face, face, face];
  g.append(box(...at, { fill: PALETTE.leader }), el('use', { href: `#${portraitId(unit.id, 'chip')}`, x: at[0], y: at[1], width: face, height: face }),
    box(...at, { rx: 1, fill: 'none', stroke: edge, 'stroke-width': line }));
  return g;
}

/** An enemy: what he is, and whether he is pinned. */
export function enemyPlate(enemy) {
  const label = (enemy.counterLabel ?? enemy.typeLabel).toUpperCase(), wide = 46, high = 12.5;
  const top = PLATE.top + 6, line = (y, w, h, fill, edge, words, most) => [
    box(-w / 2, y, w, h, { rx: 1, fill, stroke: edge, 'stroke-width': 1.8 }),
    text(words, { x: 0, y: y + h / 2 + 0.7, 'font-size': Math.min(most, (w - 4) / (words.length * COUNTER.nameAspect)).toFixed(2), 'font-weight': 'bold', fill: PALETTE.paper }),
  ];
  return el('g', {}, [
    ...line(top, wide, high, PALETTE.ink, ENEMY.facingFill, label, 10.5),
    ...(enemy.suppressed ? line(top + high, 66, 11.5, SUPPRESSED.band, SUPPRESSED.bandStroke, 'SUPPRESSED', 9.5) : []),
  ]);
}

/**
 * The marks markMan() has put on a man, for a counter's corners, moved to hang by a
 * figure: what was at the head comes down beside it, clear of the plate behind him; what
 * was at the foot comes up clear of his own; and the sights go to his chest.
 */
export function hangMarks(marks) {
  for (const node of marks.children) {
    if (node.tagName === 'g') node.setAttribute('transform', 'translate(0 -19)');
    else {
      const y = Number(node.getAttribute('y'));
      node.setAttribute('y', y > 20 ? y - 31 : y < 0 ? y + 15 : y);
    }
  }
}

/** What of him the mouse can be on, about his base's middle: [x, y, wide, high], the plate first. */
export const TOUCH = {
  man: [[-PLATE.wide / 2, PLATE.top - 4, PLATE.wide, 27], [-20, -32, 40, 40]],
  enemy: [[-24, PLATE.top + 5, 48, 14], [-20, -38, 40, 48]],
};
