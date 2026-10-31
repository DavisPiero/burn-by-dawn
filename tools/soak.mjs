// Soak test for BURN BY DAWN. A developer tool like balance-bot.mjs: the game
// never loads it, and it needs nothing but Node. Where the bot plays sensibly,
// this one plays to break things: whole games of random legal actions, odd ones
// included, through the game's own pure rule functions, checking after every
// action that nothing has gone wrong.
//
//   node tools/soak.mjs [games=5] [options]
//
//   games             games for each mission × level × drop run, and each lesson
//   --mission=a,b     only these missions (default: every playable one)
//   --level=a,b       only these levels (default: every level)
//   --run=a,b         only these drop runs
//   --seed=N          first seed (default 1); a batch's seeds run on from it
//   --lessons=0       leave the lessons out
//   --out=file.json   write every kind of failure, with its action list
//   --shrink          cut each failure's action list down before reporting it
//   --replay=file     replay the failures in a file written by --out, one by one
//   --quiet           the summary only, no coverage table
//   --strict          fail on what is `known` below, not only count it
//
// WHAT IT PLAYS. Each game has a temper, drawn from its seed: how soon it ends
// a turn, how keen it is to go out, whether its men head for the job or wander.
// Each decision picks a man, then a kind of action, then one of that man's legal
// ones of that kind, so a rare action is tried as often as a common one. Kinds
// are the actions of SPEC.md §4: move, go out, hide, hold, suppress or return
// fire, kill, knife, stone, stabilise, pick up, pass, set a charge with any
// pencil, cut, swim, pack, board, signal, the diversion, undo, end turn. Undo
// is main.js's: a stack of the states before each action, `undo.steps` deep.
//
// WHAT IT CHECKS, after every action (see `invariants`): no exception; every
// number finite and nothing undefined; AP in range; no two things on one hex;
// everyone on ground he can stand on; charges conserved; alert in range;
// objectives, bodies and fuses consistent; the mission settled when it should
// be and over by its last turn; a man never cut off from the way out. Each state
// is deep-frozen before anything reads it, so a rule that changes what it was
// given throws (hard rule 7); the phases of a turn are run one by one on frozen
// states too, since a whole turn only freezes its outside. Math.random and the
// clock throw while games play (hard rule 4), and the source is scanned for
// them. A check and its action must agree: a refused action hands back the
// same state, an allowed one another (`probe`). Readers (hints, cues, the danger
// wash, the turn log's words) run on the frozen states too, and what the page
// promises is held to: the danger wash, the crosshair, Hide's red button and the
// blast warning must say what the detection check and the fuses then do. Every
// game is played again from its action list and must end identical.
//
// A failure ends that game and is reported once per kind, with its mission,
// level, run, seed and action list. A failing soak exits 1.

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
globalThis.fetch = async (url) => {
  const text = readFileSync(join(REPO, String(url)), 'utf8');
  return { ok: true, json: async () => JSON.parse(text), text: async () => text };
};
const mod = (p) => import(pathToFileURL(join(REPO, p)).href);
const S = await mod('src/state.js');
const U = await mod('src/units.js');
const E = await mod('src/enemy.js');
const M = await mod('src/map.js');
const SB = await mod('src/sabotage.js');
const T = await mod('src/traits.js');
const D = await mod('src/difficulty.js');
const H = await mod('src/hex.js');
const MI = await mod('src/missions.js');
const TR = await mod('src/tracks.js');
const L = await mod('src/lessons.js');
const SC = await mod('src/scoring.js');
const SI = await mod('src/sight.js');
const CU = await mod('src/cues.js');
const HI = await mod('src/hints.js');
const P = await mod('src/panels.js');
const BO = await mod('src/boat.js');
const TN = await mod('src/train.js');
const UI = await mod('src/render/ui.js');
const { createRng } = await mod('src/rng.js');

const frozen = new WeakSet(); // what deepFreeze has done already: states share most of themselves

// --- options ---------------------------------------------------------------------

const argv = process.argv.slice(2);
const flag = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const list = (name) => flag(name)?.split(',') ?? null;
const GAMES = Number(argv.find((a) => !a.startsWith('--')) ?? 5);
const FIRST_SEED = Number(flag('seed') ?? 1);
const LESSONS = flag('lessons') !== '0';
const SHRINK = argv.includes('--shrink');
const QUIET = argv.includes('--quiet');
const STRICT = argv.includes('--strict');
const LESSON_TURNS = 8; // a lesson's exercise never settles, so it is played this far
const MAX_ACTIONS_A_TURN = 40;

// --- the worlds: a mission at a level, as the game builds it ----------------------

const missionsJson = MI.validateMissions(await M.loadJson('data/missions.json'));
const rulesJson = await M.loadJson('data/rules.json');
const difficultyJson = await M.loadJson('data/difficulty.json');
const traits = deepFreeze(T.validateTraits(await M.loadJson('data/traits.json')));

// A ghost game is played with the detection threshold out of reach: nobody is
// ever spotted, so the stick lives to reach what random men seldom do (the job
// done, the boat, chains of blasts, a way out left to the last turn). Balance
// says nothing here: only that the rules hold up on that ground too.
async function buildWorld(missionId, levelId, ghost) {
  const mission = MI.missionById(missionsJson, missionId);
  const loadedMap = await M.loadMap(mission.map, undefined, undefined, (types) => MI.missionEnemyTypes(mission, types));
  const loadedRules = MI.missionRules(mission, rulesJson);
  const difficulty = MI.missionLevels(mission, D.validateDifficulty(difficultyJson, loadedRules, { types: loadedMap.enemyTypes }), loadedRules, loadedMap.enemyTypes);
  const { rules, map } = D.applyDifficulty(D.levelById(difficulty, levelId), loadedRules, loadedMap);
  const roster = MI.missionRoster(mission, await M.loadJson(mission.roster));
  const words = mission.words ?? {};
  const played = ghost ? { ...rules, detection: { ...rules.detection, threshold: 999 } } : rules;
  return { mission, missionId, levelId, ghost, rules: deepFreeze(played), map: deepFreeze(map), roster: deepFreeze(roster), words };
}

const worlds = new Map();
async function world(missionId, levelId, ghost = false) {
  const key = `${missionId}/${levelId}/${ghost}`;
  if (!worlds.has(key)) worlds.set(key, await buildWorld(missionId, levelId, ghost));
  return worlds.get(key);
}

const effective = (w, s) => deepFreeze(SB.effectiveMap(w.map, s.objectives, w.rules, s));

// --- deep freeze, with the number check on the way down ---------------------------

/** Freeze everything under `value`, once an object, and say if a number is not one. */
function deepFreeze(value, path = 'state', fault = null) {
  if (value === null || typeof value !== 'object' || frozen.has(value)) return value;
  frozen.add(value);
  if (value instanceof Map || value instanceof Set) return value;
  for (const key of Object.keys(value)) {
    const v = value[key];
    if (fault) {
      if (typeof v === 'number' && !Number.isFinite(v)) fault(`${path}.${key} is ${v}`);
      if (v === undefined) fault(`${path}.${key} is undefined`);
    }
    deepFreeze(v, fault ? `${path}.${key}` : path, fault);
  }
  return Object.freeze(value);
}

