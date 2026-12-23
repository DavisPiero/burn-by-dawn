// The isometric board (ART-ISO.md, ROADMAP.md phases I1 to I7): the same board
// as src/render/board.js, drawn as a lit 3D model by Three.js, with a
// transparent SVG sheet over it for everything lettered or worn as a marker.
// Reads (state, view) and decides nothing (CLAUDE.md rule 7).
//
// Its land is grown from the map (land.js, leaves.js) since I5; what stands on it is still plain blocks. It stands in the night's light (light.js, water.js, finish.js), or, with
// `?light=plain`, in I2's still, even one: kept, the operator's. What each field of the view becomes, and in which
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
  appear, boardAspect as paperAspect, boardPixelBounds, chuteCorner, diversionTimeline, drawAreaEdge, drawBlasts, drawBloodSpreading, drawChargeCue, drawChargeNote, drawContact, drawDeath, drawDrop, drawDropCue,
  drawGetClear, drawGhost, drawHeard, drawHighlight, drawHintRings, drawManNote, drawNoise, drawOnGround, drawParachute, drawPlaces, drawPlan, drawPowerCut, drawReachEdges,
  drawRisk, drawRoute, drawScorches, drawSelectCue, drawShot, drawSites, drawSpeech, drawTargetRings, drawTargets, drawThrow, drawWatch, dropTimeline, markEnemy, markMan,
  recallTrain, recallTravel, trainJourney,
} from '../render/board.js';
import { counterPlace, drawCounter, drawEnemy, el } from '../render/counters.js';
import { COUNTER, CUE, GARRISON_SHOW, KNIFE_SPLAT, MARKER, MOTION, PALETTE, PATH, PLACE, SELECTION, SHOT, TRAIN, VISION } from '../render/theme.js';
import { HEX, createView } from './camera.js';
import { Decals } from './decals.js';
import { buildGround, groundHeight, landOf } from './ground.js';
import { GRASS_LAYER, thinLeaves } from './leaves.js';
import { Baker, LIGHT, NIGHT, PLAIN, TORCH, cameraSetting, lampsOf, lying, materialColour, noteAt, painted, stampAt } from './kit.js';
import { createFinish } from './finish.js';
import { createLight } from './light.js';
import { flyDrop, flyGhosts, flyPast } from './shows.js';
import { FORWARD, TOUCH, enemyPlate, faint, fallen, figure, hangMarks, manPlate, spreadAt, turnAlong, turnOf } from './men.js';
import { buildMarks } from './marks.js';
import { buildWater } from './water.js';

export { canisterPopAt, diversionTimeline, dropTimeline, pickDiversionLine } from '../render/board.js';

// No WebGL, no iso board: said here, as the module loads, so the game stays on
// paper (main.js, boardForSkin) rather than finding out with a board half made.
if (typeof document !== 'undefined' && !document.createElement('canvas').getContext('webgl2')) throw new Error('This browser cannot draw 3D (no WebGL 2).');

// One renderer for the page's life: a browser allows only a few, and a mission
// is set up again many times.
let renderer = null;
let finish = null;
let last = null; // the board before, to be cleared away when another is made

const SHEET = ['places', 'scorch', 'sites', 'reachable', 'routes', 'path', 'chutes', 'highlight', 'counters', 'tokens', 'risk', 'effects', 'speech'];

