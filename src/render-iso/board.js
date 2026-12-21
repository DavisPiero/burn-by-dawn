// The isometric board (ART-ISO.md, ROADMAP.md phases I1 to I7): the same board
// as src/render/board.js, drawn as a lit 3D model by Three.js, with a
// transparent SVG sheet over it for everything lettered or worn as a marker.
// Reads (state, view) and decides nothing (CLAUDE.md rule 7).
//
// Being built in phase I2. So far: the camera, the ground, the targets whole,
// the counters and their bases, and the mouse. The ground markings, the risk
// pips and the lettering are still to come, so it cannot be played yet.
//
// The contract (ART-ISO.md, The board contract) is every export below. A test
// (tests/board-contract.test.js) checks this board and the paper board both
// export the whole list, so neither can drift from it.

import * as THREE from '../../vendor/three.module.min.js';
import { boardPixelBounds, dropTimeline as paperDrop, diversionTimeline as paperDiversion } from '../render/board.js';
import { drawCounter, drawEnemy, el, hoverRing } from '../render/counters.js';
import { COUNTER } from '../render/theme.js';
import { createView } from './camera.js';
import { buildGround, groundHeight } from './ground.js';
import { NIGHT, cameraSetting, materialColour } from './kit.js';

export { boardAspect, canisterPopAt, pickDiversionLine } from '../render/board.js';

// One renderer for the page's life: a browser allows only a few, and a mission
// is set up again many times.
let renderer = null;

export function createBoard(container, map, handlers) {
  const bounds = boardPixelBounds(map); // the paper board's box, in its own units (ART-ISO.md, The camera)
  const sheet = { width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY };
  const view = createView(map, cameraSetting, sheet, groundHeight(map));

  renderer ??= new THREE.WebGLRenderer({ antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(NIGHT.sky).multiplyScalar(0.4);
  scene.add(...lights(view));
  const { land, targets } = buildGround(map, view);
  const pieces = new THREE.Group();
  scene.add(land, ...targets.values(), pieces);

  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;position:absolute;inset:0;width:100%;height:100%';
  const svg = el('svg', { viewBox: `0 0 ${sheet.width} ${sheet.height}`, id: 'iso-sheet' });
  svg.style.cssText = 'display:block;position:absolute;inset:0;width:100%;height:100%;cursor:default';
  const counters = el('g', { 'pointer-events': 'none' });
  svg.appendChild(counters);
  const stage = document.createElement('div');
  stage.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden';
  stage.append(canvas, svg);
  container.replaceChildren(stage);

  const layers = { map, handlers, sheet, board: view, scene, pieces, targets, svg, counters, over: null };

  // The mouse means the ground hex under it (ART-ISO.md, How the overlays read).
  svg.addEventListener('mousemove', (event) => {
    const at = hexAtEvent(layers, event);
    const key = at && `${at.q},${at.r}`;
    if (key === layers.over) return;
    layers.over = key;
    svg.style.cursor = at ? 'pointer' : 'default';
    if (at) handlers.onHexHover(at.q, at.r);
    else handlers.onHexLeave();
  });
  svg.addEventListener('mouseleave', () => {
    layers.over = null;
    handlers.onHexLeave();
  });
  svg.addEventListener('click', (event) => {
    const at = hexAtEvent(layers, event);
    if (at) handlers.onHexClick(at.q, at.r);
  });
  svg.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    handlers.onCancel?.();
  });

  layers.resize = new ResizeObserver(() => {
    if (!svg.isConnected) return layers.resize.disconnect(); // another board has the frame now
    fit(layers);
    draw(layers);
  });
  layers.resize.observe(stage);
  fit(layers);
  return layers;
}

/** The moon in the north-west, casting the one set of shadows, and a soft light of the sky's that casts none. */
function lights(view) {
  const moon = new THREE.DirectionalLight(NIGHT.moon, NIGHT.moonStrength);
  const up = (NIGHT.moonHeight * Math.PI) / 180, from = (NIGHT.moonFrom * Math.PI) / 180;
  moon.position.set(Math.sin(from) * Math.cos(up) * 90, Math.sin(up) * 90, -Math.cos(from) * Math.cos(up) * 90);
  moon.castShadow = true;
  moon.shadow.mapSize.set(4096, 4096);
  const reach = Math.max(...view.cells.map((c) => Math.hypot(c.x, c.z))) + 6;
  Object.assign(moon.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 220 });
  moon.shadow.normalBias = 0.08;
  moon.shadow.radius = 3;
  return [moon, new THREE.HemisphereLight(NIGHT.skyLight, NIGHT.groundLight, NIGHT.fill)];
}

/** The picture at the frame's size, sharp on a fine screen. */
function fit(layers) {
  const box = layers.svg.parentNode;
  if (!box.clientWidth || !box.clientHeight) return;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(box.clientWidth, box.clientHeight, false);
}

