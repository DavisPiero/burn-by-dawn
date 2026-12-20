// Is the torchlight in the stills the game's own? The map builder copies visibleHexes into
// Python (build_board.py vision), so this compares the copy with src/enemy.js, every enemy on
// every map, on a calm night. A developer tool: the game never needs it.
//
//   node tools/lookdev/check-vision.mjs <file holding build_maps.py --vision's output>
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEnemies, visibleHexes } from '../../src/enemy.js';
import { loadJson, loadMap } from '../../src/map.js';
import { missionEnemyTypes } from '../../src/missions.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
globalThis.fetch = async (url) => {
  const text = readFileSync(join(REPO, String(url)), 'utf8');
  return { ok: true, json: async () => JSON.parse(text), text: async () => text };
};

const line = readFileSync(process.argv[2], 'utf8').split('\n').filter((l) => l.startsWith('VISION {"map')).at(-1);
const theirs = JSON.parse(line.slice(7));
const rules = await loadJson('data/rules.json');
const { missions } = await loadJson('data/missions.json');

let enemies = 0;
let wrong = 0;
for (const mission of missions.filter((m) => m.map)) {
  const map = await loadMap(mission.map, undefined, undefined, (types) => missionEnemyTypes(mission, types));
  const said = theirs[mission.map.replace('data/', '')];
  for (const enemy of createEnemies(map)) {
    const game = [...visibleHexes(map, enemy, 0, rules).keys()].sort().join(' ');
    const still = [...(said?.[enemy.id] ?? ['missing'])].sort().join(' ');
    enemies++;
    if (game !== still) {
      wrong++;
      console.log(`DIFFERS  ${mission.id} › ${enemy.id}\n  game  ${game}\n  still ${still}`);
    }
  }
}
console.log(`${enemies} enemies on ${Object.keys(theirs).length} maps, ${wrong} differ`);
process.exitCode = wrong ? 1 : 0;