class Broken extends Error {
  constructor(invariant, message) {
    super(message);
    this.invariant = invariant;
  }
}
const broken = (invariant, message) => { throw new Broken(invariant, message); };
const must = (ok, invariant, message) => { if (!ok) broken(invariant, typeof message === 'function' ? message() : message); };

const freezeState = (state) => deepFreeze(state, 'state', (m) => broken('finite', m));

// --- actions: one description, applied the way main.js applies it -----------------

const eff = (g) => effective(g.w, g.state);

/** The state an action leaves, before settleMission; `s` itself if it does nothing. */
function attempt(w, s, map, a) {
  const { rules } = w;
  switch (a.a) {
    case 'move': {
      const unit = U.unitById(s.units, a.u);
      const plan = unit && U.planMove(map, s.units, unit, { q: a.q, r: a.r }, rules, s.enemies);
      return plan?.affordable ? S.moveUnit(s, a.u, plan, w.map, rules) : s;
    }
    case 'hide': return S.hideUnit(s, a.u, rules);
    case 'hold': return S.holdUnit(s, a.u);
    case 'suppress': return S.suppressEnemy(s, a.u, a.e, map, rules);
    case 'kill': return S.killEnemy(s, a.u, a.e, map, rules);
    case 'knife': return S.knifeEnemy(s, a.u, a.e, rules);
    case 'stone': return S.throwStone(s, a.u, { q: a.q, r: a.r }, map, rules);
    case 'stabilise': return S.stabiliseUnit(s, a.u, a.to);
    case 'pickUp': return S.pickUpCharge(s, a.u, rules);
    case 'pass': return S.passCharge(s, a.u, a.to, rules);
    case 'place': return S.placeCharge(s, a.u, rules, a.fuse ?? undefined);
    case 'cut': return S.cutLine(s, a.u, rules);
    case 'swim': return S.swimAcross(s, a.u, { q: a.q, r: a.r }, map, rules);
    case 'pack': return S.packParachute(s, a.u, rules);
    case 'board': return S.boardBoat(s, a.u, rules, w.map);
    case 'signal': return S.signalBoat(s, a.u, rules, w.map);
    case 'diversion': return S.callDiversion(s, rules);
    default: throw new Error(`no such action ${a.a}`);
  }
}

/** Does the action's own check allow it, as the buttons ask? */
function allowed(w, s, map, a) {
  const { rules } = w;
  const u = U.unitById(s.units, a.u);
  const e = s.enemies.find((x) => x.id === a.e);
  const to = U.unitById(s.units, a.to);
  switch (a.a) {
    case 'hide': return U.checkHide(u, rules).ok;
    case 'suppress': return U.checkSuppress(map, u, e, rules).ok;
    case 'kill': return U.checkKill(map, u, e, rules).ok;
    case 'knife': return U.checkKnife(u, e, rules).ok;
    case 'stone': return U.checkThrowStone(map, u, { q: a.q, r: a.r }, rules).ok;
    case 'stabilise': return U.checkStabilise(u, to).ok;
    case 'pickUp': return U.checkPickUpCharge(s.droppedCharges, u, rules).ok;
    case 'pass': return U.checkPassCharge(u, to, rules).ok;
    case 'place': return SB.checkPlaceCharge(s, u, rules, a.fuse ?? undefined).ok;
    case 'cut': return SB.checkCutLine(s, u, rules).ok;
    case 'swim': return SB.checkSwim(map, s, u, { q: a.q, r: a.r }, rules).ok;
    case 'pack': return U.checkPackParachute(s.parachutes, u, rules).ok;
    case 'board': return SB.checkBoardBoat(s, u, rules, w.map).ok;
    case 'signal': return SB.checkSignalBoat(s, u, rules, w.map).ok;
    case 'diversion': return S.checkDiversion(s, rules).ok;
    default: throw new Error(`no check for ${a.a}`);
  }
}

// The game in hand, whose actions a failure reports: `play` throws before it returns it.
let lastGame = null;

// A new game's bookkeeping: `spent` is the charges that have gone off, `undo` main.js's stack.
function newGame(w, spec) {
  UI.useMissionWords(w.words);
  let state = S.createInitialState(w.roster, traits, w.rules, w.map, spec.seed);
  let lessonLand = null;
  if (spec.lesson) {
    const lesson = w.lessons.find((l) => l.id === spec.lesson);
    state = L.lessonStart(state, lesson, w.map, w.rules);
    lessonLand = L.lessonLandings(lesson);
    if (state.phase === 'drop') state = S.jump(S.chooseDropRun(state, w.map, lesson.start.drop.run), w.map, w.rules, lessonLand);
  } else {
    must(S.endTurn(freezeState(state), w.rules, w.map) === state, 'drop', 'a turn ended before the drop');
    must(S.jump(state, w.map, w.rules) === state, 'drop', 'a jump with no run chosen went ahead');
    must(S.chooseDropRun(state, w.map, 'no-such-run') === state, 'drop', 'an unknown run was chosen');
    state = S.jump(S.chooseDropRun(state, w.map, spec.run), w.map, w.rules);
  }
  const g = { w, spec, state: freezeState(state), undo: [], spent: 0, actions: [], chained: false };
  g.total = chargesFree(g.state) + g.state.charges.length;
  g.posts = new Map(g.state.enemies.map((e) => [e.id, M.hexKey(e.q, e.r)]));
  lastGame = g;
  return g;
}

const chargesFree = (s) => s.units.reduce((n, u) => n + u.charges, 0) + s.droppedCharges.length;

/** Take one action. `check` (false on a replay) runs the invariants round it. */
function step(g, a, check = true) {
  const { w } = g;
  const before = g.state;
  const map = eff(g);
  g.actions.push(a);
  if (a.a === 'undo') {
    // main.js undoLast.
    if (g.undo.length === 0 || before.outcome) return;
    const previous = g.undo.pop();
    g.state = previous.state;
    g.spent = previous.spent;
    g.chained = previous.chained;
    if (check) invariants(g, map);
    return;
  }
  if (a.a === 'endTurn') {
    if (before.outcome) return;
    if (check && !w.rules.mission.exercise) shadowTurn(g, before, map);
    g.undo = [];
    const fuses = before.charges.length;
    g.state = freezeState(S.endTurn(before, w.rules, w.map));
    noteSpent(g, before, fuses);
    if (check) {
      const dawn = S.isDawn(before, w.rules);
      if (!w.rules.mission.exercise) {
        must(g.state.outcome || g.state.turn === before.turn + 1, 'clock', () => `the turn went from ${before.turn} to ${g.state.turn} with no outcome`);
        must(!dawn || g.state.outcome, 'softlock', () => `the last turn (${before.turn}) ended and the mission did not`);
      }
      invariants(g, eff(g));
    }
    return;
  }
  // The selection a click makes first (main.js), so a man leaving with it selected is tried.
  let s = before;
  if (a.u && U.onBoard(U.unitById(s.units, a.u) ?? {})) s = freezeState(S.selectUnit(s, a.u));
  const next = attempt(w, s, map, a);
  if (next === s) {
    const unit = U.unitById(s.units, a.u);
    const staying = a.a === 'move' && unit && unit.q === a.q && unit.r === a.r;
    if (check && !g.lenient && !staying) broken('legal', `${a.a} by ${a.u} was offered and did nothing: ${JSON.stringify(a)}`);
    return;
  }
  freezeState(next);
  if (check) promises(g, s, next, map, a);
  g.undo.push({ state: before, spent: g.spent, chained: g.chained });
  const { steps } = w.rules.undo;
  if (steps !== null && g.undo.length > steps) g.undo = g.undo.slice(-steps);
  const fuses = next.charges.length;
  const free = chargesFree(s);
  g.state = freezeState(S.settleMission(next, w.rules, w.map));
  if (check && a.a !== 'place') must(chargesFree(next) === free, 'charges', () => `${a.a} changed the charges carried or lying from ${free} to ${chargesFree(next)}`);
  noteSpent(g, next, fuses);
  if (check) invariants(g, eff(g));
}

