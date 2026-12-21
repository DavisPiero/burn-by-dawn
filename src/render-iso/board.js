// The isometric board (ART-ISO.md, ROADMAP.md phases I1 to I7): the same board
// as src/render/board.js, drawn as a lit 3D model by Three.js, with a
// transparent SVG sheet over it for everything lettered or worn as a marker.
// Reads (state, view) and decides nothing (CLAUDE.md rule 7).
//
// In I2 it is a grey-box: plain blocks, no shows but men, enemies and the
// train on their way. What each field of the view becomes, and in which
// phase, is ART-ISO.md's parity table.
//
// The sheet's outlines, pips, names and markers are drawn by the paper board's
// own functions, which ask `layers` where a hex is (`at`, `corner`, `edges`)
// and lay colour through it (`fill`), so the two boards cannot drift.
//
// The contract (ART-ISO.md, The board contract) is every export below. A test
// (tests/board-contract.test.js) checks this board and the paper board both
// export the whole list.

import * as THREE from '../../vendor/three.module.min.js';
import { hexCorners } from '../hex.js';
import {
  boardPixelBounds, diversionTimeline as paperDiversion, drawAreaEdge, drawDeath, drawDrop, drawDropCue, drawOnGround, drawParachute, drawPlaces, drawPlan, drawRisk,
  drawRoute, drawSelectCue, drawSites, drawTargets, drawWatch, dropTimeline as paperDrop, markEnemy, markMan, recallTrain, recallTravel, trainJourney,
} from '../render/board.js';
import { drawCounter, drawEnemy, el } from '../render/counters.js';
import { COUNTER, GARRISON_SHOW, KNIFE_SPLAT, MARKER, MOTION, PALETTE, PATH, SELECTION, TRAIN, VISION } from '../render/theme.js';
import { HEX, createView } from './camera.js';
import { Decals } from './decals.js';
import { buildGround, groundHeight } from './ground.js';
import { Baker, NIGHT, TORCH, cameraSetting, materialColour } from './kit.js';

export { boardAspect, canisterPopAt, pickDiversionLine } from '../render/board.js';

// No WebGL, no iso board: said here, as the module loads, so the game stays on
// paper (main.js, boardForSkin) rather than finding out with a board half made.
if (typeof document !== 'undefined' && !document.createElement('canvas').getContext('webgl2')) throw new Error('This browser cannot draw 3D (no WebGL 2).');

// One renderer for the page's life: a browser allows only a few, and a mission
// is set up again many times.
let renderer = null;

const SHEET = ['places', 'sites', 'reachable', 'routes', 'path', 'chutes', 'highlight', 'counters', 'tokens', 'risk', 'effects'];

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
  const pieces = new THREE.Group(), cars = new THREE.Group();
  const decals = new Decals(view);
  scene.add(land, decals.group, pieces, cars);
  for (const { whole, wreck } of targets.values()) scene.add(whole, wreck);

  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;position:absolute;inset:0;width:100%;height:100%';
  const svg = el('svg', { viewBox: `0 0 ${sheet.width} ${sheet.height}`, id: 'iso-sheet' });
  svg.style.cssText = 'display:block;position:absolute;inset:0;width:100%;height:100%;cursor:default';
  const stage = document.createElement('div');
  stage.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden';
  stage.append(canvas, svg);
  container.replaceChildren(stage);

  const corners = hexCorners(HEX);
  const layers = {
    map, handlers, sheet, scene, pieces, cars, targets, decals, svg, board: view,
    // What the paper board's functions ask for.
    corners: hexCorners(map.hexSize),
    at: (q, r) => view.onSheet(q, r),
    corner: (q, r, i, inset = 1) => view.onSheet(q, r, corners[i].x * inset, corners[i].y * inset),
    edges: { left: 0, right: sheet.width, top: 0, bottom: sheet.height },
    fill: (area, opacity, colour) => decals.fill(area.values(), colour, opacity * FILL),
    /** The middle of the counter that stands in a hex. */
    standing: (h) => {
      const { foot, scale } = placeOf(layers, h);
      return { x: foot.x, y: foot.y - (COUNTER.drawn / 2) * scale };
    },
    over: null, counterBoxes: [], moving: [], frame: null,
  };
  for (const name of SHEET) svg.appendChild(layers[name] = el('g', { 'pointer-events': 'none' }));
  resetBoardMemory(layers);
  listen(layers);

  layers.resize = new ResizeObserver(() => {
    if (!svg.isConnected) return layers.resize.disconnect(); // another board has the frame now
    fit(layers);
    draw(layers);
  });
  layers.resize.observe(stage);
  fit(layers);
  return layers;
}

