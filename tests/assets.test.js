// What the Mac forgives and the live site does not. macOS finds `Panel.jpg`
// for `panel.jpg`, and the operator's disk has files git has never seen;
// GitHub Pages serves only what git tracks, case exact, under /burn-by-dawn/.
// So every path the game can ask for is checked here against `git ls-files`,
// and a start-up failure is walked through as a player would meet it.
// Node only: a browser cannot ask git. Run by tools/run-tests.mjs.

import { loadJson, loadMap, loadOptionalJson } from '../src/map.js';
import { missionEnemyTypes, validateMissions } from '../src/missions.js';
import { MUSIC_TRACKS, SOUND_FILES, SOUND_IDS } from '../src/render/sound.js';
import {
  AIRCRAFT_FILE, BLAST_FILE, CLIPBOARD_FILE, DRIVE_BY_ART, ENEMY_CHIP_FILES, FONTS, PAPER_FILE, PORTRAIT_FILES, TITLE_CARD, TITLE_PAINTING_FILE,
  VEHICLE_FILES, enemySymbolId, hasSprite,
} from '../src/render/theme.js';

// Paintings still to come (ART-PROMPTS.md Priority 33). A panel whose file is
// not there simply does not show (main.js showComicPanel). Take each off the
// list as it is painted: the test says so if one is left on.
const UNPAINTED = [
  'assets/panels/panel-climb-gunnerside.jpg',
  'assets/panels/panel-inside-gunnerside.jpg',
  'assets/panels/panel-shot-gunnerside.jpg',
  'assets/panels/panel-bang-gunnerside.jpg',
  'assets/panels/panel-failed-gunnerside.jpg',
];

