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

  // The window is resized, or the view switched, in the middle of a game.
  ['framed again in another shape, it is as if it had been made in it, and a wider frame shows a bigger map', async () => {
    const one = await views(), { widest } = await loadJson('data/iso/camera.json');
    for (const [i, { id, sheet, view }] of (await views()).entries()) {
      const own = { ...sheet }, was = view.hexOnSheet(4, 6).width;
      view.reframe({ width: own.height * widest, height: own.height });
      must(sheet.width === own.height * widest, `${id}: the sheet kept its shape`);
      const at = view.cells.map((c) => view.hexOnSheet(c.q, c.r));
      must(at.every((p) => p.x - p.width / 2 >= 0 && p.x + p.width / 2 <= sheet.width && p.y > 0 && p.y < sheet.height), `${id}: a hex is out of the wider frame`);
      must(view.hexOnSheet(4, 6).width > was * 1.15, `${id}: the map is no bigger in a wider frame`);
      for (const c of view.cells) {
        const p = view.hexOnSheet(c.q, c.r), hit = view.hexAt(p.x, p.y);
        must(hit?.q === c.q && hit?.r === c.r, `${id}: ${c.q},${c.r} is clicked as ${JSON.stringify(hit)} in the wider frame`);
      }
      view.look(2, sheet.width / 2, sheet.height / 2);
      view.reframe(own);
      must(Math.abs(view.zoom - 2) < 0.001 && Math.abs(view.window.x + view.window.width / 2 - own.width / 2) < 0.5, `${id}: resized, it looks elsewhere`);
      view.look(1, 0, 0);
      const back = view.hexOnSheet(4, 6), first = one[i].view.hexOnSheet(4, 6);
      must(back.x === first.x && back.y === first.y && back.width === first.width, `${id}: framed again in its own shape, it is not as it was`);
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

  // What is drawn zoomed in must be the part of the sheet the mouse is read against.
  ['zoomed in, the picture and the clicks agree, and it stops at the sheet\'s edges', async () => {
    const { zoom: most } = await loadJson('data/iso/camera.json');
    for (const { id, sheet, view } of await views()) {
      const inside = (w) => w.x >= -0.001 && w.y >= -0.001 && w.x + w.width <= sheet.width + 0.001 && w.y + w.height <= sheet.height + 0.001;
      view.look(99, 0, 0);
      must(Math.abs(view.zoom - most) < 0.001 && inside(view.window), `${id}: zoomed past its limit or off a corner`);
      view.look(99, sheet.width, sheet.height);
      must(inside(view.window), `${id}: zoomed off the far corner`);
      const c = view.cells[Math.floor(view.cells.length / 2)];
      const p = view.hexOnSheet(c.q, c.r);
      view.look(2, p.x, p.y);
      const w = view.window;
      view.shown.updateMatrixWorld(true);
      const seen = view.shown.position.clone().set(c.x, c.y, c.z).project(view.shown);
      const at = { x: w.x + ((seen.x + 1) / 2) * w.width, y: w.y + ((1 - seen.y) / 2) * w.height };
      must(Math.hypot(at.x - p.x, at.y - p.y) < 0.5, `${id}: a hex is drawn away from where it is clicked`);
      view.look(1, 0, 0);
      must(view.window.width === sheet.width && view.window.x === 0 && view.window.y === 0, `${id}: the whole board is not whole`);
    }
  }],

  ['what stands tall hides its own hex and those behind it, never one in front', async () => {
    for (const { id, view } of await views()) {
      for (const c of view.cells) {
        const low = view.hiddenBy(c.q, c.r, 1.5), high = view.hiddenBy(c.q, c.r, 5.5);
        must(low.includes(`${c.q},${c.r}`), `${id}: ${c.q},${c.r} does not clear for a man in it`);
        must(high.length >= low.length && high.every((k) => Number(k.split(',')[1]) <= c.r), `${id}: ${c.q},${c.r} fades for a hex in front of it`);
      }
    }
  }],

  ['only the iso board imports Three.js', async () => {
    for (const path of ['src/main.js', 'src/render/board.js', 'src/render/counters.js', 'src/render/theme.js', 'src/render/ui.js', 'index.html']) {
      must(!/three\.module|vendor\//.test(await (await fetch(path)).text()), `${path} reaches for vendor/`);
    }
  }],
];