/** The mouse means the hex under it (ART-ISO.md, How the overlays read); a marker or a run's name has its own handlers. */
function listen(layers) {
  const { svg, handlers } = layers;
  const own = (event) => event.target.closest?.('[pointer-events="all"]');
  svg.addEventListener('mousemove', (event) => {
    if (own(event) && !event.target.dataset.q) return;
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
    if (own(event)) return;
    const at = hexAtEvent(layers, event);
    if (at) handlers.onHexClick(at.q, at.r);
  });
  svg.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    handlers.onCancel?.();
  });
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

// --- drawing the state ------------------------------------------------------------

export function renderPieces(layers, state, view) {
  for (const name of SHEET) if (name !== 'places') layers[name].replaceChildren();
  layers.decals.clear();
  layers.pieces.clear();
  layers.cars.clear();
  layers.moving = [];
  const now = performance.now();

  for (const objective of state.objectives) {
    const target = layers.targets.get(objective.id);
    if (!target) continue;
    target.whole.visible = !objective.destroyed;
    target.wreck.visible = Boolean(objective.destroyed);
  }

  drawTorches(layers, view);
  // The names' nudges are measured for the paper board, and the iso board starts from the hex (ART-ISO.md).
  drawSites(layers, state, { ...view, labels: null });
  const runNames = view.drop ? drawDrop(layers, view.drop) : [];
  if (view.reachable) drawRange(layers, view.reachable, view.dangerWash);
  for (const route of view.routes) drawRoute(layers, route);
  if (view.targets) drawTargets(layers, view.targets);
  if (view.plan && !view.planHidden) {
    drawPlan(layers, view.plan, view.risk);
    if (view.risk) drawRisk(layers, view.plan, view.risk, { enemies: state.enemies, cover: view.coverAt, now });
  }

  for (const chute of state.parachutes) drawParachute(layers, chute);
  for (const body of state.bodies) {
    if (body.knifed) drawOnGround(layers, 'effect-blood-splat', body, -1, KNIFE_SPLAT.stainSize, KNIFE_SPLAT.stainOffset, { opacity: KNIFE_SPLAT.stainOpacity });
    drawOnGround(layers, body.enemyId ? 'marker-body-enemy' : 'marker-body', body, -1, MARKER.bodySize, MARKER.bodyOffset);
  }
  for (const charge of state.droppedCharges) drawOnGround(layers, 'marker-charge', charge, 1);
  for (const enemy of state.enemies) if (enemy.watching) drawWatch(layers, enemy);
  if (state.selectedHex) {
    const { q, r } = state.selectedHex;
    layers.highlight.appendChild(el('polygon', {
      points: layers.corners.map((_, i) => layers.corner(q, r, i)).map((c) => `${c.x},${c.y}`).join(' '), fill: 'none', stroke: SELECTION.stroke, 'stroke-width': SELECTION.strokeWidth,
    }));
  }

  drawTrain(layers, view.train, now);
  drawStanding(layers, state, view, now);

  if (view.aim) {
    const p = layers.standing(view.aim), size = layers.map.hexSize * MARKER.aimScale;
    layers.tokens.appendChild(el('use', { href: `#marker-${view.aim.icon ?? 'aim'}${view.aim.ok ? '' : '-no'}`, x: p.x - size / 2, y: p.y - size / 2, width: size, height: size }));
  }
  if (view.dropCue && runNames.length) drawDropCue(layers, view.dropCue, runNames, view.dropCueAt, now);
  else layers.runRingsSince = null;
  // Round each man's counter, not the ground at his feet.
  if (view.selectCue) drawSelectCue({ ...layers, at: (q, r) => layers.standing({ q, r }) }, state, now);

  step(layers);
}

