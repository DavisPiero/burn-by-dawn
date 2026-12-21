// Draws the board: the printed terrain, the objectives and exfil, the enemies
// and their vision, patrol routes, the hover path preview with its detection
// risk pips, the counters, the drop runs and parachutes, and the speech
// bubbles of SPEC.md §11.
// Reads state and map data, never mutates them — CLAUDE.md hard rule 7. It
// makes no game-state decisions: pointer events are handed straight back to
// the caller, and the move plan it draws is computed elsewhere and passed in.
//
// Colour and art come from theme.js only, by sprite id (CLAUDE.md rule 8).
// Terrain rules come from the map data only.
//
// The board is built in two passes. The terrain never changes during play, so
// it is drawn once; the pieces layer redraws on every state change, including
// every hover, and is small enough that doing so is free.
//
// The only thing this module remembers between draws is how things looked
// last time — where each counter stood and when a blast went off — so a move
// and a blast play out once rather than again on every hover. That is drawing
// memory, not game state.

import { DIRECTION_NAMES, NEIGHBOR_DIRS, axialToPixel, hexCorners, hexDistance, hexLine } from '../hex.js';
import { forEachCell, hexKey, inBounds, isInPlay, terrainIdAt } from '../map.js';
import { pixelsToAxial } from '../layout.js';
import {
  BLAST, BOAT, CANISTER, HELP, CRY, COMMAND, CONTACT, COUNTER, CUE, DEATH, DROP, DROP_GHOST, DROP_SHOW, ENEMY, KNIFE_SPLAT, POWER_CUT, GARRISON_SHOW, HEDGE, HEDGE_CLUMP, RINGS, EXFIL, GRID, HIGHLIGHT, MARKER, MOTION, NOISE, OBJECTIVE, PATH, PRINTS, RAIL, RISK, ROAD, ROUTE,
  DRIVE_BY, DRIVE_BY_ART, HOSE, TRAIN, SELECTION, SHOT, SPEECH, SUPPRESSED, TARGET, THROW, TYPE, VISION, WATCH, WIRE, WIRES, counterFrameId, exfilArtId, ordersMarkerId, enemySymbolId, fuseMarkerId,
  AREA, PALETTE, PLACE, PRINT_WATCH, WALL, baseFill, dropCueColour, objectiveArt, portraitId, roleSymbolId, speechBubble, terrainArt, terrainMotifId, toneClass, wobbleAt,
} from './theme.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(name, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  for (const child of children) node.appendChild(child);
  return node;
}

function cornersToPoints(center, corners) {
  return corners.map((c) => `${center.x + c.x},${center.y + c.y}`).join(' ');
}

/** Degrees, in pixel space, from a hex centre toward its neighbour in direction `dir`. */
function directionAngle(dir) {
  const d = NEIGHBOR_DIRS[dir];
  const v = axialToPixel(d.q, d.r, 1);
  return (Math.atan2(v.y, v.x) * 180) / Math.PI;
}

/**
 * Build the static half of the board: sprite defs, terrain hexes and the
 * (empty) layers the pieces pass fills in. Call once.
 *
 * @param {SVGSVGElement} svg
 * @param {object} map loaded map data, see map.js loadMap
 * @param {{onHexClick:Function, onHexHover:Function, onHexLeave:Function,
 *   onRunHover?:Function, onRunLeave?:Function}} handlers
 * @returns {object} layer references, to hand to renderPieces
 */
export function createBoard(container, map, handlers) {
  const corners = hexCorners(map.hexSize);
  // The frame may hold the other board's drawing (I1): this board keeps only its own svg.
  let svg = container.querySelector('svg#board');
  if (!svg) {
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.id = 'board';
  }
  for (const child of [...container.children]) if (child !== svg) child.remove();
  if (!svg.parentNode) container.appendChild(svg);
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  // The board frames itself (I1): its viewBox is its own business.
  const bounds = boardPixelBounds(map);
  svg.setAttribute('viewBox', `${bounds.minX} ${bounds.minY} ${bounds.maxX - bounds.minX} ${bounds.maxY - bounds.minY}`);
  // Right-click cancels (SPEC.md §4), so the browser menu gets out of the way.
  // Set, not added: the board is built again on the same svg each mission.
  svg.oncontextmenu = (event) => {
    event.preventDefault();
    handlers.onCancel?.();
  };

  // The sprites are the page's, not the board's (I1): main.js puts them in #sprites.
  const defs = el('defs');
  // The footprint wash's hatching (M58c): diagonal ink strokes.
  const hatch = el('pattern', { id: PRINT_WATCH.pattern, patternUnits: 'userSpaceOnUse', width: PRINT_WATCH.spacing, height: PRINT_WATCH.spacing, patternTransform: 'rotate(45)' });
  hatch.appendChild(el('line', { x1: 0, y1: 0, x2: 0, y2: PRINT_WATCH.spacing, stroke: PRINT_WATCH.stroke, 'stroke-width': PRINT_WATCH.width, 'stroke-opacity': PRINT_WATCH.opacity }));
  defs.appendChild(hatch);
  // A straight printed border instead of a serrated one. Only the terrain is
  // clipped: counters overhang the top and bottom edges by a few pixels, which
  // reads as a chit laid near the edge of the page.
  const edge = boardEdges(map);
  const clip = el('clipPath', { id: 'board-edge' });
  clip.appendChild(el('rect', {
    x: edge.left, y: edge.top, width: edge.right - edge.left, height: edge.bottom - edge.top,
  }));
  defs.appendChild(clip);
  svg.appendChild(defs);

  const terrain = el('g', { 'clip-path': 'url(#board-edge)' });
  // Everything below is overlay: it must never eat a pointer event meant for
  // the hex underneath it, except the drop runs' names, which have rollovers.
  const overlay = (clipped) => el('g', { 'pointer-events': 'none', ...(clipped ? { 'clip-path': 'url(#board-edge)' } : {}) });
  const art = overlay(true);
  const vision = overlay(true);
  // Parachutes lie on the ground, under the targets' words and the counters
  // (M49d, the operator's: they sat on ALL CHARGES SET · GET CLEAR).
  const chutes = overlay(true);
  const sites = overlay(true);
  const reachable = overlay(true);
  const routes = overlay(false);
  const path = overlay(false);
  const highlight = overlay(false);
  const counters = overlay(false);
  // Burning charges sit over the counters: a man standing on his own charge
  // must not hide how long it has left.
  const tokens = overlay(false);
  const risk = overlay(false);
  const effects = overlay(false);
  const speech = overlay(false);
  const layerList = [terrain, art, vision, chutes, sites, reachable, routes, path, highlight, counters, tokens, risk, effects, speech];
  for (const layer of layerList) svg.appendChild(layer);

  const hexNodes = new Map();
  const places = printTerrain(terrain, defs, map, corners, edge, (hex, q, r) => {
    hex.style.cursor = 'pointer';
    hex.addEventListener('click', () => handlers.onHexClick(q, r));
    hex.addEventListener('mouseenter', () => handlers.onHexHover(q, r));
    hexNodes.set(hexKey(q, r), hex);
  });

  svg.onmouseleave = () => handlers.onHexLeave();

  return {
    svg, map, corners, handlers, hexNodes, places, art, vision, chutes, sites, reachable, routes, path, highlight, counters, tokens, risk, effects, speech,
    // Drawing memory: where each counter was last drawn, and recent blasts.
    motion: new Map(),
    deaths: new Map(), // unit id -> { since, q, r }: a man seen alive, then dead (M21)
    blasts: { bangs: null, list: [] },
  };
}

/**
 * The printed board: every hex's terrain, the area terrain over it, the grid,
 * the dead wash past the border, the hedges, roads and railway, the places'
 * names and the border, into `terrain`. `onHex(node, q, r)` is given each
 * in-play hex's node, for the board's mouse (each lasts the whole game: a
 * rollover about what stands on a hex anchors to it, as the counters are
 * redrawn every frame). The ? pages' scenes print their tiny boards with it
 * too (M48i), with their own `clipPrefix` so their ids are not the board's.
 */
function printTerrain(terrain, defs, map, corners, edge, onHex = null, clipPrefix = 'area-clip') {
  // An objective's own art stands in for the terrain motif on its footprint:
  // the exchange's farmhouse hexes would otherwise print a cottage under it.
  const underArt = new Set((map.objectives ?? []).flatMap((o) => o.hexes.map((h) => (Array.isArray(h) ? hexKey(h[0], h[1]) : hexKey(h.q, h.r)))));
  forEachCell(map, (q, r) => {
    const center = axialToPixel(q, r, map.hexSize);
    const terrainId = printedIdAt(map, q, r);
    const style = terrainArt(terrainId);
    const inPlay = isInPlay(map, q, r);
    const points = cornersToPoints(center, corners);

    const hex = el('g', { 'data-q': q, 'data-r': r });

    // Printed in plates: the flat base, a flat tint and a halftone screen over
    // it where the terrain has them, and the motif. Area terrain is printed
    // over all the hexes at once, below; the grid rule goes over everything.
    hex.appendChild(el('polygon', { points, fill: baseFill(style, besideArts(map, q, r)), class: 'hex-base' }));
    // A hex's own wash goes under an area's shape too (M29: the desert's sand
    // under its dunes and wadi, so their rounded corners meet sand). France's
    // area terrain has none, so it prints as before.
    if (style.tint && style.area) hex.appendChild(el('polygon', { points, fill: style.tintFill, 'fill-opacity': style.tint[1] }));
    if (!style.area) {
      if (style.tint) hex.appendChild(el('polygon', { points, fill: style.tintFill, 'fill-opacity': style.tint[1] }));
      if (style.tone) hex.appendChild(el('polygon', { points, class: toneClass(...style.tone) }));
      if (style.banks) drawBanks(hex, map, q, r, center, style.banks);
      const motif = underArt.has(hexKey(q, r)) || (style.hedge && hedgeLinks(map, q, r).length > 0) ? null : terrainMotifId(style, q, r);
      if (motif) hex.appendChild(el('use', { href: `#${motif}`, x: center.x - 40, y: center.y - 46, width: 80, height: 92 }));
    }

    // The half-hexes past the border get no pointer events, so they cannot be
    // hovered, selected or moved to.
    if (!inPlay) {
      terrain.appendChild(hex);
      return;
    }
    onHex?.(hex, q, r);
    terrain.appendChild(hex);
  });

  // Over the hexes and under the grid, none of it taking the mouse: area
  // terrain, the grid rule, the dead wash over the half-hexes past the border,
  // then roads and the railway.
  const areas = el('g', { 'pointer-events': 'none' });
  drawAreas(areas, defs, map, corners, clipPrefix);
  terrain.appendChild(areas);
  const grid = el('g', { 'pointer-events': 'none' });
  const washBlur = el('filter', { id: `${clipPrefix}-dead-wash-blur`, x: '-5%', y: '-5%', width: '110%', height: '110%' });
  washBlur.appendChild(el('feGaussianBlur', { stdDeviation: GRID.deadWashBlur }));
  defs.appendChild(washBlur);
  const wash = el('g', { fill: GRID.deadWash, 'fill-opacity': 1 - GRID.outOfPlayOpacity, filter: `url(#${clipPrefix}-dead-wash-blur)` });
  forEachCell(map, (q, r) => {
    const points = cornersToPoints(axialToPixel(q, r, map.hexSize), corners);
    grid.appendChild(el('polygon', {
      points, fill: 'none', stroke: GRID.stroke, 'stroke-width': GRID.strokeWidth, 'stroke-opacity': GRID.strokeOpacity,
    }));
    if (!isInPlay(map, q, r)) wash.appendChild(el('polygon', { points }));
  });
  grid.appendChild(wash);
  terrain.appendChild(grid);
  drawWalls(terrain, map, corners);

  const lines = el('g', { 'pointer-events': 'none' });
  const railway = railwayHexes(map);
  drawHedges(lines, map);
  drawFences(lines, map);
  drawRoads(lines, map, edge, railway);
  drawRoadArt(lines, map);
  drawRailway(lines, map, edge, railway);
  // In a group of their own, which the board redraws as data/layout.json moves them (M59d).
  const places = el('g');
  drawPlaces(places, map);
  lines.appendChild(places);
  terrain.appendChild(lines);

  terrain.appendChild(el('rect', {
    x: edge.left, y: edge.top, width: edge.right - edge.left, height: edge.bottom - edge.top,
    fill: 'none', stroke: GRID.border, 'stroke-width': GRID.borderWidth, 'pointer-events': 'none',
  }));
  return places;
}

/** The art of the terrain printed round hex (q, r), on the board. */
function besideArts(map, q, r) {
  return NEIGHBOR_DIRS.map((d) => [q + d.q, r + d.r]).filter(([nq, nr]) => inBounds(map, nq, nr)).map(([nq, nr]) => terrainArt(printedIdAt(map, nq, nr)));
}

/**
 * The hexes the operator has left clear of the ground colour (M58e,
 * data/layout.json `clear`, a set of "q,r" keys) printed bare paper, and the
 * rest as their terrain has it. Redone only when the set changes.
 */
export function paintClearHexes(layers, clear) {
  const stamp = [...clear].sort().join(' ');
  if (layers.clearStamp === stamp) return;
  layers.clearStamp = stamp;
  for (const [key, hex] of layers.hexNodes) {
    const [q, r] = key.split(',').map(Number);
    const base = hex.querySelector('.hex-base');
    if (base) base.setAttribute('fill', baseFill(terrainArt(printedIdAt(layers.map, q, r)), besideArts(layers.map, q, r), clear.has(key)));
  }
}

/** Forget what was last drawn where, for a new game on the same board (M12 restart). */
export function resetBoardMemory(layers) {
  layers.motion = new Map();
  layers.deaths = new Map();
  layers.blasts = { bangs: null, list: [] };
  layers.train = undefined;
  layers.ringsSince = null;
  layers.cueSince = null;
}

/**
 * The terrain a hex is printed as (art only): a map's `printedAs` may print one
 * terrain as another under its picture. The aqueduct's road bridge stands on
 * the torrent, so its ground is printed as the ravine's, one stream with the
 * hexes above and below it (M51, the operator's: the bridge's own narrow bed
 * read oddly beside them). Every rule still reads the hex's own terrain.
 */
function printedIdAt(map, q, r) {
  const id = terrainIdAt(map, q, r);
  return map.printedAs?.[id] ?? id;
}

// --- walls (M58b) -----------------------------------------------------------------
// Ground a man cannot walk through that is not plainly water or rock (the
// plant's walls, its cells) gets a hard ink edge wherever it meets ground he
// can, so it reads as a wall at a glance (the operator's: the pipes and the
// walls trapped men who could not see they were there). `wall` in theme.js.

function drawWalls(layer, map, corners) {
  const edges = edgeCorners(corners, map.hexSize);
  const isWall = (q, r) => Boolean(terrainArt(printedIdAt(map, q, r)).wall);
  let d = '';
  forEachCell(map, (q, r) => {
    if (!isWall(q, r) || !isInPlay(map, q, r)) return;
    const c = axialToPixel(q, r, map.hexSize);
    NEIGHBOR_DIRS.forEach((n, dir) => {
      if (isWall(q + n.q, r + n.r) || !isInPlay(map, q + n.q, r + n.r)) return;
      const [a, b] = edges[dir].map((i) => corners[i]);
      d += `M${(c.x + a.x).toFixed(1)} ${(c.y + a.y).toFixed(1)} L${(c.x + b.x).toFixed(1)} ${(c.y + b.y).toFixed(1)} `;
    });
  });
  if (d) layer.appendChild(el('path', { d, fill: 'none', stroke: PALETTE.ink, 'stroke-width': WALL.width, 'stroke-linecap': 'round', 'pointer-events': 'none' }));
}

// --- area terrain (SPEC.md §11) --------------------------------------------------
// Woods, orchards, marsh and the ridge are printed as one shape over each run
// of neighbouring hexes of the same terrain, the way a map draws a wood, not
// as a tile per hex. The rules still read each hex; the shape is only ink.

/**
 * Every run of neighbouring hexes of each area terrain, drawn as its outline
 * (see AREA in theme.js) filled with the terrain's colour, with the terrain's
 * motif scattered over it hex by hex.
 */
function drawAreas(layer, defs, map, corners, clipPrefix = 'area-clip') {
  const edges = edgeCorners(corners, map.hexSize);
  const seen = new Set();
  let clips = 0;
  const motifs = [];
  const shadows = [];
  forEachCell(map, (q0, r0) => {
    const id = printedIdAt(map, q0, r0);
    const style = terrainArt(id);
    if (!style.area || seen.has(hexKey(q0, r0))) return;
    // The run of hexes, and each edge of it that faces something else, in
    // the hexes' own corner order so every loop goes the same way round.
    const run = [];
    const stack = [{ q: q0, r: r0 }];
    seen.add(hexKey(q0, r0));
    while (stack.length) {
      const h = stack.pop();
      run.push(h);
      for (const d of NEIGHBOR_DIRS) {
        const n = { q: h.q + d.q, r: h.r + d.r };
        if (seen.has(hexKey(n.q, n.r)) || printedIdAt(map, n.q, n.r) !== id) continue;
        seen.add(hexKey(n.q, n.r));
        stack.push(n);
      }
    }
    const segments = [];
    for (const h of run) {
      const c = axialToPixel(h.q, h.r, map.hexSize);
      NEIGHBOR_DIRS.forEach((d, dir) => {
        if (printedIdAt(map, h.q + d.q, h.r + d.r) === id) return;
        let [i, j] = edges[dir];
        if (j !== (i + 1) % 6) [i, j] = [j, i];
        segments.push({ a: { x: c.x + corners[i].x, y: c.y + corners[i].y }, b: { x: c.x + corners[j].x, y: c.y + corners[j].y } });
      });
      const motif = terrainMotifId(style, h.q, h.r);
      if (motif) motifs.push(el('use', { href: `#${motif}`, x: c.x - 40, y: c.y - 46, width: 80, height: 92 }));
      if (motif && style.shadows) shadows.push(el('use', { href: `#${motif}-shadow`, x: c.x - 40, y: c.y - 46, width: 80, height: 92 }));
    }
    const d = areaOutline(segments);
    const area = style.area;
    if (area.fill) layer.appendChild(el('path', { d, class: area.fill, 'fill-rule': 'evenodd' }));
    if (area.tint) layer.appendChild(el('path', { d, fill: area.tintFill, 'fill-opacity': area.tint[1], 'fill-rule': 'evenodd' }));
    // Over a fill or a tint (M29b: the wadi's is a tint).
    if (area.tone) layer.appendChild(el('path', { d, class: toneClass(...area.tone), 'fill-rule': 'evenodd' }));
    if (area.rim) {
      const clipId = `${clipPrefix}-${clips++}`;
      const clip = el('clipPath', { id: clipId });
      clip.appendChild(el('path', { d, 'fill-rule': 'evenodd' }));
      defs.appendChild(clip);
      layer.appendChild(el('path', {
        d, fill: 'none', class: 'stroke-paper', 'stroke-width': area.rim.width, 'stroke-opacity': area.rim.opacity,
        'stroke-linejoin': 'round', 'clip-path': `url(#${clipId})`,
      }));
    }
    if (area.outline) {
      layer.appendChild(el('path', {
        d, fill: 'none', class: area.outlineClass ?? 'stroke-ink', 'stroke-width': area.outline,
        'stroke-linejoin': 'round', 'stroke-opacity': area.outlineOpacity ?? 1, ...(area.dash ? { 'stroke-dasharray': area.dash } : {}),
      }));
    }
  });
  for (const shadow of shadows) layer.appendChild(shadow);
  for (const motif of motifs) layer.appendChild(motif);
}

/**
 * Chain boundary edges into closed loops and draw each as a rounded, wobbled
 * outline: through the middle of every edge, pushed along its normal, curving
 * round each corner.
 */