// Charges burning that are no longer burning have gone off, or gone with a
// target set off by its neighbour (the phases change nothing else about them).
function noteSpent(g, from, fuses) {
  const after = g.state;
  const gone = fuses - after.charges.length;
  if (gone > 0) g.spent += gone;
  if (after.report.some((e) => e.setOffBy)) g.chained = true;
  must(chargesFree(after) === chargesFree(from), 'charges', () => `charges carried or lying went from ${chargesFree(from)} to ${chargesFree(after)} in the turn's phases`);
}

/**
 * The phases of a turn one at a time, each given a deep-frozen state, in
 * playOutTurn's order, so a phase that changes the state it was handed throws.
 */
function shadowTurn(g, s, map) {
  const { rules } = g.w;
  const detection = E.runDetection(s, map, rules);
  const detected = freezeState(detection.state);
  const phase = E.runEnemyPhase(detected, map, rules);
  const moved = freezeState(phase.state);
  const fuses = SB.runFusePhase(moved, rules);
  const fused = freezeState(fuses.state);
  const decayed = freezeState(E.decayAlert(fused, rules).state);
  SC.missionCheck(decayed, rules, { dawn: S.isDawn(s, rules) });
  SC.scoreOf(decayed, rules);
  TR.agePrints(decayed.prints ?? [], s.turn, rules);
  TN.trainEvents(s, decayed, rules, g.w.map);
  BO.boatEvents(s, decayed, rules, g.w.map);
  U.fillActionPoints(decayed.units, rules);

  // The crosshair (sight.js firedOn) is who the check then fires on.
  const fired = new Set(detection.events.filter((e) => SHOTS.includes(e.kind)).map((e) => e.unitId));
  const marked = SI.firedOn(map, rules, s);
  must(fired.size === marked.size && [...marked].every((id) => fired.has(id)), 'forecast', () => `the crosshair marks ${[...marked].join(' ') || 'nobody'}, and fire came on ${[...fired].join(' ') || 'nobody'}`);

  // The blast warning (blastHexesThisTurn) is who the fuses then catch.
  const blasts = SB.blastHexesThisTurn(s, rules);
  const warned = moved.units.filter((u) => U.onBoard(u) && SB.blastEffect(blasts, u)).map((u) => u.id);
  const caught = fuses.events.filter((e) => e.kind === 'blastKilled' || e.kind === 'blastWounded').map((e) => e.unitId);
  must(caught.every((id) => warned.includes(id)), 'forecast', () => `the blast caught ${caught.join(' ')}, and the warning named ${warned.join(' ') || 'nobody'}`);
  // Too wide a warning only where a setter and a target it would set off go in
  // one phase: the target's own charges may fire first, in the map's order, and
  // then it never blows from its own hexes. A man warned off needlessly is no harm.
  const twoAtOnce = fuses.events.filter((e) => e.kind === 'explosion').length > 1;
  if (!twoAtOnce) must(warned.every((id) => caught.includes(id)), 'forecast', () => `the blast warning named ${warned.join(' ')}, and the blast caught ${caught.join(' ') || 'nobody'}`);

  // A suppressed enemy does not move, nor one holding a man (SPEC.md §4, §6);
  // the rest walk one hex at a time on ground they can walk.
  const ground = { ...map, moveCosts: null };
  for (const e of moved.enemies) {
    const was = detected.enemies.find((x) => x.id === e.id);
    if (!was) continue;
    const moves = e.q !== was.q || e.r !== was.r;
    if (was.suppressed) must(!moves, 'enemy-phase', () => `suppressed ${e.id} moved`);
    if (was.holding) must(!moves, 'enemy-phase', () => `${e.id} held contact and moved`);
    let from = was;
    for (const h of e.walked ?? []) {
      must(H.hexDistance(from, h) === 1, 'enemy-phase', () => `${e.id} jumped from (${from.q},${from.r}) to (${h.q},${h.r})`);
      must(M.enterCost(ground, h.q, h.r, null) !== null, 'enemy-phase', () => `${e.id} walked onto ${M.terrainIdAt(map, h.q, h.r)} at (${h.q},${h.r})`);
      from = h;
    }
    must(from.q === e.q && from.r === e.r, 'enemy-phase', () => `${e.id} walked to (${from.q},${from.r}) and stands at (${e.q},${e.r})`);
  }
}

const SHOTS = ['pinned', 'wounded', 'killed'];

/** What the board and the buttons said this action would do, held against what it did. */
function promises(g, s, next, map, a) {
  const { w } = g;
  const { rules } = w;
  const unit = U.unitById(s.units, a.u);
  const after = U.unitById(next.units, a.u);
  if (!unit) return;
  const spent = unit.ap - after.ap;
  const moved = after.q !== unit.q || after.r !== unit.r;
  const costs = { hide: unit.ap, suppress: U.checkSuppress(map, unit, s.enemies.find((e) => e.id === a.e), rules).cost, kill: rules.actions.kill.apCost, stone: rules.actions.throwStone.apCost, pass: rules.actions.passCharge.apCost, pack: rules.actions.packParachute.apCost, knife: unit.ap, stabilise: unit.ap, cut: unit.ap, swim: unit.ap, signal: rules.exfil?.call?.apCost, diversion: 0, board: unit.ap };
  if (a.a in costs) must(spent === costs[a.a], 'cost', () => `${a.a} by ${a.u} took ${spent} AP, not ${costs[a.a]}`);
  if (a.a !== 'move' && a.a !== 'swim' && a.a !== 'board') must(!moved, 'cost', () => `${a.a} moved ${a.u}`);
  if (a.a === 'hide') must(after.hidden && after.ap === 0, 'cost', () => `${a.u} hid and is hidden ${after.hidden} with ${after.ap} AP`);
  if (a.a === 'move') {
    const plan = U.planMove(map, s.units, unit, { q: a.q, r: a.r }, rules, s.enemies);
    if (a.cost !== undefined) must(plan.total === a.cost, 'path', () => `the wash said ${a.cost} AP to (${a.q},${a.r}), and the move costs ${plan.total}`);
    const blocked = U.occupiedHexes(s.units, unit.id, s.enemies);
    plan.path.slice(1).forEach((h, i) => {
      must(H.hexDistance(plan.path[i], h) === 1, 'path', () => `a move jumps to (${h.q},${h.r})`);
      must(!blocked.has(M.hexKey(h.q, h.r)), 'path', () => `a move walks through (${h.q},${h.r})`);
      must(M.enterCost(map, h.q, h.r, null) !== null, 'path', () => `a move walks onto ${M.terrainIdAt(map, h.q, h.r)}`);
    });
    if (SB.isExfil(w.map, { q: a.q, r: a.r }) && SB.exfilOpen(s, rules)) {
      const warned = S.exfilWouldFail(s, a.u, plan, rules, w.map);
      const end = S.settleMission(next, rules, w.map).outcome;
      must(Boolean(warned) === Boolean(end && end.kind !== 'success'), 'forecast', () => `the exfil card said ${warned?.kind ?? 'nothing'}, and the mission went ${end?.kind ?? 'on'}`);
    } else if (g.sample()) {
      // The danger wash over this hex is what the check does to him there.
      const key = M.hexKey(a.q, a.r);
      const wash = SI.dangerWash(map, rules, s, unit, new Map([[key, { q: a.q, r: a.r, cost: plan.total }]])).get(key) ?? null;
      const said = E.runDetection(next, map, rules).events.filter((e) => e.unitId === a.u);
      const did = said.some((e) => SHOTS.includes(e.kind)) ? 'shot' : said.some((e) => e.kind === 'spotted') ? 'spotted' : null;
      must(did === (wash === 'clear' ? null : wash), 'forecast', () => `the danger wash said ${wash} at (${a.q},${a.r}), and the check did ${did}`);
    }
  }
  if (a.a === 'hide' && SI.hideSaves(map, rules, s, unit)) {
    must(!E.runDetection(next, map, rules).events.some((e) => e.unitId === a.u && e.kind === 'spotted'), 'forecast', () => `Hide was set in red for ${a.u}, and he was spotted hidden`);
  }
}