/** What the garrison sees: torch yellow on exactly those hexes (rule 3: light never lies), edged where each man's sight ends. */
function drawTorches(layers, view) {
  const all = new Map();
  for (const seen of view.visionById.values()) for (const [key, hex] of seen) all.set(key, hex);
  layers.decals.fill(all.values(), TORCH.colour, TORCH.opacity);
  drawAreaEdge(layers, layers.sites, all, [[TORCH.colour, TORCH.edgeWidth]], { opacity: TORCH.edgeOpacity });
  const mine = view.hoverEnemy && view.visionById.get(view.hoverEnemy.id);
  if (!mine) return;
  layers.decals.fill(mine.values(), TORCH.colour, TORCH.hoverOpacity);
  drawAreaEdge(layers, layers.reachable, mine, [[PALETTE.ink, TORCH.hoverEdgeWidth + 3], [TORCH.colour, TORCH.hoverEdgeWidth]]);
  // Next turn's, dashed: his readout names it.
  if (view.hoverEnemyNextArea) {
    drawAreaEdge(layers, layers.reachable, view.hoverEnemyNextArea, [[VISION.edgeCasing, VISION.edgeCasingWidth]]);
    drawAreaEdge(layers, layers.reachable, view.hoverEnemyNextArea, [[VISION.nextEdge, VISION.nextEdgeWidth]], { 'stroke-dasharray': VISION.nextDash });
  }
}

/** Where he can go, and what going there would do (the danger wash). */
function drawRange(layers, reachable, wash) {
  const by = { move: [], danger: [], clear: [] };
  for (const [key, hex] of reachable) {
    if (hex.cost === 0) continue;
    const kind = wash?.get(key);
    by[kind === 'spotted' || kind === 'shot' ? 'danger' : kind === 'clear' ? 'clear' : 'move'].push(hex);
  }
  layers.decals.fill(by.move, PATH.reachableFill, RANGE.move);
  layers.decals.fill(by.danger, PATH.dangerFill, RANGE.danger);
  layers.decals.fill(by.clear, PATH.clearFill, RANGE.clear);
  drawAreaEdge(layers, layers.reachable, reachable, [[PATH.reachableEdgeCasing, PATH.reachableEdgeCasingWidth]]);
  drawAreaEdge(layers, layers.reachable, reachable, [[PATH.reachableEdge, PATH.reachableEdgeWidth]]);
}

// Stronger than on paper: the ground is darker than the page.
const FILL = 2;
const RANGE = { move: 0.55, danger: 0.46, clear: 0.55 };

// --- men and enemies --------------------------------------------------------------

