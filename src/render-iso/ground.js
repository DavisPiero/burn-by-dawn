// What the isometric board stands on, drawn once when the board is made
// (ART-ISO.md, The ground). The land is one of two: painted, grown from the map
// (land.js, leaves.js, phase I5), or the plain look's, kept here as I2's
// grey-box had it: a prism to a hex at its art height, plain blocks for what
// grows, running on past the edge into the dark. What stands on it, the
// railway, buildings and targets, is made here for both. Art only: no rule
// reads a height.

import * as THREE from '../../vendor/three.module.min.js';
import { NEIGHBOR_DIRS, hexLine, rowQStart } from '../hex.js';
import { hexKey, inBounds, isInPlay, terrainIdAt } from '../map.js';
import { createRng } from '../rng.js';
import { hedgeTree, railTrack } from '../render/board.js';
import { HEX } from './camera.js';
import { buildLand, shapeLand } from './land.js';
import { growLand } from './leaves.js';
import { Baker, PLAIN, WATER, fades, growth, hasModel, lampsOf, mapLook, materialColour, painted, stand, terrainLook, waterLevel } from './kit.js';

const APOTHEM = (HEX * Math.sqrt(3)) / 2;
const DEEP = -4.5; // how far down a prism's sides go
const CHAMFER = 0.15;
const HOUSE = 5; // metres, about a house's ridge: how far it hides what is behind it
const PAST = { rows: 13, foot: 4, columns: 9, dark: 7, edge: 0.55 }; // rings of land past the edge, and how soon it is dark

