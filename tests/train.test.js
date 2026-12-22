// The goods train (M34, SPEC.md §7): scenery with a timetable, and the score
// for dropping the Rail Bridge under it. Runs against the real data files.

import { loadJson, loadMap } from '../src/map.js';
import { missionById, missionEnemyTypes, missionRules, validateMissions } from '../src/missions.js';
import { runFusePhase } from '../src/sabotage.js';
import { scoreOf } from '../src/scoring.js';
import { createInitialState } from '../src/state.js';
import { railwayLine, trainAt, trainCaught, trainEvents, trainTimetable } from '../src/train.js';
import { validateTraits } from '../src/traits.js';
import { railPoint, trainJourney, turnTo } from '../src/render/board.js';
import { TRAIN } from '../src/render/theme.js';
import { hintsFor } from '../src/hints.js';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function equal(actual, expected, message) {
  if (actual !== expected) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

async function load(id) {
  const json = validateMissions(await loadJson('data/missions.json'));
  const mission = missionById(json, id);
  const map = await loadMap(mission.map, undefined, undefined, (types) => missionEnemyTypes(mission, types));
  const rules = missionRules(mission, await loadJson('data/rules.json'));
  const traits = validateTraits(await loadJson('data/traits.json'));
  const state = { ...createInitialState(await loadJson(mission.roster), traits, rules, map, 1), phase: 'play' };
  return { map, rules, state };
}
// The mission at the start of `turn`, the bridge down on `down` (or standing).
const at = (state, turn, down = null) => ({
  ...state, turn,
  objectives: state.objectives.map((o) => (o.kind === 'bridge' && down !== null ? { ...o, destroyed: true, downTurn: down } : o)),
});
const heads = (state, rules, map, turns, down) => turns.map((t) => { const tr = trainAt(at(state, t, down), rules, map); return tr ? `${tr.status[0]}${tr.head}` : '-'; }).join(' ');

export default [
  ['France has a goods train on the Rail Bridge in turn 10 (M37; 17 from M34b, 14 at first); the airfield has none', async () => {
    const { rules, state, map } = await load('france');
    equal(rules.train.turn, 10, 'turn 10');
    equal(rules.train.score, 5, 'five points');
    equal(rules.train.window, 1, 'within a turn');
    const table = trainTimetable(state, rules, map);
    equal(railwayLine(map).length, 18, 'the line runs the width of the board');
    equal(`${table.first}-${table.last}`, '11-13', 'the bridge is three hexes of it');
    equal(table.crossing, 12, 'the engine is mid-bridge when it is on it');
    const airfield = await load('airfield');
    equal(airfield.rules.train, null, 'no train on the airfield');
    equal(trainAt(airfield.state, airfield.rules, airfield.map), null, 'and none on its board');
    equal((await loadJson('data/rules.json')).train, null, 'none unless a mission gives one');
  }],

  ['it comes on from the west three turns before, is on the bridge after the garrison\'s turn 10, and is gone two turns later', async () => {
    const { rules, state, map } = await load('france');
    // The board in the player phase of each turn: after the enemy phase of the turn before.
    equal(heads(state, rules, map, [7, 8, 9, 10, 11, 12, 13], null), '- r0 r4 r8 r12 r16 r20'.replace(/\s+/g, ' '), 'four hexes a turn');
    const coming = trainAt(at(state, 8), rules, map);
    equal(`${coming.cars[0].q},${coming.cars[0].r}`, '-2,5', 'first seen on the west edge, a row above the fuel dump (M49b)');
    equal(trainAt(at(state, 11), rules, map).cars.length, 5, 'five cars long');
    assert(trainAt(at(state, 12), rules, map).cars.some((c) => c.index === 12), 'its tail still on the bridge a turn after');
    equal(trainAt(at(state, 14), rules, map), null, 'gone from the board by turn 14');
  }],

  ['the bridge down within a turn of it wrecks it and pays 5; earlier it stops short, even if it had not set out; later it has gone by', async () => {
    const { rules, state, map } = await load('france');
    for (const [down, caught] of [[2, false], [8, false], [9, true], [10, true], [11, true], [12, false]]) {
      equal(trainCaught(at(state, 20, down), rules), caught, `down on turn ${down}`);
      const line = scoreOf(at(state, 20, down), rules).lines.find((l) => l.label.includes('wrecked'));
      equal(line?.points ?? 0, caught ? 5 : 0, `scored, down on turn ${down}`);
    }
    equal(trainCaught(at(state, 20), rules), false, 'a bridge still standing catches nothing');
    // Down on 9, ahead of it: it runs on into the gap in the garrison's turn 10.
    equal(heads(state, rules, map, [10, 11, 12, 13], 9), 'r8 w11 w11 w11', 'into the gap');
    // Down on 10, under it; on 11, under its tail.
    equal(heads(state, rules, map, [11, 12, 13], 10), 'w12 w12 w12', 'down with it');
    equal(heads(state, rules, map, [12, 13], 11), 'w16 w16', 'its tail');
    // Down on 8, with the train already on the map: it stops at the west bank.
    equal(heads(state, rules, map, [9, 10, 11, 13], 8), 'h4 h8 h10 h10', 'stops short');
    // Down on 2, before it set out: it comes all the same, and stops short (M49b).
    equal(heads(state, rules, map, [7, 8, 9, 10, 13], 2), '- h0 h4 h8 h10', 'down before it set out: it comes, and stops short');
  }],

  ['a bridge damaged, not down, stops it short and pays nothing; the rest of it down inside the window still wrecks it (I5)', async () => {
    const { rules, state, map } = await load('france');
    // The board in the player phase of `turn`: a charge gone off on `hurt`, the rest on `down` (or not at all).
    const board = (turn, hurt, down = null) => {
      const s = at(state, turn, down !== null && down < turn ? down : null);
      return { ...s, objectives: s.objectives.map((o) => (o.kind === 'bridge' && hurt < turn ? { ...o, detonated: o.destroyed ? 2 : 1, damagedTurn: hurt } : o)) };
    };
    const run = (turns, hurt, down) => turns.map((t) => { const tr = trainAt(board(t, hurt, down), rules, map); return tr ? `${tr.status[0]}${tr.head}` : '-'; }).join(' ');
    const paid = (hurt, down) => scoreOf(board(20, hurt, down), rules).lines.find((l) => l.label.includes('wrecked'))?.points ?? 0;
    const said = (turn, hurt, down) => trainEvents(board(turn, hurt, down), board(turn + 1, hurt, down), rules, map).map((e) => `${e.what}${e.damaged ? ' damaged' : ''}`).join();

    // Damaged while it is short of the bridge, on the board or not yet: it stops a hex short, and stays.
    for (const hurt of [2, 8, 9]) {
      equal(run([10, 11, 12, 15], hurt), 'h8 h10 h10 h10', `damaged on ${hurt}`);
      equal(paid(hurt), 0, `and pays nothing, damaged on ${hurt}`);
    }
    equal(said(7, 2), 'comesShort damaged', 'it comes on to stop short');
    equal(said(10, 8), 'halts damaged', 'and stops, the bridge damaged');
    equal(said(11, 8), '', 'and says so once');

    // Damaged with the engine on it, or across: it runs on.
    equal(run([11, 12, 13], 10), 'r12 r16 r20', 'damaged under it');
    equal(run([12, 13], 11), 'r16 r20', 'damaged behind it');
    equal(said(10, 10), 'crosses', 'it is said to be on the bridge');
    equal(run([11, 12, 13], 10, 11), 'r12 w16 w16', 'and the rest goes under its tail');
    equal(paid(10, 11), 5, 'which pays');

    // Damaged, then down inside the window: wrecked, and pays.
    equal(run([10, 11, 12], 8, 9), 'r8 w11 w11', 'down before it has pulled up: into the gap');
    equal(said(10, 8, 9), 'wrecked', 'and goes down with it');
    for (const down of [10, 11]) {
      equal(run([11, 12, 13], 8, down), down === 10 ? 'w10 w10 w10' : 'h10 w10 w10', `down on ${down}: thrown off the line where it stands`);
      equal(said(down, 8, down), 'wrecked damaged', 'standing short of it');
    }
    for (const down of [9, 10, 11]) equal(paid(8, down), 5, `pays, down on ${down}`);

    // Damaged, then down too late, or too early: it stands where it stopped.
    equal(run([12, 13, 14, 16], 8, 12), 'h10 h10 h10 h10', 'down after the window');
    equal(paid(8, 12), 0, 'which pays nothing');
    equal(run([9, 10, 11, 14], 5, 7), 'h4 h8 h10 h10', 'down before it');
    equal(paid(5, 7), 0, 'nor does that');
  }],

  ['a first charge gone off is kept with its turn, once, and not where the target goes at once (I5)', async () => {
    const { rules, state } = await load('france');
    const bridge = state.objectives.find((o) => o.kind === 'bridge');
    const charge = (i) => ({ objectiveId: 'bridge', q: bridge.chargeHexes[i].q, r: bridge.chargeHexes[i].r, fuse: 1 });
    const blown = (s, turn, ...charges) => runFusePhase({ ...s, turn, charges }, rules).state;
    const of = (s) => s.objectives.find((o) => o.kind === 'bridge');
    const one = blown(state, 6, charge(0));
    equal(`${of(one).destroyed} ${of(one).damagedTurn} ${of(one).downTurn}`, 'false 6 undefined', 'damaged on 6');
    equal(of(blown(one, 7)).damagedTurn, 6, 'and still 6 a turn later');
    equal(`${of(blown(one, 10, charge(1))).damagedTurn} ${of(blown(one, 10, charge(1))).downTurn}`, '6 10', 'down on 10');
    equal(of(blown(state, 9, charge(0), charge(1))).damagedTurn, undefined, 'both at once: never damaged');
  }],

  ['the turn card says a damaged bridge is still worth finishing for the train (I5)', async () => {
    const { rules, state } = await load('france');
    const hurt = (turn) => { const s = at(state, turn); return { ...s, parachutes: [], objectives: s.objectives.map((o) => (o.kind === 'bridge' ? { ...o, detonated: 1, damagedTurn: 4 } : o)) }; };
    assert(hintsFor(hurt(5), rules, {}, 10).some((h) => h.includes('will stop short of the damaged Rail Bridge. Charges set on turns 7 to 9 still wreck it')), 'before');
    assert(hintsFor(hurt(8), rules, {}, 10)[0].includes('goes off on turn 10, and still wrecks the goods train'), 'in the window');
  }],

  ['the turn report says it comes, crosses, stops or is wrecked; the turn card says when to set the charges', async () => {
    const { rules, state, map } = await load('france');
    const what = (turn, downBefore, downNow) => trainEvents(at(state, turn, downBefore), at(state, turn + 1, downNow ?? downBefore), rules, map).map((e) => e.what).join();
    equal(what(7), 'comes', 'it comes on in the garrison\'s turn 7');
    equal(what(8), '', 'nothing to say while it runs');
    equal(what(10), 'crosses', 'on the bridge in turn 10');
    equal(what(10, null, 10), 'wrecked', 'down under it');
    equal(what(10, 9), 'wrecked', 'into the gap');
    equal(what(8, null, 8), '', 'nothing yet when the bridge goes early: it is still coming');
    equal(what(10, 8), 'halts', 'it stops at the gap');
    equal(what(11, 8), '', 'and says so once');
    equal(what(7, 2), 'comesShort', 'down before it set out: it comes on, to stop short');
    equal(what(10, 2), 'halts', 'and stops at the gap');
    equal(trainEvents(at(state, 5), at(state, 6), { ...rules, train: null }, map).length, 0, 'no train, no lines');

    const early = hintsFor({ ...at(state, 5), parachutes: [] }, rules, {}, 10);
    assert(early.some((h) => h.includes('Charges set on turns 7 to 9')), `before: ${early.join(' | ')}`);
    const due = hintsFor({ ...at(state, 8), parachutes: [] }, rules, {}, 10);
    assert(due[0].includes('this turn goes off on turn 10'), `in the window it is said first: ${due[0]}`);
    const late = hintsFor({ ...at(state, 11), parachutes: [] }, rules, {}, 10);
    assert(!late.some((h) => h.toLowerCase().includes('goods train')), 'nothing once it cannot be caught');
  }],
  ['it runs to its new place between turns: on from off the board, a hex a step, and off the far edge (M35)', async () => {
    const { rules, state, map } = await load('france');
    const line = railwayLine(map);
    const view = (turn) => ({ ...trainAt(at(state, turn), rules, map), line, speed: rules.train.speed, length: rules.train.length });
    const step = map.hexSize * Math.sqrt(3);

    // A place past the line's end is carried straight on, a hex a step, and is not on the board.
    const first = railPoint(map, line, 0), before = railPoint(map, line, -2), past = railPoint(map, line, line.length + 1);
    assert(first.on && !before.on && !past.on, 'only the line itself is on the board');
    assert(Math.abs(first.x - before.x - 2 * step) < 1e-6 && Math.abs(first.y - before.y) < 1e-6, 'two hexes back along the line');
    assert(Math.abs(past.x - railPoint(map, line, line.length - 1).x - 2 * step) < 1e-6, 'two hexes on past its end');

    // Coming on: the engine alone reaches the board, from four hexes off it.
    const coming = trainJourney(map, view(8), view(8).head - rules.train.speed);
    equal(coming.ms, rules.train.speed * TRAIN.msPerHex, 'four hexes at its pace');
    equal(coming.cars.length, rules.train.length, 'every car has a way');
    equal(coming.cars[0].path.map((p) => (p.on ? 'x' : '.')).join(''), '....x', 'the engine comes on at the last step');
    assert(coming.cars.slice(1).every((c) => c.path.every((p) => !p.on)), 'its wagons are still off the board');

    // Running: every car a hex a step, ending where the turn has put it.
    const running = trainJourney(map, view(10), view(9).head);
    for (const car of running.cars) {
      equal(car.path.length, rules.train.speed + 1, 'a step a hex');
      const end = railPoint(map, line, car.index);
      assert(Math.abs(car.path.at(-1).x - end.x) < 1e-6, 'ends on its hex');
      // A hex a step, eastward, down a row once past the fuel dump (M49b):
      // near enough evenly, as the line eases down over a few hexes (M49c).
      assert(car.path.every((p, i) => i === 0 || (Math.abs(Math.hypot(p.x - car.path[i - 1].x, p.y - car.path[i - 1].y) - step) < 0.15 * step && p.x > car.path[i - 1].x)), 'evenly, eastward');
      assert(car.path.every((p, i) => i === 0 || p.y >= car.path[i - 1].y - 1e-6), 'never climbing');
    }

    // Going: on turn 13 its last two wagons are still on the board, the rest gone off the edge.
    const going = trainJourney(map, view(13), view(12).head);
    equal(going.cars.map((c) => (c.path.at(-1).on ? 'x' : '.')).join(''), '...xx', 'the engine and two wagons have left');
    // It has not moved: no journey.
    equal(trainJourney(map, view(10), view(10).head).ms, 0, 'standing still takes no time');
  }],

  ['each car turns with the line as it runs, so none slides sideways round the bend (M55b)', async () => {
    const { rules, state, map } = await load('france');
    const line = railwayLine(map);
    const view = (turn) => ({ ...trainAt(at(state, turn), rules, map), line, speed: rules.train.speed, length: rules.train.length });
    const angle = (p) => Math.atan2(p.along.y, p.along.x) * 180 / Math.PI;
    let bent = 0;
    for (const turn of [9, 10, 11]) {
      for (const car of trainJourney(map, view(turn), view(turn - 1).head).cars) {
        const lie = angle(car.path.at(-1));
        // Where it stops it needs no turn; everywhere else it lies along the line.
        assert(Math.abs(turnTo(lie, car.path.at(-1))) < 1e-6, 'no turn where it stops');
        for (const p of car.path) {
          assert(Math.abs(lie + turnTo(lie, p) - angle(p)) < 1e-6, 'lies along the line');
          if (Math.abs(turnTo(lie, p)) > 5) bent++;
        }
      }
    }
    assert(bent > 0, 'some car turns through the bend past the fuel dump');
    // The short way round.
    equal(turnTo(170, { along: { x: -1, y: -0.1 } }).toFixed(1), '15.7', 'across 180 the short way');
  }],
];