// --- the invariants ---------------------------------------------------------------

function invariants(g, map) {
  const { w, state: s } = g;
  const { rules } = w;
  const exercise = rules.mission.exercise;
  const onBoard = s.units.filter(U.onBoard);

  // The men.
  for (const u of s.units) {
    must(Number.isInteger(u.ap) && u.ap >= 0, 'ap', () => `${u.id} has ${u.ap} AP`);
    must(u.ap <= u.apMax, 'ap', () => `${u.id} has ${u.ap} AP of a pool of ${u.apMax}`);
    must(u.charges >= 0 && Number.isInteger(u.charges), 'charges', () => `${u.id} carries ${u.charges} charges`);
    if (u.dead) must(u.ap === 0 && u.charges === 0 && !u.inContact && !u.hidden, 'dead', () => `dead ${u.id}: ${u.ap} AP, ${u.charges} charges, contact ${u.inContact}, hidden ${u.hidden}`);
    else must(u.hits < rules.combat.hitsToKill, 'hits', () => `${u.id} has ${u.hits} hits and lives`);
    if (u.out && !u.withdrew) must(u.charges === 0, 'out', () => `${u.id} went out carrying ${u.charges}`);
    if (u.out) must(!u.dead, 'out', () => `${u.id} is out and dead`);
    if (u.dead) must(s.bodies.filter((b) => b.unitId === u.id).length === 1, 'bodies', () => `dead ${u.id} has ${s.bodies.filter((b) => b.unitId === u.id).length} bodies`);
    // A man withdrawn as the mission ends walks off as he stood.
    if (!U.onBoard(u) && !u.withdrew) must(!u.inContact && !u.hidden, 'offboard', () => `${u.id} is off the board and in contact or hidden`);
    if (!U.onBoard(u)) continue;
    must(u.charges <= U.chargeRoom(u, rules), 'charges', () => `${u.id} carries ${u.charges}, room for ${U.chargeRoom(u, rules)}`);
    if (U.isWounded(u)) must(u.charges === 0, 'charges', () => `wounded ${u.id} carries ${u.charges}`);
    if (onRuin(g, u)) continue;
    must(M.isInPlay(map, u.q, u.r) && M.isPassable(M.terrainAt(map, u.q, u.r)), 'terrain', () => `${u.id} stands on ${M.terrainIdAt(map, u.q, u.r)} at (${u.q},${u.r})`);
  }

  // The garrison.
  const ids = new Set();
  for (const e of s.enemies) {
    must(!ids.has(e.id), 'enemies', () => `two enemies called ${e.id}`);
    ids.add(e.id);
    // A post may stand where no man can, as a gun pit on its emplacement: the map put it there.
    const emplaced = !M.isPassable(M.terrainAt(w.map, e.q, e.r)) && g.posts.get(e.id) === M.hexKey(e.q, e.r);
    must(M.isInPlay(map, e.q, e.r) && (emplaced || onRuin(g, e) || M.isPassable(M.terrainAt(map, e.q, e.r))), 'terrain', () => `${e.id} stands on ${M.terrainIdAt(map, e.q, e.r)} at (${e.q},${e.r})`);
    must(Number.isInteger(e.facing) && e.facing >= 0 && e.facing < 6, 'enemies', () => `${e.id} faces ${e.facing}`);
    if (e.route) must(e.waypoint >= 0 && e.waypoint < e.route.length, 'enemies', () => `${e.id} walks to waypoint ${e.waypoint} of ${e.route.length}`);
  }

  // One thing to a hex.
  const taken = new Map();
  const put = (who, q, r) => {
    const key = M.hexKey(q, r);
    must(!taken.has(key), 'hex', () => `${who} and ${taken.get(key)} share (${q},${r})`);
    taken.set(key, who);
  };
  for (const u of onBoard) put(u.id, u.q, u.r);
  for (const e of s.enemies) put(e.id, e.q, e.r);

  // The charges: each one carried, lying, burning or spent.
  const held = chargesFree(s) + s.charges.length + g.spent;
  must(held === g.total, 'charges', () => `${g.total} charges began the night; carried and lying ${chargesFree(s)} + burning ${s.charges.length} + spent ${g.spent} = ${held}`);
  const wentOff = s.objectives.reduce((n, o) => n + (o.spent ?? []).length, 0);
  must(g.chained ? wentOff <= g.spent : wentOff === g.spent, 'charges', () => `${g.spent} charges gone, ${wentOff} marked spent on their targets`);
  const burning = new Set();
  for (const c of s.charges) {
    const o = s.objectives.find((x) => x.id === c.objectiveId);
    must(o, 'charges', () => `a charge burns on ${c.objectiveId}, which is not there`);
    must(o.chargeHexes.some((h) => h.q === c.q && h.r === c.r), 'charges', () => `a charge at (${c.q},${c.r}) is not on a point of ${o.id}`);
    must(!o.destroyed, 'charges', () => `a charge still burns on destroyed ${o.id}`);
    must(c.fuse >= 1, 'charges', () => `a charge has fuse ${c.fuse} in a player phase`);
    const key = M.hexKey(c.q, c.r);
    must(!burning.has(key), 'charges', () => `two charges on (${c.q},${c.r})`);
    burning.add(key);
  }
  for (const n of [...(s.contact ? [s.contact] : []), ...s.noises]) must(M.isInPlay(map, n.q, n.r), 'enemies', () => `a noise off the map at (${n.q},${n.r})`);
  for (const c of s.droppedCharges) {
    must(M.isInPlay(map, c.q, c.r), 'charges', () => `a charge lies off the map at (${c.q},${c.r})`);
    if (!onRuin(g, c, 'a charge lying on a blown bridge')) must(M.enterCost(map, c.q, c.r, null) !== null, 'charges', () => `a charge lies on ${M.terrainIdAt(map, c.q, c.r)} at (${c.q},${c.r})`);
    if (SB.isExfil(w.map, c) && SB.exfilOpen(s, rules)) bump(coverage.known, 'a charge a man boarded with, on the beach with the boat in');
  }
  for (const c of s.canisters ?? []) {
    must(s.droppedCharges.some((d) => d.q === c.q && d.r === c.r), 'canisters', () => `canister ${c.id} has no charge left in it and is still there`);
  }

  // The targets.
  for (const o of s.objectives) {
    const kind = SB.kindOf(o, rules);
    must(o.detonated <= kind.chargesNeeded, 'objectives', () => `${o.id} took ${o.detonated} of ${kind.chargesNeeded}`);
    must(o.destroyed === (o.detonated >= kind.chargesNeeded || o.cut), 'objectives', () => `${o.id} destroyed ${o.destroyed}, ${o.detonated} of ${kind.chargesNeeded}, cut ${o.cut}`);
    const points = (o.spent ?? []).map((h) => M.hexKey(h.q, h.r));
    must(new Set(points).size === points.length, 'objectives', () => `${o.id} blew one point twice`);
  }

  // The dial.
  const a = s.alert;
  const top = rules.alert.states.at(-1).from;
  must(a.points >= 0 && a.points <= top, 'alert', () => `alert ${a.points}, top ${top}`);
  must(a.peak >= a.points, 'alert', () => `alert ${a.points} above its peak ${a.peak}`);
  must(a.quietTurns >= 0, 'alert', () => `quiet turns ${a.quietTurns}`);
  must(s.explosions === 0 || a.points >= E.alertFloor(s, rules), 'alert', () => `alert ${a.points} under the floor ${E.alertFloor(s, rules)} after a bang`);

  // The clock and the end.
  if (!exercise) {
    must(s.turn >= 1 && s.turn <= SB.lastTurn(s, rules), 'clock', () => `turn ${s.turn}, last turn ${SB.lastTurn(s, rules)}`);
    if (!s.outcome) {
      must(onBoard.length > 0, 'softlock', 'nobody is left in the field and the mission has not ended');
      must(MI.winShortfall(s, rules) === 0, 'softlock', 'too few charges for the job and the mission has not ended');
    }
  }
  if (s.outcome) outcomeChecks(g);
  if (s.selectedUnitId !== null) must(onBoard.some((u) => u.id === s.selectedUnitId), 'selection', () => `${s.selectedUnitId} is selected and off the board`);

  strandedCheck(g, map);
}

