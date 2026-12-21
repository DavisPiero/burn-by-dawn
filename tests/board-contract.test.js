// The board contract (I1, ART-ISO.md): the game asks a board for everything
// through one list of calls, so the paper board and the iso board can be
// swapped. Both must export the whole list; both must frame the same box, so
// switching never moves the page; and nothing outside the boards may reach
// into a board's drawing, so a seam once closed stays closed.

import { loadJson, loadMap } from '../src/map.js';
import { missionEnemyTypes } from '../src/missions.js';
import * as paperBoard from '../src/render/board.js';
import * as isoBoard from '../src/render-iso/board.js';

/** Every call the game makes of a board. A call added to one board is added here. */
export const BOARD_CONTRACT = [
  'createBoard', 'renderPieces', 'paintPlaces', 'paintClearHexes', 'resetBoardMemory',
  'dropTimeline', 'diversionTimeline', 'canisterPopAt', 'pickDiversionLine',
  'hexToScreen', 'hexAtEvent', 'boardAspect', 'showWholeBoard',
];

// Everything but the boards themselves and ?layout (a paper tool, ART-ISO.md),
// which alone may read the board's drawing.
const SOURCES = [
  'src/main.js', 'src/render/ui.js', 'src/render/roster.js', 'src/render/sound.js', 'src/render/playtest-panel.js',
  'src/cues.js', 'src/help.js', 'src/hints.js', 'src/lessons.js', 'src/panels.js', 'src/playtest.js',
];
const source = async (path) => (await fetch(path)).text();

function must(ok, message) {
  if (!ok) throw new Error(message);
}

export default [
  ['the paper board and the iso board each export the whole contract', () => {
    for (const [name, board] of [['paper', paperBoard], ['iso', isoBoard]]) {
      const missing = BOARD_CONTRACT.filter((call) => typeof board[call] !== 'function');
      must(!missing.length, `the ${name} board has no ${missing.join(', ')}`);
    }
  }],

  ['both boards give the same shape for every mission, so the page never moves', async () => {
    const missions = await loadJson('data/missions.json');
    for (const mission of missions.missions.filter((m) => m.map)) {
      const map = await loadMap(mission.map, undefined, undefined, (types) => missionEnemyTypes(mission, types));
      const paper = paperBoard.boardAspect(map);
      const iso = isoBoard.boardAspect(map);
      must(Number.isFinite(paper) && paper > 1, `${mission.id}: the paper board's shape is ${paper}`);
      must(paper === iso, `${mission.id}: paper ${paper}, iso ${iso}`);
    }
  }],

  ['hexToScreen puts a hex centre through the board\'s own projection', () => {
    const map = { hexSize: 10 };
    const svg = { isConnected: true, getScreenCTM: () => ({ a: 2, b: 0, c: 0, d: 2, e: 100, f: 50 }) };
    const at = paperBoard.hexToScreen({ svg, map }, 0, 0);
    must(at.x === 100 && at.y === 50, `hex 0,0 at ${JSON.stringify(at)}`);
    const east = paperBoard.hexToScreen({ svg, map }, 1, 0);
    must(Math.abs(east.x - (100 + 2 * 10 * Math.sqrt(3))) < 1e-9 && east.y === 50, `hex 1,0 at ${JSON.stringify(east)}`);
    must(paperBoard.hexToScreen({ svg: { isConnected: false }, map }, 0, 0) === null, 'a board off the page has no screen');
  }],

  ['hexAtEvent names the board\'s hex under the mouse, and nothing else', () => {
    const hexNodes = new Map([['3,4', {}]]);
    const svg = { contains: (node) => node.mine };
    const event = (q, r, mine = true) => ({ target: { closest: () => ({ mine, dataset: { q: String(q), r: String(r) } }) } });
    const at = paperBoard.hexAtEvent({ svg, hexNodes }, event(3, 4));
    must(at?.q === 3 && at?.r === 4, `over 3,4 it says ${JSON.stringify(at)}`);
    must(paperBoard.hexAtEvent({ svg, hexNodes }, event(5, 5)) === null, 'a hex the board has not is none');
    must(paperBoard.hexAtEvent({ svg, hexNodes }, event(3, 4, false)) === null, 'another drawing\'s hex is none');
    must(paperBoard.hexAtEvent({ svg, hexNodes }, { target: { closest: () => null } }) === null, 'off the hexes is none');
  }],

  ['nothing outside the boards reads the board\'s drawing', async () => {
    const reaching = [/getScreenCTM/, /#board\b/, /getElementById\('board'\)/, /data-q/, /dataset\.q\b/, /\bboardPixelBounds\b/];
    for (const path of SOURCES) {
      const text = await source(path);
      for (const pattern of reaching) must(!pattern.test(text), `${path} reads the board's drawing (${pattern}); ask the board (hexToScreen, hexAtEvent)`);
    }
  }],

  ['main.js asks the board in force, never the paper board by name, but for paper-only pages', async () => {
    const main = await source('src/main.js');
    const named = [...main.matchAll(/import \{([^}]*)\} from '\.\/render\/board\.js'/g)].flatMap((m) => m[1].split(',').map((n) => n.trim()).filter(Boolean));
    const allowed = ['drawCounterKey', 'drawHelpScene'];
    const stray = named.filter((n) => !allowed.includes(n));
    must(!stray.length, `main.js takes ${stray.join(', ')} from the paper board by name: ask \`board\``);
    const bare = BOARD_CONTRACT.filter((call) => new RegExp(`(?<![\\w.])${call}\\(`).test(main));
    must(!bare.length, `main.js calls ${bare.join(', ')} without asking \`board\``);
    must(!/^import [^;]*render-iso/m.test(main), 'main.js imports the iso board up front: it must load only when chosen');
  }],
];