export function createBoard(container, map, handlers) {
  const sheet = sheetIn(map, container.clientWidth, container.clientHeight);
  const shape = landOf(map);
  const view = createView(map, cameraSetting, sheet, groundHeight(map), shape && ((x, z) => shape.surface(x, z)));
  view.shown.layers.enable(GRASS_LAYER);

  renderer ??= new THREE.WebGLRenderer({ antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // drawn again only when something that casts one has moved (draw)
  if (!PLAIN) finish ??= createFinish(renderer);
  if (last) discard(last);
  const scene = new THREE.Scene();
  const { land, targets, tall, water: wet, spills, discard: clearLand } = buildGround(map, view, shape);
  const water = PLAIN ? null : buildWater(wet);
  const night = PLAIN ? null : createLight(view, scene, { water, spills });
  if (PLAIN) {
    scene.background = new THREE.Color(NIGHT.sky).multiplyScalar(0.4);
    scene.add(...lights(view));
  } else scene.add(night.group, water.group);
  const pieces = new THREE.Group(), cars = new THREE.Group(), sky = new THREE.Group();
  const decals = new Decals(view);
  const marks = PLAIN ? null : buildMarks(map, view, targets);
  if (marks) scene.add(marks.group);
  scene.add(land, pieces, cars, sky);
  // In the lit look the colour laid on the ground is drawn after the film finish, which must not change it.
  const overlay = PLAIN ? scene : new THREE.Scene();
  const rings = new THREE.Group(); // round the men's bases
  overlay.add(decals.group, rings);
  for (const t of tall) {
    t.before = view.hiddenBy(t.q, t.r, t.high);
    scene.add(t.mesh);
  }
  for (const { whole, wreck, hurt } of targets.values()) scene.add(whole, wreck, ...(hurt ? [hurt] : []));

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
    map, handlers, sheet, clearLand, scene, overlay, night, water, pieces, cars, sky, tall, targets, marks, decals, rings, svg, stage, board: view,
    // What the paper board's functions ask for.
    corners: hexCorners(map.hexSize),
    at: (q, r) => view.onSheet(q, r),
    corner: (q, r, i, inset = 1) => view.onSheet(q, r, corners[i].x * inset, corners[i].y * inset),
    get edges() { return { left: 0, right: sheet.width, top: 0, bottom: sheet.height }; },
    fill: (area, opacity, colour) => decals.fill(area.values(), colour, opacity * FILL),
    // A ring on the ground, seen from this height: its height over its width.
    flat: Math.sin((cameraSetting.elevation * Math.PI) / 180),
    /** The middle of the man, or of the counter, that stands in a hex. */
    standing: (h) => {
      const { foot, scale } = placeOf(layers, h);
      return { x: foot.x, y: foot.y - (PLAIN ? COUNTER.drawn / 2 : MIDDLE) * scale };
    },
    stampShift: (id) => stampAt(map, id),
    // The paper board's flash and smoke are light and fire here, and its shots are drawn larger.
    lit: !PLAIN, loud: PLAIN ? 1 : LIGHT.shot.scale,
    over: null, counterBoxes: [], moving: [], frame: null,
  };
  for (const name of SHEET) svg.appendChild(layers[name] = el('g', { 'pointer-events': 'none' }));
  resetBoardMemory(layers);
  listen(layers);

  layers.resize = new ResizeObserver(() => {
    if (!svg.isConnected) return layers.resize.disconnect(); // another board has the frame now
    if (reframe(layers) && layers.lastDrawn) renderPieces(layers, ...layers.lastDrawn);
    fit(layers);
    draw(layers);
  });
  layers.resize.observe(stage);
  fit(layers);
  last = layers;
  return layers;
}

/**
 * The sheet for a frame of this many pixels, in the paper board's own units
 * (ART-ISO.md, The camera): as tall as the paper board's, so the lettering is
 * the size it is on paper, and as wide as the frame is for its height. The
 * paper board's own box where the frame is that shape, but for a pixel's rounding.
 */
function sheetIn(map, across, down) {
  const b = boardPixelBounds(map), width = b.maxX - b.minX, height = b.maxY - b.minY;
  return across > (down * width) / height + 2 ? { width: (height * across) / down, height } : { width, height };
}

/** If the frame has changed its shape, the map is framed again in it. What is on the sheet must then be drawn again: says whether. */
function reframe(layers) {
  const { stage, sheet, board, svg } = layers;
  if (!stage.clientWidth || !stage.clientHeight) return false;
  const now = sheetIn(layers.map, stage.clientWidth, stage.clientHeight);
  if (Math.abs(now.width - sheet.width) < 0.01) return false;
  board.reframe(now);
  const w = board.window;
  svg.setAttribute('viewBox', `${w.x} ${w.y} ${w.width} ${w.height}`);
  layers.places.replaceChildren();
  paintPlaces(layers);
  return true;
}

const DRAG = 5; // pixels the mouse moves before a press is a drag

/** Where the mouse is on the sheet, and at what share across and down the frame. */
function sheetPoint(layers, event) {
  const box = layers.svg.getBoundingClientRect(), w = layers.board.window;
  const across = (event.clientX - box.left) / box.width, down = (event.clientY - box.top) / box.height;
  return { x: w.x + across * w.width, y: w.y + down * w.height, across, down };
}

/** Look nearer or farther (camera.js look), the sheet and the picture together. */
function look(layers, ...at) {
  layers.board.look(...at);
  const w = layers.board.window;
  layers.svg.setAttribute('viewBox', `${w.x} ${w.y} ${w.width} ${w.height}`);
  if (!layers.moving.length) draw(layers, false);
}

/** The mouse means the hex under it (ART-ISO.md, How the overlays read); a marker or a run's name has its own handlers. */
function listen(layers) {
  const { svg, handlers } = layers;
  const own = (event) => event.target.closest?.('[pointer-events="all"]');
  const hover = (event) => {
    if (layers.drag?.moved) return;
    if (own(event) && !event.target.dataset.q) return;
    const at = hexAtEvent(layers, event);
    const key = at && `${at.q},${at.r}`;
    if (key === layers.over) return;
    layers.over = key;
    svg.style.cursor = at ? 'pointer' : 'default';
    if (at) handlers.onHexHover(at.q, at.r);
    else handlers.onHexLeave();
  };
  svg.addEventListener('mousemove', hover);
  svg.addEventListener('mouseleave', () => {
    layers.over = null;
    handlers.onHexLeave();
  });
  // The wheel (or two fingers on a trackpad) brings the board nearer, about the mouse.
  svg.addEventListener('wheel', (event) => {
    event.preventDefault();
    const { board } = layers;
    const lines = event.deltaMode === 1 ? 33 : 1; // a wheel counted in lines, not pixels
    const zoom = board.zoom * 2 ** ((-event.deltaY * lines * (event.ctrlKey ? 5 : 1) * cameraSetting.wheel) / 100);
    const p = sheetPoint(layers, event);
    look(layers, zoom, p.x, p.y, p.across, p.down);
    hover(event);
  }, { passive: false });
  // Nearer, the board is dragged about; a press that hardly moves is a click still.
  svg.addEventListener('mousedown', (event) => {
    layers.dragged = false;
    // The middle button drags as the left does, wherever it is pressed, and is never a click; the browser's own scrolling by it is stopped.
    const { button } = event;
    if (button === 1) event.preventDefault();
    if (button > 1 || layers.drag || layers.board.zoom === 1) return;
    const p = sheetPoint(layers, event);
    layers.drag = { x: p.x, y: p.y, from: { x: event.clientX, y: event.clientY }, moved: false };
    const move = (now) => {
      const { drag } = layers;
      if (!drag.moved && Math.hypot(now.clientX - drag.from.x, now.clientY - drag.from.y) < DRAG) return;
      drag.moved = true;
      svg.style.cursor = 'grabbing';
      const at = sheetPoint(layers, now);
      look(layers, layers.board.zoom, drag.x, drag.y, at.across, at.down);
    };
    const up = (now) => {
      if (now.button !== button) return;
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      layers.dragged = button === 0 && layers.drag.moved;
      layers.drag = null;
      svg.style.cursor = 'pointer';
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });
  svg.addEventListener('click', (event) => {
    // The end of a drag is not a click, on a hex or on a marker.
    if (layers.dragged) event.stopPropagation();
    layers.dragged = false;
  }, true);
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
  const sharp = Math.min(layers.slow > 1 ? 1 : 2, window.devicePixelRatio || 1);
  renderer.setPixelRatio(sharp);
  renderer.setSize(box.clientWidth, box.clientHeight, false);
  finish?.size(box.clientWidth * sharp, box.clientHeight * sharp, sharp);
}

/** Drawn only when something has changed. In the lit look the water, fires and lamps always are. */
function draw(layers, shadows = true) {
  const turning = layers.night?.hour && layers.night.frame(performance.now());
  if (shadows || turning) renderer.shadowMap.needsUpdate = true;
  if (!layers.night) renderer.render(layers.scene, layers.board.shown);
  else if (layers.night.hour) {
    finish.hour(layers.night.hour);
    finish.draw(layers.scene, layers.overlay, layers.board.shown);
  }
}

/** Give back what a board that has gone was keeping on the graphics card. */
function discard(layers) {
  cancelAnimationFrame(layers.frame);
  layers.night?.discard();
  layers.water?.discard();
  layers.clearLand();
  layers.marks?.discard();
  for (const scene of new Set([layers.scene, layers.overlay])) scene.traverse((node) => {
    node.geometry?.dispose();
    if (node.isDirectionalLight) node.dispose();
  });
}

/** On a machine that cannot keep up the water's mirror goes, then the finest detail and half the leaves. Never brought back: it would only stutter again. */
function keepUp(layers, now) {
  const { gapMs, frames } = LIGHT.slow;
  const gap = now - (layers.ticked ?? now);
  layers.ticked = now;
  if (gap > 400 || (layers.slow ?? 0) > 1) return; // the window was hidden, or there is no more to give up
  layers.gaps = [...(layers.gaps ?? []), gap].slice(-frames);
  if (layers.gaps.length < frames || layers.gaps.reduce((s, g) => s + g, 0) / frames < gapMs) return;
  layers.slow = (layers.slow ?? 0) + 1;
  layers.gaps = [];
  layers.water.mirror(false);
  if (layers.slow > 1) thinLeaves(true);
  fit(layers);
}

// --- drawing the state ------------------------------------------------------------

export function renderPieces(layers, state, view) {
  reframe(layers); // the page may have been resized since, and its observer not have said so yet
  layers.lastDrawn = [state, view];
  for (const name of SHEET) if (name !== 'places') layers[name].replaceChildren();
  layers.decals.clear();
  layers.pieces.clear();
  layers.rings.clear();
  layers.cars.clear();
  for (const plane of layers.sky.children) plane.discard?.();
  layers.sky.clear();
  layers.moving = [];
  const now = performance.now();
  // A new turn, or the RAF's pass, is seen whole: nothing the garrison does happens out of the picture.
  const moment = `${state.turn}/${state.phase}/${view.flyShow?.since ?? ''}`;
  if (layers.moment !== moment) showWholeBoard(layers);
  layers.moment = moment;
  const show = view.dropShow ? dropTimeline(layers.map, view.dropShow) : null;
  const elapsed = show ? now - view.dropShow.since : 0;
  fadeTall(layers, state, view);

  for (const objective of state.objectives) {
    const target = layers.targets.get(objective.id);
    if (!target) continue;
    // Its line cut, not blown: it stands, with its windows dark.
    const stands = !objective.destroyed || Boolean(objective.cut);
    // One of the charges it takes has gone off: damaged, where there is a model of that.
    const hurt = Boolean(target.hurt) && stands && objective.detonated > 0;
    target.whole.visible = stands && !hurt;
    if (target.hurt) target.hurt.visible = hurt;
    target.whole.lamps(!objective.cut);
    target.wreck.visible = !stands;
  }

  if (layers.night) lightNight(layers, state, view, now);
  drawTorches(layers, view);
  // The names' nudges are measured for the paper board, and the iso board starts from the hex (ART-ISO.md).
  drawSites(layers, state, { ...view, labels: null });
  const runNames = view.drop ? drawDrop(layers, view.drop) : [];
  if (view.drop && !view.drop.runs.some((r) => r.selected)) flyGhosts(layers, view.drop.runs);
  if (layers.marks) layers.marks.show(state);
  else drawScorches(layers, state, layers.scorch);
  if (view.reachable) drawRange(layers, view.reachable, view.dangerWash);
  drawReachEdges(layers, view);
  for (const route of view.routes) drawRoute(layers, route);
  if (view.targets) drawTargets(layers, view.targets);
  if (view.throwPreview) drawThrow(layers, view.throwPreview);
  if (view.plan && !view.planHidden) {
    drawPlan(layers, view.plan, view.risk);
    if (view.risk) drawRisk(layers, view.plan, view.risk, { enemies: state.enemies, cover: view.coverAt, now });
  }
  // A swim's far bank has its risk and no path to it.
  if (view.landing && !(view.plan && view.risk && !view.planHidden)) drawRisk(layers, view.landing.plan, view.landing.risk);

  for (const hex of view.searchHexes) drawContact(layers, hex);
  for (const noise of state.noises) drawNoise(layers, noise);
  for (const chute of state.parachutes) {
    const landing = show?.byUnit.get(chute.unitId), corner = chuteCorner(chute);
    const silk = layDown(layers, 'parachute', chute, Math.cos(corner) * SILK.out, Math.sin(corner) * SILK.out, -corner, SILK.size);
    if (!silk) appear(drawParachute(layers, chute), landing, elapsed);
    else if (landing) layers.moving.push({ since: view.dropShow.since, ms: landing.landAt, put: (gone) => { silk.visible = gone >= landing.landAt; } });
  }
  const knife = view.strikeShow?.kind === 'knife' ? view.strikeShow : null;
  for (const body of state.bodies) {
    if (drawFallen(layers, body, body.knifed && knife?.at.q === body.q && knife.at.r === body.r ? knife.since : null)) continue;
    if (body.knifed && knife?.at.q === body.q && knife.at.r === body.r) drawBloodSpreading(layers, body, now - knife.since);
    else if (body.knifed) drawOnGround(layers, 'effect-blood-splat', body, -1, KNIFE_SPLAT.stainSize, KNIFE_SPLAT.stainOffset, { opacity: KNIFE_SPLAT.stainOpacity });
    drawOnGround(layers, body.enemyId ? 'marker-body-enemy' : 'marker-body', body, -1, MARKER.bodySize, MARKER.bodyOffset);
  }
  for (const charge of state.droppedCharges) {
    // Its marker stands over the satchel itself, where there is one.
    const satchel = layDown(layers, 'charge', charge, SATCHEL.x, SATCHEL.z, 0.35, SATCHEL.size);
    drawOnGround(layers, 'marker-charge', charge, 1, undefined, satchel ? { x: MARKER.groundOffset.x, y: MARKER.groundOffset.y - SATCHEL.lift } : undefined, layers.lit ? { style: `filter:${LYING}` } : {});
  }
  for (const charge of state.charges) {
    const target = state.objectives.find((o) => o.id === charge.objectiveId);
    if (!target) continue;
    // Laid toward what it is to blow up.
    const g = layers.board.ground(charge.q, charge.r), near = target.hexes.map((h) => layers.board.ground(h.q, h.r)).reduce((a, b) => (Math.hypot(b.x - g.x, b.z - g.z) < Math.hypot(a.x - g.x, a.z - g.z) ? b : a));
    const far = Math.hypot(near.x - g.x, near.z - g.z) || 1;
    layDown(layers, 'charge', charge, ((near.x - g.x) / far) * SATCHEL.set, ((near.z - g.z) / far) * SATCHEL.set, 0.35, SATCHEL.size);
  }
  for (const enemy of state.enemies) if (enemy.watching) drawWatch(layers, enemy);
  if (state.selectedHex) {
    const { q, r } = state.selectedHex;
    layers.highlight.appendChild(el('polygon', {
      points: layers.corners.map((_, i) => layers.corner(q, r, i)).map((c) => `${c.x},${c.y}`).join(' '), fill: 'none', stroke: SELECTION.stroke, 'stroke-width': SELECTION.strokeWidth,
    }));
  }

  if (view.highlightHex) drawHighlight(layers, view.highlightHex);

  drawTrain(layers, view.train, now);
  drawStanding(layers, state, view, now, show && { byUnit: show.byUnit, since: view.dropShow.since });

  if (view.aim) {
    const p = layers.standing(view.aim), size = layers.map.hexSize * MARKER.aimScale;
    layers.tokens.appendChild(el('use', { href: `#marker-${view.aim.icon ?? 'aim'}${view.aim.ok ? '' : '-no'}`, x: p.x - size / 2, y: p.y - size / 2, width: size, height: size }));
  }
  drawBlasts(layers, state, now);
  if (layers.night) layers.night.blast(layers.blasts.list.map((b) => ({ ...layers.board.ground(b.q, b.r), big: b.destroyed })), layers.blasts.since);
  if (view.garrisonShow) drawHeard(layers, view.garrisonShow, now);
  const runRings = view.dropCue ? runNames.length : 0;
  // Where a note is moved to is this board's own (kit.js): data/layout.json's is measured for paper.
  drawTargetRings(layers, view.targetRings?.map((ring) => ({ ...ring, noteNudge: noteAt(layers.map, ring.layoutKey?.split(':').at(-1)) })), now, runRings ? (runRings - 1) * CUE.runRing.staggerMs + CUE.runRing.drawMs + CUE.runRing.gapMs : 0);
  if (runRings) drawDropCue(layers, view.dropCue, runNames, view.dropCueAt, now);
  else layers.runRingsSince = null;
  if (view.chargeCue) drawChargeCue(layers, view.chargeCue, now);
  drawHintRings(layers, view.hintRings ?? [], now);
  if (view.ghost) (walkFaint(layers, view.ghost, now) || drawGhost(layers, view.ghost, now));
  else if (layers.cueSince) layers.cueSince.ghostFor = null;
  if (view.getClear) drawGetClear(layers, view.getClear);
  // Placed from the ground at his feet, as the risk's note is: from his counter the two printed over each other.
  for (const note of view.manNotes ?? []) drawManNote({ ...layers, standing: null }, note);
  // Round each man's counter, not the ground at his feet.
  if (view.selectCue) drawSelectCue({ ...layers, at: (q, r) => layers.standing({ q, r }) }, state, now);
  if (view.shotShow) drawShot(layers, view.shotShow, now);
  if (view.strikeShow?.kind === 'cut') {
    const objective = state.objectives.find((o) => o.id === view.strikeShow.objectiveId);
    if (objective && !layers.night) drawPowerCut(layers, objective, now - view.strikeShow.since);
  }
  if (view.flyShow) flyPast(layers, diversionTimeline(layers.map, view.flyShow), view.flyShow.since);
  if (show) flyDrop(layers, view.dropShow, show);
  else drawSpeech(layers, state, view.speakers ?? new Set());
  // Over the speech: the setter's own line would cover it.
  if (view.chargeNote) drawChargeNote(layers, view.chargeNote);

  step(layers);
}

/** The fallen, where there are figures: laid on the ground, a small marker by them to point at. False where there are none. */
function drawFallen(layers, body, knifedAt) {
  // A patrol is two men (data/map.json).
  const many = layers.map.enemies.find((e) => e.id === body.enemyId)?.type === 'patrol' ? 2 : 1;
  const lying = fallen(layers.board, body, many);
  if (!lying) return false;
  layers.pieces.add(lying.group);
  if (lying.stain && knifedAt !== null) layers.moving.push({ since: knifedAt, ms: KNIFE_SPLAT.ms, put: (gone) => { const k = spreadAt(gone); lying.stain.scale.set(k, 1, k); } });
  drawOnGround(layers, body.enemyId ? 'marker-body-enemy' : 'marker-body', body, 1, FALLEN_MARK.size, FALLEN_MARK.offset);
  return true;
}

const FALLEN_MARK = { size: 21, offset: { x: 25, y: -12 } }; // clear of the figure, at the hex's upper right

/** The first move, shown to a new player: a pale figure on each hex of it in turn, as the paper board's faint counter. False with no figures. */
function walkFaint(layers, { unit, path }, now) {
  const man = faint(unit);
  if (!man) return false;
  const { stepMs, restMs } = CUE.ghost, whole = path.length * stepMs + restMs;
  layers.cueSince ??= {};
  if (layers.cueSince.ghostFor !== unit.id) layers.cueSince = { ...layers.cueSince, ghostFor: unit.id, ghost: now };
  layers.rings.add(man.body); // over the colour on the ground he could reach
  layers.moving.push({
    since: layers.cueSince.ghost, ms: Infinity,
    put: (gone) => {
      // Nothing for half a step, then a hex at a time, the last through the rest.
      const i = Math.min(path.length - 1, Math.floor((gone % whole) / stepMs - 0.5));
      man.body.visible = i >= 0;
      if (i < 0) return;
      const g = layers.board.ground(path[i].q, path[i].r), from = i ? path[i - 1] : unit;
      man.body.position.set(g.x, g.y, g.z + FORWARD);
      man.turn(turnAlong(from, path[i]));
    },
  });
  return true;
}

const SILK = { out: 2.05, size: 0.9 }; // metres toward its corner of the hex, clear of most of a man's base
const SATCHEL = { x: 1.6, z: 1.55, set: 1.5, size: 1.35, lift: 17 }; // where one lies from its hex's middle; how far its marker is raised, on the sheet

/** Something lying in a hex, (x, z) metres from its middle, on the ground there; null where it has no model. */
function layDown(layers, id, hex, x, z, turn, size) {
  const g = layers.board.ground(hex.q, hex.r);
  const model = lying(id, { x: g.x + x, y: layers.board.lie(g, x, z), z: g.z + z }, turn, size);
  if (model) layers.pieces.add(model);
  return model;
}

/** Trees and houses thin out where they stand before the hex under the mouse, the path planned, or the man picked. */
function fadeTall(layers, state, view) {
  const wanted = new Set();
  const want = (h) => h && wanted.add(`${h.q},${h.r}`);
  want(state.hoverHex);
  want(state.units.find((u) => u.id === state.selectedUnitId && u.landed && !u.dead && !u.out));
  if (view.plan && !view.planHidden) view.plan.path.forEach(want);
  for (const tall of layers.tall) tall.mesh.fade(tall.before.some((key) => wanted.has(key)));
}

/** The hexes where wrecks burn: a bridge at both its ends, on the bank, as its middle is in the water; anything else at its heart. */
function burning(state) {
  return state.objectives.filter((o) => o.destroyed && !o.cut)
    .flatMap((o) => (o.kind === 'bridge' ? [o.hexes[0], o.hexes.at(-1)] : [o.hexes[Math.floor(o.hexes.length / 2)]]));
}

/** The hour, the torches, and what glows or burns (light.js). */
function lightNight(layers, state, view, now) {
  const { night, board } = layers;
  night.night(view.night ?? 0, now);
  night.torches(state.enemies.filter((e) => view.visionById.has(e.id)).map((e) => [board.ground(e.q, e.r), view.visionById.get(e.id).values(), e.id === view.hoverEnemy?.id]));
  night.targets(new Set(state.objectives.filter((o) => o.cut || o.destroyed).map((o) => o.id)), burning(state).map((h) => board.ground(h.q, h.r)));
  const cut = view.strikeShow?.kind === 'cut' && state.objectives.find((o) => o.id === view.strikeShow.objectiveId);
  if (cut) {
    const at = cut.hexes.map((h) => board.ground(h.q, h.r)), mid = { x: at.reduce((s, p) => s + p.x, 0) / at.length, y: at[0].y, z: at.reduce((s, p) => s + p.z, 0) / at.length };
    night.cut({ since: view.strikeShow.since, at: mid, wires: layers.marks.breaks(cut.id), id: cut.id, lamps: (on) => layers.targets.get(cut.id)?.whole.lamps(on) });
  } else night.cut(null);
  if (view.shotShow) {
    const { from, to, kind, since } = view.shotShow;
    night.shot(board.ground(from.q, from.r), board.ground(to.q, to.r), kind === 'suppress' ? SHOT.burstRounds : 1, SHOT.roundMs, since);
  }
}

/** What the garrison sees: torch yellow on exactly those hexes (rule 3: light never lies), edged where each man's sight ends. */
function drawTorches(layers, view) {
  const all = new Map();
  for (const seen of view.visionById.values()) for (const [key, hex] of seen) all.set(key, hex);
  if (!layers.night) layers.decals.fill(all.values(), TORCH.colour, TORCH.opacity);
  drawAreaEdge(layers, layers.sites, all, [[TORCH.colour, TORCH.edgeWidth]], { opacity: TORCH.edgeOpacity });
  const mine = view.hoverEnemy && view.visionById.get(view.hoverEnemy.id);
  if (!mine) return;
  if (!layers.night) layers.decals.fill(mine.values(), TORCH.colour, TORCH.hoverOpacity);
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
}

// A satchel left lying is dark on dark ground at night: paper round it, as round the pen's rings.
const LYING = `drop-shadow(0 0 1.5px ${PALETTE.paper}) drop-shadow(0 0 1.5px ${PALETTE.paper})`;

// Stronger than on paper: the ground is darker than the page.
const FILL = 2;
const RANGE = { move: 0.55, danger: 0.46, clear: 0.55 };

// --- men and enemies --------------------------------------------------------------

function drawStanding(layers, state, view, now, drop) {
  const heads = [];
  const standing = state.enemies.map((enemy) => ({ piece: enemy, enemy }));
  state.units.forEach((unit, i) => {
    const key = `unit:${unit.id}`;
    if (unit.landed && !unit.dead && !unit.out) {
      standing.push({ piece: unit, unit, number: i + 1 });
      return;
    }
    // Drawn alive last time and dead now: he has just been killed.
    if (unit.dead && layers.motion.has(key)) layers.deaths.set(unit.id, { since: now, q: unit.q, r: unit.r });
    // Where there are figures he lies where he fell.
    if (unit.dead && PLAIN) drawDeath(layers, unit, i + 1, now);
    layers.motion.delete(key);
  });
  // From the back row to the front, so a nearer man stands before a farther
  // one; but the man picked stands over them all, and the one under the mouse
  // over him, so a face or a name half hidden can always be read.
  const over = ({ piece, enemy, unit }) => (enemy ? enemy.id === view.hoverEnemy?.id : unit.id === view.hoverManId) ? 2 : unit && piece.id === state.selectedUnitId ? 1 : 0;
  standing.sort((a, b) => over(a) - over(b) || a.piece.r - b.piece.r || a.piece.q - b.piece.q);

  layers.counterBoxes = [];
  for (const { piece, enemy, unit, number } of standing) {
    const picked = Boolean(unit) && unit.id === state.selectedUnitId;
    const hovered = enemy ? enemy.id === view.hoverEnemy?.id : unit.id === view.hoverManId && !picked;
    const man = figure(piece, {
      rings: [picked && 'picked', hovered && 'hover', unit && view.aidTargetIds?.has(unit.id) && 'aid', enemy && view.hearsIds?.has(enemy.id) && 'hears'].filter(Boolean),
      next: enemy ? view.nextFacing?.get(enemy.id) ?? null : null,
    });
    // Without a figure his counter stands upright on its base, facing the player. His
    // facing is the paper counter's wedge, beside the counter: on the ground it was
    // hidden behind him when he looked north.
    const counter = man ? el('g', { transform: counterPlace({ x: 0, y: enemy ? MARKS_AT.enemy : MARKS_AT.man }) }) : enemy
      ? drawEnemy(enemy, layers.map, hovered, view.hearsIds?.has(enemy.id), view.nextFacing?.get(enemy.id), { center: UPRIGHT })
      : drawCounter(unit, number, layers.map, picked, UPRIGHT);
    if (enemy) markEnemy(layers, counter, enemy, view, now);
    else markMan(layers, counter, unit, state, man ? { ...view, hoverManId: null, aidTargetIds: null } : view);
    if (man && unit) hangMarks(counter);
    const mover = el('g', {}), shown = el('g', {}, [...(man ? [enemy ? enemyPlate(enemy) : manPlate(unit, number, picked)] : []), counter]);
    mover.appendChild(shown);
    layers.counters.appendChild(mover);
    const disc = man?.body ?? base(enemy ? 'rimred' : unit.role === 'leader' ? 'rimblue' : 'rimgreen');
    layers.pieces.add(disc);
    if (man) layers.rings.add(man.flat);
    // Still in the air: neither he nor his base is there until his canopy is down.
    const landing = drop && unit && drop.byUnit.get(unit.id);
    if (landing) {
      appear(shown, landing, now - drop.since);
      layers.moving.push({ since: drop.since, ms: landing.landAt, put: (gone) => { disc.visible = gone >= landing.landAt; if (man) man.flat.visible = disc.visible; } });
    }
    const { foot, scale } = placeOf(layers, piece);
    const touch = man ? (enemy ? TOUCH.enemy : TOUCH.man) : [[-COUNTER.drawn / 2, -COUNTER.drawn, COUNTER.drawn, COUNTER.drawn]];
    layers.counterBoxes.unshift(...touch.map(([x, y, w, h]) => ({ q: piece.q, r: piece.r, x: foot.x + x * scale, y: foot.y + y * scale, w: w * scale, h: h * scale })));

    const put = (g) => {
      const at = placeAt(layers, g);
      mover.setAttribute('transform', `translate(${at.foot.x.toFixed(2)}, ${at.foot.y.toFixed(2)}) scale(${at.scale.toFixed(4)})`);
      disc.position.set(g.x, man ? g.y : g.y + BASE.high / 2, g.z + (man ? FORWARD : 0));
      man?.flat.position.copy(disc.position);
    };
    put(layers.board.ground(piece.q, piece.r));
    const journey = enemy
      ? recallTravel(layers, enemy, now, `enemy:${enemy.id}`, enemy.walked, view.garrisonShow?.msPerHex ?? GARRISON_SHOW.msPerHex.calm)
      : recallTravel(layers, unit, now, `unit:${unit.id}`, unit.trail, MOTION.travelMsPerHex);
    const rest = enemy ? turnOf(enemy.facing) : restTurn(layers, unit, journey);
    man?.turn(rest);
    if (man && !piece.hidden) {
      const g = layers.board.ground(piece.q, piece.r), [out, up] = enemy ? HEAD.enemy : HEAD.man;
      heads.push({ ...layers.board.toSheet(g.x + out * Math.cos(rest), g.y + up, g.z + FORWARD - out * Math.sin(rest)), r: HEAD.clear * scale });
    }
    if (journey) {
      const path = journey.path.map((h) => layers.board.ground(h.q, h.r));
      layers.moving.push({
        since: now - journey.elapsed, ms: journey.duration,
        put: (gone) => {
          const k = gone / journey.duration, i = Math.min(path.length - 2, Math.floor(k * (path.length - 1)));
          put(along(path, k));
          // He looks where he is going, and at the end where the rules have him look.
          man?.turn(k >= 1 ? rest : turnAlong(journey.path[i], journey.path[i + 1]));
        },
      });
    }
  }
  clearHeads(layers, heads);
}

/** The edge of the ground he can reach is the sheet's, over everything: it fades where it would cross a man's head. */
function clearHeads(layers, heads) {
  if (!heads.length) return layers.reachable.removeAttribute('mask');
  const w = layers.board.window, all = { x: w.x, y: w.y, width: w.width, height: w.height };
  layers.reachable.append(el('mask', { id: 'nd-heads', maskUnits: 'userSpaceOnUse', ...all }, [
    el('radialGradient', { id: 'nd-head' }, [el('stop', { offset: 0.62, 'stop-color': '#000' }), el('stop', { offset: 1, 'stop-color': '#000', 'stop-opacity': 0 })]),
    el('rect', { ...all, fill: '#fff' }),
    ...heads.map(({ x, y, r }) => el('circle', { cx: x, cy: y, r, fill: 'url(#nd-head)' })),
  ]));
  layers.reachable.setAttribute('mask', 'url(#nd-heads)');
}
const HEAD = { man: [0.7, 2.5], enemy: [0.1, 3.1], clear: 12 }; // metres before him and up; and how far round it, in a counter's units

const UPRIGHT = { x: 0, y: -COUNTER.drawn / 2 }; // a counter's middle, over its foot
const MIDDLE = 13; // ... and a figure's, in the same units
const MARKS_AT = { man: 9, enemy: 2 }; // the middle of the counter whose corners his marks hang from: the upper ones by his head

/** The way one of ours looks when still: the way he last walked, kept over the turns; before he has, toward the bridge's side. */
function restTurn(layers, unit, journey) {
  layers.turns ??= new Map();
  const trail = journey?.path ?? unit.trail ?? [];
  if (trail.length > 1) layers.turns.set(unit.id, turnAlong(...trail.slice(-2)));
  return layers.turns.get(unit.id) ?? turnOf(3);
}

/** The point `share` (0 to 1) of the way along a path of evenly timed steps. */
function along(path, share) {
  const at = Math.min(path.length - 1, Math.max(0, share * (path.length - 1)));
  const a = path[Math.floor(at)], b = path[Math.min(path.length - 1, Math.floor(at) + 1)], k = at % 1;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
}

/** Move whatever is on its way to where it has got to, draw, and come back next frame while anything still is. */
function step(layers, first = true) {
  cancelAnimationFrame(layers.frame);
  const now = performance.now();
  if (layers.night) keepUp(layers, now);
  const passing = layers.moving.some((m) => m.ms < Infinity);
  // The faint aircraft before the drop never stop: they cast nothing, and are drawn half as often.
  if (first || passing || layers.night?.quick || now - layers.drawn > 30) {
    layers.moving = layers.moving.filter((m) => {
      m.put(Math.min(m.ms, now - m.since));
      return now - m.since < m.ms;
    });
    draw(layers, first || passing);
    layers.drawn = now;
  }
  if ((layers.moving.length || layers.night) && layers.svg.isConnected) layers.frame = requestAnimationFrame(() => step(layers, false));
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

/** An engine or a wagon: the painted one, or the plain one baked once and copied. */
function car(id) {
  const model = painted(id, { x: 0, y: 0, z: 0 });
  if (model) return lampsOf(model);
  if (!stock.has(id)) {
    const baker = new Baker();
    baker.model(id, { x: 0, y: 0, z: 0 });
    stock.set(id, baker.mesh());
  }
  return stock.get(id).clone();
}

/** The train, a car to a hex, running on between turns as the paper board times it (I6 gives it steam). */
function drawTrain(layers, train, now) {
  layers.night?.train(null);
  recallTrain(layers, train, now);
  const { shown, since, from } = layers.train;
  if (!shown) return;
  const journey = trainJourney({ ...layers.map, hexSize: HEX }, shown, from);
  const steaming = shown.status !== 'wrecked';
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
    if (index === shown.head && steaming) layers.night?.train(model);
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
        model.lamps?.(false);
      }
    };
    put(running ? 0 : 1);
    if (running) layers.moving.push({ since, ms: journey.ms, put: (gone) => put(gone / journey.ms) });
  });
}