// KNOWN, the operator's to rule on: a target that turns to water or a gorge
// (France's bridge) and whose blast does not reach all of it leaves whoever
// stands on the far end standing on the ruin. Counted, not failed, so the game
// plays on and whatever follows from it is still tried.
function onRuin(g, who, what = 'standing on a blown bridge') {
  const ruin = g.state.objectives.some((o) => o.destroyed && SB.kindOf(o, g.w.rules).destroyedTerrain !== null && o.hexes.some((h) => h.q === who.q && h.r === who.r));
  if (ruin && !g.lenient) bump(coverage.known, what);
  return ruin && !STRICT;
}

function outcomeChecks(g) {
  const { w, state: s } = g;
  const { rules } = w;
  const o = s.outcome;
  must(['success', 'withdrawn', 'failed'].includes(o.kind), 'outcome', () => `outcome kind ${o.kind}`);
  must(typeof o.reason === 'string' && !/undefined|NaN|null/.test(o.reason), 'outcome', () => `outcome reason "${o.reason}"`);
  must(o.score.total === o.score.lines.reduce((n, l) => n + l.points, 0), 'outcome', 'the score does not add up');
  for (const l of o.score.lines) must(!/undefined|NaN|null/.test(l.label) && Number.isFinite(l.points), 'outcome', () => `score line "${l.label}" ${l.points}`);
  const made = MI.winMet(s, rules) && s.units.filter((u) => u.out).length >= rules.mission.minimumOut;
  must(made === (o.kind === 'success'), 'outcome', () => `outcome ${o.kind}, job and men out ${made}: ${o.reason}`);
  if (s.units.every((u) => u.dead)) must(o.kind === 'failed', 'outcome', () => `every man dead and the outcome is ${o.kind}`);
  must(o.fates.length === s.units.length, 'outcome', 'a fate for every man');
  must(S.endTurn(s, rules, w.map) === s && S.settleMission(s, rules, w.map) === s, 'outcome', 'a finished mission changed');
  const exfil = w.map.exfil.map(([q, r]) => ({ q, r }));
  words(UI.markedReport(s.report, (h) => UI.placeName(eff(g), s.objectives, exfil, h)).map((l) => l.text), 'report');
}

// The ground joined to the way out: every hex a man can walk to it from, or swim
// across to from, by the map as it now stands, whoever is on it. Worked out once a
// map, as the demolitions change it.
const joined = new WeakMap();
function joinedToExfil(w, s, map) {
  if (joined.has(map)) return joined.get(map);
  const seen = new Set();
  const queue = w.map.exfil.map(([q, r]) => ({ q, r }));
  for (const h of queue) seen.add(M.hexKey(h.q, h.r));
  const swims = !w.rules.actions.swim.requiresDestroyed || s.objectives.some((o) => o.kind === w.rules.actions.swim.requiresDestroyed && o.destroyed);
  const water = Object.values(w.map.legend).includes(w.rules.actions.swim.across);
  const empty = { ...s, units: [], enemies: [] };
  while (queue.length) {
    const h = queue.pop();
    const add = (n) => {
      const key = M.hexKey(n.q, n.r);
      if (!seen.has(key)) { seen.add(key); queue.push({ q: n.q, r: n.r }); }
    };
    for (const n of H.neighbors(h.q, h.r)) if (M.isInPlay(map, n.q, n.r) && M.enterCost(map, n.q, n.r, null) !== null) add(n);
    if (swims && water) SB.swimTargets(map, empty, h, w.rules).forEach(add);
  }
  joined.set(map, seen);
  return seen;
}

function strandedCheck(g, map) {
  if (g.checkedMap === map) return;
  g.checkedMap = map;
  const { w, state: s } = g;
  if (w.rules.mission.exercise) return;
  const way = joinedToExfil(w, s, map);
  for (const u of s.units.filter(U.onBoard)) {
    // A man on a ruin steps off it: the hex itself is what is gone.
    if (!onRuin(g, u)) must(way.has(M.hexKey(u.q, u.r)), 'stranded', () => `${u.id} at (${u.q},${u.r}) is cut off from the way out`);
  }
  for (const o of s.objectives.filter((x) => !x.destroyed)) {
    for (const h of o.chargeHexes) must(way.has(M.hexKey(h.q, h.r)), 'stranded', () => `charge point (${h.q},${h.r}) of ${o.id} is cut off from the way out`);
  }
  // A post or a squad standing on a point or the way out for good blocks it for good.
  for (const e of s.enemies.filter((x) => x.speed === 0 || x.guard)) {
    if (SB.objectiveForChargeHex(s.objectives, e) || SB.isExfil(w.map, e)) bump(coverage.known, 'a standing enemy on a charge point or the exfil');
  }
}