/** Drawn only when something has changed: a still board costs nothing. */
function draw(layers) {
  renderer.render(layers.scene, layers.board.camera);
}

export function renderPieces(layers, state, view) {
  layers.counters.replaceChildren();
  layers.pieces.clear();

  const standing = [
    ...state.enemies.map((enemy) => ({ piece: enemy, enemy })),
    ...state.units.map((unit, i) => ({ piece: unit, unit, number: i + 1 })).filter(({ unit }) => unit.landed && !unit.dead && !unit.out),
  ];
  // From the back row to the front, so a nearer man stands before a farther one.
  standing.sort((a, b) => a.piece.r - b.piece.r || a.piece.q - b.piece.q);
  for (const { piece, enemy, unit, number } of standing) {
    const { foot, scale } = placeOf(layers, piece);
    // The counter stands upright on its base, facing the player.
    const mover = el('g', { transform: `translate(${foot.x}, ${foot.y}) scale(${scale})` });
    const center = { x: 0, y: -COUNTER.drawn / 2 };
    if (enemy) {
      // His facing is the paper counter's wedge, outside the counter: on the ground it was hidden behind him when he looked north.
      mover.appendChild(drawEnemy(enemy, layers.map, enemy.id === view.hoverEnemy?.id, view.hearsIds?.has(enemy.id), null, { center }));
    } else {
      const counter = drawCounter(unit, number, layers.map, unit.id === state.selectedUnitId, center);
      if (unit.id === view.hoverManId && unit.id !== state.selectedUnitId) hoverRing(counter);
      mover.appendChild(counter);
    }
    layers.counters.appendChild(mover);
    layers.pieces.add(base(layers, piece, enemy ? 'rimred' : unit.role === 'leader' ? 'rimblue' : 'rimgreen'));
  }
  draw(layers);
}

/** Where a piece's counter stands on the sheet, and its size there: a fixed share of the hex, so the far rows' are a little smaller. */
function placeOf(layers, { q, r }) {
  const g = layers.board.ground(q, r);
  const { width } = layers.board.hexOnSheet(q, r);
  return { foot: layers.board.toSheet(g.x, g.y + BASE.high, g.z + 0.5), scale: (width * cameraSetting.counter) / COUNTER.drawn };
}

// --- bases ----------------------------------------------------------------------

const BASE = { radius: 1.75, high: 0.22 };
const DISC = new THREE.CylinderGeometry(BASE.radius, BASE.radius + 0.08, BASE.high, 28);
const rims = new Map();

/** The disc a piece stands on, its rim saying whose he is. */
function base(layers, { q, r }, rim) {
  if (!rims.has(rim)) {
    const colour = materialColour(rim);
    rims.set(rim, new THREE.MeshLambertMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.25 }));
  }
  const g = layers.board.ground(q, r);
  const group = new THREE.Group();
  group.position.set(g.x, g.y, g.z);
  const disc = new THREE.Mesh(DISC, rims.get(rim));
  disc.position.y = BASE.high / 2;
  disc.castShadow = disc.receiveShadow = true;
  group.add(disc);
  return group;
}

// --- the rest of the contract -----------------------------------------------------

export function paintPlaces() {}

/** The paper board's flat ground colour has no counterpart here. */
export function paintClearHexes() {}

/** Nothing is remembered between draws yet; the last mission's ground is given back. */
export function resetBoardMemory(layers) {
  layers.scene.traverse((node) => {
    if (node.geometry && node.geometry !== DISC) node.geometry.dispose();
  });
}

/** Until the aircraft and canopies are drawn (I3) nothing is waited for: the men are simply down. */
export function dropTimeline(map, show) {
  const line = paperDrop(map, show);
  const down = (times) => new Map([...times].map(([id, t]) => [id, { ...t, jumpAt: 0, landAt: 0 }]));
  return { ...line, byUnit: down(line.byUnit), byCanister: down(line.byCanister), length: 0 };
}

export function diversionTimeline(map, fly) {
  return { ...paperDiversion(map, fly), length: 0 };
}

export function hexToScreen(layers, q, r) {
  if (!layers?.svg?.isConnected) return null;
  const box = layers.svg.getBoundingClientRect();
  const p = layers.board.hexOnSheet(q, r);
  return { x: box.left + (p.x / layers.sheet.width) * box.width, y: box.top + (p.y / layers.sheet.height) * box.height };
}

export function hexAtEvent(layers, event) {
  if (!layers?.svg?.isConnected || !layers.svg.contains(event?.target)) return null;
  const box = layers.svg.getBoundingClientRect();
  return layers.board.hexAt(((event.clientX - box.left) / box.width) * layers.sheet.width, ((event.clientY - box.top) / box.height) * layers.sheet.height);
}
