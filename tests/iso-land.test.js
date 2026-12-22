// The painted land (src/render-iso/land.js): it rolls and its banks slope, so
// a hex is no longer level. What must still hold: a click means the hex it is
// on, a man stands on the ground, a deck lies over the water, and the same map
// always grows the same land.

import { loadJson, loadMap, terrainIdAt } from '../src/map.js';
import { missionEnemyTypes } from '../src/missions.js';
import { boardPixelBounds } from '../src/render/board.js';
import { HEX, createView } from '../src/render-iso/camera.js';
import { groundHeight } from '../src/render-iso/ground.js';
import { shapeLand } from '../src/render-iso/land.js';

function must(ok, message) {
  if (!ok) throw new Error(message);
}

/** The missions drawn in 3D, each with its map, its land and the view on it. */
async function lands() {
  const [setting, missions] = await Promise.all([loadJson('data/iso/camera.json'), loadJson('data/missions.json')]);
  return Promise.all(missions.missions.filter((m) => m.map && m.iso).map(async (mission) => {
    const map = await loadMap(mission.map, undefined, undefined, (types) => missionEnemyTypes(mission, types));
    const b = boardPixelBounds(map), shape = shapeLand(map);
    const view = createView(map, setting, { width: b.maxX - b.minX, height: b.maxY - b.minY }, groundHeight(map), (x, z) => shape.surface(x, z));
    return { id: mission.id, map, shape, view };
  }));
}

export default [
  ['a click anywhere well inside a hex is that hex, though the ground rolls', async () => {
    for (const { id, view } of await lands()) {
      const wrong = [];
      for (const c of view.cells) {
        for (const [dx, dz] of [[0, 0], [0.55, 0], [-0.55, 0], [0, 0.6], [0, -0.6]]) {
          const p = view.onSheet(c.q, c.r, dx * HEX, dz * HEX), hit = view.hexAt(p.x, p.y);
          if (hit?.q !== c.q || hit?.r !== c.r) wrong.push(`${c.q},${c.r} at ${dx},${dz}`);
        }
      }
      // A bank's own face can hide a sliver of the water behind it, from the south.
      must(wrong.length <= view.cells.length * 0.02, `${id}: ${wrong.length} wrong, such as ${wrong.slice(0, 6).join('; ')}`);
      must(!wrong.some((w) => w.endsWith('at 0,0')), `${id}: a hex's middle is not itself: ${wrong.filter((w) => w.endsWith('at 0,0')).join('; ')}`);
    }
  }],

  ['a hex\'s middle lies near its terrain\'s art height, and a deck over the water', async () => {
    for (const { id, map, shape, view } of await lands()) {
      const level = groundHeight(map);
      // The railway cuts through what it crosses.
      const cut = (c) => shape.at('rail', c.x + shape.off.x, shape.off.y - c.z) < 3.6;
      const off = view.cells.filter((c) => !cut(c) && Math.abs(c.y - level(c.q, c.r)) > 0.75).map((c) => `${terrainIdAt(map, c.q, c.r)} ${c.q},${c.r} at ${c.y.toFixed(2)}, not ${level(c.q, c.r)}`);
      must(!off.length, `${id}: ${off.slice(0, 5).join('; ')}`);
      for (const c of view.cells.filter((h) => terrainIdAt(map, h.q, h.r) === 'bridge')) must(c.y > 0, `${id}: the deck at ${c.q},${c.r} is under water`);
    }
  }],

  ['the land has no holes in it, near or far', async () => {
    for (const { id, shape } of await lands()) {
      for (const sheet of [shape.near, shape.far]) must(sheet.height.every(Number.isFinite) && sheet.grass.every(Number.isFinite), `${id}: a point has no height`);
    }
  }],
];
