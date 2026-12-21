// The isometric view's art table (data/iso/terrain-art.json, ART-ISO.md): every
// terrain the maps can hold has a look there, and nothing in it points at
// something that is not. Art only, so no rule is tested here.

import { loadJson } from '../src/map.js';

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
];
