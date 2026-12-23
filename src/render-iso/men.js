// The men as figures (ART-ISO.md, The France kit, part 3), ours and the
// garrison's: a model on a base, facing as he looks, and on the sheet at his
// feet a plate with what his paper counter says. Reads state, decides nothing
// (CLAUDE.md rule 7). The plain look and any map without figures keep counters.
//
// Which figure a man is comes from his role and rank, never his name (rule 6);
// it is his plate and his portrait that say who he is.

import * as THREE from '../../vendor/three.module.min.js';
import { NEIGHBOR_DIRS, axialToPixel } from '../hex.js';
import { el, text } from '../render/counters.js';
import { COUNTER, ENEMY, PALETTE, portraitId } from '../render/theme.js';
import { UNIFORM, materialColour, painted } from './kit.js';

/**
 * TRIAL, for the operator's choice, and to go once it is made. `?plate=`:
 * a, name and points; b, his face beside them; c, as a, and a large face over
 * the man picked or under the mouse; d, b and c together. `?men=` is their size.
 */
const asked = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const TRIAL = asked.get('plate') ?? 'd';
const SMALL_FACE = TRIAL === 'b' || TRIAL === 'd', BIG_FACE = TRIAL === 'c' || TRIAL === 'd';

const SIZE = Number(asked.get('men')) || 1.9; // times life
const BASE = { radius: 1.6, face: 1.3, high: 0.2 };

const RIM = new THREE.CylinderGeometry(BASE.radius, BASE.radius + 0.08, BASE.high, 36);
const FACE = new THREE.CylinderGeometry(BASE.face, BASE.face, 0.04, 36);
const PICKED = new THREE.RingGeometry(BASE.radius + 0.14, BASE.radius + 0.42, 44).rotateX(-Math.PI / 2);
const WEDGE = new THREE.Shape([[0, 0.75], [0.85, 0], [0, -0.75]].map(([x, y]) => new THREE.Vector2(x, y)));
const POINTER = new THREE.ShapeGeometry(WEDGE).rotateX(-Math.PI / 2);
const paints = new Map();

function paint(id, glow = 0.25) {
  if (!paints.has(id)) {
    const color = materialColour(id);
    paints.set(id, new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: glow }));
  }
  return paints.get(id);
}

/** Radians anticlockwise from east, as painted() turns, for one of the six ways to face. */
export function turnOf(facing) {
  const { x, y } = axialToPixel(NEIGHBOR_DIRS[facing].q, NEIGHBOR_DIRS[facing].r, 1);
  return Math.atan2(-y, x);
}

/** The way he last walked; before he has, toward the player's right, where the bridge is. */
export function turnOfWalk(trail) {
  if (!trail || trail.length < 2) return turnOf(3);
  const [a, b] = trail.slice(-2).map((h) => axialToPixel(h.q, h.r, 1));
  return Math.atan2(-(b.y - a.y), b.x - a.x);
}

const figureOf = (piece) => piece.role ? (piece.leader ? 'leader' : piece.role) : piece.type;

/** The figure on his base, at the origin; null where he has no model. */
export function figure(piece, turn, { picked = false, nextTurn = null } = {}) {
  const model = painted(figureOf(piece), { x: 0, y: 0, z: 0 }, 0, UNIFORM);
  if (!model) return null;
  model.scale.setScalar(SIZE);
  model.position.y = BASE.high;
  model.rotation.y = turn;
  const man = new THREE.Group();
  const rim = new THREE.Mesh(RIM, paint(!piece.role ? 'rimred' : piece.leader ? 'rimblue' : 'rimgreen'));
  const face = new THREE.Mesh(FACE, paint('chitpaper', 0.1));
  rim.position.y = BASE.high / 2;
  face.position.y = BASE.high;
  rim.castShadow = rim.receiveShadow = face.receiveShadow = true;
  man.add(rim, face, model);
  if (picked) {
    const ring = new THREE.Mesh(PICKED, paint('rimpaper', 0.9));
    ring.position.y = BASE.high;
    man.add(ring);
  }
  if (!piece.role) {
    man.add(pointer(turn, 'rimred', 0.6));
    if (nextTurn !== null && nextTurn !== turn) man.add(pointer(nextTurn, 'rimpaper', 0.3));
  }
  return man;
}

/** Which way an enemy looks, lying on the ground past his base. */
function pointer(turn, id, glow) {
  const mesh = new THREE.Mesh(POINTER, paint(id === 'rimred' ? 'rimred' : id, glow));
  mesh.position.set(Math.cos(turn) * (BASE.radius + 0.12), BASE.high, -Math.sin(turn) * (BASE.radius + 0.12));
  mesh.rotation.y = turn;
  return mesh;
}

// --- plates, in the counters' own units: COUNTER.drawn is four fifths of a hex ---------------

const PLATE = { wide: 72, name: 14.5, points: 8.5, top: 3.5, letter: 12.5, face: 27, number: 11 };

const dot = (cx, cy, r, attrs) => el('circle', { cx, cy, r, ...attrs });
const box = (x, y, width, height, attrs) => el('rect', { x, y, width, height, ...attrs });

/** One of ours: his number, his name, his points and charges; (0, 0) is the middle of his base. */
export function manPlate(unit, number, picked) {
  const { wide, name, points, top, face } = PLATE, right = wide / 2, high = name + points;
  const left = SMALL_FACE ? -wide / 2 + face : -wide / 2;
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
  if (SMALL_FACE) {
    const at = [-wide / 2, top + high - face, face, face];
    g.append(box(...at, { fill: PALETTE.leader }), el('use', { href: `#${portraitId(unit.id, 'chip')}`, x: at[0], y: at[1], width: face, height: face }),
      box(...at, { rx: 1, fill: 'none', stroke: edge, 'stroke-width': line }));
  }
  return g;
}

/** An enemy: what he is. */
export function enemyPlate(enemy) {
  const label = (enemy.counterLabel ?? enemy.typeLabel).toUpperCase(), wide = 46, high = 12.5;
  return el('g', {}, [
    box(-wide / 2, PLATE.top + 6, wide, high, { rx: 1, fill: PALETTE.ink, stroke: ENEMY.facingFill, 'stroke-width': 1.8 }),
    text(label, { x: 0, y: PLATE.top + 6 + high / 2 + 0.7, 'font-size': Math.min(10.5, (wide - 4) / (label.length * COUNTER.nameAspect)).toFixed(2), 'font-weight': 'bold', fill: PALETTE.paper }),
  ]);
}

/** His face, large, over his head: the man picked, or the one under the mouse. */
export function bigFace(unit, picked) {
  if (!BIG_FACE) return null;
  const wide = 50, y = -108, edge = picked ? COUNTER.selectedStroke : PALETTE.ink;
  const at = { x: -wide / 2, y, width: wide, height: wide };
  return el('g', {}, [
    el('path', { d: `M-6 ${y + wide} L0 ${y + wide + 8} L6 ${y + wide} Z`, fill: edge }),
    el('rect', { ...at, rx: 3, fill: PALETTE.leader }), el('use', { href: `#${portraitId(unit.id, 'chip')}`, ...at }),
    el('rect', { ...at, rx: 3, fill: 'none', stroke: PALETTE.paper, 'stroke-width': 5 }),
    el('rect', { x: at.x - 2, y: y - 2, width: wide + 4, height: wide + 4, rx: 4, fill: 'none', stroke: edge, 'stroke-width': 2.4 }),
  ]);
}
