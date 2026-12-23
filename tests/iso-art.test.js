// The isometric view's art table (data/iso/terrain-art.json, ART-ISO.md): every
// terrain the maps can hold has a look there, and nothing in it points at
// something that is not. Art only, so no rule is tested here.

import { loadJson } from '../src/map.js';
import { HEX } from '../src/render-iso/camera.js';

function none(list, message) {
  if (list.length) throw new Error(`${message}: ${[...new Set(list)].join(', ')}`);
}

async function loadAll() {
  const [art, terrain, missions] = await Promise.all(['data/iso/terrain-art.json', 'data/terrain.json', 'data/missions.json'].map((url) => loadJson(url)));
  const maps = await Promise.all(missions.missions.filter((m) => m.map).map(async (m) => [m.map.replace('data/', ''), await loadJson(m.map)]));
  return { art, terrain: terrain.types, maps };
}

/** Every entry a terrain's look can have: its own, and each map's change to it. */
function looks(art) {
  return [...Object.entries(art.terrain), ...Object.values(art.maps).flatMap((m) => Object.entries(m.terrain ?? {}))];
}

export default [
  ['every terrain has an iso look, and every iso look is a terrain', async () => {
    const { art, terrain } = await loadAll();
    none(Object.keys(terrain).filter((id) => !(id in art.terrain)), 'no iso look');
    none(Object.keys(art.terrain).filter((id) => !(id in terrain)), 'not in terrain.json');
  }],

  ['every map has an iso look, and its changes name terrains there are', async () => {
    const { art, maps } = await loadAll();
    none(maps.map(([file]) => file).filter((file) => !(file in art.maps)), 'no iso look');
    none(maps.filter(([file, map]) => art.maps[file]?.name !== map.name).map(([file]) => file), 'the iso look has another name for');
    for (const [file, look] of Object.entries(art.maps)) {
      none([look.open, ...Object.keys(look.terrain ?? {})].filter((id) => !(id in art.terrain)), `${file} names no such terrain`);
    }
  }],

  ['a terrain only lies like, runs on as and grows what there is', async () => {
    const { art } = await loadAll();
    const growing = new Set([...Object.keys(art.growth), 'boulder', 'snowrock', 'reeds']);
    for (const [id, look] of looks(art)) {
      none([look.as, look.beyond].filter((to) => to && !(to in art.terrain)), `${id} points at no such terrain`);
      none((look.grow ?? []).map(([kind]) => kind).filter((kind) => !growing.has(kind)), `${id} grows no such thing`);
    }
  }],

  ['every iso model is made of materials there are', async () => {
    const { art } = await loadAll();
    for (const [id, model] of Object.entries(art.models)) {
      none(model.parts.map(([, material]) => material).filter((m) => !(m in art.materials)), `${id} is made of no such material`);
    }
  }],

  ['every painted model is there, and made of materials there are', async () => {
    const [{ art }, kit] = await Promise.all([loadAll(), loadJson('data/iso/kit.json')]);
    for (const [id, { file }] of Object.entries(kit.theatres).flatMap(([, models]) => Object.entries(models))) {
      const response = await fetch(file);
      if (!response.ok) throw new Error(`${id}: no file ${file}`);
      // A .glb is a heading, then its contents list as plain JSON, then the numbers.
      const list = /"materials":(\[.*?\])/s.exec(await response.text());
      if (!list) throw new Error(`${id}: ${file} names no materials`);
      none([...list[1].matchAll(/"name":"([^"]+)"/g)].map(([, name]) => name.split('.')[0]).filter((name) => !(name in art.materials)), `${id} is made of no such material`);
    }
  }],

  ['France has a painted model of everything that stands on it, and none is heavy', async () => {
    const [{ art }, kit] = await Promise.all([loadAll(), loadJson('data/iso/kit.json')]);
    const { france } = kit.theatres;
    const wanted = ['bridge', 'bridge-damaged', 'bridge-wreck', 'engine', 'wagon', 'dakota', 'exchange', 'exchange-wreck', 'lock', 'emplacement', 'pole', 'canopy', 'parachute', 'charge',
      ...['drums', 'tarpaulin', 'fueltank'].flatMap((id) => [id, `${id}-wreck`]), ...art.maps['map.json'].farmhouse];
    none(wanted.filter((id) => !(id in france)), 'not in data/iso/kit.json (make it with tools/iso/build_france.py, then tools/iso/export.py)');
    none(Object.entries(france).filter(([, m]) => m.triangles > 40000).map(([id]) => id), 'over 40,000 triangles');
  }],

  ["the goods train's cars fit a hex and pass between the bridge's sides", async () => {
    const { france } = (await loadJson('data/iso/kit.json')).theatres;
    for (const id of ['engine', 'wagon']) {
      const { from, to } = france[id];
      if (to[0] - from[0] > HEX * Math.sqrt(3)) throw new Error(`${id} is longer than a hex`);
      if (to[2] - from[2] > 2.6) throw new Error(`${id} is ${(to[2] - from[2]).toFixed(2)} m wide: the bridge's sides are 3 m apart`);
    }
  }],

  ["France's painted bridge is as long as the bridge on the map", async () => {
    const [{ maps }, kit] = await Promise.all([loadAll(), loadJson('data/iso/kit.json')]);
    const { hexes } = maps.find(([file]) => file === 'map.json')[1].objectives.find((o) => o.kind === 'bridge');
    const [[q0, r0], [q1, r1]] = [hexes[0], hexes.at(-1)];
    const wide = HEX * Math.sqrt(3), long = Math.hypot(wide * (q1 - q0 + (r1 - r0) / 2), HEX * 1.5 * (r1 - r0)) + wide;
    for (const id of ['bridge', 'bridge-damaged', 'bridge-wreck']) {
      const { from, to } = kit.theatres.france[id];
      const over = to[0] - from[0] - long;
      if (over < 0.3 || over > 1.8) throw new Error(`${id} is ${(to[0] - from[0]).toFixed(1)} m and the map's bridge ${long.toFixed(1)}: it must reach both banks and not run past them. Make it again in Blender`);
      if (Math.abs(from[0] + to[0]) > 0.3) throw new Error(`${id} does not stand in the middle of its place`);
    }
  }],

  ['every man has a figure in every way he can stand, and none is heavy', async () => {
    const [{ art }, kit, roster, enemies] = await Promise.all([loadAll(), ...['data/iso/kit.json', 'data/roster.json', 'data/enemies.json'].map((url) => loadJson(url))]);
    const { men } = kit.theatres, { of } = art.figures, units = Object.values(roster).find(Array.isArray);
    none(Object.keys(of).filter((id) => !units.some((u) => u.id === id)), 'terrain-art.json gives a figure to someone not in the roster');
    const ours = units.map((u) => of[u.id] ?? (u.leader ? 'leader' : u.role));
    const theirs = ['sentry', 'patrol', 'reserve'].filter((id) => id in enemies.types);
    const wanted = [...ours.flatMap((id) => [id, `${id}-hidden`, `${id}-wounded`]), ...theirs.flatMap((id) => [id, `${id}-pinned`]), 'fallen', 'fallen-enemy', 'jumper'];
    none(wanted.filter((id) => !(id in men)), 'not in data/iso/kit.json (make it with tools/iso/build_men.py, then tools/iso/export.py)');
    none(Object.entries(men).filter(([, m]) => m.triangles > 40000).map(([id]) => id), 'over 40,000 triangles');
  }],
];
