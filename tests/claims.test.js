// What the game says against what the game does: a line that quotes a number
// with a home in data is built here from that data, and must be found in the
// words. If a number or a line moves, the other has to be looked at. Runs
// against the real data files; the operator's words are not rewritten here,
// so a rewording that keeps the fact needs its phrase here changed with it.

import { applyDifficulty, levelById, validateDifficulty } from '../src/difficulty.js';
import { jumpPoints } from '../src/drop.js';
import { hexDistance } from '../src/hex.js';
import { reserveWords, timesWord } from '../src/hints.js';
import { findPath, forEachCell, isInPlay, loadJson, loadMap, moveCostAt } from '../src/map.js';
import { missionById, missionEnemyTypes, missionLevels, missionRoster, missionRules, validateMissions } from '../src/missions.js';
import { chainFrom, kindOf, lastTurn } from '../src/sabotage.js';
import { createInitialState } from '../src/state.js';
import { validateTraits } from '../src/traits.js';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function equal(actual, expected, message) {
  if (actual !== expected) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function says(words, phrase, where) {
  assert(words.includes(phrase), `${where} no longer says: "${phrase}"`);
}

const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const word = (n) => NUMBER[n];
const Word = (n) => `${NUMBER[n][0].toUpperCase()}${NUMBER[n].slice(1)}`;
const source = async (path) => (await fetch(path)).text();

/** A mission as played at a level: its rules and map with every patch merged, its first state, its level's summary. */
async function played(id, levelId = 'normal') {
  const json = validateMissions(await loadJson('data/missions.json'));
  const mission = missionById(json, id);
  const loadedMap = await loadMap(mission.map, undefined, undefined, (types) => missionEnemyTypes(mission, types));
  const loadedRules = missionRules(mission, await loadJson('data/rules.json'));
  const difficulty = missionLevels(mission, validateDifficulty(await loadJson('data/difficulty.json'), loadedRules, { types: loadedMap.enemyTypes }), loadedRules, loadedMap.enemyTypes);
  const level = levelById(difficulty, levelId);
  const { rules, map } = applyDifficulty(level, loadedRules, loadedMap);
  const traits = validateTraits(await loadJson('data/traits.json'));
  const roster = missionRoster(mission, await loadJson(mission.roster));
  return { mission, rules, map, summary: level.summary, state: createInitialState(roster, traits, rules, map, 1) };
}

const carried = (state) => state.units.reduce((n, u) => n + u.charges, 0);
const reinforcementsOf = (rules, kind) => rules.objectives[kind].reinforcements;

/** How many of a destroyCount mission's targets its charges can bring down, with these setters blown. */
function reachWith(state, rules, setters, charges) {
  const caught = setters.reduce((n, o) => n + chainFrom(state.objectives, o, o.chargeHexes, rules).filter((c) => c.objective.kind === rules.mission.win.kind).length, 0);
  return caught + charges - setters.length;
}

/** AP from a run's six jump points to the nearest of `hexes`, on average, the ground's costs paid. */
function walk(map, run, hexes) {
  const cost = (from, to) => findPath(map, from, to, null)?.slice(1).reduce((n, h) => n + moveCostAt(map, h.q, h.r), 0) ?? Infinity;
  const points = jumpPoints(run, 6);
  return points.reduce((n, p) => n + Math.min(...hexes.map((h) => cost(p, h))), 0) / points.length;
}

export default [
  ['the levels\' own lines quote the levels\' numbers', async () => {
    const easy = await played('france', 'easy');
    const normal = await played('france');
    const hard = await played('france', 'hard');
    says(easy.summary, `${Word(easy.rules.mission.minimumOut)} men out will do`, 'Easy');
    says(easy.summary, `can be called ${timesWord(easy.rules.diversion.uses)}`, 'Easy');
    says(easy.summary, `Orders reach ${easy.rules.command.radius} hexes`, 'Easy');
    says(easy.summary, `hit only from ${easy.rules.combat.hitRange} hexes off`, 'Easy');
    assert(easy.summary.includes('Hiding counts double') && easy.rules.actions.hide.concealment === 2 * normal.rules.actions.hide.concealment, 'Easy says hiding counts double');
    assert(easy.summary.includes('as far as the start of the turn') && easy.rules.undo.steps === null, 'Easy says undo goes back to the start of the turn');
    says(hard.summary, `${Word(hard.rules.mission.minimumOut)} men must get out`, 'Hard');
    for (const type of ['sentry', 'patrol']) {
      equal(hard.map.enemyTypes[type].visionRadius, normal.map.enemyTypes[type].visionRadius + 1, `Hard's "a hex further": ${type}`);
      assert(hard.map.enemyTypes[type].arcDegrees > normal.map.enemyTypes[type].arcDegrees, `Hard's "wider": ${type}`);
    }
  }],

  ['France\'s level lines quote its charges and squads', async () => {
    const easy = await played('france', 'easy');
    const hard = await played('france', 'hard');
    says(easy.summary, `The bridge takes ${word(easy.rules.objectives.bridge.chargesNeeded)} charge`, 'France Easy');
    says(hard.summary, `${word(reinforcementsOf(hard.rules, 'bridge'))} squads for the Rail Bridge, ${word(reinforcementsOf(hard.rules, 'fuelDump'))} for the Fuel Dump`, 'France Hard');
  }],

  ['the airfield\'s lines quote its aircraft, bombs and chains', async () => {
    const easy = await played('airfield', 'easy');
    const normal = await played('airfield');
    const hard = await played('airfield', 'hard');
    const aircraft = normal.state.objectives.filter((o) => o.kind === 'aircraft');
    says(normal.mission.tagline, `${word(aircraft.length).toUpperCase()} AIRCRAFT`, 'The airfield\'s tagline');
    says(easy.summary, `${Word(easy.rules.mission.win.count)} aircraft will do`, 'Airfield Easy');
    says(hard.summary, `${Word(hard.rules.mission.win.count)} aircraft need destroying: with your ${word(carried(hard.state))} bombs`, 'Airfield Hard');
    // "the bowser and bomb store will both have to be blown": neither alone reaches the count, both do.
    const setters = hard.state.objectives.filter((o) => kindOf(o, hard.rules).setsOff);
    equal(setters.length, 2, 'Airfield Hard\'s two setters');
    const charges = carried(hard.state);
    assert(reachWith(hard.state, hard.rules, setters, charges) >= hard.rules.mission.win.count, 'Airfield Hard: both blown reach the count');
    for (const one of setters) assert(reachWith(hard.state, hard.rules, [one], charges) < hard.rules.mission.win.count, `Airfield Hard: ${one.label} alone must fall short`);
  }],

  ['the aqueduct\'s lines quote its charges, squads and boat', async () => {
    const easy = await played('aqueduct', 'easy');
    const hard = await played('aqueduct', 'hard');
    const total = hard.rules.canisters.count * hard.rules.canisters.charges;
    says(easy.summary, `takes ${word(easy.rules.objectives.aqueduct.chargesNeeded)} charges, and no squad`, 'Aqueduct Easy');
    equal(reinforcementsOf(easy.rules, 'aqueduct'), 0, 'Aqueduct Easy\'s "no squad"');
    equal(hard.rules.objectives.aqueduct.chargesNeeded, total, 'Aqueduct Hard\'s "all"');
    says(hard.summary, `takes all ${word(total)} charges`, 'Aqueduct Hard');
    says(hard.summary, `${word(reinforcementsOf(hard.rules, 'aqueduct'))} squads come down the road`, 'Aqueduct Hard');
    says(hard.summary, `waits ${word(hard.rules.exfil.openFor)} turns, not ${word((await played('aqueduct')).rules.exfil.openFor)}`, 'Aqueduct Hard');
  }],

  ['the heavy water plant\'s lines quote its charges, squads and bonus', async () => {
    const easy = await played('gunnerside', 'easy');
    const normal = await played('gunnerside');
    const hard = await played('gunnerside', 'hard');
    says(easy.summary, `takes ${word(easy.rules.objectives.cellHall.chargesNeeded)} charges, and no squad`, 'Gunnerside Easy');
    equal(reinforcementsOf(easy.rules, 'cellHall'), 0, 'Gunnerside Easy\'s "no squad"');
    says(hard.summary, `${word(reinforcementsOf(hard.rules, 'cellHall'))} squads come up the road`, 'Gunnerside Hard');
    // "the biggest bonus of any mission".
    says(normal.mission.words.cleanOrders, 'the biggest bonus of any mission', 'Gunnerside\'s orders');
    for (const id of ['france', 'airfield', 'aqueduct']) {
      assert(normal.rules.scoring.clean > (await played(id)).rules.scoring.clean, `Gunnerside's clean run must beat ${id}'s`);
    }
    // "the whole garrison hears it", from anywhere a shot can be fired, at any state.
    const cells = [];
    forEachCell(normal.map, (q, r) => { if (isInPlay(normal.map, q, r)) cells.push({ q, r }); });
    for (const enemy of normal.state.enemies) {
      for (const cell of cells) assert(hexDistance(enemy, cell) <= normal.rules.noise.gunfire, `the ${enemy.label} out of earshot of a shot at ${cell.q},${cell.r}`);
    }
  }],

  ['the lessons quote the rules\' numbers', async () => {
    const { rules: r, map } = await played('training');
    const words = JSON.stringify((await loadJson('data/lessons-training.json')).lessons);
    const a = r.alert;
    const ground = map.terrain;
    const bang = r.objectives.bridge.alert;
    const cool = -1; // Cool Head, data/traits.json; held below.
    equal((await loadJson('data/traits.json')).traits['cool-head'].modifier.value, cool, 'Cool Head');
    equal(a.spotted, a.stone, 'a man seen and a stone, said together');
    equal(a.spotted, a.parachuteFound, 'a man seen and a parachute, said together');
    equal(a.spotted, a.bodyFound, 'a man seen and a body, said together');
    const claims = [
      `A man seen adds ${a.spotted}, a parachute found ${a.parachuteFound}, gunfire ${a.gunfire}, an explosion ${bang}.`,
      `It costs ${r.actions.packParachute.apCost} AP.`,
      `Open grass costs ${ground.field.moveCost} AP a hex`,
      `A hedge is ${ground.hedgerow.moveCost} AP a hex`,
      `he has ${r.roles.sapper.actionPoints} each turn`,
      `He is a scout, with ${r.roles.scout.actionPoints} AP.`,
      `A wood is Move ${ground.wood.moveCost}, which is ${ground.wood.moveCost} AP a hex, and ${ground.wood.cover} cover`,
      `Marsh is Move ${ground.marsh.moveCost} and only ${ground.marsh.cover} cover`,
      `Grass and road are ${ground.track.moveCost} AP a hex`,
      `at ${r.detection.threshold} he is spotted`,
      `A hedge is ${ground.hedgerow.cover} cover and takes ${r.detection.cover[ground.hedgerow.cover]} dots off`,
      `${r.actions.hide.apCost} AP, and it ends his turn`,
      `up to ${map.enemyTypes.patrol.visionRadius} hexes`,
      `The stone cost ${r.actions.throwStone.apCost} AP and added ${a.stone} to the alert. Every sentry within ${r.noise.stone} hexes of where it landed`,
      `A stone can be thrown up to ${r.actions.throwStone.range} hexes`,
      `He can fire at an enemy within ${r.roles.gunner.spotRadius} hexes`,
      `It costs ${r.actions.suppress.apCost} AP.`,
      `It was gunfire: ${a.gunfire} alert (${a.gunfire + cool} from Speers, whose skill is a Cool Head), and patrols within ${r.noise.gunfire} hexes`,
      `a kill costs ${r.actions.kill.apCost}`,
      `heard only ${r.noise.silenced} hexes away, ${a.silenced} alert (none from Speers)`,
      `It was gunfire, so ${a.gunfire} alert.`,
      `Passing a charge costs ${r.actions.passCharge.apCost} AP`,
      `It costs ${r.actions.pickUpCharge.apCost} AP.`,
      `a body the garrison finds adds ${a.bodyFound} to the alert`,
      `An explosion is heard ${r.noise.explosion} hexes off and adds ${bang} to the alert`,
      `how far his orders carry: ${r.command.radius} hexes. When a turn starts, a man inside it has ${r.command.bonusActionPoints} AP more, and a man beside Dutch ${r.command.closeBonusActionPoints} more`,
      `Suspicious from ${a.states[1].from}, Alert from ${a.states[2].from}, Alarmed from ${a.states[3].from}`,
      `A Suspicious garrison sees ${a.states[1].visionBonus} hex further`,
      `a stone: ${a.stone} each. Gunfire ${a.gunfire}. An explosion ${bang}`,
      `After ${a.quietTurnsToDecay} turns with nothing raised`,
      `A wounded man has ${r.combat.woundedActionPoints} AP a turn`,
      `It costs any other man ${r.charges.placeApCost}.`,
    ];
    for (const claim of claims) says(words, claim, 'The course');
    equal(a.silenced + cool, 0, 'the lesson\'s "none from Speers"');
    equal(r.combat.hitsToKill, 2, 'the course\'s "a second hit kills him"');
  }],

  ['how to play and the counter key quote the rules\' numbers', async () => {
    const { rules, map } = await played('france');
    const help = JSON.stringify((await loadJson('data/help.json')).pages);
    says(help, `${map.terrain.wood.moveCost} AP a hex`, 'How to play');
    says(await source('src/render/board.js'), `'${rules.combat.woundedActionPoints} AP; killed if hit again'`, 'The counter key');
    equal(rules.combat.hitsToKill, 2, 'the counter key\'s "killed if hit again"');
  }],

  ['the orders\' bands and the two dawns in the spec are the data\'s', async () => {
    const france = await played('france');
    const airfield = await played('airfield');
    const winning = await source('WINNING.md');
    const [, a, b, c] = france.mission.ratings.map((band) => band.from);
    says(winning.replace(/\s+/g, ' '), `France: under ${a} SCRAPED HOME, ${a} A GOOD NIGHT'S WORK, ${b} MENTIONED IN DESPATCHES, ${c} ONE FOR THE ANNUAL`, 'WINNING.md');
    says(winning, `the airfield: ${airfield.mission.ratings[1].from}, ${airfield.mission.ratings[2].from} and ${airfield.mission.ratings[3].from}`, 'WINNING.md');
    const turns = await source('TURNS.md');
    says(turns, `**turn ${france.rules.turnLimit}** in France, turn ${airfield.rules.turnLimit} on the airfield`, 'TURNS.md');
  }],

  ['a run said to be the longest walk is the longest', async () => {
    const places = {
      france: { bridge: (s) => s.objectives.find((o) => o.primary).chargeHexes },
      airfield: { aircraft: (s) => s.objectives.filter((o) => o.kind === 'aircraft').flatMap((o) => o.chargeHexes) },
      aqueduct: { boat: (s, map) => map.exfil },
      gunnerside: {},
    };
    let found = 0;
    for (const [id, targets] of Object.entries(places)) {
      const { state, map } = await played(id);
      for (const run of map.dropRuns) {
        const said = run.description.match(/longest walk to the (\w+)/i)?.[1];
        if (!said) continue;
        found++;
        const hexes = targets[said](state, map).map((h) => (Array.isArray(h) ? { q: h[0], r: h[1] } : h));
        for (const other of map.dropRuns) assert(walk(map, run, hexes) >= walk(map, other, hexes), `${id}: the ${run.label} is said to be the longest walk to the ${said}, but the ${other.label} is longer`);
      }
    }
    assert(found > 0, 'no run says it any more: take this test out');
  }],

  ['what a hard night\'s boat, prints and reserve are said to do is what they do', async () => {
    const hard = await played('aqueduct', 'hard');
    const main = await source('src/main.js');
    // The signal card's "Unsignalled…" line: the boat stays openFor turns, so it can leave before the turn limit.
    equal(lastTurn(hard.state, hard.rules), hard.rules.exfil.opensTurn + hard.rules.exfil.openFor - 1, 'Aqueduct Hard\'s last turn');
    assert(lastTurn(hard.state, hard.rules) < hard.rules.turnLimit, 'Aqueduct Hard\'s boat leaves before the turn limit');
    says(main, 'leaves at the end of turn ${lastTurn(state, rules)}. Once sent', 'The signal card');
    // Prints are found where an enemy looks, not beside it (DROP.md, M59b).
    assert(!main.includes('on or next to any of them'), 'a print\'s hover says prints are found beside an enemy');
    assert((await played('gunnerside')).rules.tracks.findRange >= 1, 'prints need a findRange');
    // The aqueduct's reserve can be killed, so the rollovers do not say it cannot.
    equal(reserveWords(hard.map.enemyTypes), '', 'the aqueduct\'s reserve');
    equal(reserveWords((await played('france')).map.enemyTypes), 'The reserve squad cannot be killed. ', 'France\'s reserve');
  }],

  ['every key the game answers to is in TURNS.md and KEYBOARD, and each action wears its key', async () => {
    const main = await source('src/main.js');
    const ui = await source('src/render/ui.js');
    const turns = await source('TURNS.md');
    const handler = main.slice(main.indexOf('function handleKey(event)'), main.indexOf('// --- the loading page'));
    const answered = new Set([...handler.matchAll(/case '([a-z])':/g)].map((m) => m[1].toUpperCase()));
    answered.add('M');
    const listed = new Set([...ui.slice(ui.indexOf('const KEYS = ['), ui.indexOf('export function renderKeys')).matchAll(/\['([A-Z])', /g)].map((m) => m[1]));
    const specified = new Set([...turns.slice(turns.indexOf('- **Keyboard**')).matchAll(/`([A-Z])`/g)].map((m) => m[1]));
    for (const key of answered) {
      assert(listed.has(key), `${key} works but KEYBOARD does not list it`);
      assert(specified.has(key), `${key} works but TURNS.md does not list it`);
    }
    for (const key of listed) assert(answered.has(key), `KEYBOARD lists ${key}, which does nothing`);
    for (const key of specified) assert(answered.has(key), `TURNS.md lists ${key}, which does nothing`);
    const bound = [...handler.matchAll(/case '[a-z]':\s*case '([A-Z])':\s*handleAction\('(\w+)'\)/g)];
    assert(bound.length >= 10, 'the key handler has changed shape: read this test');
    for (const [, key, id] of bound) {
      if (id !== 'diversion') says(main, `id: '${id}', key: '${key}'`, `The ${id} button`);
    }
  }],

  ['the build is the latest milestone, the one before it, or the next one under way', async () => {
    // MILESTONES.md's rows are not in order, so the latest is worked out, not read off the top.
    const { version } = await loadJson('data/version.json');
    const rank = (id) => {
      const m = /^M(\d+)([a-z]?)$/.exec(id);
      assert(m, `not a milestone: ${id}`);
      return Number(m[1]) * 100 + (m[2] ? m[2].charCodeAt(0) - 96 : 0);
    };
    const rows = (await source('MILESTONES.md')).split('\n').filter((line) => /^\| M\d/.test(line));
    assert(rows.length > 10, 'MILESTONES.md has changed shape: read this test');
    const done = rows.map((row) => Math.max(...[...row.split('|')[1].matchAll(/M\d+[a-z]?/g)].map((m) => rank(m[0])))).sort((a, b) => b - a);
    const built = rank(version);
    const latest = Math.floor(done[0] / 100);
    assert(built >= done[1], `data/version.json says ${version}, older than the last two rows of MILESTONES.md`);
    assert(Math.floor(built / 100) <= latest + 1, `data/version.json says ${version}, past the milestone after the latest row`);
  }],
];