function areaOutline(segments) {
  const key = (p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  const from = new Map();
  for (const s of segments) {
    const k = key(s.a);
    if (!from.has(k)) from.set(k, []);
    from.get(k).push(s);
  }
  const used = new Set();
  const f = (p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  let d = '';
  for (const start of segments) {
    if (used.has(start)) continue;
    const loop = [];
    let s = start;
    while (s && !used.has(s)) {
      used.add(s);
      loop.push(s);
      s = (from.get(key(s.b)) ?? []).find((n) => !used.has(n));
    }
    const mids = loop.map(({ a, b }) => {
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const push = wobbleAt(m.x, m.y) * AREA.wobble;
      return { x: m.x - ((b.y - a.y) / len) * push, y: m.y + ((b.x - a.x) / len) * push };
    });
    d += `M${f(mids[mids.length - 1])} `;
    loop.forEach((seg, i) => { d += `Q${f(seg.a)} ${f(mids[i])} `; });
    d += 'Z ';
  }
  return d;
}

// --- roads and the railway (SPEC.md §11) ---------------------------------------
// Drawn once, over the terrain, as continuous lines: a road is one smooth line
// through its hexes, never a motif stamped per hex, so a road running down the
// board's offset rows waves gently instead of zigzagging.

/**
 * Every hex the railway's line passes through, keyed by hexKey, each with
 * `at`, where the line runs through it (railTrack).
 */
function railwayHexes(map) {
  const hexes = new Map();
  const points = (map.railway ?? []).map(([q, r]) => ({ q, r }));
  for (let i = 1; i < points.length; i++) {
    for (const h of hexLine(points[i - 1], points[i])) if (!hexes.has(hexKey(h.q, h.r))) hexes.set(hexKey(h.q, h.r), h);
  }
  const line = [...hexes.values()];
  const track = railTrack(map, line);
  line.forEach((h, i) => { h.at = track[i]; });
  return hexes;
}

/**
 * Where the railway runs through each hex of its `line`: the hexes' centres,
 * each averaged with its neighbours' by RAIL.bend (M49c, the operator's). On
 * a straight run that is the centre itself; where the line steps down a row
 * the step is spread over a few hexes, as one gentle slope eased in and out,
 * and never rises past the rows it joins. The train's cars stand on these.
 */
export function railTrack(map, line) {
  const centres = line.map((h) => axialToPixel(h.q, h.r, map.hexSize));
  if (centres.length < 2) return centres;
  const n = centres.length;
  // Past either end the line carries straight on, so its ends stay straight.
  const centre = (i) => {
    if (i >= 0 && i < n) return centres[i];
    const [a, b, k] = i < 0 ? [centres[1], centres[0], -i] : [centres[n - 2], centres[n - 1], i - n + 1];
    return { x: b.x + (b.x - a.x) * k, y: b.y + (b.y - a.y) * k };
  };
  const weights = RAIL.bend;
  const total = weights.reduce((sum, w) => sum + w, 0);
  const half = (weights.length - 1) / 2;
  return centres.map((_, i) => {
    let x = 0, y = 0;
    weights.forEach((w, k) => { const c = centre(i + k - half); x += c.x * w; y += c.y * w; });
    return { x: x / total, y: y / total };
  });
}

/** The point halfway from a hex's centre to its neighbour's: the middle of their shared edge. */
function edgeMiddle(map, q, r, dir) {
  const d = NEIGHBOR_DIRS[dir];
  const a = axialToPixel(q, r, map.hexSize), b = axialToPixel(q + d.q, r + d.r, map.hexSize);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * Each road hex joins the middles of the edges its road leaves by: through its
 * centre as one curve when it leaves by two, as spokes from the centre at a
 * junction or an end. Neighbouring hexes meet at the same edge middle heading
 * the same way, so the lines join smoothly. A road that runs to the edge of
 * the map keeps going off it. Under the railway a road hex is drawn as the
 * railway; a road that meets the line runs straight up to it, a crossing.
 */
function drawRoads(layer, map, edge, railway) {
  const isRoad = (q, r) => Boolean(terrainArt(terrainIdAt(map, q, r)).road);
  // Where a road may end: a building, an objective, the exfil.
  const roadEnds = new Set([
    ...(map.objectives ?? []).flatMap((o) => o.hexes.map(([q, r]) => hexKey(q, r))),
    ...(map.exfil ?? []).map(([q, r]) => hexKey(q, r)),
  ]);
  forEachCell(map, (q, r) => { if (terrainArt(terrainIdAt(map, q, r)).building) roadEnds.add(hexKey(q, r)); });
  const f = (p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  let d = '';
  forEachCell(map, (q, r) => {
    // A road hex under the railway is drawn as the railway.
    if (!isRoad(q, r) || railway.has(hexKey(q, r))) return;
    const links = [];
    let crossing = null;
    NEIGHBOR_DIRS.forEach((n, dir) => {
      if (!isRoad(q + n.q, r + n.r)) return;
      // A road meets the railway once, at one crossing, however many of the
      // line's hexes it touches.
      if (railway.has(hexKey(q + n.q, r + n.r))) {
        if (crossing !== null) return;
        crossing = dir;
      }
      links.push(dir);
    });
    // A road never stops in the middle of a hex. One that ends runs on out
    // of it the way it was going: off the board, or up to the building, the
    // objective or the exfil it leads to, or at least to the hex's far edge.
    let arrival = null;
    if (links.length === 1) {
      const away = (links[0] + 3) % 6;
      const n = NEIGHBOR_DIRS[away];
      const next = { q: q + n.q, r: r + n.r };
      links.push(away);
      if (inBounds(map, next.q, next.r) && roadEnds.has(hexKey(next.q, next.r))) arrival = axialToPixel(next.q, next.r, map.hexSize);
    }
    const c = axialToPixel(q, r, map.hexSize);
    const mids = links.map((dir) => edgeMiddle(map, q, r, dir));
    if (mids.length === 2) d += `M${f(mids[0])} Q${f(c)} ${f(mids[1])} `;
    else for (const m of mids) d += `M${f(m)} L${f(c)} `;
    if (arrival) d += `M${f(mids[1])} L${f(arrival)} `;
    if (crossing !== null) {
      const n = NEIGHBOR_DIRS[crossing];
      d += `M${f(edgeMiddle(map, q, r, crossing))} L${f(railway.get(hexKey(q + n.q, r + n.r)).at)} `;
    }
  });
  if (!d) return;
  layer.appendChild(el('path', { d, fill: 'none', stroke: ROAD.edge, 'stroke-width': ROAD.edgeWidth, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  layer.appendChild(el('path', { d, fill: 'none', stroke: ROAD.fill, 'stroke-width': ROAD.fillWidth, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
}

/**
 * Roads that are only drawn (`roadArt` in the map, art only; M42b, the
 * operator's): each a line through its hexes' centres, which may lie off the
 * board, so a road can run on past the exfil it leads to or along the top of
 * the aqueduct and away, over ground whose terrain is whatever it was. Drawn
 * as the roads are, its corners rounded the same way.
 */
function drawRoadArt(layer, map) {
  const f = (p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  let d = '';
  for (const line of map.roadArt ?? []) {
    // A plain list of hexes, or { through, nudge: [x, y] } in hex radii, to
    // lay the line where a picture's own road is (M42c: the aqueduct's channel).
    const [nx, ny] = (line.nudge ?? [0, 0]).map((v) => v * map.hexSize);
    const points = (line.through ?? line).map(([q, r]) => axialToPixel(q, r, map.hexSize)).map((p) => ({ x: p.x + nx, y: p.y + ny }));
    if (points.length < 2) continue;
    d += `M${f(points[0])} `;
    for (let i = 1; i < points.length - 1; i++) d += `L${f(mid(points[i - 1], points[i]))} Q${f(points[i])} ${f(mid(points[i], points[i + 1]))} `;
    d += `L${f(points.at(-1))} `;
  }
  if (!d) return;
  layer.appendChild(el('path', { d, fill: 'none', stroke: ROAD.edge, 'stroke-width': ROAD.edgeWidth, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  layer.appendChild(el('path', { d, fill: 'none', stroke: ROAD.fill, 'stroke-width': ROAD.fillWidth, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
}

/**
 * Which hedgerow hexes are joined by a hedge: a spanning tree of each run of
 * neighbouring hedgerow hexes, so a clump of three touching hexes draws as a
 * bend, never a little triangle. The joins are chosen as a hedger would lay
 * them (M12, the "trident" by Ferme Lebrun): between the hexes with the fewest
 * hedgerow neighbours first, and on a tie the one that carries a hedge
 * straight on, so a line of hedge stays one line and two lines meet in a T,
 * not in a fork with a stub. In a fixed order, so the map always draws the
 * same. Keyed by hexKey, each a list of directions.
 */
function hedgeTree(map, flag = 'hedge') {
  const isHedge = (q, r) => Boolean(terrainArt(terrainIdAt(map, q, r))[flag]);
  const hexes = [];
  forEachCell(map, (q, r) => { if (isHedge(q, r)) hexes.push({ q, r }); });
  const degree = new Map(hexes.map((h) => [hexKey(h.q, h.r), NEIGHBOR_DIRS.filter((n) => isHedge(h.q + n.q, h.r + n.r)).length]));
  const edges = [];
  for (const h of hexes) {
    // Each pair once: the three directions E, SE, SW from each hex.
    for (const dir of [2, 3, 4]) {
      const n = NEIGHBOR_DIRS[dir];
      const next = { q: h.q + n.q, r: h.r + n.r };
      if (!isHedge(next.q, next.r)) continue;
      edges.push({ a: h, b: next, dir, weight: degree.get(hexKey(h.q, h.r)) + degree.get(hexKey(next.q, next.r)) });
    }
  }
  // Union-find, so no join closes a loop.
  const parent = new Map(hexes.map((h) => [hexKey(h.q, h.r), hexKey(h.q, h.r)]));
  const root = (k) => {
    while (parent.get(k) !== k) k = parent.get(k);
    return k;
  };
  const links = new Map();
  const has = (h, dir) => (links.get(hexKey(h.q, h.r)) ?? []).includes(dir);
  const join = (h, dir) => {
    const k = hexKey(h.q, h.r);
    if (!links.has(k)) links.set(k, []);
    links.get(k).push(dir);
  };
  // Carries a hedge straight on: either end already has a join the opposite way.
  const straight = (e) => Number(has(e.a, (e.dir + 3) % 6) || has(e.b, e.dir));
  let open = edges;
  while (open.length) {
    open = open.filter((e) => root(hexKey(e.a.q, e.a.r)) !== root(hexKey(e.b.q, e.b.r)));
    if (!open.length) break;
    let best = open[0];
    for (const e of open) {
      if (e.weight < best.weight || (e.weight === best.weight && straight(e) > straight(best))) best = e;
    }
    parent.set(root(hexKey(best.a.q, best.a.r)), root(hexKey(best.b.q, best.b.r)));
    join(best.a, best.dir);
    join(best.b, (best.dir + 3) % 6);
    open = open.filter((e) => e !== best);
  }
  return links;
}

/**
 * Where an objective's DESTROYED stamp goes: its middle, moved by its
 * `stampShift` in map.json (M35, art only), and by its
 * `stampNudge` in map.json (M31d, art only) while an objective beside it is
 * destroyed too, so two stamps side by side do not print over each other.
 */
function stampPoint(map, state, objective) {
  const mapObjective = map.objectives?.find((o) => o.id === objective.id);
  // `stampShift` (M35, art only) moves it always: the Rail Bridge's is
  // printed below the bridge, clear of the wreck and the train on it.
  const [sx, sy] = mapObjective?.stampShift ?? [0, 0];
  const middle = labelPoint(map, objective.hexes);
  const at = { ...middle, x: middle.x + sx * map.hexSize, y: middle.y + sy * map.hexSize };
  const nudge = mapObjective?.stampNudge;
  const crowded = state.objectives.some((o) => o.id !== objective.id && o.destroyed
    && o.hexes.some((h) => objective.hexes.some((mine) => hexDistance(h, mine) === 1)));
  if (!nudge || !crowded) return at;
  return { ...at, x: at.x + nudge[0] * map.hexSize, y: at.y + nudge[1] * map.hexSize };
}

/**
 * Place names, printed on the map under everything that moves. `labels` (M59d,
 * data/layout.json) moves each by [x, y] hex radii, by its name, and marks it
 * for the layout tool.
 */
function drawPlaces(layer, map, labels = null) {
  for (const place of map.places ?? []) {
    const style = PLACE[place.kind] ?? PLACE.other;
    const c = axialToPixel(place.at[0], place.at[1], map.hexSize);
    const [dx, dy] = labels?.places?.[place.name] ?? [0, 0];
    const x = c.x + dx * map.hexSize;
    const y = c.y + dy * map.hexSize;
    const attrs = {
      x, y, 'font-family': PLACE.font, 'font-size': style.size, 'font-weight': style.weight,
      'font-style': style.italic ? 'italic' : 'normal', 'letter-spacing': style.spacing,
      ...(place.angle ? { transform: `rotate(${place.angle} ${x} ${y})` } : {}),
    };
    const name = style.capitals ? place.name.toUpperCase() : place.name;
    const g = el('g');
    if (labels) g.dataset.layout = `${labels.layoutKey}:places:${place.name}`;
    if (style.halo !== false) {
      g.appendChild(text(name, { ...attrs, fill: 'none', stroke: style.halo ?? PLACE.halo, 'stroke-width': PLACE.haloWidth, 'stroke-linejoin': 'round', 'stroke-opacity': style.haloOpacity ?? 0.85 }));
    }
    g.appendChild(text(name, { ...attrs, fill: style.fill, 'fill-opacity': style.opacity ?? 1 }));
    layer.appendChild(g);
  }
}

/** The place names where data/layout.json has them (M59d), redrawn only when they move. */
export function paintPlaces(layers, labels) {
  const stamp = JSON.stringify([labels.layoutKey, labels.places]);
  if (layers.placesStamp === stamp) return;
  layers.placesStamp = stamp;
  layers.places.replaceChildren();
  drawPlaces(layers.places, layers.map, labels);
}

/** The directions from a hedgerow hex to the hedgerow hexes its hedge joins. */
// Worked out once per map: drawing memory, never written onto the map itself.
const hedgeTrees = new WeakMap();
const fenceTrees = new WeakMap();

function hedgeLinks(map, q, r) {
  if (!hedgeTrees.has(map)) hedgeTrees.set(map, hedgeTree(map));
  return [...(hedgeTrees.get(map).get(hexKey(q, r)) ?? [])];
}

/**
 * The perimeter wire (M29) as a line, joined hex to hex the way a hedge is
 * (the same spanning tree, so a corner never draws as a little triangle): a
 * strand of ink with a picket every few coils and the concertina's coils laid
 * along it. Art only; the rule is the wire's terrain.
 */
function drawFences(layer, map) {
  if (!fenceTrees.has(map)) fenceTrees.set(map, hedgeTree(map, 'fence'));
  const tree = fenceTrees.get(map);
  const f = (p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  let d = '';
  const spots = new Map();
  const lay = (from, to) => {
    const steps = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / WIRE.spacing));
    for (let i = 0; i <= steps; i++) {
      const p = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
      const key = `${Math.round(p.x / 3)},${Math.round(p.y / 3)}`;
      if (!spots.has(key)) spots.set(key, p);
    }
  };
  forEachCell(map, (q, r) => {
    if (!terrainArt(terrainIdAt(map, q, r)).fence) return;
    const links = [...(tree.get(hexKey(q, r)) ?? [])];
    if (links.length === 0) links.push(1);
    if (links.length === 1) links.push((links[0] + 3) % 6);
    const c = axialToPixel(q, r, map.hexSize);
    for (const dir of links) {
      const m = edgeMiddle(map, q, r, dir);
      d += `M${f(m)} L${f(c)} `;
      lay(m, c);
    }
  });
  if (!d) return;
  layer.appendChild(el('path', { d, fill: 'none', class: 'stroke-ink', 'stroke-width': WIRE.width, 'stroke-linecap': 'round' }));
  const coils = el('g', { fill: 'none', class: 'stroke-ink', 'stroke-width': WIRE.coilWidth });
  const posts = el('g', { class: 'stroke-ink', 'stroke-width': WIRE.postWidth, 'stroke-linecap': 'round' });
  [...spots.values()].forEach((p, i) => {
    coils.appendChild(el('ellipse', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), rx: WIRE.coil, ry: WIRE.coil * 0.8 }));
    if (i % WIRE.postEvery === 0) posts.appendChild(el('path', { d: `M${f(p)} l0 ${-WIRE.postLength}` }));
  });
  layer.append(coils, posts);
}

/**
 * Hedgerows as hedges: each hedgerow hex joins the middles of the edges its
 * hedge leaves by, like a road. A hedge that ends in a hex runs on through it
 * to the far edge, so it never stops short in the middle of a field.
 */
function drawHedges(layer, map) {
  const f = (p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  let d = '';
  // Where the clumps go (M17): every HEDGE_CLUMP.spacing along each hedge.
  const spots = new Map();
  const lay = (from, via, to, curved) => {
    const at = (t) => (curved
      ? { x: (1 - t) ** 2 * from.x + 2 * (1 - t) * t * via.x + t ** 2 * to.x, y: (1 - t) ** 2 * from.y + 2 * (1 - t) * t * via.y + t ** 2 * to.y }
      : { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
    const steps = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / HEDGE_CLUMP.spacing));
    for (let i = 0; i <= steps; i++) {
      const p = at(i / steps);
      // Neighbouring hexes share the edge's middle: one clump there, not two.
      const key = `${Math.round(p.x / 3)},${Math.round(p.y / 3)}`;
      if (!spots.has(key)) spots.set(key, p);
    }
  };
  forEachCell(map, (q, r) => {
    if (!terrainArt(terrainIdAt(map, q, r)).hedge) return;
    const links = hedgeLinks(map, q, r);
    if (links.length === 0) return;
    if (links.length === 1) links.push((links[0] + 3) % 6);
    const c = axialToPixel(q, r, map.hexSize);
    const mids = links.map((dir) => edgeMiddle(map, q, r, dir));
    if (mids.length === 2) {
      d += `M${f(mids[0])} Q${f(c)} ${f(mids[1])} `;
      lay(mids[0], c, mids[1], true);
    } else {
      for (const m of mids) {
        d += `M${f(m)} L${f(c)} `;
        lay(m, null, c, false);
      }
    }
  });
  if (!d) return;
  // The hedge's bottom, in ink, so no paper shows between the clumps.
  layer.appendChild(el('path', {
    d, fill: 'none', class: 'stroke-ink', 'stroke-width': HEDGE.edgeWidth, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  }));
  // Each clump's look, size and nudge fixed by where it stands, never rolled;
  // now and then one grows into a tree. Laid top to bottom so each overlaps
  // the one behind it, every shadow first.
  const clumps = [...spots.values()].map((p, i) => {
    const pick = wobbleAt(p.x, p.y);
    const tree = Math.abs(Math.round(pick * 1000)) % HEDGE_CLUMP.treeEvery === 0;
    const [lo, hi] = HEDGE_CLUMP.scale;
    const k = tree ? HEDGE_CLUMP.treeScale : lo + ((pick + 1) / 2) * (hi - lo);
    const size = HEDGE_CLUMP.size * k;
    const x = p.x + wobbleAt(p.y, p.x) * HEDGE_CLUMP.jitter;
    const y = p.y + wobbleAt(p.x + 1, p.y) * HEDGE_CLUMP.jitter;
    const variant = 1 + (Math.abs(Math.round(pick * 997)) % HEDGE_CLUMP.variants);
    return { x: x - size / 2, y: y - size / 2, size, id: `hedge-clump-0${variant}`, order: y + i * 1e-6 };
  }).sort((a, b) => a.order - b.order);
  for (const c of clumps) layer.appendChild(el('use', { href: `#${c.id}-shadow`, x: c.x, y: c.y, width: c.size, height: c.size }));
  for (const c of clumps) layer.appendChild(el('use', { href: `#${c.id}`, x: c.x, y: c.y, width: c.size, height: c.size }));
}

/**
 * The railway: through where it runs in each of its hexes (railTrack),
 * carried on past the first and last to the board's edge (past the last only
 * where the map has no `railwayStops`), as a bed, two rails
 * and the sleepers across them. Straight lines between those points, each
 * corner rounded off from the middle of the one before to the middle of the
 * one after, so the line never swings out past them (M49c, the operator's:
 * France's line was a switchback over the hedge where it steps down a row).
 */
function drawRailway(layer, map, edge, railway) {
  const points = [...railway.values()].map((h) => h.at);
  if (points.length < 2) return;
  const reach = (edge.right - edge.left) + (edge.bottom - edge.top);
  const extend = (from, to) => {
    const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    return { x: to.x + ((to.x - from.x) / len) * reach, y: to.y + ((to.y - from.y) / len) * reach };
  };
  const f = (v) => `${v.x.toFixed(2)},${v.y.toFixed(2)}`;
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  let d = `M${f(extend(points[1], points[0]))} L${f(points[0])} L${f(mid(points[0], points[1]))}`;
  for (let i = 1; i < points.length - 1; i++) d += ` Q${f(points[i])} ${f(mid(points[i], points[i + 1]))}`;
  // A line that ends on the board (`railwayStops`, M59b, art only: Gunnerside's
  // runs into the cable duct) stops at its last point instead of running off.
  d += ` L${f(points.at(-1))}${map.railwayStops ? '' : ` L${f(extend(points.at(-2), points.at(-1)))}`}`;
  const rail = (attrs) => el('path', { d, fill: 'none', 'stroke-linecap': 'butt', 'stroke-linejoin': 'round', ...attrs });
  layer.appendChild(rail({ stroke: RAIL.bed, 'stroke-width': RAIL.bedWidth, 'stroke-opacity': RAIL.bedOpacity }));
  layer.appendChild(rail({ stroke: RAIL.rail, 'stroke-width': RAIL.railWidth }));
  layer.appendChild(rail({ stroke: RAIL.gauge, 'stroke-width': RAIL.gaugeWidth }));
  layer.appendChild(rail({ stroke: RAIL.sleeper, 'stroke-width': RAIL.sleeperWidth, 'stroke-dasharray': RAIL.sleeperDash }));
}

/** Water gets a bank on every edge that faces dry land on the board. */
function drawBanks(hex, map, q, r, center, water) {
  NEIGHBOR_DIRS.forEach((d, dir) => {
    const next = terrainIdAt(map, q + d.q, r + d.r);
    if (next === null || water.includes(next)) return;
    const g = el('g', { transform: `translate(${center.x - 40} ${center.y - 46}) rotate(${directionAngle(dir)} 40 46)` });
    g.appendChild(el('use', { href: '#terrain-canal-edge', width: 80, height: 92 }));
    hex.appendChild(g);
  });
}

function text(content, attrs) {
  const node = el('text', {
    'text-anchor': 'middle',
    'dominant-baseline': 'middle',
    'font-family': TYPE.typewriter,
    'pointer-events': 'none',
    ...attrs,
  });
  node.textContent = content;
  return node;
}

/**
 * Redraw everything that changes.
 *
 * @param {object} layers from createBoard
 * @param {object} state
 * @param {object} view derived in main.js — pathing, vision and detection are
 *        game rules and do not belong in a render module.
 */
export function renderPieces(layers, state, view) {
  const { corners, map } = layers;
  for (const layer of [layers.art, layers.vision, layers.chutes, layers.sites, layers.reachable, layers.routes, layers.path, layers.highlight, layers.counters, layers.tokens, layers.risk, layers.effects, layers.speech]) {
    layer.replaceChildren();
  }
  const now = performance.now();

  drawArt(layers, state, view);
  drawVision(layers, view.visionById, view.hoverEnemy);
  // What the hovered enemy will see next turn, if the turn ended now (M13b):
  // a dashed outline only, so it never reads as this turn's risk.
  if (view.hoverEnemyNextArea) {
    drawAreaEdge(layers, layers.vision, view.hoverEnemyNextArea, [[VISION.edgeCasing, VISION.edgeCasingWidth]]);
    drawAreaEdge(layers, layers.vision, view.hoverEnemyNextArea, [[VISION.nextEdge, VISION.nextEdgeWidth]], { 'stroke-dasharray': VISION.nextDash });
  }
  drawSites(layers, state, view);
  const runNames = view.drop ? drawDrop(layers, view.drop) : [];
  if (view.drop && !view.drop.runs.some((r) => r.selected)) drawGhostPlanes(layers, view.drop.runs, now);

  // Where he can go and the leader's orders: every outline's paper casing
  // first, then every line, so where two run along the same hex edge neither
  // casing blanks out the other's line (M13: Dutch's two rings).
  if (view.reachable) drawReachable(layers, view.reachable, view.dangerWash);
  if (view.printWatch?.size) drawPrintWatch(layers, view.printWatch);
  const outlines = [
    view.reachable && { area: view.reachable, casing: [PATH.reachableEdgeCasing, PATH.reachableEdgeCasingWidth], line: [PATH.reachableEdge, PATH.reachableEdgeWidth], extra: {} },
    // The far bank he could swim to this turn (M49d), in the range's blue, dotted.
    view.swimArea?.size && { area: view.swimArea, casing: [PATH.reachableEdgeCasing, PATH.swimEdgeCasingWidth], line: [PATH.reachableEdge, PATH.swimEdgeWidth], extra: { 'stroke-dasharray': PATH.swimDash, 'stroke-linecap': 'round' } },
    view.commandArea && { area: view.commandArea, casing: [COMMAND.casing, COMMAND.casingWidth], line: [COMMAND.stroke, COMMAND.width], extra: { 'stroke-dasharray': COMMAND.dash } },
    // The inner band, where his orders are strongest (M12), in a finer dash.
    view.commandCloseArea && { area: view.commandCloseArea, casing: [COMMAND.casing, COMMAND.casingWidth], line: [COMMAND.stroke, COMMAND.width], extra: { 'stroke-dasharray': COMMAND.closeDash } },
  ].filter(Boolean);
  for (const o of outlines) drawAreaEdge(layers, layers.reachable, o.area, [o.casing]);
  for (const o of outlines) drawAreaEdge(layers, layers.reachable, o.area, [o.line], o.extra);

  for (const route of view.routes) drawRoute(layers, route);

  if (view.targets) drawTargets(layers, view.targets);
  if (view.throwPreview) drawThrow(layers, view.throwPreview);

  if (view.plan && !view.planHidden) drawPlan(layers, view.plan, view.risk);
  if (view.plan && !view.planHidden) for (const hex of view.bootHexes ?? []) drawBootMark(layers, hex);
  if (view.plan && view.risk && !view.planHidden) drawRisk(layers, view.plan, view.risk, { enemies: state.enemies, cover: view.coverAt, now });
  else if (view.landing) drawRisk(layers, view.landing.plan, view.landing.risk);

  for (const hex of view.searchHexes) drawContact(layers, hex);
  for (const noise of state.noises) drawNoise(layers, noise);
  for (const body of state.bodies) {
    // A knifed enemy lies in a faint stain (M16), under the body; just after
    // the knife the stain spreads out from under him (M17).
    const knife = view.strikeShow;
    if (body.knifed && knife?.kind === 'knife' && knife.at.q === body.q && knife.at.r === body.r) drawBloodSpreading(layers, body, now - knife.since);
    else if (body.knifed) drawOnGround(layers, 'effect-blood-splat', body, -1, KNIFE_SPLAT.stainSize, KNIFE_SPLAT.stainOffset, { opacity: KNIFE_SPLAT.stainOpacity });
    drawOnGround(layers, body.enemyId ? 'marker-body-enemy' : 'marker-body', body, -1, MARKER.bodySize, MARKER.bodyOffset);
  }
  const show = view.dropShow ? dropTimeline(map, view.dropShow) : null;
  const elapsed = show ? now - view.dropShow.since : 0;
  drawPrints(layers, view, now);
  for (const chute of state.parachutes) appear(drawParachute(layers, chute), show?.byUnit.get(chute.unitId), elapsed);
  // A supply canister (SPEC.md §9, M41), across the hex from the charges in it.
  // Its charges are counted in dots (M42b), not drawn as one satchel on another.
  const inCanister = (hex) => (state.canisters ?? []).some((c) => c.q === hex.q && c.r === hex.r);
  // Neither is there until it has come down (M43c, the operator's: they were
  // on the ground the moment the stick jumped).
  const canisterCue = view.canisterCue ?? null;
  for (const canister of state.canisters ?? []) {
    const nodes = [
      drawOnGround(layers, 'marker-canister', canister, -1, MARKER.canisterSize),
      ...drawCanisterDots(layers, canister, state.droppedCharges.filter((c) => c.q === canister.q && c.r === canister.r).length),
    ];
    const landAt = canisterCue?.at[canister.id];
    if (landAt !== undefined) for (const node of nodes) appear(node, { landAt }, now - canisterCue.since);
  }
  for (const charge of state.droppedCharges) if (!inCanister(charge)) drawOnGround(layers, 'marker-charge', charge, 1);
  for (const enemy of state.enemies) if (enemy.watching) drawWatch(layers, enemy);

  if (state.selectedHex) {
    layers.highlight.appendChild(el('polygon', {
      points: cornersToPoints(axialToPixel(state.selectedHex.q, state.selectedHex.r, map.hexSize), corners),
      fill: 'none',
      stroke: SELECTION.stroke,
      'stroke-width': SELECTION.strokeWidth,
    }));
  }
  if (view.highlightHex) drawHighlight(layers, view.highlightHex);

  for (const enemy of state.enemies) {
    const hovered = enemy.id === view.hoverEnemy?.id;
    const counter = drawEnemy(enemy, map, hovered, view.hearsIds?.has(enemy.id), view.nextFacing?.get(enemy.id));
    // Suppressed, or the turn after, when it sees and fires again but a
    // gunner can still kill it (SPEC.md §4): two markers, since M15.
    if (enemy.suppressed) counter.appendChild(marker('marker-suppressed', 38, -12));
    else if (enemy.openToKill) counter.appendChild(marker('marker-open-kill', 38, -12));
    if (!enemy.killable) counter.appendChild(marker('marker-no-kill', -10, -12));
    // What the selected man could do to it now (M46): the pen's red disc,
    // a knife or a crosshair, on its top left corner.
    const strike = view.strikes?.get(enemy.id);
    if (strike) {
      const mark = el('g', { class: 'nd-point', 'pointer-events': 'none' });
      mark.appendChild(marker(`marker-strike-${strike}`, CUE.strikeAt.x, CUE.strikeAt.y + (enemy.killable ? 0 : MARKER.size), CUE.strikeSize));
      counter.appendChild(mark);
    }
    // The garrison's turn (M15): a red "!" pops on each enemy that spotted a
    // man or found something, once it has got there. After the show it stays
    // on the chip for the player's turn, with a rollover saying what it saw or
    // found (M20, the operator's).
    const alarm = view.garrisonShow?.alarmed.get(enemy.id);
    const alarmAt = [(COUNTER.size - GARRISON_SHOW.alarmSize) / 2 - 2, -GARRISON_SHOW.alarmSize - 2];
    const elapsed = view.garrisonShow ? now - view.garrisonShow.since : Infinity;
    if (alarm !== undefined && elapsed < view.garrisonShow.length + GARRISON_SHOW.alarmLingerMs) {
      const pop = marker('marker-spotted', ...alarmAt, GARRISON_SHOW.alarmSize);
      pop.style.transformBox = 'fill-box';
      pop.style.transformOrigin = '50% 100%';
      playFrom(pop, [
        { opacity: 0, transform: 'scale(0.3)' }, { opacity: 1, transform: 'scale(1.25)', offset: 0.5 }, { opacity: 1, transform: 'scale(1)' },
      ], { delay: alarm, duration: GARRISON_SHOW.popMs, easing: 'steps(3, end)' }, elapsed);
      counter.appendChild(pop);
      const cry = cryBubble(view.cries?.get(enemy.id));
      if (cry) {
        playFrom(cry, [{ opacity: 0 }, { opacity: 1 }], { delay: alarm, duration: GARRISON_SHOW.popMs }, elapsed);
        counter.appendChild(cry);
      }
    } else if (view.alarmed?.has(enemy.id)) {
      const cry = cryBubble(view.cries?.get(enemy.id));
      if (cry) counter.appendChild(cry);
      const node = marker('marker-spotted', ...alarmAt, GARRISON_SHOW.alarmSize);
      node.setAttribute('pointer-events', 'all');
      node.dataset.q = enemy.q;
      node.dataset.r = enemy.r;
      node.addEventListener('mouseenter', () => layers.handlers.onEnemyMarkerHover?.(enemy.id, node));
      node.addEventListener('mouseleave', () => layers.handlers.onMarkerLeave?.());
      node.addEventListener('click', () => layers.handlers.onHexClick(enemy.q, enemy.r));
      counter.appendChild(node);
    }
    // Walked its steps this enemy phase, like a man his path (M15).
    const mover = el('g', {});
    mover.appendChild(counter);
    layers.counters.appendChild(mover);
    // At the pace of the show that set it off; after it, only a journey
    // already under way is carried on, at the pace it began at.
    travel(layers, mover, enemy, now, `enemy:${enemy.id}`, enemy.walked, view.garrisonShow?.msPerHex ?? GARRISON_SHOW.msPerHex.calm);
  }
  // The enemy being aimed at (M15), or the man being aided (M17), over his counter.
  if (view.aim) {
    const p = axialToPixel(view.aim.q, view.aim.r, map.hexSize);
    const size = map.hexSize * MARKER.aimScale;
    layers.tokens.appendChild(el('use', {
      href: `#marker-${view.aim.icon ?? 'aim'}${view.aim.ok ? '' : '-no'}`, x: p.x - size / 2, y: p.y - size / 2, width: size, height: size, 'pointer-events': 'none',
    }));
  }

  state.units.forEach((unit, i) => {
    if (!unit.landed || unit.dead || unit.out) {
      // Drawn alive last time and dead now: he has just been killed.
      if (unit.dead && layers.motion.has(`unit:${unit.id}`)) layers.deaths.set(unit.id, { since: now, q: unit.q, r: unit.r });
      if (unit.dead) drawDeath(layers, unit, i + 1, now);
      layers.motion.delete(`unit:${unit.id}`);
      return;
    }
    // The number on the counter is the trooper's place in the roster, which is
    // also his 1-6 hotkey and his position in the panel. One ordering, shown
    // in three places.
    const counter = drawCounter(unit, i + 1, map, unit.id === state.selectedUnitId);
    // Under the mouse (M23): the dashed ring a hovered enemy wears, his card in the readout.
    if (unit.id === view.hoverManId && unit.id !== state.selectedUnitId) hoverRing(counter);
    if (view.aidTargetIds?.has(unit.id)) targetRing(counter);
    // In an enemy's sights, and fired on as things stand (M45): a crosshair
    // throbs over him until he has broken contact.
    if (view.firedOn?.has(unit.id)) {
      const size = CUE.sightsSize;
      const sights = el('g', { class: 'nd-point', 'pointer-events': 'none', opacity: CUE.sightsOpacity });
      sights.appendChild(marker('marker-aim', (COUNTER.size - size) / 2 - 2, (COUNTER.size - size) / 2 - 2, size));
      counter.appendChild(sights);
    }
    // In contact top right, where the eye goes first; his condition top left.
    // Each marker has a rollover saying what it means (M11).
    if (unit.inContact) counter.appendChild(hoverMarker(layers, 'marker-spotted', 38, -12, unit));
    if (unit.hits > 0 && !unit.stabilised) counter.appendChild(hoverMarker(layers, 'marker-wounded', -6, -12, unit));
    if (unit.hidden) counter.appendChild(hoverMarker(layers, 'marker-hidden', MARKER.hiddenAt.x, MARKER.hiddenAt.y, unit));
    // Faint on any man who could swim from here with his turn unspent, full
    // on the selected man who can swim now (M49b).
    const swim = view.swimMarks?.get(unit.id);
    if (swim) {
      const wave = hoverMarker(layers, 'marker-swim', MARKER.swimAt.x, MARKER.swimAt.y, unit);
      if (swim === 'faint') wave.setAttribute('opacity', MARKER.swimFaint);
      counter.appendChild(wave);
    }
    // Too far from the way out to make it before the night ends (M46).
    if (view.late?.has(unit.id)) counter.appendChild(hoverMarker(layers, 'marker-late', CUE.lateAt.x, CUE.lateAt.y, unit, CUE.lateSize));
    // The orders on the right, beside the AP they add to, clear of the rank flash (M12).
    // One chevron for the ordinary orders, two for the strongest, beside him.
    // Smaller since M14's blue AP dots say the same (M15: it outshone Dutch's own rank flash),
    // centred where it was.
    if (unit.commandBonus > 0) {
      const size = MARKER.size * MARKER.ordersScale;
      counter.appendChild(hoverMarker(layers, ordersMarkerId(unit.commandBonus), 51 - size / 2, 31 - size / 2, unit, size));
    }
    const mover = el('g', {});
    mover.appendChild(counter);
    layers.counters.appendChild(mover);
    travel(layers, mover, unit, now, `unit:${unit.id}`, unit.trail, MOTION.travelMsPerHex);
    appear(counter, show?.byUnit.get(unit.id), elapsed);
  });

  drawBlasts(layers, state, now);
  if (view.garrisonShow) drawHeard(layers, view.garrisonShow, now);
  // The runs' rings draw on first and the targets' after them (M49b, the operator's).
  const runRings = view.dropCue && runNames.length ? runNames.length : 0;
  drawTargetRings(layers, view.targetRings, now, runRings ? (runRings - 1) * CUE.runRing.staggerMs + CUE.runRing.drawMs + CUE.runRing.gapMs : 0);
  if (runRings) drawDropCue(layers, view.dropCue, runNames, view.dropCueAt, now);
  else layers.runRingsSince = null;
  if (view.chargeCue) drawChargeCue(layers, view.chargeCue, now);
  // What the turn card's hint is about, ringed while the card is up (M46).
  for (const hex of view.hintRings ?? []) penRing(layers, axialToPixel(hex.q, hex.r, map.hexSize), now, hex.wide ? CUE.manRingRadius : CUE.pointRingRadius);
  if (view.ghost) drawGhost(layers, view.ghost, now);
  else if (layers.cueSince) layers.cueSince.ghostFor = null;
  if (view.getClear) drawGetClear(layers, view.getClear);
  for (const note of view.manNotes ?? []) drawManNote(layers, note);
  if (view.selectCue || view.canisterRings) drawSelectCue(layers, state, now, { men: view.selectCue, canisters: view.canisterRings, canisterCue });
  if (view.shotShow) drawShot(layers, view.shotShow, now);
  if (view.strikeShow?.kind === 'cut') {
    const objective = state.objectives.find((o) => o.id === view.strikeShow.objectiveId);
    if (objective) drawPowerCut(layers, objective, now - view.strikeShow.since);
  }
  if (view.flyShow) drawDiversion(layers, view.flyShow, now - view.flyShow.since);
  if (show) drawDropShow(layers, view.dropShow, show, elapsed);
  // Nobody speaks until the stick is down.
  else drawSpeech(layers, state, view.speakers ?? new Set());
  // Over the speech, so a man's line never hides what to press (M31b).
  // The charge note last of all (M37): the setter's own line would cover it.
  if (view.chargeNote) drawChargeNote(layers, view.chargeNote);
}

// --- target rings (SPEC.md §11) --------------------------------------------------

/**
 * Marker-pen rings round the targets and the exfil, before a drop run is
 * picked. Each is drawn on once, in turn; a redraw part-way carries on. When
 * they go, the drawing memory goes with them, so they draw on again if the
 * player goes back to no run.
 */
function drawTargetRings(layers, rings, now, waitMs = 0) {
  if (!rings) {
    layers.ringsSince = null;
    return;
  }
  layers.ringsSince ??= now;
  const elapsed = now - layers.ringsSince;
  const { map } = layers;
  const edge = boardEdges(map);
  const midX = (edge.left + edge.right) / 2;
  // Over the garrison's chips (M42b, the operator's: a chip on a ringed
  // target cut the pen mark in two), kept to the board; the notes stay on top.
  const pen = el('g', { 'clip-path': 'url(#board-edge)' });
  layers.tokens.appendChild(pen);
  rings.forEach((ring, i) => {
    const points = ring.hexes.map((h) => axialToPixel(h.q, h.r, map.hexSize));
    const half = { x: map.hexSize * Math.sqrt(3) / 2, y: map.hexSize };
    const left = Math.min(...points.map((p) => p.x)) - half.x, right = Math.max(...points.map((p) => p.x)) + half.x;
    // The ring takes in the name printed over the hexes, so the pen never
    // runs through the words (M12: it crossed RAIL BRIDGE).
    const labelTop = Math.min(...points.map((p) => p.y)) - map.hexSize * OBJECTIVE.labelLift - OBJECTIVE.labelSize;
    const top = Math.min(Math.min(...points.map((p) => p.y)) - half.y, labelTop), bottom = Math.max(...points.map((p) => p.y)) + half.y;
    const c = { x: (left + right) / 2, y: (top + bottom) / 2 };
    const margin = ring.tight ? RINGS.tightMargin : RINGS.margin;
    const rx = (right - left) / 2 + margin, ry = (bottom - top) / 2 + margin;
    const colour = RINGS[ring.colour] ?? RINGS.red;
    const loops = ring.primary ? 2 : 1;
    for (let loop = 0; loop < loops; loop++) {
      const d = penLoop(c, rx, ry, loop);
      const path = el('path', { d, fill: 'none', stroke: colour, 'stroke-width': RINGS.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', pathLength: 1, 'stroke-dasharray': 1, opacity: RINGS.opacity });
      pen.appendChild(path);
      playFrom(path, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
        delay: waitMs + (i + loop * 0.5) * RINGS.staggerMs, duration: RINGS.drawMs,
      }, elapsed);
    }
    // The note, on the side of the ring toward the middle of the board. It may
    // be several lines; the last sits just above the ring.
    const east = ring.beside || c.x < midX;
    // `noteNudge` (data/layout.json, M48k; each map's since M29b) moves the note by [x, y] hex radii into clear ground.
    const [nx, ny] = (ring.noteNudge ?? [0, 0]).map((v) => v * map.hexSize);
    const x = (ring.beside ? c.x + rx + 12 : east ? c.x + rx * 0.75 : c.x - rx * 0.75) + nx;
    // A ring with no note (M28: all but the first of many targets) is the pen mark alone.
    const lines = [].concat(ring.note ?? []);
    if (lines.length === 0) return;
    const note = text('', {
      'text-anchor': east ? 'start' : 'end', 'font-family': SPEECH.font, 'font-weight': 'bold',
      'font-size': RINGS.noteSize, fill: colour, stroke: RINGS.halo, 'stroke-width': 4, 'paint-order': 'stroke', 'stroke-linejoin': 'round',
    });
    // Above the ring, or under it if the lines would run off the top of the
    // board (M12: the exchange's four lines did).
    const lead = RINGS.noteSize * RINGS.noteLeading;
    const above = c.y - ry - 8 - (lines.length - 1) * lead - RINGS.noteSize / 2 >= edge.top;
    lines.forEach((words, k) => {
      // `beside`: level with the ring's middle, just off its right-hand side.
      const y = ny + (ring.beside ? c.y - ((lines.length - 1) / 2 - k) * lead
        : above ? c.y - ry - 8 - (lines.length - 1 - k) * lead : c.y + ry + 16 + k * lead);
      const span = el('tspan', { x, y });
      span.textContent = words;
      note.appendChild(span);
    });
    // `bigNote` (M41b, the operator's): lines under the note in bigger letters,
    // for the one thing about this ring the player must not miss.
    (ring.bigNote ?? []).forEach((words, k) => {
      const size = RINGS.noteSize * RINGS.bigNoteScale;
      const span = el('tspan', { x, y: ny + c.y + ((lines.length - 1) / 2) * lead + (k + 1) * size * RINGS.noteLeading + 4, 'font-size': size, fill: RINGS.red });
      span.textContent = words;
      note.appendChild(span);
    });
    if (ring.layoutKey) note.dataset.layout = ring.layoutKey;
    layers.effects.appendChild(note);
    playFrom(note, [{ opacity: 0 }, { opacity: 1 }], { delay: waitMs + i * RINGS.staggerMs + RINGS.drawMs, duration: 120 }, elapsed);
  });
}

/** One turn of the pen round an ellipse, a little past where it began: a path's `d`. */
function penLoop(c, rx, ry, loop = 0) {
  const start = -2.2 + loop * 0.9 + wobbleAt(c.x, c.y);
  const phase = (wobbleAt(c.y + loop, c.x) + 1) * Math.PI;
  const turns = 1 + RINGS.overshoot;
  let d = '';
  const steps = 64;
  for (let k = 0; k <= steps; k++) {
    const t = start + (k / steps) * turns * Math.PI * 2;
    // The pen drifts outward as it goes round, so the ends pass each other.
    // A hand's sway, not pen noise: two slow waves, phased by where it is.
    const sway = Math.sin(2 * t + phase) * 0.6 + Math.sin(3 * t + phase * 2) * 0.4;
    const grow = 1 + (k / steps) * 0.07 + loop * 0.05 + sway * RINGS.wobble;
    const x = c.x + Math.cos(t) * rx * grow, y = c.y + Math.sin(t) * ry * grow;
    d += `${k === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)} `;
  }
  return d;
}

// --- where to start (M21) --------------------------------------------------------

/** Pen lettering, haloed in paper so it reads over the map. */
function penLetters(lines, x, y, sizes, colour = CUE.colour) {
  const note = text('', {
    'font-family': SPEECH.font, 'font-weight': 'bold', fill: colour,
    stroke: CUE.halo, 'stroke-width': 6, 'paint-order': 'stroke', 'stroke-linejoin': 'round',
  });
  let dy = 0;
  lines.forEach((words, k) => {
    const span = el('tspan', { x, y: y + dy, 'font-size': sizes[k] ?? sizes.at(-1) });
    span.textContent = words;
    note.appendChild(span);
    dy += (sizes[k] ?? sizes.at(-1)) * 0.55 + (sizes[k + 1] ?? sizes.at(-1)) * 0.6;
  });
  return note;
}

/** A group that throbs from where it began, so a redraw does not restart it. */
function throbbing(layers, key, now) {
  const g = el('g', { class: 'nd-throb', 'pointer-events': 'none' });
  layers.cueSince ??= {};
  layers.cueSince[key] ??= now;
  g.style.animationDelay = `${-Math.round(now - layers.cueSince[key])}ms`;
  return g;
}

/**
 * Before the jump (M21, from playtesting: a first-timer did not know where to
 * begin): PICK A DROP DIRECTION among the runs' names until one is picked,
 * then HIT SPACE TO JUMP, in the player's pen. Still since M24 (the
 * operator's): the throb is kept for the men's rings. In the blue of our
 * kit, with a blue ring round each run to choose from, or round the one
 * chosen (M46, the operator's: in red it read as one with the targets' rings).
 */
function drawDropCue(layers, cue, names, place = null, now = 0) {
  // Where it centres is a hex in data/layout.json (M48k; each map's `dropCueAt`
  // since M29b), or with none the middle of the runs' names.
  const at = place?.at && axialToPixel(place.at[0], place.at[1], layers.map.hexSize);
  const x = at ? at.x : names.reduce((sum, p) => sum + p.x, 0) / names.length;
  const y = at ? at.y : names.reduce((sum, p) => sum + p.y, 0) / names.length;
  // Said for as many runs as the map has (M48b, the operator's: "press 1-3"
  // and "pick" on the practice ground, which has one).
  const pick = names.length === 1 ? ['CLICK THE DROP RUN', 'click its name, or press 1'] : ['PICK A DROP DIRECTION', `click a run's name, or press 1-${names.length}`];
  const lines = cue === 'pick' ? pick : ['HIT SPACE TO JUMP', 'or click the run again'];
  const g = el('g', { 'pointer-events': 'none' });
  const { padX, padY, width, opacity, drawMs, staggerMs } = CUE.runRing;
  // Each ring is drawn on once, in turn, as the targets' are (M49b, the
  // operator's); a redraw part-way carries on, and the one chosen stays drawn.
  layers.runRingsSince ??= now;
  const elapsed = now - layers.runRingsSince;
  names.forEach((tab, i) => {
    if (cue !== 'pick' && !tab.selected) return;
    const d = penLoop(tab, tab.w / 2 + padX, tab.h / 2 + padY);
    const pen = { d, fill: 'none', 'stroke-linecap': 'round', pathLength: 1, 'stroke-dasharray': 1 };
    for (const path of [
      el('path', { ...pen, stroke: CUE.halo, 'stroke-width': width + 4, opacity: 0.7 }),
      el('path', { ...pen, stroke: dropCueColour(), 'stroke-width': width, 'stroke-linejoin': 'round', opacity }),
    ]) {
      g.appendChild(path);
      playFrom(path, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { delay: i * staggerMs, duration: drawMs }, elapsed);
    }
  });
  const letters = penLetters(lines, x, y, [CUE.size, CUE.subSize], dropCueColour());
  // The lettering is what the layout tool drags (M48k), from where it stands now.
  if (place?.layoutKey) {
    letters.dataset.layout = place.layoutKey;
    letters.dataset.layoutAt = JSON.stringify(place.at ?? pixelsToAxial([x, y], layers.map.hexSize).map((v) => Math.round(v * 100) / 100));
  }
  g.appendChild(letters);
  layers.effects.appendChild(g);
}

/**
 * Once the stick is down (M21): a pen ring round each man who can act, until
 * the player first selects one, and a note over the topmost saying so.
 */
function drawSelectCue(layers, state, now, { men: forMen = true, canisters = false, canisterCue = null } = {}) {
  const { map } = layers;
  const men = state.units.filter((u) => u.landed && !u.dead && !u.out && u.ap > 0);
  if (!men.length) return;
  const points = men.map((u) => axialToPixel(u.q, u.r, map.hexSize));
  // Each ring throbs about its own man (M22, the operator's: one group for
  // all of them swelled from the group's middle, so the rings slid off the
  // counters), at half strength. Not while the drop is still being shown,
  // when only the canisters' rings are drawn, as each lands (M43c).
  for (const p of forMen ? points : []) {
    const g = throbbing(layers, 'select', now);
    g.setAttribute('opacity', CUE.ringOpacity);
    g.appendChild(el('circle', { cx: p.x, cy: p.y, r: CUE.ringRadius + 3, fill: 'none', stroke: CUE.halo, 'stroke-width': CUE.ringWidth + 4, opacity: 0.8 }));
    g.appendChild(el('circle', { cx: p.x, cy: p.y, r: CUE.ringRadius, fill: 'none', stroke: CUE.colour, 'stroke-width': CUE.ringWidth }));
    layers.effects.appendChild(g);
  }
  // The note in the middle of the men (M22, the operator's; over the topmost
  // until then), kept on the board.
  const edge = boardEdges(map);
  const middle = { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length };
  // The lettering is wider than half its size a letter (M33b, the operator's:
  // men down by the west edge put the C of CLICK off the map).
  const width = 'CLICK A MAN TO START'.length * CUE.noteSize * CUE.noteAdvance;
  const x = Math.min(Math.max(middle.x, edge.left + width / 2 + CUE.noteEdgeGap), edge.right - width / 2 - CUE.noteEdgeGap);
  const y = Math.min(Math.max(middle.y, edge.top + CUE.noteSize), edge.bottom - 8);
  // The canisters' names keep clear of where the note is, or will be once
  // the stick is down, so no name moves when it is lettered.
  if (canisters) drawCanisterCue(layers, state, { x, y: y - CUE.noteSize / 2, w: width, h: CUE.noteSize * 1.4 }, canisterCue, now);
  // Over the canisters' rings (M43c, the operator's: a ring crossed its letters).
  if (forMen) layers.effects.appendChild(penLetters(['CLICK A MAN TO START'], x, y, [CUE.noteSize]));
}

/**
 * A few words in the pen under one of our men (M45): HOVER A HEX. CLICK TO GO.
 * until the first move of the game, and BREAK CONTACT! under a man who will
 * be fired on. `note` is { q, r, words }. Kept whole on the board.
 */
function drawManNote(layers, note) {
  const { map } = layers;
  const p = axialToPixel(note.q, note.r, map.hexSize);
  const edge = boardEdges(map);
  const size = CUE.manNoteSize;
  // A second, smaller line under the first where a note has one (M57: TRACKS!).
  const lines = note.under ? [note.words, note.under] : [note.words];
  const sizes = note.under ? [size, size * CUE.manNoteUnderScale] : [size];
  const width = Math.max(...lines.map((l, i) => l.length * sizes[i] * CUE.noteAdvance));
  const x = Math.min(Math.max(p.x, edge.left + width / 2 + CUE.noteEdgeGap), edge.right - width / 2 - CUE.noteEdgeGap);
  // Under a lesson's wide ring on a man (M48b), clear of it.
  const drop = CUE.manNoteDrop + (note.low ? CUE.manRingNoteDrop : 0);
  const tall = sizes.reduce((n, h) => n + h, 0);
  const under = p.y + drop + tall <= edge.bottom;
  const letters = penLetters(lines, x, under ? p.y + drop : p.y - drop - tall + size * 1.4, sizes);
  letters.setAttribute('pointer-events', 'none');
  layers.effects.appendChild(letters);
}

/** A throbbing pen ring round a hex's middle: where the charge goes (M43c), what a hint is about (M46). A lesson's ring on a man is wider, round his whole hex (M48b). */
function penRing(layers, p, now, radius = CUE.pointRingRadius) {
  const g = el('g', { class: 'nd-point', 'pointer-events': 'none', opacity: CUE.pointRingOpacity });
  layers.cueSince ??= {};
  layers.cueSince.point ??= now;
  g.style.animationDelay = `${-Math.round(now - layers.cueSince.point)}ms`;
  g.appendChild(el('circle', { cx: p.x, cy: p.y, r: radius, fill: 'none', stroke: CUE.halo, 'stroke-width': CUE.pointRingWidth + 4, opacity: 0.8 }));
  g.appendChild(el('circle', { cx: p.x, cy: p.y, r: radius, fill: 'none', stroke: CUE.colour, 'stroke-width': CUE.pointRingWidth }));
  layers.effects.appendChild(g);
}

/**
 * The first move shown (M46): a faint copy of the selected man's counter
 * steps along a short path he could take, its AP dots emptying as it goes,
 * rests, and starts again. `ghost` is main.js's { unit, number, path, aps }:
 * the hexes after his own, and the AP he would have left on each. Drawing
 * memory, like the throb: a redraw carries on from where it was.
 */
function drawGhost(layers, ghost, now) {
  const { stepMs, restMs, opacity } = CUE.ghost;
  layers.cueSince ??= {};
  if (layers.cueSince.ghostFor !== ghost.unit.id) layers.cueSince = { ...layers.cueSince, ghostFor: ghost.unit.id, ghost: now };
  const steps = ghost.path.length;
  const total = steps * stepMs + restMs;
  const g = el('g', { 'pointer-events': 'none', opacity });
  ghost.path.forEach((hex, i) => {
    const counter = drawCounter({ ...ghost.unit, q: hex.q, r: hex.r, ap: ghost.aps[i], hidden: false, trail: null }, ghost.number, layers.map, false);
    // On show for its own step, the last through the rest; never eased.
    const from = (i * stepMs + stepMs * 0.5) / total, to = i === steps - 1 ? 1 : ((i + 1) * stepMs + stepMs * 0.5) / total;
    playFrom(counter, [
      { opacity: 0, offset: 0 }, { opacity: 0, offset: Math.max(0, from - 0.001) }, { opacity: 1, offset: from },
      { opacity: 1, offset: Math.min(1, to - 0.001) }, { opacity: to >= 1 ? 1 : 0, offset: Math.min(1, to) }, { opacity: to >= 1 ? 1 : 0, offset: 1 },
    ], { duration: total, iterations: Infinity }, now - layers.cueSince.ghost);
    g.appendChild(counter);
  });
  layers.effects.appendChild(g);
}

/**
 * GET CLEAR (M46): from each man standing in a blast that goes off this turn,
 * a pen arrow toward the nearest clear hex he can still reach. `caught` is
 * cues.js getClear's list; the words are a man's note, lettered by main.js.
 */
function drawGetClear(layers, caught) {
  const { map } = layers;
  const { width, head, start, end } = CUE.clearArrow;
  for (const man of caught) {
    if (!man.to) continue;
    const a = axialToPixel(man.q, man.r, map.hexSize), b = axialToPixel(man.to.q, man.to.r, map.hexSize);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    // Never longer than a hex and a bit: it says which way, the path says how.
    const reach = Math.min(len * end, map.hexSize * 2.1);
    const at = (d) => ({ x: a.x + ((b.x - a.x) / len) * d, y: a.y + ((b.y - a.y) / len) * d });
    const from = at(Math.min(map.hexSize * 0.75, len * start)), tip = at(reach);
    const g = el('g', { 'pointer-events': 'none' });
    for (const [stroke, w] of [[CUE.halo, width + 5], [CUE.colour, width]]) {
      g.appendChild(polyline([from, tip], { stroke, 'stroke-width': w }));
      g.appendChild(arrow(tip, from, stroke, w, head));
    }
    layers.effects.appendChild(g);
  }
}

/**
 * Where the charge goes (M43c, from playtesting: new players stood on the
 * target and could not set a charge there). Each empty charge point of a
 * target the selected man is close to with a charge wears a throbbing pen
 * ring, and the first of each target's is lettered. `cue` is main.js's list
 * of { hexes, words }.
 */
function drawChargeCue(layers, cue, now) {
  const { map } = layers;
  const edge = boardEdges(map);
  for (const target of cue) {
    const points = target.hexes.map((h) => axialToPixel(h.q, h.r, map.hexSize));
    for (const p of points) penRing(layers, p, now);
    if (!target.words || !points.length) continue;
    // Under the lowest point, or over the highest if that would leave the board.
    const size = CUE.pointNoteSize;
    const width = target.words.length * size * CUE.noteAdvance;
    const low = points.reduce((a, b) => (b.y > a.y ? b : a)), high = points.reduce((a, b) => (b.y < a.y ? b : a));
    const under = low.y + CUE.pointRingRadius + size * 1.1 <= edge.bottom - 4;
    const at = under ? low : high;
    const x = Math.min(Math.max(at.x, edge.left + width / 2 + CUE.noteEdgeGap), edge.right - width / 2 - CUE.noteEdgeGap);
    const y = under ? at.y + CUE.pointRingRadius + size * 0.9 : at.y - CUE.pointRingRadius - size * 0.5;
    const note = penLetters([target.words], x, y, [size]);
    note.setAttribute('text-anchor', 'middle');
    note.setAttribute('pointer-events', 'none');
    layers.effects.appendChild(note);
  }
}

/**
 * With the men's rings (M42b, the operator's: canisters were hard to find
 * among everything else, the more so after a scattered drop): each canister
 * ringed in blue and named, the name on whichever side of it is clearest of
 * counters, the other names, the start note and the board's edge. The ring
 * is round the canister's picture, and each pops on as its canister lands,
 * with its thump (M43b, M43c, the operator's): `landing` is main.js's
 * { since, at: { id: ms } }.
 */
function drawCanisterCue(layers, state, startNote, landing = null, now = 0) {
  const { map } = layers;
  const cue = CANISTER.cue;
  const edge = boardEdges(map);
  const at = (h) => axialToPixel(h.q, h.r, map.hexSize);
  const busy = [
    ...state.units.filter((u) => u.landed && !u.dead && !u.out).map(at),
    ...state.enemies.map(at),
  ].map((p) => ({ x: p.x, y: p.y, w: COUNTER.drawn, h: COUNTER.drawn }));
  // Every canister's ring, where it is drawn (M43b: a name was set under the
  // next canister's ring).
  const ringAt = (h) => ({ x: at(h).x + cue.ringAt.x, y: at(h).y + cue.ringAt.y });
  const rings = (state.canisters ?? []).map(ringAt).map((p) => ({ x: p.x, y: p.y, w: (cue.ringRadius + cue.ringWidth) * 2, h: (cue.ringRadius + cue.ringWidth) * 2 }));
  const taken = [startNote];
  const w = cue.words.length * cue.size * cue.advance, h = cue.size * 1.3;
  const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2))
    * Math.max(0, Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2));
  for (const [i, canister] of (state.canisters ?? []).entries()) {
    const hex = at(canister);
    const p = ringAt(canister);
    const out = cue.ringRadius + cue.gap;
    // Right, left, above, below: boxes by their middles.
    const places = [
      { x: p.x + out + w / 2, y: p.y }, { x: p.x - out - w / 2, y: p.y },
      { x: p.x, y: p.y - out - h / 2 }, { x: p.x, y: p.y + out + h / 2 },
    ].map((c) => ({ ...c, w, h }));
    const cost = (box) => [...busy.filter((b) => b.x !== hex.x || b.y !== hex.y), ...rings.filter((_, n) => n !== i), ...taken].reduce((sum, b) => sum + overlap(box, b), 0)
      + (box.x - w / 2 < edge.left || box.x + w / 2 > edge.right || box.y - h / 2 < edge.top || box.y + h / 2 > edge.bottom ? 1e6 : 0);
    const best = places.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    taken.push(best);
    const g = el('g', { 'pointer-events': 'none' });
    g.appendChild(el('circle', { cx: p.x, cy: p.y, r: cue.ringRadius + 2, fill: 'none', stroke: cue.halo, 'stroke-width': cue.ringWidth + 3, opacity: 0.8 }));
    g.appendChild(el('circle', { cx: p.x, cy: p.y, r: cue.ringRadius, fill: 'none', stroke: cue.colour, 'stroke-width': cue.ringWidth }));
    g.appendChild(text(cue.words, {
      x: best.x, y: best.y + cue.size * 0.35, 'text-anchor': 'middle', 'font-family': SPEECH.font, 'font-weight': 'bold', 'font-size': cue.size,
      fill: cue.colour, stroke: cue.halo, 'stroke-width': 4, 'paint-order': 'stroke', 'stroke-linejoin': 'round',
    }));
    layers.effects.appendChild(g);
    const landAt = landing?.at[canister.id];
    if (landAt !== undefined) {
      g.style.transformOrigin = `${p.x}px ${p.y}px`;
      g.style.transformBox = 'view-box';
      playFrom(g, [{ opacity: 0, transform: `scale(${cue.popScale})` }, { opacity: 1, transform: 'scale(1)' }],
        { delay: landAt, duration: cue.popMs, easing: 'ease-out' }, now - landing.since);
    }
  }
}

/**
 * CHARGE IS SET. GET CLEAR! (M37, the operator's): the player's pen over the
 * target a charge has just been set on, a little askew, kept whole on the
 * board. It takes no clicks: the next one, anywhere, puts it away (main.js).
 */
function drawChargeNote(layers, note) {
  const { map } = layers;
  const at = labelPoint(map, note.hexes);
  const edge = boardEdges(map);
  const size = CUE.chargeNoteSize;
  const width = Math.max(...note.lines.map((l) => l.length)) * size * CUE.noteAdvance;
  const x = Math.min(Math.max(at.x, edge.left + width / 2 + CUE.noteEdgeGap), edge.right - width / 2 - CUE.noteEdgeGap);
  const y = Math.min(Math.max(at.y - size * 0.3, edge.top + size), edge.bottom - size * 1.5);
  const g = el('g', { 'pointer-events': 'none', transform: `rotate(${CUE.chargeNoteTilt} ${x} ${y})` });
  g.appendChild(penLetters(note.lines, x, y, [size]));
  layers.speech.appendChild(g);
}

// --- the drop shown (SPEC.md §11) ----------------------------------------------
// Display only: the rules have already put every man down, and this plays the
// aircraft's pass and the canopies coming down to where they are. Like a
// move, it is drawing memory: redrawn mid-way (the mouse moving), each piece
// carries on from where it was, by `elapsed` since the jump.

/**
 * When everything in the drop happens, from where the aircraft crosses each
 * man's jump point. `show` is { from, to, jumps: [{ unitId, jump, land }] }
 * in hexes. Exported so main.js knows when it is over.
 */
export function dropTimeline(map, show) {
  const px = (h) => axialToPixel(h.q, h.r, map.hexSize);
  const a = px(show.from), b = px(show.to);
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
  // It flies on until it is off the board, clear of its own wings (M27b: the
  // East run's line ends mid-map, and the aircraft stopped there and vanished).
  const runIn = DROP_SHOW.runIn * map.hexSize * Math.sqrt(3);
  const bounds = boardPixelBounds(map);
  const clear = DROP_SHOW.aircraftSize / 2;
  const offBoard = (p, dx, dy) => Math.max(runIn, Math.min(
    dx > 0 ? (bounds.maxX + clear - p.x) / dx : dx < 0 ? (bounds.minX - clear - p.x) / dx : Infinity,
    dy > 0 ? (bounds.maxY + clear - p.y) / dy : dy < 0 ? (bounds.minY - clear - p.y) / dy : Infinity,
  ));
  const runBefore = offBoard(a, -ux, -uy);
  const runAfter = offBoard(b, ux, uy);
  const start = { x: a.x - ux * runBefore, y: a.y - uy * runBefore };
  const end = { x: b.x + ux * runAfter, y: b.y + uy * runAfter };
  const total = len + runBefore + runAfter;
  const byUnit = new Map();
  let last = DROP_SHOW.flightMs;
  for (const j of show.jumps) {
    const p = px(j.jump);
    const along = (p.x - start.x) * ux + (p.y - start.y) * uy;
    const jumpAt = Math.max(0, (along / total) * DROP_SHOW.flightMs);
    const landAt = jumpAt + DROP_SHOW.openMs + DROP_SHOW.driftMs;
    byUnit.set(j.unitId, { jumpAt, landAt, from: p, to: px(j.land) });
    last = Math.max(last, landAt + DROP_SHOW.collapseMs);
  }
  // The canisters (M43c, the operator's), each a little behind the man it
  // leaves with, so the two canopies do not open as one. `show.canisters` is
  // [{ id, jump, land }].
  const byCanister = new Map();
  for (const c of show.canisters ?? []) {
    const p = px(c.jump);
    const along = (p.x - start.x) * ux + (p.y - start.y) * uy;
    const jumpAt = Math.max(0, (along / total) * DROP_SHOW.flightMs) + CANISTER.cue.lagMs;
    const landAt = jumpAt + DROP_SHOW.openMs + DROP_SHOW.driftMs;
    byCanister.set(c.id, { jumpAt, landAt, from: p, to: px(c.land) });
    last = Math.max(last, landAt + Math.max(DROP_SHOW.collapseMs, CANISTER.cue.popMs));
  }
  return { start, end, angle: (Math.atan2(uy, ux) * 180) / Math.PI, byUnit, byCanister, length: last + DROP_SHOW.tailMs };
}

/** When the `index`th canister still in the air pops on, in ms after a drop is skipped (M43b, M43c): main.js plays its thump then. */
export function canisterPopAt(index) {
  return CANISTER.cue.firstMs + index * CANISTER.cue.stepMs;
}

/** Hide something until its man is down, then show it at once. */
function appear(node, timing, elapsed) {
  if (!timing || elapsed >= timing.landAt || typeof node.animate !== 'function') return;
  const animation = node.animate([{ opacity: 0 }, { opacity: 1 }], {
    delay: timing.landAt, duration: DROP_SHOW.appearMs, fill: 'both', easing: 'linear',
  });
  animation.currentTime = elapsed;
}

/** Run `frames` on `node` as if it had started `elapsed` ago. */
function playFrom(node, frames, options, elapsed) {
  if (typeof node.animate !== 'function') return;
  const animation = node.animate(frames, { fill: 'both', easing: 'linear', ...options });
  animation.currentTime = elapsed;
}

function drawDropShow(layers, show, timeline, elapsed) {
  // Each canopy, and its shadow on the ground closing in as it comes down.
  const canopy = DROP_SHOW.canopySize;
  const open = DROP_SHOW.openMs, drift = DROP_SHOW.driftMs, collapse = DROP_SHOW.collapseMs;
  const whole = open + drift + collapse;
  const falling = [
    ...[...timeline.byUnit.values()].map((t) => ({ ...t, art: 'parachute-canopy' })),
    ...[...timeline.byCanister.values()].map((t) => ({ ...t, art: 'parachute-canopy-supply' })),
  ];
  for (const t of falling) {
    if (elapsed >= t.landAt + collapse) continue;
    const move = (p, scale, opacity) => ({ transform: `translate(${p.x}px, ${p.y}px) scale(${scale})`, opacity });
    const shadow = el('g', {});
    shadow.appendChild(el('use', { href: '#parachute-canopy-shadow', x: -canopy / 2, y: -canopy / 2, width: canopy, height: canopy, opacity: 0.18 }));
    const off = DROP_SHOW.shadowStart;
    const shifted = (p, d) => ({ x: p.x + d, y: p.y + d });
    playFrom(shadow, [
      { ...move(shifted(t.from, off), 0.3, 0), offset: 0 },
      { ...move(shifted(t.from, off), 0.9, 1), offset: open / whole },
      { ...move(shifted(t.to, 2), 0.8, 1), offset: (open + drift) / whole },
      { ...move(shifted(t.to, 2), 0.4, 0), offset: 1 },
    ], { delay: t.jumpAt, duration: whole }, elapsed);
    const body = el('g', {});
    body.appendChild(el('use', { href: `#${t.art}`, x: -canopy / 2, y: -canopy / 2, width: canopy, height: canopy }));
    playFrom(body, [
      { ...move(t.from, 0.3, 0), offset: 0 },
      { ...move(t.from, 1, 1), offset: open / whole },
      { ...move(t.to, 0.8, 1), offset: (open + drift) / whole },
      { ...move(t.to, 0.4, 0), offset: 1 },
    ], { delay: t.jumpAt, duration: whole }, elapsed);
    layers.effects.append(shadow, body);
  }

  drawAircraft(layers, timeline, elapsed);
}

// The aircraft over everything, its shadow far below it, flying from the
// timeline's start to its end.
function drawAircraft(layers, timeline, elapsed) {
  const { start, end, angle } = timeline;
  const size = DROP_SHOW.aircraftSize;
  const at = (p) => `translate(${p.x}px, ${p.y}px) rotate(${angle}deg)`;
  if (elapsed >= DROP_SHOW.flightMs) return;
  const s = DROP_SHOW.aircraftShadow;
  const shadow = el('g', {});
  shadow.appendChild(el('use', { href: '#aircraft-dakota-shadow', x: -size / 2, y: -size / 2, width: size, height: size, opacity: s.opacity }));
  playFrom(shadow, [
    { transform: at({ x: start.x + s.x, y: start.y + s.y }) },
    { transform: at({ x: end.x + s.x, y: end.y + s.y }) },
  ], { duration: DROP_SHOW.flightMs }, elapsed);
  const plane = el('g', {});
  plane.appendChild(el('use', { href: '#aircraft-dakota', x: -size / 2, y: -size / 2, width: size, height: size }));
  playFrom(plane, [{ transform: at(start) }, { transform: at(end) }], { duration: DROP_SHOW.flightMs }, elapsed);
  layers.effects.append(shadow, plane);
}

// Until a run is picked (M16): a faint grey Dakota flies each run's line, again
// and again, each a third of a pass behind the one before, so the lines read
// as the aircraft's path. Timed from the page's clock, so a redraw carries
// each pass on where it was. No shadow and no sound: it is only a hint.
function drawGhostPlanes(layers, runs, now) {
  const size = DROP_SHOW.aircraftSize * DROP_GHOST.scale;
  const period = DROP_GHOST.flightMs + DROP_GHOST.gapMs;
  const flying = DROP_GHOST.flightMs / period;
  runs.forEach((run, i) => {
    const { start, end, angle } = dropTimeline(layers.map, { from: run.from, to: run.to, jumps: [] });
    const at = (t, opacity, offset) => ({
      transform: `translate(${start.x + (end.x - start.x) * t}px, ${start.y + (end.y - start.y) * t}px) rotate(${angle}deg)`,
      opacity, offset: offset * flying,
    });
    const plane = el('g', { style: 'filter: grayscale(1)' });
    plane.appendChild(el('use', { href: '#aircraft-dakota', x: -size / 2, y: -size / 2, width: size, height: size }));
    const frames = [at(0, 0, 0), at(0.08, DROP_GHOST.opacity, 0.08), at(0.92, DROP_GHOST.opacity, 0.92), at(1, 0, 1), { ...at(1, 0, 1), offset: 1 }];
    playFrom(plane, frames, { duration: period, iterations: Infinity }, now + (i * period) / runs.length);
    layers.effects.appendChild(plane);
  });
}

// --- the RAF flyover (M11) --------------------------------------------------------
// Display only, like the drop: when the diversion is called the Dakota crosses
// the board over the garrison, on the straight line that best fits where the
// enemies stand, from edge to edge. Then the diversion's card opens.

/**
 * The diversion shown (M31): the map's `diversionRun` driven on the ground if
 * it has one (the airfield's jeep), or else the Dakota over the garrison.
 * `fly` is main.js's flyShow. Exported so main.js knows when it is over.
 */
export function diversionTimeline(map, fly) {
  if (!map.diversionRun) return flyoverTimeline(map, fly.points, fly.heading);
  const line = fly.line ?? map.diversionRun.lines[0];
  const [from, to] = driveLine(map, line);
  return {
    start: from,
    end: to,
    angle: (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI,
    length: DRIVE_BY.driveMs + DRIVE_BY.tailMs,
  };
}

/**
 * A drive-by line in board pixels, moved in from the board's edge so the
 * whole vehicle stays on the board as it passes (M31d, the operator's: the
 * jeep on the West line, down the edge column, was half off it): across its
 * way it keeps at least half its size, and a little, inside the edge; along
 * its way it still comes on from off the board and goes off it.
 */
function driveLine(map, line) {
  const edge = boardEdges(map);
  const margin = DRIVE_BY.size / 2 + DRIVE_BY.edgeGap;
  const [a, b] = [line.from, line.to].map(([q, r]) => axialToPixel(q, r, map.hexSize));
  const upright = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  return [a, b].map((p) => (upright
    ? { x: clamp(p.x, edge.left + margin, edge.right - margin), y: p.y }
    : { x: p.x, y: clamp(p.y, edge.top + margin, edge.bottom - margin) }));
}

/**
 * Which of the map's drive-by lines the vehicle takes (M31, the operator's: it
 * drove through counters): the one with the fewest counters (`points`, hexes)
 * within DRIVE_BY.clearance of it, the first on a tie. Display only.
 */
export function pickDiversionLine(map, points) {
  const lines = map.diversionRun?.lines ?? [];
  const near = (line) => {
    const [a, b] = driveLine(map, line);
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    return points.filter((h) => {
      const p = axialToPixel(h.q, h.r, map.hexSize);
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
      return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) < DRIVE_BY.clearance * map.hexSize;
    }).length;
  };
  let best = null;
  for (const line of lines) {
    const n = near(line);
    if (!best || n < best.n) best = { line, n };
  }
  return best?.line ?? null;
}

function drawDiversion(layers, fly, elapsed) {
  const timeline = diversionTimeline(layers.map, fly);
  const art = layers.map.diversionRun && DRIVE_BY_ART[layers.map.diversionRun.art];
  if (!art) return drawAircraft(layers, timeline, elapsed);
  if (elapsed >= DRIVE_BY.driveMs) return;
  const { start, end, angle } = timeline;
  const size = DRIVE_BY.size;
  const at = (p) => `translate(${p.x}px, ${p.y}px) rotate(${angle}deg)`;
  const car = el('g', {});
  car.appendChild(el('use', { href: `#${art.body}`, x: -size / 2, y: -size / 2, width: size, height: size }));
  const flash = el('use', { href: `#${art.flash}`, x: -size / 2, y: -size / 2, width: size, height: size });
  car.appendChild(flash);
  playFrom(car, [{ transform: at(start) }, { transform: at(end) }], { duration: DRIVE_BY.driveMs }, elapsed);
  playFrom(flash, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], { duration: DRIVE_BY.flashMs, iterations: Infinity }, elapsed);
  layers.effects.appendChild(car);
}

/**
 * The flyover's line and length. `points` are the enemies' hexes as they
 * stood when the call was made. Exported so main.js knows when it is over.
 */
export function flyoverTimeline(map, points, heading = null) {
  const px = points.map((h) => axialToPixel(h.q, h.r, map.hexSize));
  const edge = boardEdges(map);
  const n = px.length || 1;
  const c = px.length
    ? { x: px.reduce((a, p) => a + p.x, 0) / n, y: px.reduce((a, p) => a + p.y, 0) / n }
    : { x: (edge.left + edge.right) / 2, y: (edge.top + edge.bottom) / 2 };
  // The line of best fit through them: the direction they are most spread along.
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of px) { sxx += (p.x - c.x) ** 2; syy += (p.y - c.y) ** 2; sxy += (p.x - c.x) * (p.y - c.y); }
  let theta = px.length > 1 ? 0.5 * Math.atan2(2 * sxy, sxx - syy) : 0;
  let ux = Math.cos(theta), uy = Math.sin(theta);
  // Always from the west, the way the bombers come in — unless a heading is
  // given (M13: each call its own, over the middle of the garrison).
  if (heading !== null) { ux = Math.cos(heading); uy = Math.sin(heading); }
  else if (ux < 0) { ux = -ux; uy = -uy; }
  // From where the line leaves the board behind it to where it leaves ahead,
  // plus the aircraft's own length, so it flies in and out of sight.
  const margin = DROP_SHOW.aircraftSize;
  const box = { left: edge.left - margin, right: edge.right + margin, top: edge.top - margin, bottom: edge.bottom + margin };
  const ts = [];
  if (Math.abs(ux) > 1e-6) ts.push((box.left - c.x) / ux, (box.right - c.x) / ux);
  if (Math.abs(uy) > 1e-6) ts.push((box.top - c.y) / uy, (box.bottom - c.y) / uy);
  const before = Math.max(...ts.filter((t) => t <= 0));
  const after = Math.min(...ts.filter((t) => t >= 0));
  theta = Math.atan2(uy, ux);
  return {
    start: { x: c.x + ux * before, y: c.y + uy * before },
    end: { x: c.x + ux * after, y: c.y + uy * after },
    angle: (theta * 180) / Math.PI,
    length: DROP_SHOW.flightMs + DROP_SHOW.tailMs,
  };
}

/**
 * Shots (M13): a gunner suppressing fires a burst — muzzle flashes stepping on
 * and off at his counter, tracer dashes running to the enemy, and the enemy's
 * counter flashing as it is hit — and a kill is one short, dim shot. Display
 * only, played once from `since`.
 */
function drawShot(layers, shot, now) {
  const elapsed = now - shot.since;
  if (elapsed > SHOT.ms) return;
  const { map } = layers;
  const a = axialToPixel(shot.from.q, shot.from.r, map.hexSize);
  const b = axialToPixel(shot.to.q, shot.to.r, map.hexSize);
  const burst = shot.kind === 'suppress';
  const rounds = burst ? SHOT.burstRounds : 1;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const muzzle = { x: a.x + ((b.x - a.x) / len) * SHOT.muzzleOffset, y: a.y + ((b.y - a.y) / len) * SHOT.muzzleOffset };
  for (let i = 0; i < rounds; i++) {
    const delay = i * SHOT.roundMs;
    const tracer = el('line', {
      x1: muzzle.x, y1: muzzle.y, x2: b.x, y2: b.y, stroke: SHOT.tracer, 'stroke-width': burst ? SHOT.tracerWidth : SHOT.tracerWidth * 0.6,
      'stroke-linecap': 'round', 'stroke-dasharray': `${SHOT.dash} ${len}`, opacity: 0,
    });
    layers.effects.appendChild(tracer);
    playFrom(tracer, [
      { strokeDashoffset: 0, opacity: burst ? 1 : 0.6 },
      { strokeDashoffset: -(len - SHOT.dash), opacity: burst ? 1 : 0.6 },
      { strokeDashoffset: -(len - SHOT.dash), opacity: 0 },
    ], { delay, duration: SHOT.travelMs }, elapsed);
    const flash = el('use', {
      href: '#marker-blast', x: muzzle.x - SHOT.flashSize / 2, y: muzzle.y - SHOT.flashSize / 2,
      width: SHOT.flashSize, height: SHOT.flashSize, opacity: 0,
    });
    layers.effects.appendChild(flash);
    playFrom(flash, [{ opacity: burst ? 1 : 0.5 }, { opacity: 0 }], { delay, duration: SHOT.roundMs * 0.8, easing: 'steps(2, end)' }, elapsed);
  }
  if (burst) {
    const hit = el('circle', { cx: b.x, cy: b.y, r: COUNTER.size / 2 + 4, fill: 'none', stroke: SHOT.tracer, 'stroke-width': 4, opacity: 0 });
    layers.effects.appendChild(hit);
    playFrom(hit, [{ opacity: 1 }, { opacity: 0 }], { delay: SHOT.travelMs, duration: rounds * SHOT.roundMs, easing: `steps(${rounds * 2}, end)` }, elapsed);
  }
}

// The knife (M17, the operator's: M16's splat burst over the counters and
// seemed to fly in onto the hex). A quiet kill: the stain spreads slowly out
// from under the body, where it will stay, dark at first and drying to the
// stain's faint print. It is the stain itself, grown, so it hands over to the
// still one without a jump. Eased, unlike the board's other motion: blood
// spreads, it does not step.
function drawBloodSpreading(layers, body, elapsed) {
  if (elapsed > KNIFE_SPLAT.ms) return;
  const p = axialToPixel(body.q, body.r, layers.map.hexSize);
  const size = KNIFE_SPLAT.stainSize;
  const at = { x: p.x - KNIFE_SPLAT.stainOffset.x, y: p.y + KNIFE_SPLAT.stainOffset.y };
  const pool = el('g', {});
  pool.appendChild(el('use', { href: '#effect-blood-splat', x: -size / 2, y: -size / 2, width: size, height: size }));
  layers.highlight.appendChild(pool);
  const spread = (scale, opacity, offset) => ({ transform: `translate(${at.x}px, ${at.y}px) scale(${scale})`, opacity, offset });
  playFrom(pool, [
    { ...spread(KNIFE_SPLAT.fromScale, KNIFE_SPLAT.wetOpacity, 0), easing: KNIFE_SPLAT.easing },
    spread(1, KNIFE_SPLAT.wetOpacity, KNIFE_SPLAT.spreadShare),
    spread(1, KNIFE_SPLAT.stainOpacity, 1),
  ], { duration: KNIFE_SPLAT.ms }, elapsed);
}

// The line cut (M16; M17, the operator's: fast and bright, not a slow
// dimming). The wires short as they part: the exchange and the ground round
// it flash white in quick stutters, a spark bursts at each wire with every
// flash, the lit windows flicker with them, and then they are out for good.
// Every step is held, not eased, like the rest of the board's motion.
function drawPowerCut(layers, objective, elapsed) {
  if (elapsed > POWER_CUT.ms) return;
  const { map } = layers;
  const art = objectiveArt(objective);
  const centre = labelPoint(map, objective.hexes);
  const origin = { x: centre.x - art.width / 2, y: centre.y - art.height / 2 };
  // Held steps, one every POWER_CUT.stepMs, then nothing.
  const flicker = (values) => values.map((opacity, i) => ({ opacity, offset: Math.min(1, (i * POWER_CUT.stepMs) / POWER_CUT.ms), easing: 'steps(1, end)' }))
    .concat([{ opacity: 0, offset: 1 }]);
  // White at the exchange, fading out to nothing at the village's edge.
  const glow = el('radialGradient', { id: 'power-cut-flash' });
  glow.append(el('stop', { offset: '0', 'stop-color': PALETTE.paper, 'stop-opacity': 1 }), el('stop', { offset: '0.5', 'stop-color': PALETTE.paper, 'stop-opacity': 0.75 }), el('stop', { offset: '1', 'stop-color': PALETTE.paper, 'stop-opacity': 0 }));
  const flash = el('circle', {
    cx: origin.x + 95, cy: origin.y + 105, r: map.hexSize * Math.sqrt(3) * POWER_CUT.flashHexes, fill: 'url(#power-cut-flash)', opacity: 0,
  });
  layers.effects.append(glow, flash);
  playFrom(flash, flicker(POWER_CUT.flashes), { duration: POWER_CUT.ms }, elapsed);
  // The windows, lit, stuttering with the flashes, then out.
  const lights = el('g', { opacity: 0 });
  for (const [x, y] of [[62, 103], [85, 103], [108, 103], [62, 118], [108, 118]]) {
    lights.appendChild(el('rect', { x: origin.x + x, y: origin.y + y, width: 10, height: 10, fill: PALETTE.paper }));
  }
  layers.effects.appendChild(lights);
  playFrom(lights, flicker(POWER_CUT.windows), { duration: POWER_CUT.ms }, elapsed);
  // A spark where each wire parted, with every flash.
  const standard = { x: origin.x + art.wires.x, y: origin.y + art.wires.y };
  const size = POWER_CUT.sparkSize;
  objective.chargeHexes.forEach((h, i) => {
    const p = axialToPixel(h.q, h.r, map.hexSize);
    const v = towardObjective(map, h, objective);
    const pole = { x: p.x - v.x * map.hexSize * WIRES.poleAway, y: p.y - v.y * map.hexSize * WIRES.poleAway - WIRES.poleSize * 0.3 };
    const at = { x: (pole.x + standard.x) / 2, y: (pole.y + standard.y) / 2 };
    const spark = el('use', { href: '#effect-spark', x: at.x - size / 2, y: at.y - size / 2, width: size, height: size, opacity: 0 });
    layers.effects.appendChild(spark);
    playFrom(spark, flicker(POWER_CUT.flashes.map((o) => (o > 0.5 ? 1 : 0))), { delay: i * 40, duration: POWER_CUT.ms }, elapsed);
  });
}

// --- motion (SPEC.md §11: stepped, never eased) --------------------------------

/**
 * A man who has just moved travels his path to where he now stands: quickly,
 * at a steady pace, and stops dead — no easing (SPEC.md §11). The path is the
 * hexes he entered this turn after the one he was last drawn on. A redraw
 * part-way through carries the journey on from where it was. A man appearing
 * for the first time (the drop) simply appears.
 */
function travel(layers, mover, unit, now, key, trailOf, msPerHex) {
  const where = hexKey(unit.q, unit.r);
  const last = layers.motion.get(key);
  if (!last) {
    layers.motion.set(key, { where, since: -Infinity, path: [], at: { q: unit.q, r: unit.r } });
    return;
  }
  if (last.where !== where) {
    const trail = trailOf ?? [];
    const from = trail.map((h) => hexKey(h.q, h.r)).lastIndexOf(last.where);
    let steps = trail.slice(from + 1);
    if (steps.length === 0 || hexKey(steps.at(-1).q, steps.at(-1).r) !== where) steps = [{ q: unit.q, r: unit.r }];
    layers.motion.set(key, { where, since: now, path: [last.at, ...steps], msPerHex });
  }
  layers.motion.get(key).at = { q: unit.q, r: unit.r };

  const journey = layers.motion.get(key);
  const duration = (journey.path.length - 1) * (journey.msPerHex ?? msPerHex);
  const elapsed = now - journey.since;
  if (!(duration > 0) || elapsed >= duration || typeof mover.animate !== 'function') return;
  const end = axialToPixel(unit.q, unit.r, layers.map.hexSize);
  const frames = journey.path.map((h) => {
    const p = axialToPixel(h.q, h.r, layers.map.hexSize);
    return { transform: `translate(${p.x - end.x}px, ${p.y - end.y}px)` };
  });
  const animation = mover.animate(frames, { duration, easing: 'linear' });
  animation.currentTime = elapsed;
}

/**
 * A man just killed (M21, the operator's): his counter, as it was, floats up
 * about a hex and fades out over his body. Drawing memory like a move, so a
 * redraw part-way carries on; it is forgotten once done.
 */
function drawDeath(layers, unit, number, now) {
  const death = layers.deaths.get(unit.id);
  if (!death) return;
  const elapsed = now - death.since;
  if (elapsed >= DEATH.delayMs + DEATH.floatMs) {
    layers.deaths.delete(unit.id);
    return;
  }
  const ghost = drawCounter({ ...unit, dead: false, hidden: false, q: death.q, r: death.r }, number, layers.map, false);
  ghost.setAttribute('pointer-events', 'none');
  const holder = el('g', {});
  holder.appendChild(ghost);
  layers.effects.appendChild(holder);
  const rise = layers.map.hexSize * 1.5 * DEATH.riseHexes;
  playFrom(holder, [
    { transform: 'translate(0px, 0px)', opacity: 1 },
    { transform: 'translate(0px, 0px)', opacity: 1, offset: DEATH.delayMs / (DEATH.delayMs + DEATH.floatMs) },
    { transform: `translate(0px, ${-rise}px)`, opacity: 0 },
  ], { duration: DEATH.delayMs + DEATH.floatMs, easing: 'ease-in' }, elapsed);
}

// The garrison's turn (M15): a ripple out from each noise it heard, twice,
// as the enemies set off toward it.
function drawHeard(layers, show, now) {
  const elapsed = now - show.since;
  if (elapsed >= GARRISON_SHOW.rippleMs * 2) return;
  const reach = layers.map.hexSize * GARRISON_SHOW.rippleHexes * Math.sqrt(3);
  for (const hex of show.heard) {
    const p = axialToPixel(hex.q, hex.r, layers.map.hexSize);
    for (const delay of [0, GARRISON_SHOW.rippleMs * 0.6]) {
      const ring = el('circle', { cx: p.x, cy: p.y, r: reach, fill: 'none', stroke: GARRISON_SHOW.rippleStroke, 'stroke-width': 3, opacity: 0 });
      ring.style.transformOrigin = `${p.x}px ${p.y}px`;
      playFrom(ring, [
        { transform: 'scale(0.15)', opacity: 0.8 }, { transform: 'scale(1)', opacity: 0 },
      ], { delay, duration: GARRISON_SHOW.rippleMs, easing: 'steps(6, end)' }, elapsed);
      layers.effects.appendChild(ring);
    }
  }
}

// Each charge that went off: the page flashes and the board jolts once, then
// at each charge a shock ring runs out to the edge of its blast, the
// starburst is revealed in steps, and smoke rolls up and thins (M11). Drawing
// memory like a move: redrawn part-way, it carries on from where it was.
function drawBlasts(layers, state, now) {
  // Keyed on the explosion events themselves, not the report: cutting the line
  // or calling the RAF adds to the turn's report mid-turn, and that must not
  // set off last turn's bang again (M14 bug).
  const bangs = state.report.filter((e) => e.kind === 'explosion');
  const known = layers.blasts.bangs;
  if (!known || bangs.length !== known.length || bangs.some((e, i) => e !== known[i])) {
    const list = bangs.flatMap((e) => (
      (e.at ?? [{ q: e.q, r: e.r }]).map((h) => ({ q: h.q, r: h.r, destroyed: e.destroyed, radius: e.blastRadius ?? 1 }))
    ));
    layers.blasts = { bangs, since: now, list };
    if (list.length && typeof layers.svg.animate === 'function') {
      const d = BLAST.shakePx;
      layers.svg.animate([
        { transform: 'translate(0, 0)' }, { transform: `translate(${-d}px, ${d * 0.6}px)` }, { transform: `translate(${d * 0.8}px, ${-d * 0.5}px)` },
        { transform: `translate(${-d * 0.5}px, ${-d * 0.4}px)` }, { transform: `translate(${d * 0.3}px, ${d * 0.3}px)` }, { transform: 'translate(0, 0)' },
      ], { duration: BLAST.shakeMs, easing: 'linear' });
    }
  }
  const { list, since } = layers.blasts;
  const elapsed = now - since;
  if (list.length === 0 || elapsed >= Math.max(BLAST.smokeMs + 600, MOTION.blastMs)) return;
  const { map } = layers;

  const edge = boardEdges(map);
  const flash = el('rect', {
    x: edge.left, y: edge.top, width: edge.right - edge.left, height: edge.bottom - edge.top, fill: BLAST.flash,
  });
  playFrom(flash, [{ opacity: BLAST.flashOpacity }, { opacity: 0 }], { duration: BLAST.flashMs }, elapsed);
  layers.effects.appendChild(flash);

  list.forEach((blast, n) => {
    const p = axialToPixel(blast.q, blast.r, map.hexSize);
    const reach = (blast.radius + 0.5) * map.hexSize * Math.sqrt(3);
    const ring = el('circle', { cx: p.x, cy: p.y, r: reach, fill: 'none', stroke: BLAST.ringStroke, 'stroke-width': BLAST.ringWidth });
    ring.style.transformOrigin = `${p.x}px ${p.y}px`;
    playFrom(ring, [
      { transform: 'scale(0.1)', opacity: 0.9, strokeWidth: BLAST.ringWidth * 2 },
      { transform: 'scale(1)', opacity: 0, strokeWidth: 1 },
    ], { duration: BLAST.ringMs, easing: 'ease-out' }, elapsed);
    layers.effects.appendChild(ring);

    for (let i = 0; i < BLAST.smokePuffs; i++) {
      // Spread round the blast by index, not rolled: display never uses the game's dice.
      const a = ((i * 137.5 + n * 53) % 360) * (Math.PI / 180);
      const spread = map.hexSize * (0.25 + (i % 3) * 0.22);
      const x = p.x + Math.cos(a) * spread, y = p.y + Math.sin(a) * spread * 0.6;
      const puff = el('circle', { cx: x, cy: y, r: map.hexSize * (0.35 + (i % 2) * 0.15), fill: BLAST.smoke });
      puff.style.transformOrigin = `${x}px ${y}px`;
      const rise = map.hexSize * (1 + (i % 4) * 0.35);
      playFrom(puff, [
        { transform: 'translate(0, 0) scale(0.4)', opacity: 0 },
        { transform: `translate(0, ${-rise * 0.3}px) scale(1)`, opacity: BLAST.smokeOpacity, offset: 0.2 },
        { transform: `translate(${(i % 2 ? 1 : -1) * 6}px, ${-rise}px) scale(1.8)`, opacity: 0 },
      ], { delay: 120 + i * 70, duration: BLAST.smokeMs, easing: 'ease-out' }, elapsed);
      layers.effects.appendChild(puff);
    }

    if (elapsed >= MOTION.blastMs) return;
    const size = BLAST.artSize * (blast.destroyed ? BLAST.destroyedScale : 1);
    const outer = el('g', { transform: `translate(${p.x - size / 2} ${p.y - size / 2})` });
    const inner = el('g', { class: 'nd-blast' });
    inner.style.animationDelay = `${-Math.round(elapsed)}ms`;
    inner.appendChild(el('use', { href: '#marker-blast', width: size, height: size }));
    outer.appendChild(inner);
    layers.effects.appendChild(outer);
  });
}

// --- speech bubbles (SPEC.md §5 Dialogue, §11) ---------------------------------

// Speech-bubble text widths, by the text measured (see drawSpeech).
const SPEECH_WIDTHS = new Map();

/**
 * The line of each man in `speakers` — the one selected and the one under the
 * mouse — in a bubble near his counter, the tail pointing at him. Lines wrap
 * by their measured width in the lettering face. Bubbles are placed in turn,
 * each at the nearest spot above or below him, to either side, that stays on
 * the board and covers neither an earlier bubble nor any counter; the tail
 * stretches to reach him. If nowhere is clear, the nearest spot on the board
 * is used anyway.
 */
function drawSpeech(layers, state, speakers) {
  const { map } = layers;
  const edge = boardEdges(map);
  const half = COUNTER.drawn / 2;
  const counterBox = (at) => {
    const c = axialToPixel(at.q, at.r, map.hexSize);
    return { x: c.x - half - 4, y: c.y - half - 4, width: COUNTER.drawn + 8, height: COUNTER.drawn + 8 };
  };
  const taken = [
    ...state.units.filter((u) => u.landed && !u.dead && !u.out).map(counterBox),
    ...state.enemies.map(counterBox),
  ];
  const overlaps = (a, b) => !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
  const letter = (content, attrs = {}) => text(content, {
    'text-anchor': 'start', 'font-size': SPEECH.fontSize, 'font-family': SPEECH.font, 'font-weight': SPEECH.weight, class: 'ink', ...attrs,
  });
  // Each measurement makes the browser lay the text out, which on every hover
  // made Safari stutter (M26d): a width is kept once the fonts are in.
  const measure = (content) => {
    const known = SPEECH_WIDTHS.get(content);
    if (known !== undefined) return known;
    const probe = letter(content, { visibility: 'hidden' });
    layers.speech.appendChild(probe);
    const width = probe.getComputedTextLength();
    probe.remove();
    if (document.fonts?.status === 'loaded') SPEECH_WIDTHS.set(content, width);
    return width;
  };

  for (const { unitId, line } of state.speech ?? []) {
    if (!speakers.has(unitId)) continue;
    const unit = state.units.find((u) => u.id === unitId);
    if (!unit || !unit.landed || unit.dead || unit.out) continue;
    const c = axialToPixel(unit.q, unit.r, map.hexSize);
    const lines = [];
    for (const word of (SPEECH.capitals ? line.toUpperCase() : line).split(/\s+/)) {
      const joined = lines.length ? `${lines.at(-1)} ${word}` : word;
      if (lines.length && measure(joined) <= SPEECH.maxWidth) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    const width = Math.max(...lines.map(measure)) + SPEECH.padX * 2;
    const height = lines.length * SPEECH.lineHeight + SPEECH.padY * 2;

    const options = [];
    for (let step = 0; step < 5; step++) {
      const lift = SPEECH.gap + step * (map.hexSize * 0.75);
      for (const side of [1, -1]) {
        const x = side > 0 ? c.x - 14 : c.x + 14 - width;
        const tipX = c.x + side * 6;
        options.push({ x, y: c.y - lift - height, tip: { x: tipX, y: c.y - half } });
        options.push({ x, y: c.y + lift, tip: { x: tipX, y: c.y + half } });
      }
    }
    const onBoard = (o) => o.x >= edge.left && o.x + width <= edge.right && o.y >= edge.top && o.y + height <= edge.bottom;
    const box = (o) => ({ x: o.x, y: o.y, width, height });
    const at = options.find((o) => onBoard(o) && taken.every((t) => !overlaps(box(o), t)))
      ?? options.find(onBoard) ?? options[0];
    taken.push(box(at));

    // A bubble over the hex being hovered is printed faint, so it never hides
    // the path, the pips or the ground the player is looking at.
    const hover = state.hoverHex ? axialToPixel(state.hoverHex.q, state.hoverHex.r, map.hexSize) : null;
    const underMouse = hover && hover.x >= at.x - half && hover.x <= at.x + width + half
      && hover.y >= at.y - half && hover.y <= at.y + height + half;
    const g = el('g', { transform: `translate(${at.x} ${at.y})`, opacity: underMouse ? SPEECH.fadedOpacity : 1 });
    for (const part of speechBubble(width, height, { x: at.tip.x - at.x, y: at.tip.y - at.y })) g.appendChild(part);
    lines.forEach((l, i) => {
      g.appendChild(letter(l, { x: SPEECH.padX, y: SPEECH.padY + SPEECH.lineHeight * (i + 0.5) + 1 }));
    });
    layers.speech.appendChild(g);
  }
}

// --- objectives, charges, blasts, exfil (SPEC.md §7, §10) --------------------

// The printed objective pieces and the exfil barn, over the terrain and under
// every tint, centred on their footprints.
function drawArt(layers, state, view) {
  const { map } = layers;
  for (const objective of state.objectives) {
    const art = objectiveArt(objective);
    if (!art) continue;
    const at = labelPoint(map, objective.hexes);
    // Its lead to its charge point first, so it runs out from under the
    // picture (M33b, the operator's: the bowser's hose lay over the bowser).
    if (art.hose && !objective.destroyed) drawHose(layers, objective);
    layers.art.appendChild(el('use', {
      href: `#${art.id}`, x: at.x - art.width / 2, y: at.y - art.height / 2, width: art.width, height: art.height,
    }));
  }
  // Where charges have gone off (M41b): a scorch on the ground, under the wreck.
  for (const at of state.scorched ?? []) {
    const p = axialToPixel(at.q, at.r, map.hexSize);
    layers.art.appendChild(el('use', { href: '#effect-soot', x: p.x - 40, y: p.y - 46, width: 80, height: 92, 'pointer-events': 'none' }));
  }
  drawTrain(layers, view.train, performance.now());
  if (view.exfil.length > 0) {
    const middle = view.exfil[Math.floor(view.exfil.length / 2)];
    const p = axialToPixel(middle.q, middle.r, map.hexSize);
    // Moved by the map's `exfilArtNudge`, in hex radii (M31d, art only).
    const [nx, ny] = map.exfilArtNudge ?? [0, 0];
    // Kept on the board (M58b): a way out in a corner had half its picture off it.
    const edge = boardEdges(map);
    const x = Math.min(Math.max(p.x + nx * map.hexSize, edge.left + 40), edge.right - 40);
    const y = Math.min(Math.max(p.y + ny * map.hexSize, edge.top + 46), edge.bottom - 46);
    // Where the way out is a boat on a timetable (M41) it is drawn where it
    // has got to, out at sea and fainter until it is in, and not at all before.
    if (!map.boatRun) layers.art.appendChild(el('use', { href: `#${exfilArtId(map.exfilArt)}`, x: x - 40, y: y - 46, width: 80, height: 92 }));
    else if (view.boat) drawBoat(layers, view.boat, performance.now());
    else boatShown = null;
  }
}

// Where the boat was last drawn, and when it set off from there: so that
// between turns it is rowed in from where it was, whatever redraws the board
// meanwhile (M41b, the operator's). Display only.
let boatShown = null;

/** The boat, bow toward the beach, rowing in from where it stood last turn. */
function drawBoat(layers, boat, now) {
  const { map } = layers;
  const at = axialToPixel(boat.q, boat.r, map.hexSize);
  const from = axialToPixel(map.boatRun.from[0], map.boatRun.from[1], map.hexSize);
  const to = axialToPixel(map.boatRun.to[0], map.boatRun.to[1], map.hexSize);
  // The sprite is drawn bow up; turn it to the line it comes in along.
  const heading = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI + 90;
  if (!boatShown) boatShown = { at, from: at, since: now };
  else if (boatShown.at.x !== at.x || boatShown.at.y !== at.y) boatShown = { at, from: boatShown.at, since: now };
  const node = el('g', { opacity: boat.here ? 1 : BOAT.comingOpacity, 'pointer-events': 'none' }, [
    el('use', {
      href: `#${BOAT.art}`, x: at.x - BOAT.width / 2, y: at.y - BOAT.height / 2, width: BOAT.width, height: BOAT.height,
      transform: `rotate(${heading.toFixed(1)} ${at.x.toFixed(1)} ${at.y.toFixed(1)})`,
    }),
  ]);
  layers.art.appendChild(node);
  const dx = boatShown.from.x - at.x, dy = boatShown.from.y - at.y;
  if (dx || dy) playFrom(node, [{ transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)` }, { transform: 'translate(0px, 0px)' }], { duration: BOAT.rowMs, easing: 'ease-out' }, now - boatShown.since);
}

/**
 * Where place `j` along the railway is on the board, and which way the line
 * runs there. A place past either end of the line is carried straight on off
 * the board, a hex a step, and is not `on` it: where the train comes from
 * and goes to.
 */
export function railPoint(map, line, j) {
  const track = railTrack(map, line);
  const k = Math.max(0, Math.min(line.length - 1, j));
  const a = track[Math.max(0, k - 1)], b = track[Math.min(line.length - 1, k + 1)];
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const along = { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
  const at = track[k];
  const step = map.hexSize * Math.sqrt(3) * (j - k);
  return { x: at.x + along.x * step, y: at.y + along.y * step, along, on: j === k };
}

/**
 * The train's move between turns (M35, the operator's): every car's way from
 * where it stood, with the engine at `fromHead`, to where it stands now, a
 * hex a step along the line, and how long the whole train takes over it.
 */
export function trainJourney(map, train, fromHead) {
  const moved = Math.max(0, train.head - fromHead);
  const cars = [];
  for (let k = 0; k < train.length; k++) {
    const index = train.head - k;
    const path = [];
    for (let back = moved; back >= 0; back--) path.push(railPoint(map, train.line, index - back));
    cars.push({ index, path });
  }
  return { ms: moved * TRAIN.msPerHex, cars };
}

/**
 * How far a car standing at `lie` degrees must turn to lie along the line at
 * rail point `p`, the short way round.
 */
export function turnTo(lie, p) {
  const along = Math.atan2(p.along.y, p.along.x) * 180 / Math.PI;
  return ((along - lie + 540) % 360) - 180;
}

/**
 * The goods train (M34, SPEC.md §7): a car on each hex it covers, turned
 * along the railway there. Scenery: it is in the art, under every counter.
 * `train` is train.js trainAt's, with the railway's `line`, its `speed` and
 * `length`, and whether each car lies over water (main.js).
 *
 * It runs to where the turn has put it (M35): drawing memory like a move, so
 * a redraw part-way carries the journey on. It comes on from off the board,
 * and its tail runs off the far edge after the engine; a wrecked car keeps
 * to the line until it gets there, then is thrown off it.
 */
function drawTrain(layers, train, now) {
  const { map } = layers;
  const memory = layers.train;
  if (train) {
    // Nothing drawn yet this game: it stands where it is. Else it has moved
    // if its engine has, and a train not there last time has just come on.
    if (memory === undefined) layers.train = { last: train, shown: train, since: -Infinity, from: train.head };
    else if (memory.last?.head !== train.head) layers.train = { last: train, shown: train, since: now, from: memory.last ? memory.last.head : train.head - train.speed };
    else layers.train = { ...memory, last: train, shown: train };
  } else if (memory?.last?.status === 'running') {
    // Gone since it was last drawn: its tail runs off the board's edge.
    layers.train = { last: null, shown: { ...memory.last, head: memory.last.head + memory.last.speed, cars: [] }, since: now, from: memory.last.head };
  } else if (!memory?.shown || memory.last) {
    layers.train = { last: null, shown: null };
  }
  const { shown, since, from } = layers.train;
  if (!shown) return;
  const journey = trainJourney(map, shown, from);
  const elapsed = now - since;
  const moving = journey.ms > 0 && elapsed < journey.ms + TRAIN.wreckMs;
  if (!moving && !train) {
    layers.train = { last: null, shown: null };
    return;
  }
  const wrecked = shown.status === 'wrecked';

  journey.cars.forEach((car, k) => {
    const end = car.path.at(-1);
    if (!end.on && !(moving && car.path.some((p) => p.on))) return;
    const sunk = shown.cars.find((c) => c.index === car.index)?.sunk;
    const lie = Math.atan2(end.along.y, end.along.x) * 180 / Math.PI;
    // Wrecked, each car is thrown off the line a different way.
    const tip = wrecked ? TRAIN.wreckAngles[k % TRAIN.wreckAngles.length] : 0;
    const off = wrecked ? TRAIN.wreckShift * (k % 2 ? -1 : 1) : 0;
    const shift = { x: -end.along.y * off, y: end.along.x * off };
    const faint = wrecked && sunk ? TRAIN.sunkOpacity : 1;

    const mover = el('g', { opacity: end.on ? 1 : 0 });
    const thrown = el('g', { transform: `translate(${shift.x.toFixed(2)} ${shift.y.toFixed(2)}) rotate(${tip} ${end.x} ${end.y})`, opacity: faint });
    thrown.appendChild(el('use', {
      href: `#${car.index === shown.head ? TRAIN.engine : TRAIN.wagon}`,
      x: end.x - TRAIN.width / 2, y: end.y - TRAIN.height / 2, width: TRAIN.width, height: TRAIN.height,
      transform: `rotate(${lie.toFixed(1)} ${end.x} ${end.y})`,
    }));
    mover.appendChild(thrown);
    layers.art.appendChild(mover);
    const flame = wrecked && car.index === shown.head
      ? layers.art.appendChild(el('use', { href: `#${TRAIN.flame}`, x: end.x + shift.x - TRAIN.flameSize / 2, y: end.y + shift.y - TRAIN.flameSize * 0.8, width: TRAIN.flameSize, height: TRAIN.flameSize }))
      : null;
    if (!moving) return;

    // A steady run, a hex a step, fading in over the step that brings it
    // onto the board and out over the one that takes it off, and turning
    // with the line as it goes (M55b, a playtester's: held at the angle it
    // stops at, a car slid sideways round the bend past the fuel dump).
    mover.style.transformOrigin = `${end.x}px ${end.y}px`;
    playFrom(mover, car.path.map((p) => ({
      transform: `translate(${(p.x - end.x).toFixed(2)}px, ${(p.y - end.y).toFixed(2)}px) rotate(${turnTo(lie, p).toFixed(1)}deg)`, opacity: p.on ? 1 : 0,
    })), { duration: journey.ms }, elapsed);
    if (!wrecked) return;
    thrown.style.transformOrigin = `${end.x}px ${end.y}px`;
    playFrom(thrown, [
      { transform: 'translate(0px, 0px) rotate(0deg)', opacity: 1 },
      { transform: `translate(${shift.x.toFixed(2)}px, ${shift.y.toFixed(2)}px) rotate(${tip}deg)`, opacity: faint },
    ], { delay: journey.ms, duration: TRAIN.wreckMs, easing: 'ease-out' }, elapsed);
    if (flame) playFrom(flame, [{ opacity: 0 }, { opacity: 1 }], { delay: journey.ms, duration: TRAIN.wreckMs }, elapsed);
  });
}

function drawSites(layers, state, view) {
  const { map } = layers;
  const areaOf = (hexes) => new Map(hexes.map((h) => [hexKey(h.q, h.r), h]));

  // Shut until its boat is in (M41b, the operator's): its outline and label in
  // danger red, dashed; open, green as ever. No wash over it since M49d: it is
  // beach a man may wait on.
  if (view.exfilShut) {
    drawAreaEdge(layers, layers.sites, areaOf(view.exfil), [[EXFIL.casing, EXFIL.casingWidth]]);
    drawAreaEdge(layers, layers.sites, areaOf(view.exfil), [[EXFIL.shutStroke, EXFIL.width]], { 'stroke-dasharray': EXFIL.shutDash });
  } else {
    drawAreaEdge(layers, layers.sites, areaOf(view.exfil), [[EXFIL.casing, EXFIL.casingWidth], [EXFIL.stroke, EXFIL.width]]);
  }
  const exfilAt = labelPoint(map, view.exfil);
  const exfilWords = view.exfilLabel ?? 'EXFIL';
  const exfilLabelAt = labelInside(map, exfilAt, exfilWords);
  // Moved by data/layout.json's `names.exfil`, in hex radii (art only; the map's `exfilLabelNudge` before M59d).
  const [lx, ly] = (view.labels?.names?.exfil ?? [0, 0]).map((v) => v * map.hexSize);
  const exfilLabel = casedText(exfilWords, exfilLabelAt.x + lx, exfilLabelAt.y + ly, view.exfilShut ? EXFIL.shutStroke : EXFIL.label);
  if (view.labels) exfilLabel.dataset.layout = `${view.labels.layoutKey}:names:exfil`;
  layers.sites.appendChild(exfilLabel);
  // The job is done and the way out is open (M46): its ground throbs green,
  // and with the tips on GET OUT! is lettered over it in the same green.
  if (view.goOut) {
    fillArea(layers, areaOf(view.exfil), CUE.goOpacity, CUE.go, pulsing(layers, 'nd-pulse-slow', 'go'));
    if (view.goOut.words) {
      const edge = boardEdges(map);
      const size = CUE.goNoteSize;
      const half = view.goOut.words.length * size * CUE.noteAdvance / 2;
      const x = Math.min(Math.max(exfilAt.x, edge.left + half + CUE.noteEdgeGap), edge.right - half - CUE.noteEdgeGap);
      const note = penLetters([view.goOut.words], x, exfilAt.top - map.hexSize * 1.25, [size], CUE.go);
      note.setAttribute('pointer-events', 'none');
      layers.effects.appendChild(note);
    }
  }

  // Where a blast only wounds our men (M20) is printed lighter than where it kills.
  if (view.previewBlastArea) fillArea(layers, view.previewBlastArea, BLAST.previewOpacity);
  if (view.previewBlastKillArea) fillArea(layers, view.previewBlastKillArea, BLAST.previewOpacity);
  // Blasts still to come (M30b): faint, with a dashed edge, until their turn.
  if (view.laterBlastArea?.size > 0) {
    fillArea(layers, view.laterBlastArea, BLAST.laterOpacity);
    drawAreaEdge(layers, layers.sites, view.laterBlastArea, [[BLAST.stroke, BLAST.laterEdgeWidth]], { 'stroke-dasharray': BLAST.laterEdgeDash });
  }
  if (view.blastArea.size > 0) {
    // Going off this turn (M46): the ground throbs.
    if (view.blastPulse) fillArea(layers, view.blastArea, BLAST.opacity, BLAST.fill, pulsing(layers, 'nd-pulse', 'blast'));
    fillArea(layers, view.blastArea, BLAST.woundOpacity);
    fillArea(layers, view.blastKillArea, BLAST.opacity - BLAST.woundOpacity);
    drawAreaEdge(layers, layers.sites, view.blastArea, [[BLAST.casing, BLAST.casingWidth], [BLAST.stroke, BLAST.width]]);
    if (view.blastKillArea.size < view.blastArea.size) {
      drawAreaEdge(layers, layers.sites, view.blastKillArea, [[BLAST.stroke, BLAST.killEdgeWidth]], { 'stroke-dasharray': BLAST.killEdgeDash });
    }
  }

  const labels = [];
  for (const objective of state.objectives) {
    const hovered = objective.id === view.hoverObjective?.id;
    const outline = el('g', { opacity: hovered ? 1 : OBJECTIVE.outlineOpacity });
    drawAreaEdge(layers, outline, areaOf(objective.hexes), [
      [OBJECTIVE.casing, OBJECTIVE.casingWidth], [OBJECTIVE.stroke, OBJECTIVE.width],
    ]);
    layers.sites.appendChild(outline);
    const at = labelPoint(map, objective.hexes);
    // The star marks what the win needs (M28: the win's targets, from main.js).
    const needed = view.winTargetIds.has(objective.id);
    const name = needed ? `${objective.label.toUpperCase()} ★` : objective.label.toUpperCase();
    // Names go on last, over the charge points around them.
    // Its nudge in data/layout.json's `names` (M59d; the map's `nameNudge`
    // since M33, art only) moves the name by [x, y] hex radii, and
    // `nameWrap` (M33b, art only) prints it a word to a line, the last line
    // where one line would sit: the airfield's Stukas' names are under them,
    // clear of their pens' charge points, and BOMB STORE is two lines.
    const mapObjective = map.objectives?.find((o) => o.id === objective.id);
    const [nameX, nameY] = (view.labels?.names?.[objective.id] ?? [0, 0]).map((v) => v * map.hexSize);
    // Its lines are one thing to the layout tool (M59d).
    const nameGroup = el('g');
    if (view.labels) nameGroup.dataset.layout = `${view.labels.layoutKey}:names:${objective.id}`;
    labels.push(nameGroup);
    // Where the map says so (`namesInPlay` false, M41b: the airfield's board was
    // all words), a name is printed only before the jump and under the mouse;
    // in play the win's targets keep their star and the rest say nothing.
    const quiet = map.namesInPlay === false && state.phase !== 'drop' && !hovered;
    const words = quiet ? (needed ? ['★'] : []) : mapObjective?.nameWrap ? name.split(' ') : [name];
    // Every charge it needs is set and burning (M41b, the operator's: the pen
    // note went with the next click): said under its name until it goes up.
    if (!objective.destroyed && view.chargedObjectiveIds?.has(objective.id)) {
      nameGroup.appendChild(casedText('ALL CHARGES SET · GET CLEAR', at.x + nameX, at.top - map.hexSize * OBJECTIVE.labelLift + nameY + OBJECTIVE.labelSize * OBJECTIVE.labelLeading, OBJECTIVE.primaryLabel));
    }
    words.forEach((word, k) => {
      const up = (words.length - 1 - k) * OBJECTIVE.labelSize * OBJECTIVE.labelLeading;
      nameGroup.appendChild(casedText(word, at.x + nameX, at.top - map.hexSize * OBJECTIVE.labelLift + nameY - up, needed ? OBJECTIVE.primaryLabel : OBJECTIVE.label));
    });
    // The exchange's telephone lines run out to a pole on each of its charge
    // points (M12), so "cut the line" has a line to cut; cut or blown, they hang snapped.
    if (objectiveArt(objective)?.wires) drawWires(layers, objective);
    if (objective.destroyed) {
      const at = stampPoint(map, state, objective);
      layers.highlight.appendChild(el('use', {
        href: '#stamp-destroyed',
        x: at.x - OBJECTIVE.stampWidth / 2, y: at.y - OBJECTIVE.stampHeight / 2,
        width: OBJECTIVE.stampWidth, height: OBJECTIVE.stampHeight,
        transform: `rotate(${OBJECTIVE.stampRotate} ${at.x} ${at.y})`,
      }));
      continue;
    }
    // Every charge it needs is set: nowhere left to put one.
    if (view.chargedObjectiveIds.has(objective.id)) continue;
    for (const h of objective.chargeHexes) {
      // A charge set here is drawn in the point's place, below (M26d); one
      // gone off is spent, its scorch left to say so (M49d).
      if (state.charges.some((c) => c.q === h.q && c.r === h.r) || (objective.spent ?? []).some((s) => s.q === h.q && s.r === h.r)) continue;
      const p = axialToPixel(h.q, h.r, map.hexSize);
      const inset = layers.corners.map((c) => `${p.x + c.x * OBJECTIVE.pointInset},${p.y + c.y * OBJECTIVE.pointInset}`).join(' ');
      // A target with a lead to its point (the bowser, the bomb store) is
      // not stood on, and its point sits among its neighbours' (M33b, the
      // operator's: men were sent at the bomb store itself): that point is
      // dashed in its own colour, heavier, and its satchel ringed.
      const lead = Boolean(objectiveArt(objective)?.hose);
      const stroke = lead ? OBJECTIVE.leadPointStroke : OBJECTIVE.pointStroke;
      const point = el('g', { opacity: hovered || lead ? OBJECTIVE.pointHoverOpacity : OBJECTIVE.pointOpacity });
      point.appendChild(el('polygon', { points: inset, fill: 'none', stroke: OBJECTIVE.casing, 'stroke-width': OBJECTIVE.pointCasingWidth + (lead ? 1.5 : 0), 'stroke-linejoin': 'round' }));
      point.appendChild(el('polygon', {
        points: inset, fill: 'none', stroke, 'stroke-width': lead ? OBJECTIVE.leadPointWidth : OBJECTIVE.pointWidth,
        'stroke-dasharray': lead ? OBJECTIVE.leadPointDash : OBJECTIVE.pointDash, 'stroke-linejoin': 'round',
      }));
      const size = OBJECTIVE.pointIconSize;
      const { x, y } = pointIconAt(map, objective, h);
      if (lead) {
        point.appendChild(el('circle', { cx: x, cy: y, r: OBJECTIVE.leadRingRadius, fill: 'none', stroke: OBJECTIVE.casing, 'stroke-width': OBJECTIVE.leadRingWidth + 3 }));
        point.appendChild(el('circle', { cx: x, cy: y, r: OBJECTIVE.leadRingRadius, fill: 'none', stroke, 'stroke-width': OBJECTIVE.leadRingWidth }));
      }
      point.appendChild(el('use', { href: '#marker-charge-point', x: x - size / 2, y: y - size / 2, width: size, height: size }));
      layers.sites.appendChild(point);
    }
  }
  for (const label of labels) layers.sites.appendChild(label);

  // A charge set and burning: the satchel, solid, where the point's empty one
  // was (M26d, the operator's: on the bridge, with a second point still
  // open, the set one read as unchanged), and a token with the turns left.
  for (const charge of state.charges) {
    const objective = state.objectives.find((o) => o.id === charge.objectiveId);
    const at = objective ? pointIconAt(map, objective, charge) : axialToPixel(charge.q, charge.r, map.hexSize);
    const size = OBJECTIVE.pointIconSize;
    layers.tokens.appendChild(el('use', { href: '#marker-charge', x: at.x - size / 2, y: at.y - size / 2, width: size, height: size }));
    const watch = MARKER.fuseSize;
    // Up beside the satchel, toward the middle of the hex, so it sits on the
    // man's counter and neither hides the satchel nor a target's name.
    const side = at.x <= axialToPixel(charge.q, charge.r, map.hexSize).x ? 1 : -1;
    const wx = side > 0 ? at.x + size * 0.3 : at.x - size * 0.3 - watch;
    layers.tokens.appendChild(el('use', { href: `#${fuseMarkerId(charge.fuse, charge.length ?? charge.fuse)}`, x: wx, y: at.y - watch * 0.95, width: watch, height: watch }));
  }
}

/**
 * Where a charge point's satchel sits on its hex: toward the target it is for,
 * not dead centre (M12), nudged clear of the objective's own art where
 * map.json says (M14). A charge set on the point is drawn in the same place.
 */
function pointIconAt(map, objective, h) {
  const p = axialToPixel(h.q, h.r, map.hexSize);
  const v = towardObjective(map, h, objective);
  const shift = map.hexSize * OBJECTIVE.pointIconShift;
  const [nx, ny] = map.objectives.find((o) => o.id === objective.id)?.pointNudge?.[`${h.q},${h.r}`] ?? [0, 0];
  return { x: p.x + v.x * shift + nx * map.hexSize, y: p.y + v.y * shift + ny * map.hexSize };
}

/**
 * The unit vector, in board pixels, from a charge point toward the nearest hex
 * of its objective (the first in data order on a tie).
 */
function towardObjective(map, hex, objective) {
  const p = axialToPixel(hex.q, hex.r, map.hexSize);
  let best = null;
  for (const h of objective.hexes) {
    const o = axialToPixel(h.q, h.r, map.hexSize);
    const d = Math.hypot(o.x - p.x, o.y - p.y);
    if (!best || d < best.d - 1e-6) best = { d, x: o.x - p.x, y: o.y - p.y };
  }
  return best && best.d > 0 ? { x: best.x / best.d, y: best.y / best.d } : { x: 0, y: 0 };
}

/**
 * The bowser's hose (M30b, the operator's: its charge point sat beside a Ju
 * 52's and read as one of a pair): from the tank's tail to the satchel on its
 * charge point, drooping, with a nozzle at the end. Gone once it goes up.
 */
function drawHose(layers, objective) {
  const { map } = layers;
  const art = objectiveArt(objective);
  const centre = labelPoint(map, objective.hexes);
  const from = { x: centre.x - art.width / 2 + art.hose.x, y: centre.y - art.height / 2 + art.hose.y };
  const g = el('g', {});
  for (const h of objective.chargeHexes) {
    const to = pointIconAt(map, objective, h);
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    // The bomb store's (M33): a trolley's rails and sleepers, dead straight.
    if (art.hose.style === 'rails') {
      const r = HOSE.rails;
      const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
      const across = { x: -along.y, y: along.x };
      let d = '';
      for (const side of [-1, 1]) {
        const o = { x: across.x * side * r.gauge / 2, y: across.y * side * r.gauge / 2 };
        d += `M${from.x + o.x} ${from.y + o.y} L${to.x + o.x} ${to.y + o.y} `;
      }
      let sleepers = '';
      for (let t = r.sleeperEvery / 2; t < length; t += r.sleeperEvery) {
        const c = { x: from.x + along.x * t, y: from.y + along.y * t };
        const half = r.gauge / 2 + r.sleeperOver;
        sleepers += `M${c.x - across.x * half} ${c.y - across.y * half} L${c.x + across.x * half} ${c.y + across.y * half} `;
      }
      g.appendChild(el('path', { d: sleepers, fill: 'none', stroke: HOSE.stroke, 'stroke-width': r.sleeperWidth, opacity: 0.55 }));
      g.appendChild(el('path', { d, fill: 'none', stroke: HOSE.stroke, 'stroke-width': r.width }));
      continue;
    }
    const mid = { x: (from.x + to.x) / 2, y: Math.max(from.y, to.y) + length * HOSE.sag };
    const d = `M${from.x} ${from.y} Q${mid.x} ${mid.y} ${to.x} ${to.y}`;
    g.appendChild(el('path', { d, fill: 'none', stroke: HOSE.casing, 'stroke-width': HOSE.casingWidth, 'stroke-linecap': 'round' }));
    g.appendChild(el('path', { d, fill: 'none', stroke: HOSE.stroke, 'stroke-width': HOSE.width, 'stroke-linecap': 'round' }));
    g.appendChild(el('circle', { cx: to.x, cy: to.y, r: HOSE.nozzleRadius, fill: HOSE.nozzle, stroke: HOSE.stroke, 'stroke-width': 1.5 }));
  }
  layers.art.appendChild(g);
}

/**
 * Telephone wires from the objective to a pole on each of its charge points,
 * on the far side of the hex from the satchel: each one long line, sagging,
 * from the pole's crossarm all the way to the objective's own standard (M14,
 * the operator's: the short wires stopped in their hex). Once the objective is
 * gone (the line cut, or blown) each wire is snapped: two ends hanging, with a
 * gap between.
 */
function drawWires(layers, objective) {
  const { map } = layers;
  const art = objectiveArt(objective);
  const centre = labelPoint(map, objective.hexes);
  const standard = { x: centre.x - art.width / 2 + art.wires.x, y: centre.y - art.height / 2 + art.wires.y };
  const g = el('g', {});
  for (const h of objective.chargeHexes) {
    const p = axialToPixel(h.q, h.r, map.hexSize);
    const v = towardObjective(map, h, objective);
    const pole = { x: p.x - v.x * map.hexSize * WIRES.poleAway, y: p.y - v.y * map.hexSize * WIRES.poleAway };
    const size = WIRES.poleSize;
    const top = { x: pole.x, y: pole.y - size * 0.3 };
    // On the standard's insulator on his side: left, middle or right.
    const side = Math.abs(top.x - standard.x) < map.hexSize * 0.5 ? 0 : Math.sign(top.x - standard.x);
    const end = { x: standard.x + side * WIRES.insulatorGap, y: standard.y };
    const sag = Math.hypot(end.x - top.x, end.y - top.y) * WIRES.sag;
    const at = (t) => ({ x: top.x + (end.x - top.x) * t, y: top.y + (end.y - top.y) * t });
    const wire = (d) => {
      g.appendChild(el('path', { d, fill: 'none', stroke: WIRES.casing, 'stroke-width': WIRES.width + 2.5, 'stroke-linecap': 'round' }));
      g.appendChild(el('path', { d, fill: 'none', stroke: WIRES.stroke, 'stroke-width': WIRES.width, 'stroke-linecap': 'round' }));
    };
    if (objective.destroyed) {
      // Snapped: each end falls from its post, short of the middle.
      const a = at(0.38), b = at(0.62);
      wire(`M${top.x} ${top.y} Q${a.x} ${top.y + WIRES.drop * 0.5} ${a.x - v.x * 4} ${a.y + WIRES.drop}`);
      wire(`M${end.x} ${end.y} Q${b.x} ${end.y + WIRES.drop * 0.5} ${b.x + v.x * 4} ${b.y + WIRES.drop}`);
    } else {
      const mid = at(0.5);
      wire(`M${top.x} ${top.y} Q${mid.x} ${mid.y + sag * 2} ${end.x} ${end.y}`);
    }
    g.appendChild(el('use', { href: '#marker-telegraph-pole', x: pole.x - size / 2, y: pole.y - size / 2, width: size, height: size }));
  }
  layers.sites.appendChild(g);
}

function fillArea(layers, area, opacity, fill = BLAST.fill, into = layers.sites) {
  const { corners, map } = layers;
  for (const { q, r } of area.values()) {
    into.appendChild(el('polygon', {
      points: cornersToPoints(axialToPixel(q, r, map.hexSize), corners), fill, 'fill-opacity': opacity, 'pointer-events': 'none',
    }));
  }
}

/** A group on the sites layer whose strength throbs, from where it began, so a redraw does not restart it. */
function pulsing(layers, className, key) {
  const g = el('g', { class: className, 'pointer-events': 'none' });
  layers.cueSince ??= {};
  layers.cueSince[key] ??= performance.now();
  g.style.animationDelay = `${-Math.round(performance.now() - layers.cueSince[key])}ms`;
  layers.sites.appendChild(g);
  return g;
}

/** The middle of a group of hexes, in pixels, and the top row's centre line. */
function labelPoint(map, hexes) {
  const points = hexes.map((h) => axialToPixel(h.q, h.r, map.hexSize));
  return {
    x: points.reduce((n, p) => n + p.x, 0) / points.length,
    y: points.reduce((n, p) => n + p.y, 0) / points.length,
    top: Math.min(...points.map((p) => p.y)),
    bottom: Math.max(...points.map((p) => p.y)),
  };
}

/**
 * Where a ring's label goes (M58b): above the ring, as ever, unless that is
 * off the board's top, when it goes under the ring instead; and never past
 * its sides. A way out at the board's edge lost its EXFIL off the top (the
 * operator's, M58), as the airfield's had needed a nudge at M29c.
 */
function labelInside(map, at, content, lift = 0.6) {
  const edge = boardEdges(map);
  const above = at.top - map.hexSize * lift;
  const y = above - OBJECTIVE.labelSize < edge.top ? at.bottom + map.hexSize * (lift + 0.35) + OBJECTIVE.labelSize : above;
  const half = content.length * OBJECTIVE.labelSize * 0.36;
  const x = Math.min(Math.max(at.x, edge.left + half + 4), edge.right - half - 4);
  return { x, y };
}

function casedText(content, x, y, fill) {
  const g = el('g', {});
  const attrs = { x, y, 'font-size': OBJECTIVE.labelSize, 'font-weight': 'bold', 'letter-spacing': 1 };
  g.appendChild(text(content, { ...attrs, fill: 'none', stroke: OBJECTIVE.labelCasing, 'stroke-width': 5, 'stroke-linejoin': 'round' }));
  g.appendChild(text(content, { ...attrs, fill }));
  return g;
}

/** What an enemy calls out (M41b): a small bubble above its chip, right of the "!", or null. */
function cryBubble(words) {
  if (!words) return null;
  const width = words.length * CRY.size * CRY.advance + CRY.padX * 2;
  const x = COUNTER.size / 2 + GARRISON_SHOW.alarmSize / 2, y = -CRY.height - CRY.lift;
  const g = el('g', { 'pointer-events': 'none' });
  g.appendChild(el('rect', { x, y, width, height: CRY.height, rx: 6, fill: PALETTE.paper, stroke: PALETTE.ink, 'stroke-width': 1.4 }));
  g.appendChild(el('path', { d: `M${x + 6} ${y + CRY.height - 0.5} l-5 7 l11 -7 Z`, fill: PALETTE.paper, stroke: PALETTE.ink, 'stroke-width': 1.2, 'stroke-linejoin': 'round' }));
  g.appendChild(el('rect', { x: x + 4, y: y + CRY.height - 2.4, width: 12, height: 2.4, fill: PALETTE.paper }));
  g.appendChild(text(words, { x: x + width / 2, y: y + CRY.height / 2 + 0.5, 'font-family': SPEECH.font, 'font-weight': 'bold', 'font-size': CRY.size, fill: PALETTE.red }));
  return g;
}

function marker(id, x, y, size = MARKER.size) {
  return el('use', { href: `#${id}`, x, y, width: size, height: size });
}

/**
 * A marker on one of our counters that takes the mouse, for its rollover: the
 * handlers given to createBoard say what it means. A click on it is a click on
 * his hex, as if the marker were not there.
 */
function hoverMarker(layers, id, x, y, unit, size = MARKER.size) {
  const node = marker(id, x, y, size);
  node.setAttribute('pointer-events', 'all');
  // Where it stands, as a hex does, so a click on it can be told apart (M23).
  node.dataset.q = unit.q;
  node.dataset.r = unit.r;
  node.addEventListener('mouseenter', () => layers.handlers.onMarkerHover?.(id, unit.id, node));
  node.addEventListener('mouseleave', () => layers.handlers.onMarkerLeave?.());
  node.addEventListener('click', () => layers.handlers.onHexClick(unit.q, unit.r));
  return node;
}

// Things left on the ground sit in a lower corner of their hex, a body to one
// side and dropped charges to the other, so both show when they share it.
function drawOnGround(layers, id, at, side, size = MARKER.groundSize, offset = MARKER.groundOffset, extra = {}) {
  const p = axialToPixel(at.q, at.r, layers.map.hexSize);
  const node = el('use', {
    ...extra,
    href: `#${id}`, x: p.x + side * offset.x - size / 2, y: p.y + offset.y - size / 2, width: size, height: size,
  });
  layers.highlight.appendChild(node);
  return node;
}

/** A fire-orange dot for each charge left in a canister, over any counter on its hex. */
function drawCanisterDots(layers, canister, count) {
  const p = axialToPixel(canister.q, canister.r, layers.map.hexSize);
  const dots = CANISTER.dots;
  const nodes = [];
  for (let i = 0; i < count; i++) {
    nodes.push(layers.tokens.appendChild(el('circle', {
      cx: p.x + (i - (count - 1) / 2) * dots.pitch, cy: p.y + dots.y, r: dots.radius, fill: dots.fill, stroke: dots.stroke, 'stroke-width': dots.strokeWidth,
    })));
  }
  return nodes;
}

// A parachute (SPEC.md §9) sits toward a corner of its hex, on the ground under
// the counters and the targets' words (M49d); the corner keeps most of it clear
// of a man standing on it.
function drawParachute(layers, chute) {
  const p = axialToPixel(chute.q, chute.r, layers.map.hexSize);
  const size = MARKER.size;
  // Inside its hex, toward one of its corners (M13: on the left edge it sat on
  // the hex lines). Which corner is fixed by the man's id, so it never moves
  // about between frames; display only, no dice.
  let hash = 0;
  for (const ch of String(chute.unitId)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const angle = ((30 + 60 * (hash % 6)) * Math.PI) / 180;
  const reach = layers.map.hexSize * MARKER.chuteReach;
  const marker = el('use', {
    href: '#marker-parachute', x: p.x + Math.cos(angle) * reach - size / 2, y: p.y + Math.sin(angle) * reach - size / 2, width: size, height: size,
  });
  layers.chutes.appendChild(marker);
  return marker;
}

// Tracks in the snow (M57): each print hex is two halves of the `prints`
// sprite, in from the edge he came by and out by the edge he left by, faded by
// its age; a hovered trail is outlined dashed; and a trail the garrison found
// this turn stays in ink until its finder gets there, flashes red, and goes.
function drawPrints(layers, view, now) {
  const { map } = layers;
  for (const print of view.prints ?? []) drawPrintHex(layers.chutes, map, print, { opacity: PRINTS.opacity * print.strength, color: PALETTE.ink });
  if (view.hoverTrail) {
    for (const print of view.prints.filter((p) => p.trail === view.hoverTrail)) {
      const p = axialToPixel(print.q, print.r, map.hexSize);
      layers.chutes.appendChild(el('polygon', {
        points: cornersToPoints(p, layers.corners), fill: 'none', stroke: PALETTE.ink, 'stroke-width': PRINTS.hoverWidth, 'stroke-dasharray': PRINTS.hoverDash,
      }));
    }
  }
  const show = view.garrisonShow;
  for (const found of show?.trailsFound ?? []) {
    const since = now - show.since - found.at;
    if (since >= PRINTS.flashMs) continue;
    const flashing = since >= 0;
    for (const print of found.hexes) {
      // Red as it is found, fading as it goes (the sprite is drawn in currentColor).
      drawPrintHex(layers.chutes, map, print, { opacity: flashing ? 1 - since / PRINTS.flashMs : PRINTS.opacity, color: flashing ? PALETTE.red : PALETTE.ink });
    }
  }
}

function drawPrintHex(parent, map, print, attrs = {}) {
  const p = axialToPixel(print.q, print.r, map.hexSize);
  const length = map.hexSize * PRINTS.length;
  const height = length * PRINTS.aspect;
  const angleOf = (dir) => {
    const v = axialToPixel(NEIGHBOR_DIRS[dir].q, NEIGHBOR_DIRS[dir].r, 1);
    return (Math.atan2(v.y, v.x) * 180) / Math.PI;
  };
  const g = el('g', attrs);
  // In: from the edge he came by to the middle, toes toward the middle.
  g.appendChild(el('use', { href: '#prints', x: -length, y: -height / 2, width: length, height, transform: `translate(${p.x} ${p.y}) rotate(${angleOf(print.inDir) + 180})` }));
  // Out: from the middle to the edge he left by.
  g.appendChild(el('use', { href: '#prints', x: 0, y: -height / 2, width: length, height, transform: `translate(${p.x} ${p.y}) rotate(${angleOf(print.outDir)})` }));
  parent.appendChild(g);
  return g;
}

// A boot mark on a hovered path's hex that would take prints (M57).
function drawBootMark(layers, hex) {
  const p = axialToPixel(hex.q, hex.r, layers.map.hexSize);
  const size = PRINTS.bootSize;
  layers.path.appendChild(el('use', { href: '#marker-boot', x: p.x + PRINTS.bootAt.x - size / 2, y: p.y + PRINTS.bootAt.y - size / 2, width: size, height: size, color: PALETTE.ink }));
}

// The hex a hovered line of the turn report is about.
function drawHighlight(layers, hex) {
  const p = axialToPixel(hex.q, hex.r, layers.map.hexSize);
  for (const [stroke, width] of [[HIGHLIGHT.casing, HIGHLIGHT.casingWidth], [HIGHLIGHT.stroke, HIGHLIGHT.width]]) {
    layers.effects.appendChild(el('circle', { cx: p.x, cy: p.y, r: HIGHLIGHT.radius, fill: 'none', stroke, 'stroke-width': width }));
  }
}

// --- the drop (SPEC.md §9) ----------------------------------------------------
// Every run's flight line and wind arrow, the one being looked at strong and
// the others faint. For that one, where each man jumps (numbered as on his
// counter) and every hex he could come down on — the spread, never the roll.
// Hovering a run's name shows its description (SPEC.md §11), through the
// handlers given to createBoard.

function drawDrop(layers, drop) {
  const { map } = layers;
  if (drop.area) {
    fillArea(layers, drop.area, DROP.areaOpacity, DROP.areaFill);
    drawAreaEdge(layers, layers.sites, drop.area, [[DROP.casing, DROP.areaWidth + 3], [DROP.areaStroke, DROP.areaWidth]]);
  }
  const tabs = [];
  for (const run of [...drop.runs].sort((a, b) => Number(a.selected) - Number(b.selected))) {
    const group = el('g', { opacity: run.selected ? 1 : DROP.idleOpacity });
    const a = axialToPixel(run.from.q, run.from.r, map.hexSize);
    const b = axialToPixel(run.to.q, run.to.r, map.hexSize);
    group.appendChild(polyline([a, b], { stroke: DROP.casing, 'stroke-width': DROP.casingWidth }));
    group.appendChild(polyline([a, b], { stroke: DROP.stroke, 'stroke-width': DROP.width, 'stroke-dasharray': DROP.dash }));
    group.appendChild(arrow(b, a, DROP.stroke, DROP.width, DROP.windHead));

    // The wind arrow sits halfway along unless the run says where (M12: the
    // east run's met the north run's name).
    const windAlong = run.windAlong ?? 0.5;
    const mid = { x: a.x + (b.x - a.x) * windAlong, y: a.y + (b.y - a.y) * windAlong };
    const d = NEIGHBOR_DIRS[DIRECTION_NAMES.indexOf(run.wind)];
    const v = axialToPixel(d.q, d.r, 1);
    const len = Math.hypot(v.x, v.y);
    const tip = { x: mid.x + (v.x / len) * DROP.windLength, y: mid.y + (v.y / len) * DROP.windLength };
    group.appendChild(polyline([mid, tip], { stroke: DROP.casing, 'stroke-width': DROP.windWidth + 4 }));
    group.appendChild(polyline([mid, tip], { stroke: DROP.windStroke, 'stroke-width': DROP.windWidth }));
    group.appendChild(arrow(tip, mid, DROP.windStroke, DROP.windWidth, DROP.windHead));

    // The name sits a way along the line, not at its start: the runs begin
    // close together in the north-west corner and their names would collide.
    // Centred on the line, so the line runs through its middle (M12); a run
    // may set how far along (`labelAlong` in map.json).
    // Nudged off the line where data/layout.json says (M59d; the map's since M24), as a charge point's satchel is.
    const along = run.labelAlong ?? DROP.labelAlong;
    const [nx, ny] = run.labelNudge ?? [0, 0];
    const at = { x: a.x + (b.x - a.x) * along + nx * map.hexSize, y: a.y + (b.y - a.y) * along + ny * map.hexSize };
    tabs.push(runTab(layers, run, at));

    if (run.selected) {
      run.jumps.forEach((j, i) => {
        const p = axialToPixel(j.q, j.r, map.hexSize);
        group.appendChild(el('circle', { cx: p.x, cy: p.y, r: DROP.jumpRadius, fill: DROP.jumpFill, stroke: DROP.stroke, 'stroke-width': 2 }));
        group.appendChild(text(String(i + 1), { x: p.x, y: p.y + 1, 'font-size': 13, 'font-weight': 'bold', fill: DROP.jumpText }));
      });
    }
    layers.routes.appendChild(group);
  }
  // The tabs go over every line, and are never faded: they are what to click.
  for (const tab of tabs) layers.routes.appendChild(tab);
  return tabs.map((t) => t.at);
}

/**
 * A drop run's name as a die-cut tab with a hard shadow. Clicking it picks the
 * run (the same as 1–3); hovering it shows the run's description.
 */
function runTab(layers, run, at) {
  const name = `${run.label} · ${run.tag}`.toUpperCase();
  const width = name.length * DROP.tabFontSize * 0.62 + DROP.tabPadX * 2;
  const height = DROP.tabHeight;
  const x = at.x - width / 2, y = at.y - height / 2;
  const tab = el('g', { 'pointer-events': 'all', cursor: 'pointer' });
  tab.appendChild(el('rect', { x: x + DROP.tabShadow, y: y + DROP.tabShadow, width, height, rx: 4, fill: DROP.tabStroke }));
  tab.appendChild(el('rect', {
    x, y, width, height, rx: 4, fill: run.selected ? DROP.tabSelectedFill : DROP.tabFill,
    stroke: DROP.tabStroke, 'stroke-width': DROP.tabStrokeWidth,
  }));
  tab.appendChild(text(name, {
    x: at.x, y: at.y + 1, 'font-size': DROP.tabFontSize, 'font-weight': 'bold', 'letter-spacing': 1,
    fill: run.selected ? DROP.tabSelectedText : DROP.tabText,
  }));
  tab.addEventListener('mouseenter', () => layers.handlers.onRunHover?.(run.id, tab));
  tab.addEventListener('mouseleave', () => layers.handlers.onRunLeave?.());
  tab.addEventListener('click', () => layers.handlers.onRunChoose?.(run.id));
  tab.at = { x: at.x, y: at.y, w: width, h: height, selected: run.selected };
  if (run.layoutKey) tab.dataset.layout = run.layoutKey;
  return tab;
}

/** An open arrowhead at `tip`, pointing away from `from`. */
function arrow(tip, from, stroke, width, size) {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const wing = (turn) => ({ x: tip.x - size * Math.cos(angle + turn), y: tip.y - size * Math.sin(angle + turn) });
  return polyline([wing(0.5), tip, wing(-0.5)], { stroke, 'stroke-width': width });
}

// SPEC.md §6: an enemy holding contact faces its man, and the board says who
// has whom with a dashed line to the hex it saw him on.
function drawWatch(layers, enemy) {
  const { map } = layers;
  const a = axialToPixel(enemy.q, enemy.r, map.hexSize);
  const b = axialToPixel(enemy.watching.q, enemy.watching.r, map.hexSize);
  layers.routes.appendChild(polyline([a, b], { stroke: WATCH.casing, 'stroke-width': WATCH.casingWidth }));
  layers.routes.appendChild(polyline([a, b], {
    stroke: WATCH.stroke, 'stroke-width': WATCH.width, 'stroke-dasharray': WATCH.dash,
  }));
}

// A noise made this turn, heard in the enemy phase.
function drawNoise(layers, noise) {
  if (NOISE.unringed.includes(noise.kind)) return;
  const p = axialToPixel(noise.q, noise.r, layers.map.hexSize);
  for (const [stroke, width] of [[NOISE.casing, NOISE.casingWidth], [NOISE.stroke, NOISE.width]]) {
    layers.highlight.appendChild(el('circle', { cx: p.x, cy: p.y, r: NOISE.radius, fill: 'none', stroke, 'stroke-width': width }));
  }
  layers.highlight.appendChild(text('!', {
    x: p.x, y: p.y - NOISE.radius - 2, 'font-size': 18, 'font-weight': 'bold', fill: NOISE.text,
  }));
  // Which noise it is, under the ring, cased so it reads over anything (M15).
  const word = NOISE.words[noise.kind];
  if (word) {
    const attrs = { x: p.x, y: p.y + NOISE.radius + NOISE.wordSize * 0.9, 'font-size': NOISE.wordSize, 'font-weight': 'bold', 'letter-spacing': 1 };
    layers.highlight.appendChild(text(word, { ...attrs, fill: 'none', stroke: NOISE.casing, 'stroke-width': 4, 'stroke-linejoin': 'round' }));
    layers.highlight.appendChild(text(word, { ...attrs, fill: NOISE.text }));
  }
}

// A stone being aimed: earshot tinted and edged, and where it lands.
function drawThrow(layers, preview) {
  const { map } = layers;
  fillArea(layers, preview.earshot, THROW.earshotOpacity, THROW.earshot);
  drawAreaEdge(layers, layers.path, preview.earshot, [[THROW.earshot, THROW.earshotEdge]]);
  // Where it lands, and nothing from the man to it (M17): a line read as a walk.
  const b = axialToPixel(preview.to.q, preview.to.r, map.hexSize);
  const size = map.hexSize * THROW.targetScale;
  layers.path.appendChild(el('use', { href: '#marker-stone-target', x: b.x - size / 2, y: b.y - size / 2, width: size, height: size, 'pointer-events': 'none' }));
}

// Where the action being aimed can go.
function drawTargets(layers, targets) {
  drawAreaEdge(layers, layers.reachable, targets, [
    [TARGET.casing, TARGET.casingWidth],
    [TARGET.stroke, TARGET.width],
  ]);
}

// --- vision, routes, contact ------------------------------------------------
// SPEC.md §4: hovering an enemy highlights its vision arc and patrol route.
// Every arc is drawn faintly all the time as well — there is no fog of war.

function drawVision(layers, visionById, hoverEnemy) {
  const { corners, map } = layers;
  const all = new Map();
  for (const seen of visionById.values()) for (const [key, hex] of seen) all.set(key, hex);
  for (const { q, r } of all.values()) {
    layers.vision.appendChild(el('polygon', {
      points: cornersToPoints(axialToPixel(q, r, map.hexSize), corners),
      fill: VISION.fill,
      'fill-opacity': VISION.opacity,
    }));
  }
  if (!hoverEnemy) return;
  const mine = visionById.get(hoverEnemy.id);
  for (const { q, r } of mine.values()) {
    layers.vision.appendChild(el('polygon', {
      points: cornersToPoints(axialToPixel(q, r, map.hexSize), corners),
      fill: VISION.fill,
      'fill-opacity': VISION.hoverOpacity,
    }));
  }
  drawAreaEdge(layers, layers.vision, mine, [
    [VISION.edgeCasing, VISION.edgeCasingWidth],
    [VISION.edge, VISION.edgeWidth],
  ]);
}

function drawRoute(layers, route) {
  const { map } = layers;
  const points = route.hexes.map((h) => axialToPixel(h.q, h.r, map.hexSize));
  layers.routes.appendChild(polyline(points, { stroke: ROUTE.casing, 'stroke-width': ROUTE.casingWidth }));
  layers.routes.appendChild(polyline(points, {
    stroke: ROUTE.stroke, 'stroke-width': ROUTE.width, 'stroke-dasharray': ROUTE.dash,
  }));
  for (const w of route.waypoints) {
    const p = axialToPixel(w.q, w.r, map.hexSize);
    const size = ROUTE.waypointSize;
    layers.routes.appendChild(el('rect', {
      x: p.x - size / 2, y: p.y - size / 2, width: size, height: size,
      fill: ROUTE.casing, stroke: ROUTE.stroke, 'stroke-width': 2,
    }));
  }
}

function drawContact(layers, contact) {
  const p = axialToPixel(contact.q, contact.r, layers.map.hexSize);
  layers.highlight.appendChild(el('circle', {
    cx: p.x, cy: p.y, r: CONTACT.radius,
    fill: 'none', stroke: CONTACT.stroke, 'stroke-width': CONTACT.width, 'stroke-dasharray': CONTACT.dash,
  }));
  layers.highlight.appendChild(text('?', {
    x: p.x + CONTACT.radius - 4, y: p.y - CONTACT.radius + 4,
    'font-size': 18, 'font-weight': 'bold', fill: CONTACT.text,
  }));
}

// --- detection risk pips ------------------------------------------------------
// SPEC.md §4 and §6: a detection readout for every hex on the hover path, as
// pips. One pip per point of the threshold; filled pips are the score. Red
// means that hex gets him spotted. A hex no enemy can see gets no pips. The
// last hex with pips has a pen note saying what they are (M19).

function drawRisk(layers, plan, risk, { enemies = [], cover = null, now = 0 } = {}) {
  const { map } = layers;
  const noted = risk.findLastIndex((r, i) => r && i < plan.path.length);
  // Who sees him on the noted hex (M45): a line from that enemy to it.
  const watcher = noted >= 0 ? enemies.find((e) => e.id === risk[noted].enemyId) : null;
  if (watcher) {
    const a = axialToPixel(watcher.q, watcher.r, map.hexSize), b = axialToPixel(plan.path[noted].q, plan.path[noted].r, map.hexSize);
    const spotted = risk[noted].spotted;
    layers.risk.appendChild(polyline([a, b], {
      stroke: spotted ? RISK.sightSpotted : RISK.sightSeen, 'stroke-width': RISK.sightWidth, opacity: RISK.sightOpacity,
      'stroke-linecap': 'round', ...(spotted ? {} : { 'stroke-dasharray': RISK.sightDash }), 'pointer-events': 'none',
    }));
  }
  // The cover where the move ends, as a shield (M45).
  if (cover) {
    const p = axialToPixel(cover.q, cover.r, map.hexSize);
    layers.risk.appendChild(el('use', {
      href: `#marker-cover-${cover.cover}`, x: p.x + RISK.shieldAt.x, y: p.y + RISK.shieldAt.y, width: RISK.shieldSize, height: RISK.shieldSize, 'pointer-events': 'none',
    }));
  }
  // The noted hex's pips fill one at a time, from when it was first hovered;
  // a redraw carries on where it was.
  const pipKey = noted >= 0 ? `${plan.path[noted].q},${plan.path[noted].r}:${risk[noted].score}` : null;
  if (layers.pipShow?.key !== pipKey) layers.pipShow = { key: pipKey, since: now };
  plan.path.forEach((hex, i) => {
    const result = risk[i];
    if (!result) return;
    const at = axialToPixel(hex.q, hex.r, map.hexSize);
    // Spotted there: a marker-pen cross over the hex, under the step count.
    if (result.spotted) {
      const s = RISK.crossSize;
      const d = `M${at.x - s} ${at.y - s} Q${at.x - 2} ${at.y + 3} ${at.x + s} ${at.y + s} M${at.x + s} ${at.y - s} Q${at.x + 3} ${at.y - 1} ${at.x - s} ${at.y + s}`;
      layers.reachable.appendChild(el('path', { d, fill: 'none', stroke: RISK.crossCasing, 'stroke-width': RISK.crossWidth + 4, 'stroke-linecap': 'round' }));
      layers.reachable.appendChild(el('path', { d, fill: 'none', stroke: RISK.crossStroke, 'stroke-width': RISK.crossWidth, 'stroke-linecap': 'round' }));
    }
    const count = result.threshold;
    const filled = Math.max(0, Math.min(count, result.score));
    const width = count * RISK.pipGap + 6;
    const y = at.y + 20;

    layers.risk.appendChild(el('rect', {
      x: at.x - width / 2, y: y - 7, width, height: 14, rx: 7,
      fill: RISK.badgeFill,
      stroke: result.spotted ? RISK.spottedStroke : RISK.badgeStroke,
      'stroke-width': result.spotted ? 2.5 : 1.2,
    }));
    if (result.shot) {
      // What the shot does there, by the cover (SPEC.md §5): HIT, or PINNED.
      const label = result.shotResult === 'hit' ? 'HIT' : 'PINNED';
      const tagWidth = label.length * 6.6 + 8;
      layers.risk.appendChild(el('rect', {
        x: at.x - tagWidth / 2, y: y + 8, width: tagWidth, height: 13, rx: 2,
        fill: result.shotResult === 'hit' ? RISK.shotFill : RISK.pinnedFill,
      }));
      layers.risk.appendChild(text(label, {
        x: at.x, y: y + 15, 'font-size': 10, 'font-weight': 'bold', fill: RISK.shotText,
      }));
    }
    for (let p = 0; p < count; p++) {
      const colour = result.spotted ? RISK.spottedFill : RISK.pipFill;
      const pip = el('circle', {
        cx: at.x - ((count - 1) * RISK.pipGap) / 2 + p * RISK.pipGap,
        cy: y,
        r: RISK.pipRadius,
        fill: p < filled ? colour : 'none',
        stroke: colour,
        'stroke-width': 1.2,
      });
      layers.risk.appendChild(pip);
      if (i === noted && p < filled) playFrom(pip, [{ fillOpacity: 0 }, { fillOpacity: 1 }], { delay: p * RISK.pipFillMs, duration: RISK.pipFillMs }, now - layers.pipShow.since);
    }
    if (i === noted) drawRiskNote(layers, at, y, width, result);
  });
}

/** "2 of 3 dots: 3 and he's spotted" beside the pips, in the player's pen. */
function drawRiskNote(layers, at, y, width, result) {
  const lines = result.spotted
    ? [`${result.threshold} of ${result.threshold} dots:`, "he's spotted"]
    : [`${Math.max(0, result.score)} of ${result.threshold} dots:`, `${result.threshold} and he's spotted`];
  const right = at.x + width / 2 + RISK.noteGap + RISK.noteRoom <= boardEdges(layers.map).right;
  const lead = RISK.noteSize * RISK.noteLeading;
  const note = text('', {
    'text-anchor': right ? 'start' : 'end', 'dominant-baseline': 'middle',
    'font-family': SPEECH.font, 'font-weight': 'bold', 'font-size': RISK.noteSize,
    fill: result.spotted ? RISK.noteSpotted : RISK.noteInk,
    stroke: RISK.noteHalo, 'stroke-width': 4, 'paint-order': 'stroke', 'stroke-linejoin': 'round',
  });
  const x = right ? at.x + width / 2 + RISK.noteGap : at.x - width / 2 - RISK.noteGap;
  lines.forEach((words, k) => {
    const span = el('tspan', { x, y: y + (k - 0.5) * lead });
    span.textContent = words;
    note.appendChild(span);
  });
  layers.risk.appendChild(note);
}

// --- move range ---------------------------------------------------------------

/**
 * For each neighbour direction, the two corner indices of the edge shared with
 * the neighbour that way. Worked out from the geometry — the two corners that
 * point furthest toward the neighbour's centre — rather than written out by
 * hand, because the corner order and the SPEC.md §2 direction order do not
 * line up and a hand-made table is an easy thing to get subtly wrong.
 */
function edgeCorners(corners, size) {
  return NEIGHBOR_DIRS.map((d) => {
    const toward = axialToPixel(d.q, d.r, size);
    return corners
      .map((c, i) => ({ i, dot: c.x * toward.x + c.y * toward.y }))
      .sort((a, b) => b.dot - a.dot)
      .slice(0, 2)
      .map((c) => c.i);
  });
}

/**
 * Tint every hex the selected trooper can reach this turn, then draw one
 * line round the outside of the area: every hex edge whose neighbour is not
 * reachable. The trooper's own hex counts as inside, so the line never cuts
 * between him and his range.
 */
/**
 * The footprint wash (M58c, the operator's: keeping prints from being found
 * felt like luck): while a man is selected, the snow where prints laid now
 * would be found next turn is hatched in ink, over the move range and its red,
 * so a route that leaves no trail for the garrison can be planned, not hoped for.
 */
function drawPrintWatch(layers, watched) {
  const { corners, map } = layers;
  for (const key of watched) {
    const [q, r] = key.split(',').map(Number);
    if (!isInPlay(map, q, r)) continue;
    layers.reachable.appendChild(el('polygon', {
      points: cornersToPoints(axialToPixel(q, r, map.hexSize), corners),
      fill: `url(#${PRINT_WATCH.pattern})`,
      'pointer-events': 'none',
    }));
  }
}

function drawReachable(layers, reachable, wash = null) {
  const { corners, map } = layers;
  for (const { q, r, cost } of reachable.values()) {
    if (cost === 0) continue;
    // The danger wash (M45): what going there would do, by main.js's reckoning.
    const kind = wash?.get(hexKey(q, r));
    const [fill, opacity] = kind === 'spotted' || kind === 'shot' ? [PATH.dangerFill, PATH.dangerOpacity]
      : kind === 'clear' ? [PATH.clearFill, PATH.clearOpacity] : [PATH.reachableFill, PATH.reachableOpacity];
    layers.reachable.appendChild(el('polygon', {
      points: cornersToPoints(axialToPixel(q, r, map.hexSize), corners),
      fill,
      'fill-opacity': opacity,
    }));
  }
  // Its outline is drawn with the leader's, in renderPieces.
}

/**
 * One line round the outside of a set of hexes (a Map keyed by hexKey): every
 * hex edge whose neighbour is not in the set, stroked once per [colour, width]
 * pair, widest first, so the line can be cased. Edges facing off the board are
 * left open: the border closes the area, and stroking them drew a sawtooth
 * past it.
 */
function drawAreaEdge(layers, layer, area, strokes, extra = {}) {
  const { corners, map } = layers;
  const edges = edgeCorners(corners, map.hexSize);
  let outline = '';
  for (const { q, r } of area.values()) {
    const center = axialToPixel(q, r, map.hexSize);
    NEIGHBOR_DIRS.forEach((d, dir) => {
      if (area.has(hexKey(q + d.q, r + d.r)) || !isInPlay(map, q + d.q, r + d.r)) return;
      const [a, b] = edges[dir].map((i) => corners[i]);
      outline += `M${center.x + a.x},${center.y + a.y} L${center.x + b.x},${center.y + b.y} `;
    });
  }
  if (!outline) return;
  for (const [stroke, width] of strokes) {
    layer.appendChild(el('path', {
      d: outline, fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': 'round', ...extra,
    }));
  }
}

// --- hover path preview -----------------------------------------------------
// SPEC.md §4: hovering a hex with a trooper selected draws the path and shows
// the total AP cost. The risk pips for the same path are drawRisk, above.

function drawPlan(layers, plan, risk) {
  const { map } = layers;
  const points = plan.path.map((hex) => axialToPixel(hex.q, hex.r, map.hexSize));
  const split = plan.affordableUpTo;
  // The first step on which he would be spotted: the line is red into it and
  // on from it, blue before it.
  const found = plan.path.findIndex((_, i) => i > 0 && risk?.[i]?.spotted);
  const spottedFrom = found === -1 ? Infinity : found;
  const colourAt = (i) => (i >= spottedFrom ? PATH.spottedStroke : PATH.lineStroke);

  if (split > 0) {
    const reach = points.slice(0, split + 1);
    layers.path.appendChild(polyline(reach, { stroke: PATH.lineCasing, 'stroke-width': PATH.lineCasingWidth }));
    const turn = Math.min(spottedFrom, split + 1);
    if (turn > 1) layers.path.appendChild(polyline(points.slice(0, turn), { stroke: PATH.lineStroke, 'stroke-width': PATH.lineWidth }));
    if (turn <= split) layers.path.appendChild(polyline(points.slice(turn - 1, split + 1), { stroke: PATH.spottedStroke, 'stroke-width': PATH.lineWidth }));
  }
  if (split < points.length - 1) {
    layers.path.appendChild(polyline(points.slice(split), {
      stroke: PATH.overspendStroke,
      'stroke-opacity': PATH.overspendOpacity,
      'stroke-width': PATH.lineWidth,
      'stroke-dasharray': PATH.overspendDash,
    }));
  }

  // Each step carries the AP spent by the time he gets there, as a wargame
  // map's movement count along a road: past what he has, it goes grey.
  points.forEach((point, i) => {
    if (i === 0) return;
    const withinReach = i <= split;
    const colour = withinReach ? colourAt(i) : PATH.overspendStroke;
    const step = el('g', { opacity: withinReach ? 1 : PATH.overspendOpacity + 0.2 });
    step.appendChild(el('circle', {
      cx: point.x, cy: point.y, r: PATH.stepRadius, fill: PATH.stepFill, stroke: colour, 'stroke-width': 2.5,
      ...(withinReach ? {} : { 'stroke-dasharray': '3 2.5' }),
    }));
    step.appendChild(text(String(plan.costs?.[i] ?? i), {
      x: point.x, y: point.y + 1, 'font-size': PATH.stepFontSize, 'font-weight': 'bold', fill: colour,
    }));
    layers.path.appendChild(step);
  });

  // The count says the cost; the badge is kept only for the one move the
  // numbers cannot explain, a single step that spends his whole pool.
  const end = points[points.length - 1];
  if (end && plan.steps > 0 && plan.minimumStep) drawCostBadge(layers.path, end, plan);
}

function drawCostBadge(layer, at, plan) {
  const label = plan.minimumStep ? `${plan.total} AP — all of it` : `${plan.total} AP`;
  const width = label.length * 7.8 + 12;
  const y = at.y - 30;

  const badge = el('g', {});
  badge.appendChild(el('rect', {
    x: at.x - width / 2, y: y - 11, width, height: 20, rx: 4,
    fill: plan.affordable ? PATH.badgeFill : PATH.blockedStroke,
  }));
  badge.appendChild(text(label, {
    x: at.x, y: y - 1, 'font-size': 13, 'font-weight': 'bold', fill: PATH.badgeText,
  }));
  layer.appendChild(badge);
}

function polyline(points, attrs) {
  return el('polyline', {
    points: points.map((p) => `${p.x},${p.y}`).join(' '),
    fill: 'none',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    ...attrs,
  });
}

// --- counters ---------------------------------------------------------------
// All art is <use> of a registry symbol (CLAUDE.md rule 8). The AP figure and
// the selection ring are drawn here as geometry: they are readouts of state,
// not artwork, and they have no asset id.

/**
 * Counters are drawn in their 56-unit sprite space (ART-ASSETS.md §3) and
 * printed at COUNTER.drawn on the board, centred on the hex.
 */
function counterPlace(center) {
  const half = COUNTER.drawn / 2;
  return `translate(${center.x - half}, ${center.y - half}) scale(${COUNTER.drawn / COUNTER.size})`;
}

function drawCounter(unit, number, map, isSelected) {
  const center = axialToPixel(unit.q, unit.r, map.hexSize);
  const size = COUNTER.size;
  const group = el('g', { transform: counterPlace(center) });
  // A man with no AP left is done for the turn: his die-cut edge goes grey.
  if (unit.ap === 0) group.style.setProperty('--counter-edge', COUNTER.spentEdge);
  // A hidden man is printed faint, the counter and its shadow as one; the
  // marks added to `group` after it stay at full strength (M21: the hidden
  // mark faded with him and was hard to see).
  const print = el('g', { opacity: unit.hidden ? MARKER.hiddenOpacity : 1 });
  group.appendChild(print);
  const body = el('g', {});
  print.appendChild(body);

  print.insertBefore(el('use', { href: '#counter-shadow', width: size, height: size }), body);
  body.appendChild(el('use', { href: `#${counterFrameId(unit)}`, width: size, height: size }));
  body.appendChild(el('use', {
    href: `#${portraitId(unit.id, 'chip')}`, x: COUNTER.chip.x, y: COUNTER.chip.y, width: COUNTER.chip.size, height: COUNTER.chip.size,
  }));
  body.appendChild(el('use', {
    href: `#${roleSymbolId(unit.role)}`, x: COUNTER.role.x, y: COUNTER.role.y, width: COUNTER.role.size, height: COUNTER.role.size,
  }));

  // Roster number, boxed off at the left of the name strip.
  body.appendChild(el('rect', {
    x: 1, y: 38, width: COUNTER.nameBoxLeft - 1, height: 15,
    fill: COUNTER.numberFill, 'fill-opacity': 0.85,
  }));
  body.appendChild(text(String(number), {
    x: COUNTER.nameBoxLeft / 2, y: 46.5,
    'font-size': COUNTER.nameSize, 'font-weight': 'bold', fill: COUNTER.numberText,
  }));

  // Scaled as whole type, never stretched: a long name comes out smaller, not
  // condensed, so lettering keeps the same proportions on every counter.
  const room = COUNTER.nameBoxRight - COUNTER.nameBoxLeft;
  const fitted = room / Math.max(1, unit.shortName.length * COUNTER.nameAspect);
  body.appendChild(text(unit.shortName, {
    x: (COUNTER.nameBoxLeft + COUNTER.nameBoxRight) / 2, y: 46.5,
    'font-size': Math.min(COUNTER.nameSize, fitted).toFixed(2),
    'font-weight': 'bold', fill: COUNTER.nameFill,
  }));

  // A charge he carries (M15): an orange dot each, down the left under his
  // role, in the colour of what it does, ringed in paper to stand off the
  // green. The leader's sit on his rank flash, in the same place as every
  // other man's (M16, the operator's: beside it they read as something else).
  const dots = COUNTER.chargeDots;
  for (let i = 0; i < unit.charges; i++) {
    const at = { cx: dots.x, cy: dots.y + i * dots.pitch };
    body.appendChild(el('circle', { ...at, r: dots.radius + 1.1, fill: COUNTER.apFill }));
    body.appendChild(el('circle', { ...at, r: dots.radius, fill: dots.fill, stroke: COUNTER.apDots.stroke, 'stroke-width': 0.8 }));
  }

  // AP as dots top right (M13): one per point of this turn's pool, filled for
  // what he has left, hollow for what he has spent — the number by his name is
  // his roster number, and two numbers on one counter confused players.
  // The leader's orders are the last dots, in leader blue (M14), so they are
  // the first spent.
  const pool = Math.max(unit.apMax, unit.ap);
  const orders = pool - (unit.commandBonus ?? 0);
  for (let i = 0; i < pool; i++) {
    const col = i % COUNTER.apDots.columns, row = Math.floor(i / COUNTER.apDots.columns);
    const left = i < unit.ap;
    const fill = i >= orders ? COUNTER.apOrdersFill : COUNTER.apFill;
    body.appendChild(el('circle', {
      cx: COUNTER.apDots.x + col * COUNTER.apDots.pitch, cy: COUNTER.apDots.y + row * COUNTER.apDots.pitch, r: COUNTER.apDots.radius,
      fill: left ? fill : 'none', stroke: left ? COUNTER.apDots.stroke : fill,
      'stroke-width': left ? 0.8 : 1, opacity: left ? 1 : COUNTER.apSpentOpacity,
    }));
  }

  if (isSelected) {
    body.appendChild(el('rect', {
      x: -2, y: -2, width: size, height: size, rx: 7,
      fill: 'none',
      stroke: COUNTER.selectedStroke,
      'stroke-width': COUNTER.selectedStrokeWidth,
    }));
  }

  return group;
}

// Enemy counters: frame, type, a strip naming the type, and a wedge outside
// the counter pointing the way it faces.
function drawEnemy(enemy, map, isHovered, hears, nextFacing = null) {
  const center = axialToPixel(enemy.q, enemy.r, map.hexSize);
  const size = COUNTER.size;
  const group = el('g', { transform: counterPlace(center) });

  const wedge = (facing, attrs) => {
    const d = NEIGHBOR_DIRS[facing];
    const toward = axialToPixel(d.q, d.r, 1);
    const len = Math.hypot(toward.x, toward.y);
    const ux = toward.x / len, uy = toward.y / len;
    const tip = { x: size / 2 + ux * (ENEMY.facingDistance + ENEMY.facingSize), y: size / 2 + uy * (ENEMY.facingDistance + ENEMY.facingSize) };
    const base = { x: size / 2 + ux * ENEMY.facingDistance, y: size / 2 + uy * ENEMY.facingDistance };
    const w = ENEMY.facingSize;
    return el('polygon', { points: `${tip.x},${tip.y} ${base.x - uy * w},${base.y + ux * w} ${base.x + uy * w},${base.y - ux * w}`, ...attrs });
  };
  // Which way it will face next turn, if that is not the way it faces now
  // (M13b): a hollow dashed wedge beside the solid one.
  if (nextFacing != null && nextFacing !== enemy.facing) {
    group.appendChild(wedge(nextFacing, { fill: ENEMY.nextFill, stroke: ENEMY.facingFill, 'stroke-width': 1.5, 'stroke-dasharray': '2.5 1.5' }));
  }
  group.appendChild(wedge(enemy.facing, { fill: ENEMY.facingFill, stroke: ENEMY.facingStroke, 'stroke-width': 1.5 }));

  const body = el('g', {});
  group.appendChild(body);
  group.insertBefore(el('use', { href: '#counter-shadow', width: size, height: size }), body);
  body.appendChild(el('use', { href: '#counter-frame-enemy', width: size, height: size }));
  body.appendChild(el('use', { href: `#${enemySymbolId(enemy.type)}`, width: size, height: size }));

  const label = (enemy.counterLabel ?? enemy.typeLabel).toUpperCase();
  const room = ENEMY.labelBoxRight - ENEMY.labelBoxLeft;
  const fitted = room / Math.max(1, label.length * COUNTER.nameAspect);
  body.appendChild(text(label, {
    x: (ENEMY.labelBoxLeft + ENEMY.labelBoxRight) / 2, y: 45.5,
    'font-size': Math.min(ENEMY.labelSize, fitted).toFixed(2), 'font-weight': 'bold', fill: ENEMY.labelFill,
  }));

  // Suppressed (M13: players could not tell): the counter printed faint, as
  // if pressed flat, with a red band across it saying so.
  if (enemy.suppressed) {
    body.appendChild(el('rect', { x: 0, y: 0, width: size - 4, height: size - 4, rx: 7, fill: SUPPRESSED.fade, 'fill-opacity': SUPPRESSED.fadeOpacity }));
    const band = el('g', { transform: `rotate(${SUPPRESSED.bandRotate} ${size / 2} ${size / 2})` });
    band.appendChild(el('rect', {
      x: -6, y: size / 2 - SUPPRESSED.bandHeight / 2, width: size + 8, height: SUPPRESSED.bandHeight,
      fill: SUPPRESSED.band, stroke: SUPPRESSED.bandStroke, 'stroke-width': 1.5,
    }));
    band.appendChild(text('SUPPRESSED', {
      x: size / 2 + 1, y: size / 2 + 0.5, 'font-size': SUPPRESSED.textSize, 'font-weight': 'bold', 'letter-spacing': 0.5, fill: SUPPRESSED.text,
    }));
    body.appendChild(band);
  }

  if (isHovered) hoverRing(group);
  if (hears) {
    group.appendChild(el('circle', {
      cx: size / 2, cy: size / 2, r: size / 2 + 6,
      fill: 'none', stroke: TARGET.hearsStroke, 'stroke-width': TARGET.hearsWidth, 'stroke-dasharray': '4 3',
    }));
  }
  return group;
}

/**
 * A counter under the mouse: dashed, not the selected man's solid frame,
 * looked at, not picked (M22 for an enemy, M23 for our men too).
 */
function hoverRing(group) {
  const size = COUNTER.size;
  const g = ENEMY.hoverGap;
  const ring = { x: -2 - g, y: -2 - g, width: size + 2 * g, height: size + 2 * g, rx: 9 + g, fill: 'none', 'pointer-events': 'none' };
  group.appendChild(el('rect', { ...ring, stroke: ENEMY.hoverCasing, 'stroke-width': ENEMY.hoverCasingWidth, opacity: 0.85 }));
  group.appendChild(el('rect', { ...ring, stroke: ENEMY.hoverStroke, 'stroke-width': ENEMY.hoverWidth, 'stroke-dasharray': ENEMY.hoverDash, 'stroke-linecap': 'round' }));
}

// A man the action being aimed can go to (M26d): a ring in the targets' blue.
function targetRing(group) {
  const size = COUNTER.size;
  const ring = { cx: size / 2 - 2, cy: size / 2 - 2, r: size / 2 + TARGET.manGap, fill: 'none', 'pointer-events': 'none' };
  group.appendChild(el('circle', { ...ring, stroke: TARGET.casing, 'stroke-width': TARGET.casingWidth }));
  group.appendChild(el('circle', { ...ring, stroke: TARGET.stroke, 'stroke-width': TARGET.width }));
}

/**
 * The straight border the board is clipped to, in pixels.
 *
 * Left and right are the bounding box of the in-play hexes, so every in-play
 * hex is whole and only the retired edge hexes are cut. Top and bottom are the
 * hexes' shoulder line, which trims the pointed tips off the first and last
 * rows without costing any playable area.
 */
export function boardEdges(map) {
  const half = map.hexSize * Math.sqrt(3) / 2; // half a hex width
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;

  forEachCell(map, (q, r) => {
    const { x, y } = axialToPixel(q, r, map.hexSize);
    top = Math.min(top, y - map.hexSize / 2);
    bottom = Math.max(bottom, y + map.hexSize / 2);
    if (!isInPlay(map, q, r)) return;
    left = Math.min(left, x - half);
    right = Math.max(right, x + half);
  });

  return { left, right, top, bottom };
}

/**
 * The SVG viewBox. The board itself is flush to boardEdges; this adds a few
 * pixels of margin so a counter standing on the top or bottom row, which
 * overhangs the border slightly, is not cut off by the edge of the SVG. The
 * sides get only enough for the border's stroke: margin there is wasted page.
 */
export function boardPixelBounds(map) {
  const padX = 3; // the border's own stroke
  const padY = 8; // counters on the top and bottom rows overhang
  const edge = boardEdges(map);
  return {
    minX: edge.left - padX,
    minY: edge.top - padY,
    maxX: edge.right + padX,
    maxY: edge.bottom + padY,
  };
}

// --- where things are on screen (I1: the board contract) ----------------------

/**
 * The board's width over its height, for sizing the spread round it. The iso
 * board keeps the paper board's box (ART-ISO.md), so both give this one.
 */
export function boardAspect(map) {
  const b = boardPixelBounds(map);
  return (b.maxX - b.minX) / (b.maxY - b.minY);
}

/**
 * Where hex (q, r)'s centre is on screen, in window pixels, or null if the
 * board is not on the page. Anything laid over the board places itself by this,
 * never by the board's own drawing (ART-ISO.md, the board contract).
 */
export function hexToScreen(layers, q, r) {
  const ctm = layers?.svg?.isConnected ? layers.svg.getScreenCTM() : null;
  if (!ctm) return null;
  const p = axialToPixel(q, r, layers.map.hexSize);
  return { x: ctm.a * p.x + ctm.c * p.y + ctm.e, y: ctm.b * p.x + ctm.d * p.y + ctm.f };
}

/** The hex a mouse event is over, as { q, r }, or null if it is over none of this board's hexes. */
export function hexAtEvent(layers, event) {
  const node = event?.target?.closest?.('g[data-q][data-r]');
  if (!node || !layers?.svg?.contains(node) || !layers.hexNodes.has(hexKey(Number(node.dataset.q), Number(node.dataset.r)))) return null;
  return { q: Number(node.dataset.q), r: Number(node.dataset.r) };
}

// --- the counter key (M15) ------------------------------------------------------

/**
 * "How to read a counter", beside the orders: one of our counters drawn big,
 * every mark on it labelled, the other marks a man can wear, and an enemy
 * counter the same way — drawn by the same code as the board, so the key can
 * never drift from what it explains. `examples` come from main.js: `man` (a
 * man with a charge, the leader's orders and some AP spent), `leader`, and
 * `enemy`; `numbers` the figures the words quote (`arc`).
 */
export function drawCounterKey(svg, examples, numbers) {
  svg.replaceChildren();
  const unitMap = { hexSize: 1 };
  const scale = COUNTER.drawn / COUNTER.size;
  // A point on a counter drawn at (cx, cy), k times its board size.
  const on = (cx, cy, k, p) => ({ x: cx + k * (-COUNTER.drawn / 2 + p.x * scale), y: cy + k * (-COUNTER.drawn / 2 + p.y * scale) });
  const place = (node, cx, cy, k) => {
    const g = el('g', { transform: `translate(${cx} ${cy}) scale(${k})` });
    g.appendChild(node);
    svg.appendChild(g);
    return g;
  };
  // The first `heads` lines are the bold label, the rest its description.
  const words = (x, y, lines, anchor = 'start', heads = 1) => {
    // 13 in the drawing, 12 px on screen at 1280x800, where the key is drawn
    // at 0.92: the right page's floor (SPEC.md §11).
    const t = el('text', { x, y, 'text-anchor': anchor, 'font-family': TYPE.typewriter, 'font-size': 13, fill: PALETTE.ink });
    lines.forEach((line, i) => {
      const span = el('tspan', { x, dy: i === 0 ? 0 : 14.5, 'font-weight': i < heads ? 'bold' : 'normal' });
      span.textContent = line;
      t.appendChild(span);
    });
    svg.appendChild(t);
  };
  // `short` stops the line that far before what it points at, so the thing
  // itself shows (M21: the blue AP dot was hidden under the red end).
  const pointer = (from, to, { tip = PALETTE.red, short = 0 } = {}) => {
    const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const end = { x: to.x - ((to.x - from.x) / len) * short, y: to.y - ((to.y - from.y) / len) * short };
    svg.appendChild(el('path', { d: `M${from.x} ${from.y} L${end.x} ${end.y}`, stroke: PALETTE.ink, 'stroke-width': 1, fill: 'none' }));
    svg.appendChild(el('circle', { cx: end.x, cy: end.y, r: 2.2, fill: tip, stroke: PALETTE.paper, 'stroke-width': 1 }));
  };
  const heading = (y, content) => {
    svg.appendChild(el('path', { d: `M0 ${y + 5} H336`, stroke: PALETTE.ink, 'stroke-width': 2 }));
    svg.appendChild(text(content, { x: 0, y: y - 4, 'text-anchor': 'start', 'dominant-baseline': 'auto', 'font-family': TYPE.slab, 'font-size': 14, 'letter-spacing': 2, fill: PALETTE.ink }));
  };
  const row = (y, node, lines, x = 64) => {
    svg.appendChild(node);
    words(x, y - 3, lines);
  };

  // Our men: Fitch, say, with a charge and the orders, one AP spent. The
  // spotted mark goes in the list below: on the counter it covers his AP.
  heading(16, 'YOUR MEN');
  const man = { ...examples.man, q: 0, r: 0 };
  const counter = drawCounter(man, examples.manNumber, unitMap, false);
  const ordersSize = MARKER.size * MARKER.ordersScale;
  counter.appendChild(marker(ordersMarkerId(man.commandBonus), 51 - ordersSize / 2, 31 - ordersSize / 2, ordersSize));
  const cx = 167, cy = 128, k = 1.8;
  place(counter, cx, cy, k);
  const dots = COUNTER.apDots;
  const firstBlue = man.apMax - man.commandBonus;
  // The leader by his name in the data, never a name in code (CLAUDE.md rule 6).
  const lead = examples.leader.shortName.charAt(0) + examples.leader.shortName.slice(1).toLowerCase();
  const left = [
    [{ x: COUNTER.role.x + COUNTER.role.size / 2, y: COUNTER.role.y + COUNTER.role.size / 2 }, 58, ['ROLE', 'Sapper, scout', 'or gunner']],
    [{ x: COUNTER.chargeDots.x, y: COUNTER.chargeDots.y }, 116, ['CHARGES', 'A dot each']],
    [{ x: 7, y: 46.5 }, 164, ['KEY 1–6', 'Beside his', 'name']],
  ];
  for (const [p, y, lines] of left) {
    pointer({ x: 100, y: y - 4 }, on(cx, cy, k, p));
    words(96, y, lines, 'end');
  }
  // [point on the counter, y, lines, how many of them are the bold label, pointer]
  // BLUE AP ends in a blue dot just off the one it means (M21, the operator's).
  const right = [
    [{ x: dots.x, y: dots.y }, 50, ['ACTION POINTS', 'REMAINING', 'Hollow when', 'spent'], 2],
    [{ x: dots.x + (firstBlue % dots.columns) * dots.pitch, y: dots.y + Math.floor(firstBlue / dots.columns) * dots.pitch }, 118, ['BLUE AP', 'Bonus from', `${lead}'s orders`], 1,
      { tip: COUNTER.apOrdersFill, short: (dots.radius * scale + 2.5) * k }],
    [{ x: 51, y: 31 }, 176, [`${lead.toUpperCase()}'S`, 'ORDERS', 'This turn'], 2],
  ];
  for (const [p, y, lines, heads, style] of right) {
    pointer({ x: 230, y: y - 4 }, on(cx, cy, k, p), style);
    words(234, y, lines, 'start', heads);
  }

  // The other marks a man can wear.
  const leader = drawCounter({ ...examples.leader, q: 0, r: 0, ap: examples.leader.apMax }, 1, unitMap, false);
  const small = el('g', { transform: 'translate(30 238) scale(0.8)' });
  small.appendChild(leader);
  row(234, small, [`${lead.toUpperCase()}, THE LEADER`, 'Blue name and rank; men near', 'him start a turn with more AP']);
  const markerAt = (id, y) => el('use', { href: `#${id}`, x: 17, y: y - 13, width: 26, height: 26 });
  row(284, markerAt('marker-spotted', 284), ['SPOTTED', 'Seen again this turn: fired on']);
  row(318, markerAt('marker-wounded', 318), ['WOUNDED', '1 AP; killed if hit again']);
  row(352, markerAt('marker-hidden', 352), ['HIDDEN', 'Gone to ground, harder to see']);

  // The garrison, with more air above its heading since M21 (the operator's);
  // the key's viewBox (index.html) has as much again under the last line.
  const air = 14;
  heading(390 + air, 'THE GARRISON');
  const east = 2, southEast = 3;
  const enemy = { ...examples.enemy, q: 0, r: 0, facing: east, suppressed: false, openToKill: false };
  const ex = 92, ey = 482 + air, ek = 1.7;
  place(drawEnemy(enemy, unitMap, false, false, southEast), ex, ey, ek);
  const size = COUNTER.size;
  const tip = (facing) => {
    const d = NEIGHBOR_DIRS[facing];
    const toward = axialToPixel(d.q, d.r, 1);
    const len = Math.hypot(toward.x, toward.y);
    const reach = ENEMY.facingDistance + ENEMY.facingSize * 0.6;
    return { x: size / 2 + (toward.x / len) * reach, y: size / 2 + (toward.y / len) * reach };
  };
  // WHO points at the right-hand end of the name on the chip (M17, the
  // operator's: at its middle the line ran over the facing wedge and was lost
  // on the dark chip). Where the name ends is worked out as drawEnemy sets it.
  const name = (enemy.counterLabel ?? enemy.typeLabel).toUpperCase();
  const nameRoom = ENEMY.labelBoxRight - ENEMY.labelBoxLeft;
  const nameSize = Math.min(ENEMY.labelSize, nameRoom / Math.max(1, name.length * COUNTER.nameAspect));
  const nameEnd = (ENEMY.labelBoxLeft + ENEMY.labelBoxRight) / 2 + (name.length * nameSize * COUNTER.nameAspect) / 2 + 1.5;
  const enemyLabels = [
    [tip(east), 428 + air, ['FACING', `Sees ${numbers.arc}° this`, 'way']],
    // WHO above NEXT TURN (M16): the other way round, their pointers crossed.
    [{ x: nameEnd, y: 45.5 }, 500 + air, ['WHO', 'Sentry, patrol', 'or reserve']],
    [tip(southEast), 552 + air, ['NEXT TURN', 'It will face', 'here (dashed)']],
  ];
  for (const [p, y, lines] of enemyLabels) {
    pointer({ x: 216, y: y - 4 }, on(ex, ey, ek, p));
    words(220, y, lines);
  }
  const mini = el('g', { transform: `translate(30 ${606 + air}) scale(0.8)` });
  mini.appendChild(drawEnemy({ ...enemy, suppressed: true }, unitMap, false, false));
  row(602 + air, mini, ['SUPPRESSED', 'Head down this turn: it', 'does not see, fire or move'], 76);
  row(656 + air, markerAt('marker-open-kill', 656 + air), ['OPEN TO A KILL [K]', 'The turn after: it sees again']);
  row(692 + air, markerAt('marker-no-kill', 692 + air), ['CANNOT BE KILLED', 'The reserve squad']);
  row(728 + air, markerAt('marker-spotted', 728 + air), ['RAISED THE ALARM', 'Enemy saw or found something']);
}

// --- the ? pages' scenes (M48i) ------------------------------------------------

/**
 * One frame of a ? page's scene (src/help.js), on its tiny board, drawn by the
 * board's own code: the terrain, the move range and its danger wash, the move
 * line with its count, the counters, charge points, fuses, blasts and the
 * exfil, so a diagram can never drift from the board it explains. `cast`
 * gives tonight's real counters: `man(role)` a unit and its roster number,
 * `enemy(type)` an enemy. It is framed by its own printed border, as the board is.
 */
export function drawHelpScene(svg, map, frame, cast) {
  svg.replaceChildren();
  // The board's own edges, but for a quarter hex more at the top and foot:
  // a scene is three or four rows, and its first and last are used.
  const edge = boardEdges(map);
  const box = { ...edge, top: edge.top - map.hexSize / 4, bottom: edge.bottom + map.hexSize / 4 };
  svg.setAttribute('viewBox', `${box.left} ${box.top} ${box.right - box.left} ${box.bottom - box.top}`);
  const corners = hexCorners(map.hexSize);
  const defs = el('defs');
  svg.appendChild(defs);
  const g = () => svg.appendChild(el('g', { 'pointer-events': 'none' }));
  const clip = el('clipPath', { id: 'help-scene-edge' });
  clip.appendChild(el('rect', { x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top }));
  defs.appendChild(clip);
  const terrain = g();
  terrain.setAttribute('clip-path', 'url(#help-scene-edge)');
  const layers = {
    map, corners, sites: g(), reachable: g(), path: g(), highlight: g(), counters: g(), tokens: g(), effects: g(),
  };
  printTerrain(terrain, defs, map, corners, box, null, 'help-clip');
  const areaOf = (hexes) => new Map(hexes.map((h) => [hexKey(h.q, h.r), h]));

  // The way out, and the target with its charge points, as drawSites prints them.
  if (frame.exfil.length) {
    drawAreaEdge(layers, layers.sites, areaOf(frame.exfil), [[EXFIL.casing, EXFIL.casingWidth], [EXFIL.stroke, EXFIL.width]]);
    const at = labelPoint(map, frame.exfil);
    const exfilLabelAt = labelInside(map, at, 'EXFIL');
    layers.sites.appendChild(casedText('EXFIL', exfilLabelAt.x, exfilLabelAt.y, EXFIL.label));
  }
  if (frame.blast) {
    fillArea(layers, areaOf(frame.blast), BLAST.opacity);
    drawAreaEdge(layers, layers.sites, areaOf(frame.blast), [[BLAST.casing, BLAST.casingWidth], [BLAST.stroke, BLAST.width]]);
  }
  const objective = frame.objective;
  if (objective) {
    drawAreaEdge(layers, layers.sites, areaOf(objective.hexes), [[OBJECTIVE.casing, OBJECTIVE.casingWidth], [OBJECTIVE.stroke, OBJECTIVE.width]]);
    const at = labelPoint(map, objective.hexes);
    // Over the move range's outline, which would otherwise cross it in so small a board.
    layers.effects.appendChild(casedText(objective.label, at.x, at.top - map.hexSize * OBJECTIVE.labelLift, OBJECTIVE.primaryLabel));
    if (objective.destroyed) {
      layers.highlight.appendChild(el('use', {
        href: '#stamp-destroyed', x: at.x - OBJECTIVE.stampWidth / 2, y: at.y - OBJECTIVE.stampHeight / 2,
        width: OBJECTIVE.stampWidth, height: OBJECTIVE.stampHeight, transform: `rotate(${OBJECTIVE.stampRotate} ${at.x} ${at.y})`,
      }));
    }
    for (const h of objective.destroyed ? [] : objective.points) {
      const p = axialToPixel(h.q, h.r, map.hexSize);
      const size = OBJECTIVE.pointIconSize;
      const charged = frame.charges.some((c) => c.q === h.q && c.r === h.r);
      if (!charged) {
        const inset = corners.map((c) => `${p.x + c.x * OBJECTIVE.pointInset},${p.y + c.y * OBJECTIVE.pointInset}`).join(' ');
        const point = el('g', { opacity: OBJECTIVE.pointOpacity });
        point.appendChild(el('polygon', { points: inset, fill: 'none', stroke: OBJECTIVE.casing, 'stroke-width': OBJECTIVE.pointCasingWidth, 'stroke-linejoin': 'round' }));
        point.appendChild(el('polygon', { points: inset, fill: 'none', stroke: OBJECTIVE.pointStroke, 'stroke-width': OBJECTIVE.pointWidth, 'stroke-dasharray': OBJECTIVE.pointDash, 'stroke-linejoin': 'round' }));
        point.appendChild(el('use', { href: '#marker-charge-point', x: p.x - size / 2, y: p.y - size / 2, width: size, height: size }));
        layers.sites.appendChild(point);
      }
    }
  }
  for (const charge of frame.charges) {
    const p = axialToPixel(charge.q, charge.r, map.hexSize);
    const size = OBJECTIVE.pointIconSize;
    const watch = MARKER.fuseSize;
    layers.tokens.appendChild(el('use', { href: '#marker-charge', x: p.x - size / 2, y: p.y - size / 2, width: size, height: size }));
    layers.tokens.appendChild(el('use', { href: `#${fuseMarkerId(charge.fuse, charge.length)}`, x: p.x + size * 0.3, y: p.y - watch * 0.95, width: watch, height: watch }));
  }

  // The selected man's move range, blue, and red where he would be seen.
  if (frame.wash?.length) {
    const reach = new Map(frame.wash.map(({ key }) => {
      const [q, r] = key.split(',').map(Number);
      return [key, { q, r, cost: 1 }];
    }));
    drawReachable(layers, reach, new Map(frame.wash.map(({ key, seen }) => [key, seen ? 'spotted' : null])));
    const man = frame.men.find((m) => m.id === frame.selected);
    if (man) reach.set(hexKey(man.q, man.r), { q: man.q, r: man.r, cost: 0 });
    drawAreaEdge(layers, layers.reachable, reach, [[PATH.reachableEdgeCasing, PATH.reachableEdgeCasingWidth]]);
    drawAreaEdge(layers, layers.reachable, reach, [[PATH.reachableEdge, PATH.reachableEdgeWidth]]);
  }
  if (frame.path && frame.path.hexes.length > 1) {
    const { hexes, costs, seen } = frame.path;
    drawPlan(layers, { path: hexes, costs, affordableUpTo: hexes.length - 1, steps: hexes.length - 1, minimumStep: false }, seen.map((spotted) => ({ spotted })));
  }

  for (const body of frame.bodies) drawOnGround(layers, 'marker-body-enemy', body, -1, MARKER.bodySize, MARKER.bodyOffset);
  for (const e of frame.enemies) {
    const counter = drawEnemy({ ...cast.enemy(e.type), q: e.q, r: e.r, facing: e.facing, suppressed: e.suppressed }, map, false, false);
    if (e.openToKill) counter.appendChild(marker('marker-open-kill', 38, -12));
    layers.counters.appendChild(counter);
  }
  for (const m of frame.men) {
    const { unit, number } = cast.man(m.role);
    const counter = drawCounter({ ...unit, q: m.q, r: m.r, ap: m.ap, apMax: m.apMax, commandBonus: 0, charges: m.charges, hidden: false }, number, map, m.id === frame.selected);
    if (m.spotted) counter.appendChild(marker('marker-spotted', 38, -12));
    layers.counters.appendChild(counter);
  }

  // The key pressed, or what happened, in the pen beside him; the mouse; and
  // the turn, or SPACE as it ends, in the corner.
  for (const note of frame.notes) {
    const p = axialToPixel(note.q, note.r, map.hexSize);
    layers.effects.appendChild(penLetters([note.text], p.x - map.hexSize * HELP.noteAside, p.y + HELP.noteSize * 0.35, [HELP.noteSize]));
  }
  if (frame.cursor) {
    const p = axialToPixel(frame.cursor.q, frame.cursor.r, map.hexSize);
    layers.effects.appendChild(el('use', { href: '#help-cursor', x: p.x + HELP.cursorAt.x, y: p.y + HELP.cursorAt.y, width: HELP.cursorSize, height: HELP.cursorSize }));
  }
  const corner = frame.corner ?? (frame.turns ? `TURN ${frame.turn}` : frame.exfil.length ? `${frame.out} OUT` : null);
  if (corner) {
    const note = penLetters([corner], box.left + HELP.cornerInset, box.top + HELP.cornerInset + HELP.cornerSize * 0.7, [HELP.cornerSize]);
    note.setAttribute('text-anchor', 'start');
    layers.effects.appendChild(note);
  }
}