function drawStanding(layers, state, view, now) {
  const standing = state.enemies.map((enemy) => ({ piece: enemy, enemy }));
  state.units.forEach((unit, i) => {
    const key = `unit:${unit.id}`;
    if (unit.landed && !unit.dead && !unit.out) {
      standing.push({ piece: unit, unit, number: i + 1 });
      return;
    }
    // Drawn alive last time and dead now: he has just been killed.
    if (unit.dead && layers.motion.has(key)) layers.deaths.set(unit.id, { since: now, q: unit.q, r: unit.r });
    if (unit.dead) drawDeath(layers, unit, i + 1, now);
    layers.motion.delete(key);
  });
  // From the back row to the front, so a nearer man stands before a farther
  // one; but the man picked stands over them all, and the one under the mouse
  // over him, so a face or a name half hidden can always be read.
  const over = ({ piece, enemy, unit }) => (enemy ? enemy.id === view.hoverEnemy?.id : unit.id === view.hoverManId) ? 2 : unit && piece.id === state.selectedUnitId ? 1 : 0;
  standing.sort((a, b) => over(a) - over(b) || a.piece.r - b.piece.r || a.piece.q - b.piece.q);

  layers.counterBoxes = [];
  for (const { piece, enemy, unit, number } of standing) {
    // The counter stands upright on its base, facing the player. His facing is
    // the paper counter's wedge, beside the counter: on the ground it was
    // hidden behind him when he looked north.
    const center = { x: 0, y: -COUNTER.drawn / 2 };
    const counter = enemy
      ? drawEnemy(enemy, layers.map, enemy.id === view.hoverEnemy?.id, view.hearsIds?.has(enemy.id), view.nextFacing?.get(enemy.id), { center })
      : drawCounter(unit, number, layers.map, unit.id === state.selectedUnitId, center);
    if (enemy) markEnemy(layers, counter, enemy, view, now);
    else markMan(layers, counter, unit, state, view);
    const mover = el('g', {});
    mover.appendChild(counter);
    layers.counters.appendChild(mover);
    const disc = base(enemy ? 'rimred' : unit.role === 'leader' ? 'rimblue' : 'rimgreen');
    layers.pieces.add(disc);
    const { foot, scale } = placeOf(layers, piece);
    const size = COUNTER.drawn * scale;
    layers.counterBoxes.unshift({ q: piece.q, r: piece.r, x: foot.x - size / 2, y: foot.y - size, size });

    const put = (g) => {
      const at = placeAt(layers, g);
      mover.setAttribute('transform', `translate(${at.foot.x.toFixed(2)}, ${at.foot.y.toFixed(2)}) scale(${at.scale.toFixed(4)})`);
      disc.position.set(g.x, g.y + BASE.high / 2, g.z);
    };
    put(layers.board.ground(piece.q, piece.r));
    const journey = enemy
      ? recallTravel(layers, enemy, now, `enemy:${enemy.id}`, enemy.walked, view.garrisonShow?.msPerHex ?? GARRISON_SHOW.msPerHex.calm)
      : recallTravel(layers, unit, now, `unit:${unit.id}`, unit.trail, MOTION.travelMsPerHex);
    if (journey) {
      const path = journey.path.map((h) => layers.board.ground(h.q, h.r));
      layers.moving.push({ since: now - journey.elapsed, ms: journey.duration, put: (share) => put(along(path, share)) });
    }
  }
}

/** The point `share` (0 to 1) of the way along a path of evenly timed steps. */
function along(path, share) {
  const at = Math.min(path.length - 1, Math.max(0, share * (path.length - 1)));
  const a = path[Math.floor(at)], b = path[Math.min(path.length - 1, Math.floor(at) + 1)], k = at % 1;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
}

/** Move whatever is on its way to where it has got to, draw, and come back next frame while anything still is. */
function step(layers) {
  cancelAnimationFrame(layers.frame);
  const now = performance.now();
  layers.moving = layers.moving.filter((m) => {
    m.put(Math.min(1, (now - m.since) / m.ms));
    return now - m.since < m.ms;
  });
  draw(layers);
  if (layers.moving.length && layers.svg.isConnected) layers.frame = requestAnimationFrame(() => step(layers));
}

/** Where a piece's counter stands on the sheet, and its size there: a fixed share of the hex, so the far rows' are a little smaller. */
function placeAt(layers, g) {
  const half = (HEX * Math.sqrt(3)) / 2, { toSheet } = layers.board;
  const width = toSheet(g.x + half, g.y, g.z).x - toSheet(g.x - half, g.y, g.z).x;
  return { foot: toSheet(g.x, g.y + BASE.high, g.z + 0.5), scale: (width * cameraSetting.counter) / COUNTER.drawn };
}

function placeOf(layers, { q, r }) {
  return placeAt(layers, layers.board.ground(q, r));
}

const BASE = { radius: 1.75, high: 0.22 };
const DISC = new THREE.CylinderGeometry(BASE.radius, BASE.radius + 0.08, BASE.high, 28);
const rims = new Map();

/** The disc a piece stands on, its rim saying whose he is. */
function base(rim) {
  if (!rims.has(rim)) {
    const colour = materialColour(rim);
    rims.set(rim, new THREE.MeshLambertMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.25 }));
  }
  const disc = new THREE.Mesh(DISC, rims.get(rim));
  disc.castShadow = disc.receiveShadow = true;
  return disc;
}

