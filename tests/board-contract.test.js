// The board contract (I1, ART-ISO.md): the game asks a board for everything
// through one list of calls, so the paper board and the iso board can be
// swapped. Both must export the whole list; the right page must be the same
// beside either, though the iso board may be wider; and nothing outside the boards may reach
// into a board's drawing, so a seam once closed stays closed.

import { loadJson, loadMap } from '../src/map.js';
import { missionEnemyTypes } from '../src/missions.js';
import * as paperBoard from '../src/render/board.js';
import * as isoBoard from '../src/render-iso/board.js';
import { spreadSizes } from '../src/render/ui.js';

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

async function maps() {
  const { missions } = await loadJson('data/missions.json');
  return Promise.all(missions.filter((m) => m.map).map(async (mission) => ({
    id: mission.id, map: await loadMap(mission.map, undefined, undefined, (types) => missionEnemyTypes(mission, types)),
  })));
}

/** Windows of every size and shape, [across, down], and the operator's own. */
function windows() {
  const all = [[1983, 985]];
  for (let w = 960; w <= 3440; w += 62) for (let h = 600; h <= 1440; h += 40) all.push([w, h]);
  return all;
}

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

  ['with no room named, both boards give the same shape for every mission: the right page is sized by it', async () => {
    for (const { id, map } of await maps()) {
      const paper = paperBoard.boardAspect(map);
      must(Number.isFinite(paper) && paper > 1, `${id}: the paper board's shape is ${paper}`);
      must(paper === isoBoard.boardAspect(map), `${id}: paper ${paper}, iso ${isoBoard.boardAspect(map)}`);
      must(paper === paperBoard.boardAspect(map, { width: 3000, height: 500 }), `${id}: the paper board changed its shape for the room`);
    }
  }],

  ['the paper board\'s page is where it always was, at every size of window', async () => {
    const [{ map }] = await maps();
    const aspect = paperBoard.boardAspect(map);
    for (const [w, h] of windows()) {
      const now = spreadSizes(w, h, (room) => paperBoard.boardAspect(map, room));
      // The sum as it was before the iso board could be wider (M22 to I5).
      const scale = Math.max(0.75, Math.min(1, w / 1280, h / 760));
      const across = Math.max(w / scale, 1280) - 72, down = Math.max(h / scale, 760) - 44;
      const boardW = Math.floor(Math.min((down - 140) * aspect, across - Math.min(480, Math.max(380, (across + 72) * 0.27))));
      const boardH = Math.floor(boardW / aspect);
      const was = { boardW, boardH, panelW: Math.min(480, across - boardW), captionH: Math.min(210, down - boardH) };
      for (const key of Object.keys(was)) must(now[key] === was[key], `${w}x${h}: ${key} ${now[key]}, was ${was[key]}`);
    }
  }],

  ['the iso board takes the width the window has, the right page stays, and nothing gets smaller', async () => {
    const { widest } = await loadJson('data/iso/camera.json');
    const [{ map }] = await maps();
    for (const [w, h] of windows()) {
      const paper = spreadSizes(w, h, (room) => paperBoard.boardAspect(map, room));
      const iso = spreadSizes(w, h, (room) => isoBoard.boardAspect(map, room));
      const at = `${w}x${h}`;
      must(iso.panelW === paper.panelW, `${at}: the right page is ${iso.panelW}, on paper ${paper.panelW}`);
      must(iso.boardW >= paper.boardW && iso.captionH >= paper.captionH - 1, `${at}: the iso board or its boxes are smaller than on paper`);
      must(iso.boardH >= paper.boardH - 1, `${at}: the iso board is ${iso.boardH} tall, on paper ${paper.boardH}`);
      must(iso.boardW + iso.panelW + 72 <= iso.width && iso.boardH + iso.captionH + 44 <= iso.height, `${at}: the page is bigger than the window`);
      const gutters = iso.width - 72 - iso.boardW - iso.panelW;
      must(gutters < 1.01 || iso.boardW / iso.boardH > widest - 0.01, `${at}: ${gutters} pixels left empty at the sides`);
      must(iso.boardW / iso.boardH < widest + 0.01, `${at}: a letterbox, ${iso.boardW} by ${iso.boardH}`);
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

  // The page cannot be run here, so its source is read: one choice, shown by all three switches.
  ['the menu, the contents page and the orders all show the one choice of board', async () => {
    const main = await source('src/main.js');
    must((main.match(/toggles: .*skinToggle\(\)/g) ?? []).length === 2, 'the contents page or the orders has no switch');
    for (const name of ['skinToggle', 'renderSkinToggle']) must(new RegExp(`function ${name}\\(\\) \\{\\n[^\\n]*= skinChoice\\(\\);`).test(main), `${name} does not ask skinChoice`);
    must(!/localStorage|sessionStorage/.test(main), 'the choice is kept past the session');
  }],
];