// --- the rest of the contract -----------------------------------------------------

/** The places' names, on the sheet from their hexes: the paper board's nudges are measured for paper. */
export function paintPlaces(layers) {
  if (layers.places.firstChild) return;
  // Water that glints needs its name on a halo, as the desert's stones do.
  drawPlaces(layers.places, layers.map, null, layers.at, layers.lit ? { water: PLACE.wadi } : {});
}

/** The paper board's flat ground colour has no counterpart here. */
export function paintClearHexes() {}

export function resetBoardMemory(layers) {
  cancelAnimationFrame(layers.frame);
  layers.motion = new Map();
  layers.deaths = new Map();
  layers.blasts = { bangs: null, list: [] };
  layers.ringsSince = null;
  layers.train = undefined;
  layers.cueSince = {};
  layers.runRingsSince = null;
}

/**
 * The board's width over its height: the paper board's, or as much wider as
 * the room it is given lets it be, up to `widest` in data/iso/camera.json.
 */
export function boardAspect(map, room = null) {
  const paper = paperAspect(map);
  return room ? Math.max(paper, Math.min(cameraSetting.widest, room.width / room.height)) : paper;
}

/** Back to the whole board, if it was zoomed. */
export function showWholeBoard(layers) {
  if (layers.board.zoom !== 1) look(layers, 1, 0, 0);
}

export function hexToScreen(layers, q, r) {
  if (!layers?.svg?.isConnected) return null;
  const box = layers.svg.getBoundingClientRect();
  const p = layers.at(q, r), w = layers.board.window;
  return { x: box.left + ((p.x - w.x) / w.width) * box.width, y: box.top + ((p.y - w.y) / w.height) * box.height };
}

/** The hex a mouse event means: the piece whose counter or marker it is on, or the ground hex under it. */
export function hexAtEvent(layers, event) {
  if (!layers?.svg?.isConnected || !layers.svg.contains(event?.target)) return null;
  const marked = event.target.closest?.('[data-q][data-r]');
  if (marked) return { q: Number(marked.dataset.q), r: Number(marked.dataset.r) };
  const { x, y } = sheetPoint(layers, event);
  const piece = layers.counterBoxes.find((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
  return piece ? { q: piece.q, r: piece.r } : layers.board.hexAt(x, y);
}