// --- the goods train --------------------------------------------------------------

const RAILHEAD = 0.36; // metres, the top of the rails
const stock = new Map();

/** An engine or a wagon, baked once: every car is a copy of it. */
function car(id) {
  if (!stock.has(id)) {
    const baker = new Baker();
    baker.model(id, { x: 0, y: 0, z: 0 });
    stock.set(id, baker.mesh());
  }
  return stock.get(id).clone();
}

/** The train, a car to a hex, running on between turns as the paper board times it (I6 gives it steam). */
function drawTrain(layers, train, now) {
  recallTrain(layers, train, now);
  const { shown, since, from } = layers.train;
  if (!shown) return;
  const journey = trainJourney({ ...layers.map, hexSize: HEX }, shown, from);
  const running = journey.ms > 0 && now - since < journey.ms;
  if (!running && !train) {
    layers.train = { last: null, shown: null };
    return;
  }
  const middle = layers.board.ground(0, 0);
  journey.cars.forEach(({ index, path }, k) => {
    const end = path.at(-1);
    if (!end.on && !(running && path.some((p) => p.on))) return;
    const model = car(index === shown.head ? 'engine' : 'wagon');
    layers.cars.add(model);
    const put = (share) => {
      const at = Math.min(path.length - 1, share * (path.length - 1)), i = Math.floor(at), t = at - i;
      const a = path[i], b = path[Math.min(path.length - 1, i + 1)];
      const ways = { x: a.along.x + (b.along.x - a.along.x) * t, y: a.along.y + (b.along.y - a.along.y) * t };
      model.position.set(middle.x + a.x + (b.x - a.x) * t, RAILHEAD, middle.z + a.y + (b.y - a.y) * t);
      model.rotation.set(0, -Math.atan2(ways.y, ways.x), 0);
      model.visible = (t < 0.5 ? a : b).on;
      if (shown.status === 'wrecked' && share >= 1) {
        // Wrecked, each car is thrown off the line a different way; one over the water lies in it.
        const sunk = shown.cars.find((c) => c.index === index)?.sunk;
        model.rotation.y += (TRAIN.wreckAngles[k % TRAIN.wreckAngles.length] * Math.PI) / 180;
        model.rotation.x = k % 2 ? 0.5 : -0.4;
        model.position.y = sunk ? -1.5 : 0.1;
      }
    };
    put(running ? 0 : 1);
    if (running) layers.moving.push({ since, ms: journey.ms, put });
  });
}

// --- the rest of the contract -----------------------------------------------------

/** The places' names, on the sheet from their hexes: the paper board's nudges are measured for paper. */
export function paintPlaces(layers) {
  if (layers.places.firstChild) return;
  drawPlaces(layers.places, layers.map, null, layers.at);
}

/** The paper board's flat ground colour has no counterpart here. */
export function paintClearHexes() {}

export function resetBoardMemory(layers) {
  cancelAnimationFrame(layers.frame);
  layers.motion = new Map();
  layers.deaths = new Map();
  layers.train = undefined;
  layers.cueSince = {};
  layers.runRingsSince = null;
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
  const p = layers.at(q, r);
  return { x: box.left + (p.x / layers.sheet.width) * box.width, y: box.top + (p.y / layers.sheet.height) * box.height };
}

/** The hex a mouse event means: the piece whose counter or marker it is on, or the ground hex under it. */
export function hexAtEvent(layers, event) {
  if (!layers?.svg?.isConnected || !layers.svg.contains(event?.target)) return null;
  const marked = event.target.closest?.('[data-q][data-r]');
  if (marked) return { q: Number(marked.dataset.q), r: Number(marked.dataset.r) };
  const box = layers.svg.getBoundingClientRect();
  const x = ((event.clientX - box.left) / box.width) * layers.sheet.width, y = ((event.clientY - box.top) / box.height) * layers.sheet.height;
  const piece = layers.counterBoxes.find((c) => x >= c.x && x <= c.x + c.size && y >= c.y && y <= c.y + c.size);
  return piece ? { q: piece.q, r: piece.r } : layers.board.hexAt(x, y);
}