/** A hex tile with a fine chamfer round its top, whose top is at y = 0. */
const TILE = (() => {
  const corner = (i, r, y) => {
    const a = (i * Math.PI) / 3 + Math.PI / 6;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  };
  const at = [];
  const tri = (a, b, c) => at.push(...a, ...b, ...c);
  const rings = [[HEX - CHAMFER * 1.15, 0], [HEX, -CHAMFER], [HEX, DEEP]];
  for (let i = 0; i < 6; i++) {
    tri([0, 0, 0], corner(i + 1, ...rings[0]), corner(i, ...rings[0]));
    for (let k = 0; k < 2; k++) {
      const [a, b] = [corner(i, ...rings[k]), corner(i + 1, ...rings[k])];
      const [c, d] = [corner(i, ...rings[k + 1]), corner(i + 1, ...rings[k + 1])];
      tri(a, b, d);
      tri(a, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.computeVertexNormals();
  return g;
})();
const FLAT = new THREE.CylinderGeometry(HEX, HEX, 1, 6);
const CROWN = new THREE.IcosahedronGeometry(1, 1);
const ROCK = new THREE.DodecahedronGeometry(1, 0);
const CONE = new THREE.ConeGeometry(1, 1, 7);
const POST = new THREE.CylinderGeometry(1, 1, 1, 6);
const BOX = new THREE.BoxGeometry(1, 1, 1);

const lift = (x, y, z, sx = 1, sy = 1, sz = 1, turn = 0) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(sx, sy, sz),
);

/** The painted land's shape, or null for the plain look, whose hexes are level. */
export const landOf = (map) => (PLAIN ? null : shapeLand(map));

/** How high a hex's ground is: its terrain's art height, or the water's if that lies over it. */
export function groundHeight(map) {
  const look = mapLook(map);
  return (q, r) => {
    const terrain = terrainLook(inBounds(map, q, r) ? terrainIdAt(map, q, r) : look.open, look);
    // A deck across the water stands at the bank's height, and so does a man on it.
    if (inBounds(map, q, r) && ['bridge', 'lock'].includes(terrainIdAt(map, q, r)) && terrain.water) return 0.02;
    return Math.max(terrain.h, waterLevel(terrain) ?? -Infinity);
  };
}

/**
 * The land, its cover and its buildings, and one group for each objective, so
 * a target can change on its own: { land, targets: Map(id -> { whole, wreck, hurt }), `hurt` null where it has no damaged look,
 * tall, water, spills, discard }. `shape` is the painted land's (landOf). `tall` is each hex's trees or house, apart, so they can fade when
 * they stand before something: [{ q, r, high, mesh }].
 */
export function buildGround(map, view, shape) {
  const look = mapLook(map);
  const baker = new Baker();
  const talls = new Map();
  /** What stands tall on a hex of the board, baked on its own; past the edge it is the land's. */
  const tallAt = (q, r, high) => {
    const key = hexKey(q, r);
    if (!talls.has(key)) talls.set(key, { q, r, high: 0, baker: new Baker() });
    const tall = talls.get(key);
    tall.high = Math.max(tall.high, high);
    return tall.baker;
  };
  const spills = []; // where lit windows throw light
  const rng = createRng(1941); // the scatter of trees is the map's, never the game's seed
  const some = (lo, hi) => lo + (hi - lo) * rng.next();
  const idAt = (q, r) => (inBounds(map, q, r) ? terrainIdAt(map, q, r) : null);
  const targetHexes = new Set(map.objectives.flatMap((o) => o.hexes.map(([q, r]) => hexKey(q, r))));

  const rail = [];
  const waypoints = (map.railway ?? []).map(([q, r]) => ({ q, r }));
  for (let i = 1; i < waypoints.length; i++) for (const h of hexLine(waypoints[i - 1], waypoints[i])) if (!rail.some((l) => l.q === h.q && l.r === h.r)) rail.push(h);
  const onRail = new Set(rail.map((h) => hexKey(h.q, h.r)));

  // --- the tiles, on the board and past it
  const grown = (q, r, id, terrain, shade) => {
    const g = view.ground(q, r);
    const ring = shade > 0;
    for (const [kind, count, spread, lo, hi] of terrain.grow ?? []) {
      for (let i = 0; i < count; i++) {
        const a = ((i + some(0, 0.8)) * 2 * Math.PI) / count, d = spread * some(0.6, 1);
        const [gx, gz] = [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]][i % 4];
        const x = g.x + (spread ? d * Math.cos(a) : gx + some(-0.2, 0.2)), z = g.z + (spread ? d * Math.sin(a) : gz + some(-0.2, 0.2));
        let size = some(lo, hi);
        const plant = growth(kind);
        // A tree in front of open ground stands lower, so the hex behind it shows (the camera is to the south).
        const behind = [idAt(q, r - 1), idAt(q + 1, r - 1)];
        if (!ring && plant && plant.height > 2 && behind.some((b) => b && b !== id)) size *= 0.65;
        if (kind === 'reeds') {
          for (let k = 0; k < 4; k++) baker.add(CONE, lift(x + some(-0.3, 0.3), g.y + 0.35 * size, z + some(-0.3, 0.3), 0.05, 0.8 * size, 0.05), '#7C8050', { shade });
        } else if (!plant) {
          baker.add(ROCK, lift(x, g.y + 0.15 * size, z, size * 0.7, size * 0.5, size * 0.6, some(0, 6)), materialColour('rock'), { shade });
        } else {
          const tall = plant.height * size, crown = plant.crown * size;
          const green = new THREE.Color(plant.a).lerp(new THREE.Color(plant.b), some(0.2, 0.8));
          const into = !ring && tall > 1.5 ? tallAt(q, r, tall) : baker;
          if (tall > 1.5) into.add(POST, lift(x, g.y + tall * 0.25, z, 0.12 * size, tall * 0.5, 0.12 * size), materialColour('bark'), { shade });
          if (kind === 'pine') into.add(CONE, lift(x, g.y + tall * 0.55, z, crown, tall * 0.9, crown), green, { shade });
          else into.add(CROWN, lift(x, g.y + Math.max(tall - crown * 0.9, crown * 0.6), z, crown, crown * 0.9, crown, some(0, 6)), green, { shade });
        }
      }
    }
  };
  if (!shape) for (let r = -PAST.rows; r < map.height + PAST.foot; r++) {
    for (let i = -PAST.columns; i < map.width + PAST.columns; i++) {
      const q = rowQStart(r) + i;
      const onBoard = isInPlay(map, q, r);
      // Past the edge each hex carries its nearest edge hex's ground outwards.
      const nr = Math.min(map.height - 1, Math.max(0, r));
      const first = nr % 2 === 0 ? 1 : 0;
      const ni = Math.min(first + map.width - 2, Math.max(first, i));
      const from = terrainIdAt(map, rowQStart(nr) + ni, nr);
      let id = onBoard ? terrainIdAt(map, q, r) : from;
      if (!onBoard) id = terrainLook(from, look).beyond ?? from;
      const out = onBoard ? 0 : Math.hypot(Math.max(0, -r, r - map.height + 1) * 0.87, Math.max(0, first - i, i - first - map.width + 2));
      const shade = onBoard ? 0 : Math.min(1, PAST.edge + (out * (1 - PAST.edge)) / PAST.dark);
      if (shade >= 1) continue;
      const terrain = terrainLook(id, look);
      const p = view.ground(q, r);
      const level = waterLevel(terrain);
      const wet = level !== null && level > terrain.h;
      const top = wet ? level : terrain.h;
      const colour = wet ? new THREE.Color(WATER) : new THREE.Color(terrain.a).lerp(new THREE.Color(terrain.b), some(0, 1));
      if (!onBoard) p.y = top;
      if (wet) baker.add(FLAT, lift(p.x, top - 0.5, p.z), colour, { shade });
      else baker.add(TILE, lift(p.x, top, p.z), colour, { shade });
      if (out <= 3) grown(q, r, id, terrain, shade);
    }
  }

  // --- lines: hedges, roads, the railway
  /** A strip from (x0, z0) to (x1, z1), `wide` across and `high` deep, standing on `y`. */
  const strip = (x0, z0, x1, z1, y, wide, high, colour, shade = 0, into = baker) => {
    const long = Math.hypot(x1 - x0, z1 - z0);
    into.add(BOX, lift((x0 + x1) / 2, y + high / 2, (z0 + z1) / 2, long, high, wide, -Math.atan2(z1 - z0, x1 - x0)), colour, { shade });
  };
  const hedge = growth('hedge');
  if (!shape) for (const [key, dirs] of hedgeTree(map)) {
    const [q, r] = key.split(',').map(Number);
    if (!isInPlay(map, q, r)) continue;
    const g = view.ground(q, r);
    for (const dir of dirs) {
      const n = view.ground(q + NEIGHBOR_DIRS[dir].q, r + NEIGHBOR_DIRS[dir].r);
      const [mx, mz] = [(g.x + n.x) / 2, (g.z + n.z) / 2];
      strip(g.x, g.z, mx, mz, g.y - 0.1, 1.1, hedge.height, hedge.b);
    }
    baker.add(FLAT, lift(g.x, g.y + hedge.height / 2 - 0.1, g.z, 0.2, hedge.height, 0.2), hedge.b);
  }
  if (!shape) for (const cell of view.cells) {
    if (idAt(cell.q, cell.r) !== 'track') continue;
    let ways = 0;
    NEIGHBOR_DIRS.forEach((d) => {
      const next = hexKey(cell.q + d.q, cell.r + d.r);
      if (!['track', 'lock'].includes(idAt(cell.q + d.q, cell.r + d.r)) || (onRail.has(hexKey(cell.q, cell.r)) && onRail.has(next))) return;
      ways++;
      strip(cell.x, cell.z, cell.x + APOTHEM * (d.q + d.r / 2) * 1.02, cell.z + (HEX * 1.5 * d.r) / 2 * 1.02, cell.y, 1.5, 0.04, look.road);
    });
    if (ways > 1) baker.add(POST, lift(cell.x, cell.y + 0.02, cell.z, 0.75, 0.04, 0.75), look.road);
  }
  // The rails over a bridge are the bridge's own, and go down with it. A painted one has them already.
  const decks = map.objectives.filter((o) => o.kind === 'bridge').map((o) => ({ id: o.id, on: new Set(o.hexes.map(([q, r]) => hexKey(q, r))), baker: new Baker(), painted: Boolean(paintedBridge(view, o)) }));
  if (rail.length > 1) {
    const middle = view.ground(0, 0);
    const track = railTrack({ ...map, hexSize: HEX }, rail).map((p) => ({ x: p.x + middle.x, z: p.y + middle.z }));
    const on = (a, b, k) => ({ x: a.x + (a.x - b.x) * k, z: a.z + (a.z - b.z) * k });
    const deckOf = (h) => decks.find((d) => d.on.has(hexKey(h.q, h.r)))?.baker ?? baker;
    // Cut at the hex's edge where the line runs on to a bridge or off it.
    const laid = track.flatMap((p, i) => {
      const own = { ...p, into: deckOf(rail[i]) };
      const next = track[i + 1];
      return next && deckOf(rail[i + 1]) !== own.into ? [own, { x: (p.x + next.x) / 2, z: (p.z + next.z) / 2, into: deckOf(rail[i + 1]) }] : [own];
    });
    const far = shape ? 13 : 5; // how many hexes it runs on: the painted land goes farther
    const line = [{ ...on(track[0], track[1], far), into: laid[0].into }, ...laid, ...(map.railwayStops ? [] : [on(track.at(-1), track.at(-2), far)])];
    line.slice(1).forEach((b, i) => {
      const a = line[i];
      if (decks.some((d) => d.painted && d.baker === a.into)) return;
      const shade = i === 0 || i === line.length - 2 ? 0.55 : 0;
      // The painted land has its own stones under the line, a bridge does not.
      if (!shape || a.into !== baker) strip(a.x, a.z, b.x, b.z, 0.03, 2.1, 0.12, materialColour('ballast'), shade, a.into);
      const long = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / long, uz = (b.z - a.z) / long;
      for (let s = 0.4; s < long; s += 0.85) strip(a.x + ux * s - uz * 0.9, a.z + uz * s + ux * 0.9, a.x + ux * s + uz * 0.9, a.z + uz * s - ux * 0.9, 0.12, 0.28, 0.1, materialColour('wood'), shade, a.into);
      for (const side of [-0.52, 0.52]) strip(a.x - uz * side, a.z + ux * side, b.x - uz * side, b.z + ux * side, 0.2, 0.1, 0.12, materialColour('rail'), shade, a.into);
    });
  }

  // --- what stands on the land and is nobody's target
  const standing = new THREE.Group(), houseTalls = [];
  const houses = look.farmhouse ?? ['farmhouse'];
  let house = 0;
  for (const cell of view.cells) {
    const id = idAt(cell.q, cell.r);
    if (id === 'farmhouse' && !targetHexes.has(hexKey(cell.q, cell.r))) {
      const turn = [-9, 14, 4, -18, 9, -4][house % 6];
      // At the back of its hex, so a man there stands before it (ART-ISO.md, what the proportions showed).
      const at = { x: cell.x, y: cell.y, z: cell.z - 0.5 }, model = painted(houses[house % houses.length], at, (turn * Math.PI) / 180);
      if (model) houseTalls.push({ q: cell.q, r: cell.r, high: HOUSE, mesh: fades(model) });
      else tallAt(cell.q, cell.r, HOUSE).model(houses[house % houses.length], at, (turn * Math.PI) / 180);
      if (houses[house % houses.length] !== 'barn') spills.push({ x: cell.x, y: cell.y + 1, z: cell.z + 1.2, id: null });
      house++;
    } else if (id === 'emplacement') {
      const man = map.enemies.find((e) => e.at?.[0] === cell.q && e.at?.[1] === cell.r);
      const d = NEIGHBOR_DIRS[{ NW: 0, NE: 1, E: 2, SE: 3, SW: 4, W: 5 }[man?.facing ?? 'SW']];
      stand(id, cell, -Math.atan2(1.5 * d.r, Math.sqrt(3) * (d.q + d.r / 2)), standing, baker);
    } else if (id === 'lock') stand(id, { x: cell.x, y: 0, z: cell.z }, 0, standing, baker);
  }
  for (const [q, r] of look.poles ?? []) {
    const g = view.ground(q, r);
    stand('pole', { x: g.x + 1.9, y: g.y, z: g.z - 1.2 }, 0.2, standing, baker);
  }

  const targets = new Map();
  for (const o of map.objectives) {
    const whole = lampsOf(buildTarget(map, view, o)), wreck = buildWreck(view, o, some);
    const deck = decks.find((d) => d.id === o.id);
    if (o.kind === 'exchange') {
      const at = o.hexes.map(([q, r]) => view.ground(q, r));
      spills.unshift({ x: at.reduce((s, p) => s + p.x, 0) / at.length, y: at[0].y + 1.2, z: at.reduce((s, p) => s + p.z, 0) / at.length + 2.4, id: o.id });
    }
    if (deck && !deck.painted) whole.add(deck.baker.mesh());
    const hurt = paintedBridge(view, o, '-damaged');
    wreck.visible = false;
    if (hurt) hurt.visible = false;
    targets.set(o.id, { whole, wreck, hurt });
  }
  const tall = [...talls.values()].map(({ baker: own, ...at }) => ({ ...at, mesh: fades(own.mesh()) }));
  const land = new THREE.Group();
  if (!shape) return { land: land.add(baker.mesh()), targets, tall, water: null, spills, discard() {} };
  const sheets = buildLand(shape), grown_ = growLand(map, shape, look, baker);
  land.add(sheets.group, grown_.group, baker.mesh(), standing);
  return { land, targets, tall: [...tall, ...houseTalls, ...grown_.talls], water: sheets.water, spills, discard: sheets.discard };
}

/** A bridge's painted model, `''` whole, `-damaged` or `-wreck`, along its hexes; null for the plain look. */
function paintedBridge(view, o, state = '') {
  if (o.kind !== 'bridge') return null;
  const a = view.ground(...o.hexes[0]), b = view.ground(...o.hexes.at(-1));
  return painted(`${o.art ?? o.kind}${state}`, { x: (a.x + b.x) / 2, y: 0, z: (a.z + b.z) / 2 }, -Math.atan2(b.z - a.z, b.x - a.x));
}

const DUMP = ['drums', 'tarpaulin', 'fueltank']; // what stands on each hex of the fuel dump

/** The painted pieces in `group`, with whatever plain ones were baked beside them. */
function joined(group, baker) {
  for (const mesh of [...baker.mesh().children]) group.add(mesh);
  return group;
}

/** A target, whole, as its own group. */
function buildTarget(map, view, o) {
  const model = paintedBridge(view, o);
  if (model) return model;
  const baker = new Baker(), group = new THREE.Group();
  const at = o.hexes.map(([q, r]) => view.ground(q, r));
  const mid = { x: at.reduce((s, p) => s + p.x, 0) / at.length, y: at[0].y, z: at.reduce((s, p) => s + p.z, 0) / at.length };
  if (o.kind === 'bridge') bridge(baker, at[0], at.at(-1), mid);
  else if (o.kind === 'fuelDump') o.hexes.forEach((h, i) => stand(DUMP[i % 3], at[i], 0.08, group, baker));
  else if (hasModel(o.art ?? o.kind)) stand(o.art ?? o.kind, mid, 0, group, baker);
  // What has no iso art yet is a plain block on each of its hexes.
  else for (const p of at) baker.part('box', 'concrete', [[0, 0, 0], [3, 3, 1.4]], p);
  return joined(group, baker);
}

/** What is left of it: a bridge with its middle in the water, anything else a burnt heap on each of its hexes. */
function buildWreck(view, o, some) {
  const model = paintedBridge(view, o, '-wreck');
  if (model) return model;
  const baker = new Baker();
  const at = o.hexes.map(([q, r]) => view.ground(q, r));
  if (o.kind === 'bridge') {
    const [a, b] = [at[0], at.at(-1)];
    const mid = { x: (a.x + b.x) / 2, y: 0, z: (a.z + b.z) / 2 };
    const half = (Math.hypot(b.x - a.x, b.z - a.z) + 2 * APOTHEM + 0.7) / 2;
    const turn = -Math.atan2(b.z - a.z, b.x - a.x);
    for (const e of [-1, 1]) {
      const parts = [
        ['box', 'stone', [e * (half - 0.7), 0, -2.8], [1.15, 3.8, 2.5]], ['box', 'stone', [(e * half) / 3, 0, -2.8], [1.15, 3.6, 2.0]],
        ['box', 'gunmetal', [e * (half - 1.4), 0, -0.12], [2.6, 3.1, 0.24]],
        ['box', 'gunmetal', [e * (half - 4.9), 0, -1.1], [5.2, 3.1, 0.24], { tilt: -e * 22 }],
        ['limb', 'steel', [e * (half - 2.4), 1.6, 0], [e * (half - 5.6), 1.9, 0.5], 0.09, 0.09],
        ['limb', 'steel', [e * (half - 2.2), -1.6, 0], [e * (half - 4.2), -1.4, 1.1], 0.09, 0.09],
        ['limb', 'steel', [e * (half - 5.2), -1.5, -0.9], [e * (half - 6.8), -1.7, 0.4], 0.08, 0.08],
      ];
      for (const [shape, material, ...rest] of parts) baker.part(shape, material, rest, mid, turn);
    }
    return baker.mesh();
  }
  const group = new THREE.Group();
  if (o.kind === 'fuelDump') at.forEach((p, i) => { const left = painted(`${DUMP[i % 3]}-wreck`, p, 0.08); if (left) { p.done = true; group.add(...left.children); } });
  else if (hasModel(o.art ?? o.kind)) {
    const left = painted(`${o.art ?? o.kind}-wreck`, { x: at.reduce((s, p) => s + p.x, 0) / at.length, y: at[0].y, z: at.reduce((s, p) => s + p.z, 0) / at.length });
    if (left) return left;
  }
  for (const p of at) {
    if (p.done) continue;
    baker.add(POST, lift(p.x, p.y + 0.03, p.z, 2.2, 0.05, 2.2), '#2A2622');
    for (let i = 0; i < 9; i++) {
      const [w, h] = [some(0.4, 1.3), some(0.2, 0.7)];
      baker.add(BOX, lift(p.x + some(-1.6, 1.6), p.y + h / 2, p.z + some(-1.4, 1.2), w, h, some(0.3, 0.9), some(0, 3)), i % 3 ? '#3A342E' : '#5E554A');
    }
  }
  return joined(group, baker);
}

/** The Rail Bridge: a steel girder deck on stone piers, along its hexes (as the stills have it). */
function bridge(baker, a, b, mid) {
  const long = Math.hypot(b.x - a.x, b.z - a.z) + 2 * APOTHEM + 0.7;
  const turn = -Math.atan2(b.z - a.z, b.x - a.x);
  const n = 6, wide = 3.3, high = 2.15, bay = long / n, half = long / 2;
  const parts = [['box', 'steel', [0, 0, -0.12], [long, wide - 0.2, 0.24]]];
  for (const s of [-wide / 2, wide / 2]) {
    parts.push(['box', 'steel', [0, s, -0.28], [long, 0.24, 0.42]], ['box', 'steel', [0, s, high], [long - bay, 0.24, 0.24]]);
    for (let i = 0; i < n; i++) {
      const x0 = i * bay - half, x1 = x0 + bay, top = high + 0.12;
      parts.push(['limb', 'steel', [x0, s, 0], [(x0 + x1) / 2, s, top], 0.085, 0.085], ['limb', 'steel', [(x0 + x1) / 2, s, top], [x1, s, 0], 0.085, 0.085]);
      if (i) parts.push(['limb', 'steel', [x0, s, 0], [x0, s, top], 0.06, 0.06]);
    }
  }
  for (let i = 0; i < n; i++) parts.push(['box', 'steel', [(i + 0.5) * bay - half, 0, high + 0.02], [0.14, wide, 0.16]]);
  for (const x of [-half + 0.7, -long / 6, long / 6, half - 0.7]) parts.push(['box', 'stone', [x, 0, -2.8], [1.15, wide + 0.5, 2.5]], ['box', 'stone', [x, 0, -0.5], [1.4, wide + 0.8, 0.24]]);
  for (const [shape, material, ...rest] of parts) baker.part(shape, material, rest, { x: mid.x, y: 0, z: mid.z }, turn);
}