// A check and its action must agree: asked of any man, any target, odd or not,
// a refused action hands back the same state, and an allowed one another.
function probe(g, rng) {
  const { w, state: s } = g;
  const map = eff(g);
  const pick = (xs) => xs[Math.floor(rng.next() * xs.length)];
  const u = pick(s.units);
  const q = (u.q ?? 3) + Math.floor(rng.next() * 9) - 4;
  const r = (u.r ?? 3) + Math.floor(rng.next() * 9) - 4;
  const a = {
    a: pick(['hide', 'suppress', 'kill', 'knife', 'stone', 'stabilise', 'pickUp', 'pass', 'place', 'cut', 'swim', 'pack', 'board', 'signal', 'diversion']),
    u: u.id, e: pick([...s.enemies.map((e) => e.id), 'nobody']), to: pick(s.units).id, q, r, fuse: pick([undefined, undefined, 1, 2, 3, 5, 99]),
  };
  const ok = allowed(w, s, map, a);
  const next = attempt(w, s, map, a);
  must(ok === (next !== s), 'check-agrees', () => `${a.a} by ${a.u}: its check says ${ok}, and the state ${next === s ? 'stayed' : 'changed'}: ${JSON.stringify(a)}`);
}

// What the page works out from a state, on the frozen state, as a render would.
function readers(g, unit) {
  const { w, state: s } = g;
  const { rules } = w;
  const map = eff(g);
  const exfil = w.map.exfil.map(([q, r]) => ({ q, r }));
  const place = (h) => UI.placeName(map, s.objectives, exfil, h);
  S.nextUnitId(s);
  S.selectedUnit(s);
  HI.aidPrompts(s, rules);
  HI.diversionPrompt(s, rules, S.checkDiversion(s, rules).ok);
  const hints = HI.pointedHints(s, rules, { diversionOk: S.checkDiversion(s, rules).ok, waiting: SB.waitingToBoard(s, rules, w.map) }, 9);
  words(hints.map((h) => h.text ?? h), 'hints');
  SI.firedOn(map, rules, s);
  CU.getClear(map, rules, s);
  CU.wayOut(map, rules, s);
  P.panelsDue(w.mission, s, w.map, new Set());
  BO.boatAt(s, rules, w.map);
  TN.trainAt(s, rules, w.map);
  SB.laterBlasts(s, rules);
  SB.blastHexesThisTurn(s, rules);
  for (const o of s.objectives) MI.chargeToSpareFor(s, rules, o);
  for (const e of s.enemies) { E.routePath(map, e); E.visibleHexes(map, e, s.alert.points, rules); }
  words(UI.markedReport(s.report, place).map((l) => l.text ?? l), 'report');
  if (rules.tracks) {
    const after = E.runEnemyPhase(E.runDetection(s, map, rules).state, map, rules).state;
    TR.watchedSnow(map, rules, s.enemies, after.enemies);
  }
  if (!unit) return;
  const reach = U.reachableFor(map, s.units, unit, rules, s.enemies);
  SI.dangerWash(map, rules, s, unit, reach);
  SI.hideSaves(map, rules, s, unit);
  CU.opportunities(map, rules, s, unit);
  CU.canSwimNow(map, rules, s, unit);
  CU.canSwimHere(map, rules, s, unit);
  SB.pencils(s, unit, rules);
  SB.offeredPencil(s, map, unit, rules);
  const o = SB.objectiveForChargeHex(s.objectives, unit);
  if (o) SB.caughtBy(s, map, unit, o, SB.defaultPencil(s, unit, rules)?.fuse ?? 1, rules);
}

