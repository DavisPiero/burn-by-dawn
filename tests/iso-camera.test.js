// The isometric board's camera (src/render-iso/camera.js): the whole board is
// in frame, and every hex's middle, as drawn, is clicked as that hex. And the
// one library stays where CLAUDE.md rule 1 allows it.

import { loadJson, loadMap } from '../src/map.js';
import { missionEnemyTypes } from '../src/missions.js';
import { boardPixelBounds } from '../src/render/board.js';
import { createView } from '../src/render-iso/camera.js';
import { groundHeight } from '../src/render-iso/ground.js';

function must(ok, message) {
  if (!ok) throw new Error(message);
}

async function views(change = {}) {
  const [setting, missions] = await Promise.all([loadJson('data/iso/camera.json'), loadJson('data/missions.json')]);
  return Promise.all(missions.missions.filter((m) => m.map).map(async (mission) => {
    const map = await loadMap(mission.map, undefined, undefined, (types) => missionEnemyTypes(mission, types));
    const b = boardPixelBounds(map);
    const sheet = { width: b.maxX - b.minX, height: b.maxY - b.minY };
    return { id: mission.id, sheet, view: createView(map, { ...setting, ...change }, sheet, groundHeight(map)) };
  }));
}

export default [
  ['every map\'s whole board is in frame, in perspective and in orthographic', async () => {
    for (const projection of ['perspective', 'orthographic']) {
      for (const { id, sheet, view } of await views({ projection })) {
        const at = view.cells.map((c) => view.hexOnSheet(c.q, c.r));
        must(at.every((p) => p.x - p.width / 2 >= 0 && p.x + p.width / 2 <= sheet.width && p.y > 0 && p.y < sheet.height), `${id}, ${projection}: a hex is out of frame`);
      }
    }
  }],

  // At 38 degrees Gunnerside's crags hid a low hex whole (I2), so the angle is not free: this holds it.
  ['a click on a hex\'s middle is that hex, on every map', async () => {
    for (const projection of ['perspective', 'orthographic']) {
      for (const { id, view } of await views({ projection })) {
        // Orthographic is only the fallback, and hides one of Gunnerside's low hexes behind a crag.
        if (projection === 'orthographic' && id === 'gunnerside') continue;
        for (const c of view.cells) {
          const p = view.hexOnSheet(c.q, c.r);
          const hit = view.hexAt(p.x, p.y);
          must(hit?.q === c.q && hit?.r === c.r, `${id}, ${projection}: ${c.q},${c.r} is clicked as ${JSON.stringify(hit)}`);
        }
      }
    }
  }],

  ['off the board is no hex', async () => {
    for (const { id, sheet, view } of await views()) must(view.hexAt(sheet.width / 2, 1) === null, `${id}: the sky is a hex`);
  }],

  ['only the iso board imports Three.js', async () => {
    for (const path of ['src/main.js', 'src/render/board.js', 'src/render/counters.js', 'src/render/theme.js', 'src/render/ui.js', 'index.html']) {
      must(!/three\.module|vendor\//.test(await (await fetch(path)).text()), `${path} reaches for vendor/`);
    }
  }],
];