// Sounds with no file on purpose: the one made in code is what plays.
const MADE_IN_CODE = ['echo', 'wind'];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function nodeSuite() {
  const { execFileSync } = await import('node:child_process');
  const { existsSync, readFileSync } = await import('node:fs');
  const { dirname, join, posix } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { runInNewContext } = await import('node:vm');

  const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
  const read = (path) => readFileSync(join(REPO, path), 'utf8');
  const tracked = new Set(execFileSync('git', ['ls-files', '-z'], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0').filter(Boolean));
  const byLowerCase = new Map([...tracked].map((path) => [path.toLowerCase(), path]));
  const code = [...tracked].filter((path) => path === 'index.html' || (path.startsWith('src/') && path.endsWith('.js')));

  /** What is wrong with this path on the live site, or null. `absent` is one no file answers. */
  function verdict(path, files = tracked, lower = byLowerCase, onDisk = (p) => existsSync(join(REPO, p))) {
    if (path.startsWith('/')) return 'begins with /, so it misses /burn-by-dawn/';
    if (files.has(path)) return null;
    if (lower.has(path.toLowerCase())) return `mis-cased: git has ${lower.get(path.toLowerCase())}`;
    return onDisk(path) ? 'on this disk but not in git, so it 404s live' : 'absent';
  }

  /** Files tried in turn: none may be wrong, and one must answer unless `allowed`. */
  function checkChain(urls, where, problems, allowed = () => false) {
    const found = urls.map((url) => verdict(url));
    found.forEach((v, i) => {
      if (v && v !== 'absent') problems.push(`${where}: ${urls[i]} ${v}`);
    });
    if (found.every((v) => v === 'absent') && !urls.some(allowed)) problems.push(`${where}: nothing answers ${urls.join(' or ')}`);
  }

  function report(problems) {
    assert(problems.length === 0, `\n        ${[...new Set(problems)].join('\n        ')}`);
  }

  /** Every module reached from a page's script, following imports. */
  function modulesFrom(entry) {
    const seen = new Set();
    const walk = (path) => {
      if (seen.has(path)) return;
      seen.add(path);
      if (!existsSync(join(REPO, path))) return;
      for (const [, rel] of read(path).matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
        walk(posix.normalize(posix.join(posix.dirname(path), rel)));
      }
    };
    walk(entry);
    return seen;
  }

  async function loadMissions() {
    return validateMissions(await loadJson('data/missions.json')).missions;
  }

  // The start-up reporter in index.html, run on a page of its own: a stand-in
  // window, whose error events and timer the test fires by hand.
  function startReporter() {
    const script = read('index.html').match(/<script>\n([\s\S]*?)<\/script>/)[1];
    const box = { hidden: true, textContent: '' };
    const heard = {};
    let timer = null;
    const window = { addEventListener: (type, fn) => { heard[type] = fn; } };
    runInNewContext(script, {
      window,
      document: { getElementById: () => box },
      location: { protocol: 'https:', origin: 'https://davispiero.github.io' },
      navigator: { userAgent: 'test' },
      setTimeout: (fn) => { timer = fn; },
    });
    return { box, window, fire: (type, event = {}) => heard[type](event), runTimer: () => timer() };
  }

  /** `fetch` answering `reply` for the length of `run`, with the warning kept quiet. */
  async function withFetch(reply, run) {
    const { fetch: realFetch } = globalThis;
    const { warn } = console;
    globalThis.fetch = reply;
    console.warn = () => {};
    try {
      return await run();
    } finally {
      globalThis.fetch = realFetch;
      console.warn = warn;
    }
  }

  const FAILURES = [
    ['a 404', async () => ({ ok: false, status: 404, statusText: 'Not Found' })],
    ['an empty file', async () => ({ ok: true, json: async () => JSON.parse('') })],
    ['a malformed file', async () => ({ ok: true, json: async () => JSON.parse('{ "version": ') })],
    ['no connection', async () => { throw new TypeError('Failed to fetch'); }],
  ];

  return [
    ['the check itself tells a mis-cased, an untracked and an absolute path from a good one', () => {
      const files = new Set(['assets/panels/panel.jpg']);
      const lower = new Map([['assets/panels/panel.jpg', 'assets/panels/panel.jpg']]);
      const onDisk = (p) => p === 'assets/panels/only-here.jpg';
      assert(verdict('assets/panels/panel.jpg', files, lower, onDisk) === null, 'a good path');
      assert(verdict('assets/panels/Panel.jpg', files, lower, onDisk).startsWith('mis-cased'), 'a mis-cased file');
      assert(verdict('assets/Panels/panel.jpg', files, lower, onDisk).startsWith('mis-cased'), 'a mis-cased folder');
      assert(verdict('assets/panels/only-here.jpg', files, lower, onDisk).startsWith('on this disk'), 'an untracked file');
      assert(verdict('/assets/panels/panel.jpg', files, lower, onDisk).startsWith('begins with /'), 'an absolute path');
      assert(verdict('assets/panels/none.jpg', files, lower, onDisk) === 'absent', 'a file nobody has');
    }],

    ['every module the pages import is tracked, case exact', () => {
      const problems = [];
      for (const entry of ['src/main.js', 'tests/run.js']) {
        for (const path of modulesFrom(entry)) {
          const v = verdict(path);
          if (v) problems.push(`${path} ${v}`);
        }
      }
      report(problems);
    }],

    ['everything index.html and tests.html name is tracked, case exact', () => {
      const problems = [];
      for (const page of ['index.html', 'tests.html']) {
        for (const [, url] of read(page).matchAll(/\b(?:src|href)="([^"#][^"]*)"/g)) {
          const v = verdict(url);
          if (v) problems.push(`${page}: ${url} ${v}`);
        }
        for (const [, url] of read(page).matchAll(/url\(["']?([^"')#][^"')]*)["']?\)/g)) {
          if (url.startsWith('data:') || url.includes('var(')) continue;
          const v = verdict(url);
          if (v) problems.push(`${page}: url(${url}) ${v}`);
        }
      }
      report(problems);
    }],

    ['every path written out in the code is tracked, case exact', () => {
      const problems = [];
      for (const file of code) {
        for (const [, path] of read(file).matchAll(/['"`]((?:assets|data)\/[^'"`$\s]+\.(?:json|jpe?g|png|svg|woff2|m4a|mp3))['"`]/g)) {
          const v = verdict(path);
          if (v) problems.push(`${file}: ${path} ${v}`);
        }
      }
      report(problems);
    }],

    ['the supplied pictures and faces in theme.js are all tracked, case exact', () => {
      const problems = [];
      for (const { url } of [...FONTS, PAPER_FILE, CLIPBOARD_FILE, TITLE_PAINTING_FILE, AIRCRAFT_FILE, BLAST_FILE, TITLE_CARD]) {
        checkChain([url], 'theme.js', problems);
      }
      report(problems);
    }],

    ['every file a mission names is tracked, case exact, or is on the unpainted list', async () => {
      const problems = [];
      for (const mission of await loadMissions()) {
        for (const key of ['map', 'roster', 'lessons', 'panel', 'titleCard']) {
          if (mission[key]) checkChain([mission[key]], `${mission.id}.${key}`, problems);
        }
        for (const [moment, panel] of Object.entries(mission.comicPanels ?? {})) {
          checkChain([panel.art].flat(), `${mission.id}.comicPanels.${moment}`, problems, (url) => UNPAINTED.includes(url));
        }
      }
      report(problems);
    }],

    ['every portrait, enemy chip and vehicle built from a mission at run time has a file', async () => {
      const problems = [];
      for (const mission of await loadMissions()) {
        if (!mission.map) continue;
        const map = await loadMap(mission.map, undefined, undefined, (types) => missionEnemyTypes(mission, types));
        const men = JSON.parse(read(mission.roster)).troopers;
        for (const { id } of men) {
          for (const [size, { ext }] of Object.entries(PORTRAIT_FILES.sizes)) {
            const urls = [mission.portraits, PORTRAIT_FILES.dir].filter(Boolean).map((dir) => `${dir}/portrait-${id}-${size}.${ext}`);
            checkChain(urls, `${mission.id} portrait`, problems);
          }
        }
        for (const type of Object.keys(map.enemyTypes)) {
          const id = enemySymbolId(type);
          const drawn = mission.enemyKit && hasSprite(`${id}-${mission.enemyKit}`);
          const urls = [mission.enemyChips, drawn ? null : ENEMY_CHIP_FILES.dir].filter(Boolean).map((dir) => `${dir}/${id}.png`);
          checkChain(urls, `${mission.id} enemy chip`, problems, () => drawn);
        }
        const body = DRIVE_BY_ART[map.diversionRun?.art]?.body;
        if (body) checkChain([`${VEHICLE_FILES.dir}/${body}.png`], `${mission.id} vehicle`, problems);
      }
      report(problems);
    }],

    ['every sound and music track has a file, or is on the made-in-code list', async () => {
      const problems = [];
      const named = (await loadMissions()).map((m) => m.music).filter(Boolean);
      for (const track of named) assert(MUSIC_TRACKS.includes(track), `${track} is no music track`);
      for (const id of new Set([...SOUND_IDS, ...MUSIC_TRACKS])) {
        const urls = SOUND_FILES.types.map((type) => `${SOUND_FILES.dir}/${id}.${type}`);
        checkChain(urls, `sound ${id}`, problems, () => MADE_IN_CODE.includes(id));
      }
      report(problems);
    }],

    ['the allowed lists hold only what is still to come', async () => {
      const named = (await loadMissions()).flatMap((m) => Object.values(m.comicPanels ?? {}).flatMap((p) => [p.art].flat()));
      for (const art of UNPAINTED) {
        assert(!tracked.has(art), `${art} is painted now: take it off UNPAINTED`);
        assert(named.includes(art), `${art} is on UNPAINTED but no mission names it`);
      }
      for (const id of MADE_IN_CODE) {
        assert(SOUND_IDS.includes(id), `${id} is on MADE_IN_CODE but is no sound`);
        assert(!SOUND_FILES.types.some((type) => tracked.has(`${SOUND_FILES.dir}/${id}.${type}`)), `${id} has a file now: take it off MADE_IN_CODE`);
      }
    }],

    ['no file in the art manifest is cased differently from the file itself', () => {
      const names = new Map([...tracked].map((path) => posix.basename(path)).map((name) => [name.toLowerCase(), name]));
      const problems = [];
      for (const [name] of read('ART-ASSETS.md').matchAll(/[\w-]+\.(?:png|jpe?g|m4a|mp3|woff2)\b/g)) {
        const real = names.get(name.toLowerCase());
        if (real && real !== name) problems.push(`ART-ASSETS.md: ${name}, but git has ${real}`);
      }
      report(problems);
    }],

    ['nothing is asked for from the top of the site, which would miss /burn-by-dawn/', () => {
      const problems = [];
      for (const file of code) {
        for (const [whole] of read(file).matchAll(/(?:\b(?:src|href)\s*[=:]\s*|\burl\(|\bfetch\(|\burl:\s*|\bdir:\s*|\bfrom\s+)['"`]?\/(?![/*])[^\s'"`)]*|['"`]\/(?:assets|data|src|tests)\/[^'"`]*/g)) {
          problems.push(`${file}: ${whole}`);
        }
      }
      report(problems);
    }],

    ['every data file parses and holds something', () => {
      const problems = [];
      for (const path of [...tracked].filter((p) => p.startsWith('data/'))) {
        try {
          const json = JSON.parse(read(path));
          if (!json || typeof json !== 'object' || Object.keys(json).length === 0) problems.push(`${path} is empty`);
        } catch (error) {
          problems.push(`${path} will not parse: ${error.message}`);
        }
      }
      report(problems);
    }],

    ['a data file the game needs fails out loud, however it fails', async () => {
      for (const [how, reply] of FAILURES) {
        const failed = await withFetch(reply, () => loadJson('data/rules.json').then(() => null, (error) => error));
        assert(failed?.message.includes('data/rules.json'), `${how}: the message should name the file, got ${failed?.message}`);
      }
    }],

    ['a data file the game can do without never stops it, however it fails', async () => {
      for (const [how, reply] of FAILURES) {
        assert(await withFetch(reply, () => loadOptionalJson('data/version.json', 'fallback', (json) => json.version)) === 'fallback', how);
      }
      const nullFile = async () => ({ ok: true, json: async () => null });
      assert(await withFetch(nullFile, () => loadOptionalJson('data/version.json', 'fallback', (json) => json.version)) === 'fallback', 'a file of null');
      const good = async () => ({ ok: true, json: async () => ({ version: 'M1' }) });
      assert(await withFetch(good, () => loadOptionalJson('data/version.json', 'fallback', (json) => json.version)) === 'M1', 'a good file');
    }],

    ['a picture, an SVG image or a preload that fails raises no error box; a script does', () => {
      for (const tagName of ['IMG', 'image', 'LINK']) {
        const { box, fire } = startReporter();
        fire('error', { target: { tagName, src: undefined } });
        assert(box.hidden, `${tagName} put the box up`);
      }
      const { box, fire } = startReporter();
      fire('error', { target: { tagName: 'SCRIPT', src: 'https://davispiero.github.io/burn-by-dawn/src/main.js' } });
      assert(!box.hidden && box.textContent.includes('src/main.js'), 'a script that failed should say which');
    }],

    ['a thrown start-up error and a stale module\'s link error both reach the box', () => {
      const { box, window, fire } = startReporter();
      fire('error', { target: window, message: 'The module does not provide an export named x', filename: 'https://davispiero.github.io/burn-by-dawn/src/main.js', lineno: 1 });
      assert(!box.hidden && box.textContent.includes('export named x'), 'link error');
      assert(box.textContent.includes('reload'), 'it should say what to do');
    }],

    ['a game slow to arrive is told it is late, and the box goes when it comes', () => {
      const { box, fire, runTimer } = startReporter();
      runTimer();
      assert(!box.hidden, 'the box should be up');
      fire('night-drop-started');
      assert(box.hidden, 'the box should go when the game starts');
    }],

    ['a game that started in time is never told it did not', () => {
      const { box, fire, runTimer } = startReporter();
      fire('night-drop-started');
      runTimer();
      assert(box.hidden, 'no box for a game that started');
    }],

    ['a real failure stays up when the game starts anyway', () => {
      const { box, window, fire } = startReporter();
      fire('error', { target: window, message: 'boom', filename: 'https://davispiero.github.io/burn-by-dawn/src/ui.js', lineno: 1 });
      fire('night-drop-started');
      assert(!box.hidden, 'the failure should stay');
    }],
  ];
}

export default typeof process !== 'undefined' && process.versions?.node ? await nodeSuite() : [];