function words(lines, where) {
  for (const line of lines) {
    must(typeof line === 'string' && line !== '', 'words', () => `${where}: a line that is ${JSON.stringify(line)}`);
    must(!/undefined|NaN|\bnull\b|\[object/.test(line), 'words', () => `${where}: "${line}"`);
  }
}

// --- the choosing -----------------------------------------------------------------

// How a game plays, drawn from its seed. `stop` is the chance of ending the
// turn after any action; `job` how often a man heads for something instead of
// wandering; `leave` how keen men are to go out.
function temper(rng, ghost) {
  const of = (xs) => xs[Math.floor(rng.next() * xs.length)];
  // A man who means to do the job: all his AP, the shortest way there, out after.
  if (ghost || rng.next() < 0.3) return { stop: 0.01, job: 0.97, leave: of([0.15, 1, 1]), shoot: of([0.3, 1]), undo: of([0, 0.5]), beach: rng.next() < 0.2 };
  return { stop: of([0.02, 0.06, 0.15, 0.4]), job: of([0, 0.5, 0.9]), leave: of([0, 0.15, 1]), shoot: of([0.5, 2, 6]), undo: of([0, 1, 3]) };
}

const WEIGHTS = {
  move: 12, hide: 1.5, hold: 0.4, suppress: 3, kill: 8, knife: 8, stone: 1.2, stabilise: 30, pickUp: 30, pass: 3, place: 40, cut: 40, swim: 8, pack: 2, board: 20, signal: 2,
};

/** Every legal action of this man's, as descriptions, by kind. */
function optionsFor(g, u, t, rng) {
  const { w, state: s } = g;
  const { rules } = w;
  const map = eff(g);
  const out = {};
  const add = (kind, a) => { (out[kind] ??= []).push({ a: kind, u: u.id, ...a }); };
  const reach = U.reachableFor(map, s.units, u, rules, s.enemies);
  for (const hex of reach.values()) {
    const exit = SB.isExfil(w.map, hex) && SB.exfilOpen(s, rules);
    (out[exit ? 'exit' : 'move'] ??= []).push({ a: 'move', u: u.id, q: hex.q, r: hex.r, cost: hex.cost });
  }
  if (U.checkHide(u, rules).ok) add('hide', {});
  if (u.ap > 0) add('hold', {});
  for (const e of s.enemies) {
    if (U.checkSuppress(map, u, e, rules).ok) add('suppress', { e: e.id });
    if (U.checkKill(map, u, e, rules).ok) add('kill', { e: e.id });
    if (U.checkKnife(u, e, rules).ok) add('knife', { e: e.id });
  }
  const { range } = rules.actions.throwStone;
  const stone = { q: u.q + Math.floor(rng.next() * (2 * range + 1)) - range, r: u.r + Math.floor(rng.next() * (2 * range + 1)) - range };
  if (U.checkThrowStone(map, u, stone, rules).ok) add('stone', stone);
  for (const o of s.units) {
    if (U.checkStabilise(u, o).ok) add('stabilise', { to: o.id });
    if (U.checkPassCharge(u, o, rules).ok) add('pass', { to: o.id });
  }
  if (U.checkPickUpCharge(s.droppedCharges, u, rules).ok) add('pickUp', {});
  if (U.checkPackParachute(s.parachutes, u, rules).ok) add('pack', {});
  if (SB.checkCutLine(s, u, rules).ok) add('cut', {});
  if (SB.checkBoardBoat(s, u, rules, w.map).ok) add('board', {});
  if (SB.checkSignalBoat(s, u, rules, w.map).ok) add('signal', {});
  if (SB.checkPlaceCharge(s, u, rules).ok) add('place', {});
  for (const p of SB.pencils(s, u, rules)) if (SB.checkPlaceCharge(s, u, rules, p.fuse).ok) add('place', { fuse: p.fuse });
  if (SB.checkSwim(map, s, u, null, rules).ok) for (const h of SB.swimTargets(map, s, u, rules)) add('swim', { q: h.q, r: h.r });
  return out;
}

// The walk to a hex from everywhere, kept for each state of the ground: a map's
// rows change only when a demolition does.
const fields = new WeakMap();
function walkField(map, hex) {
  if (!fields.has(map.rows)) fields.set(map.rows, new Map());
  const known = fields.get(map.rows);
  const key = M.hexKey(hex.q, hex.r);
  if (!known.has(key)) {
    const field = new Map([[key, 0]]);
    for (const [k, v] of M.reachableWithin(map, hex, 9999, null)) field.set(k, v.cost);
    known.set(key, field);
  }
  return known.get(key);
}

/** Where a man heads when he has somewhere to go. */
function goalsFor(w, s, u, t) {
  const { rules } = w;
  // The stick that makes for the way out at once, job or no job.
  if (t.beach) return w.map.exfil.map(([q, r]) => ({ q, r }));
  // Clear of what is burning, once he has nothing left to set.
  if (u.charges === 0 && s.charges.some((c) => H.hexDistance(c, u) <= 4)) return w.map.exfil.map(([q, r]) => ({ q, r }));
  if (rules.roles[u.role].cutLine) {
    const lines = s.objectives.filter((o) => !o.destroyed && SB.kindOf(o, rules).cutLine && !s.charges.some((c) => c.objectiveId === o.id));
    if (lines.length) return lines.flatMap((o) => o.chargeHexes);
  }
  if (u.charges > 0) {
    const points = s.objectives.filter((o) => !o.destroyed).flatMap((o) => o.chargeHexes.filter((h) => !SB.isSpentPoint(o, h) && !s.charges.some((c) => c.q === h.q && c.r === h.r)));
    if (points.length) return points;
  }
  if (s.droppedCharges.length && u.charges < U.chargeRoom(u, rules) && U.canCarryCharges(u)) return s.droppedCharges;
  const wounded = s.units.filter((o) => o.id !== u.id && U.onBoard(o) && U.isWounded(o));
  if (wounded.length) return wounded;
  if (MI.winMet(s, rules) || s.turn >= SB.lastTurn(s, rules) - 5) return w.map.exfil.map(([q, r]) => ({ q, r }));
  return s.enemies.length ? s.enemies : w.map.exfil.map(([q, r]) => ({ q, r }));
}

function chooseAction(g, t, rng) {
  const { w, state: s } = g;
  const { rules } = w;
  const men = s.units.filter((u) => U.onBoard(u) && u.ap > 0);
  // Boarding takes no AP, so a man on the beach has a go with none.
  if (men.length === 0) men.push(...SB.waitingToBoard(s, rules, w.map));
  if (men.length === 0) return { a: 'endTurn' };
  const man = men[Math.floor(rng.next() * men.length)];
  const options = optionsFor(g, man, t, rng);
  const weights = { ...WEIGHTS, suppress: WEIGHTS.suppress * t.shoot };
  // Going out: rare until the job is done or the night is ending, or never for a stayer.
  const late = MI.winMet(s, rules) || s.turn >= SB.lastTurn(s, rules) - 2;
  weights.exit = t.leave * (late || t.beach ? 30 : 0.3);
  const kinds = Object.keys(options).filter((k) => weights[k] > 0);
  const extra = (S.checkDiversion(s, rules).ok ? 0.15 : 0) + (g.undo.length ? t.undo : 0);
  const total = kinds.reduce((n, k) => n + weights[k], 0) + extra;
  let roll = rng.next() * total;
  for (const k of kinds) {
    roll -= weights[k];
    if (roll >= 0) continue;
    const list = options[k];
    if (k === 'move' && rng.next() < t.job) {
      const fields = goalsFor(w, s, man, t).map((h) => walkField(eff(g), h));
      const far = (h) => Math.min(...fields.map((f) => f.get(M.hexKey(h.q, h.r)) ?? 9999));
      return [...list].sort((a, b) => far(a) - far(b) || a.q - b.q || a.r - b.r)[Math.min(list.length - 1, Math.floor(rng.next() * 3))];
    }
    return list[Math.floor(rng.next() * list.length)];
  }
  if (g.undo.length && rng.next() < t.undo / (t.undo + 0.15)) return { a: 'undo' };
  return S.checkDiversion(s, rules).ok ? { a: 'diversion' } : { a: 'endTurn' };
}

// --- a game -----------------------------------------------------------------------

const coverage = { actions: {}, events: {}, outcomes: {}, known: {} };
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
let totalActions = 0;

function play(w, spec) {
  const g = newGame(w, spec);
  const rng = createRng((spec.seed ^ 0x51ed270b) >>> 0);
  g.sample = () => rng.next() < 0.2;
  const t = temper(rng, w.ghost);
  const exercise = w.rules.mission.exercise;
  invariants(g, eff(g));
  readers(g, null);
  while (!g.state.outcome) {
    if (exercise && g.state.turn >= LESSON_TURNS) break;
    if (exercise && !g.state.units.some(U.onBoard)) break;
    for (let n = 0; n < MAX_ACTIONS_A_TURN && !g.state.outcome; n++) {
      if (rng.next() < t.stop) break;
      if (!g.state.units.some(U.onBoard)) break;
      const a = chooseAction(g, t, rng);
      if (a.a === 'endTurn') break;
      step(g, a);
      count(a);
      if (g.state.outcome) break;
      if (!g.state.units.some(U.onBoard)) break;
      probe(g, rng);
      if (rng.next() < 0.08) {
        const men = g.state.units.filter(U.onBoard);
        readers(g, men[Math.floor(rng.next() * men.length)]);
      }
    }
    if (g.state.outcome) break;
    const turn = g.state.turn;
    step(g, { a: 'endTurn' });
    count({ a: 'endTurn' });
    for (const e of g.state.report) bump(coverage.events, e.kind);
    if (!g.state.outcome) readers(g, null);
    if (exercise && g.state.turn === turn) break;
  }
  if (!exercise) must(g.state.outcome, 'softlock', 'the game stopped with no outcome');
  if (g.state.outcome) bump(coverage.outcomes, `${w.missionId} ${w.levelId} ${g.state.outcome.kind}`);
  return g;
}

function count(a) {
  totalActions++;
  bump(coverage.actions, a.a);
}

/** The same game again from its action list, unchecked. */
function replay(w, spec, actions, check = false) {
  const g = newGame(w, spec);
  g.lenient = true;
  g.sample = () => false;
  for (const a of actions) {
    if (g.state.outcome) break;
    step(g, a, check);
  }
  return g;
}

function gameFails(w, spec) {
  try {
    const g = play(w, spec);
    const again = replay(w, spec, g.actions);
    must(JSON.stringify(again.state) === JSON.stringify(g.state), 'determinism', 'the same seed and actions ended differently');
    return null;
  } catch (error) {
    return failureOf(error, w, spec, lastGame?.actions ?? []);
  }
}

function failureOf(error, w, spec, actions) {
  const invariant = error instanceof Broken ? error.invariant : 'exception';
  const stack = error instanceof Broken ? '' : String(error.stack).split('\n').slice(0, 5).join('\n');
  return { invariant, message: error.message, stack, ...spec, mission: w.missionId, level: w.levelId, ghost: w.ghost, actions: [...actions] };
}

/** A failure's action list cut down: whole turns first, then single actions, while it still fails alike. */
function shrink(w, f) {
  const spec = { seed: f.seed, run: f.run, lesson: f.lesson };
  const same = (actions) => {
    try {
      replay(w, spec, actions, true);
      return false;
    } catch (error) {
      const again = failureOf(error, w, spec, []);
      return again.invariant === f.invariant && key(again) === key(f);
    }
  };
  let actions = [...f.actions];
  for (let size = Math.floor(actions.length / 2); size >= 1; size = Math.floor(size / 2)) {
    for (let i = 0; i + size <= actions.length;) {
      const fewer = [...actions.slice(0, i), ...actions.slice(i + size)];
      if (same(fewer)) actions = fewer;
      else i += size;
    }
  }
  return { ...f, actions };
}

const key = (f) => `${f.invariant}: ${f.message.replace(/\d+/g, '#')}`;

// --- the source scan --------------------------------------------------------------

/** The clock and Math.random, anywhere but where the page itself keeps time. */
function scanSource() {
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { walk(path); continue; }
      if (!name.endsWith('.js')) continue;
      const shown = path.slice(REPO.length + 1);
      const display = shown === 'src/main.js' || shown.startsWith('src/render/') || shown === 'src/playtest.js';
      readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\*)/.test(line)) return;
        if (/Math\.random\s*\(/.test(line) || (!display && /Date\.now|performance\.now|new Date\b|crypto\./.test(line))) found.push(`${shown}:${i + 1}: ${line.trim()}`);
      });
    }
  };
  walk(join(REPO, 'src'));
  return found;
}

function trapClock() {
  const trap = (what) => () => { throw new Error(`${what} called while a game was playing`); };
  Math.random = trap('Math.random');
  Date.now = trap('Date.now');
  performance.now = trap('performance.now');
}

// --- the soak ---------------------------------------------------------------------

async function batches() {
  const out = [];
  const levels = difficultyJson.levels.map((l) => l.id).filter((id) => !list('level') || list('level').includes(id));
  const ids = missionsJson.missions.filter((m) => MI.canPlay(m) && !m.lessons).map((m) => m.id).filter((id) => !list('mission') || list('mission').includes(id));
  for (const missionId of ids) {
    for (const levelId of levels) {
      const w = await world(missionId, levelId);
      const ghost = await world(missionId, levelId, true);
      for (const run of w.map.dropRuns.map((r) => r.id).filter((id) => !list('run') || list('run').includes(id))) out.push({ w, ghost, run });
    }
  }
  if (LESSONS && !list('mission')) {
    const course = missionsJson.missions.find((m) => m.lessons);
    const w = await world(course.id, 'normal');
    w.lessons = (await M.loadJson(course.lessons)).lessons;
    for (const lesson of w.lessons) out.push({ w, lesson: lesson.id });
  }
  return out;
}

async function main() {
  const scan = scanSource();
  const jobs = await batches();
  const realNow = performance.now.bind(performance);
  const began = realNow();
  // `lessons` need loading before the trap; the worlds are all built by now.
  trapClock();

  if (flag('replay')) {
    for (const f of JSON.parse(readFileSync(flag('replay'), 'utf8'))) {
      const w = await world(f.mission, f.level, f.ghost);
      if (f.lesson && !w.lessons) w.lessons = (await M.loadJson(w.mission.lessons)).lessons;
      try {
        const g = replay(w, { seed: f.seed, run: f.run, lesson: f.lesson }, f.actions, true);
        console.log(`no longer fails: ${f.ghost ? 'ghost ' : ''}${f.mission} ${f.level} ${f.run ?? f.lesson} seed ${f.seed}, ${g.actions.length} actions, turn ${g.state.turn}`);
      } catch (error) {
        console.log(`still fails: ${f.mission} ${f.level} ${f.run ?? f.lesson} seed ${f.seed}\n  ${error.invariant ?? 'exception'}: ${error.message}\n${error.stack.split('\n').slice(1, 5).join('\n')}`);
      }
    }
    return;
  }

  const failures = new Map();
  let games = 0;
  for (const job of jobs) {
    for (let i = 0; i < GAMES; i++) {
      const spec = { seed: FIRST_SEED + i, run: job.run ?? null, lesson: job.lesson ?? null };
      games++;
      // One game in three a ghost's.
      const w = i % 3 === 2 && job.ghost ? job.ghost : job.w;
      const fail = gameFails(w, spec);
      if (!fail) continue;
      const k = key(fail);
      const seen = failures.get(k);
      if (seen) seen.count++;
      else failures.set(k, { ...fail, count: 1 });
    }
  }

  const kinds = [...failures.values()].map((f) => (SHRINK && f.actions.length ? { ...shrink(worlds.get(`${f.mission}/${f.level}/${f.ghost}`), f), count: f.count } : f));
  console.log(`${games} games, ${totalActions} actions, ${((realNow() - began) / 1000).toFixed(0)}s; ${kinds.length} kinds of failure, in ${kinds.reduce((n, f) => n + f.count, 0)} games`);
  for (const [what, n] of Object.entries(coverage.known)) console.log(`known, left with the operator: ${what}, ${n} checks`);
  if (scan.length) console.log(`source scan:\n  ${scan.join('\n  ')}`);
  if (!QUIET) {
    console.log(`actions: ${Object.entries(coverage.actions).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    console.log(`events: ${Object.entries(coverage.events).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    const ends = {};
    for (const [k, n] of Object.entries(coverage.outcomes)) { const [m, , o] = k.split(' '); bump(ends, `${m} ${o}`, n); }
    console.log(`outcomes: ${Object.entries(ends).sort().map(([k, n]) => `${k} ${n}`).join(', ')}`);
  }
  for (const f of kinds.sort((a, b) => b.count - a.count)) {
    console.log(`\n[${f.invariant}] ×${f.count}  ${f.message}\n  first: ${f.mission} ${f.level}${f.ghost ? ' ghost' : ''} ${f.run ?? f.lesson} seed ${f.seed}, ${f.actions.length} actions; last: ${f.actions.slice(-4).map((a) => JSON.stringify(a)).join(' ')}${f.stack ? `\n${f.stack}` : ''}`);
  }
  if (flag('out')) writeFileSync(flag('out'), JSON.stringify(kinds, null, 1));
  process.exitCode = kinds.length || scan.length ? 1 : 0;
}

await main();
