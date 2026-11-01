// Game state shape and pure transitions. Every function here takes state and
// returns new state; nothing mutates what it was given, and rendering only
// ever reads (CLAUDE.md hard rule 7).
//
// Before turn 1 comes the drop (SPEC.md §9): `phase` is 'drop' until the
// player picks a run and jumps, and 'play' after. Nobody is on the board, and
// no turn can end, until then.
//
// SPEC.md §4 gives a turn five phases: player, detection, enemy, fuse, alert
// decay. endTurn runs everything after the player phase, then settleMission
// asks whether the mission is over (SPEC.md §10). Save/load arrives when there
// is a mission worth saving.
//
// The player-phase actions of SPEC.md §4 are here too. units.js says whether a
// man can take one; these take it.

import {
  createAlert, createEnemies, decayAlert, divertGarrison, makeNoise, raiseAlert, runDetection, runEnemyPhase, turnSentriesNow, reserveLost,
} from './enemy.js';
import { landCanisters, landStick, runById, scatterCanisters, scatterStick, validateDrop } from './drop.js';
import { createRng } from './rng.js';
import {
  applyPayoff, checkCutLine, checkPlaceCharge, checkBoardBoat, checkSignalBoat, checkSwim, createObjectives, effectiveMap, exfilOpen, isExfil, lastTurn, runFusePhase, validateSabotage,
} from './sabotage.js';
import { finalOutcome, missionCheck } from './scoring.js';
import { boatEvents } from './boat.js';
import { agePrints, layPrints, printsFor } from './tracks.js';
import { trainEvents } from './train.js';
import { applyHook } from './traits.js';
import {
  checkHide, checkKill, checkKnife, checkPackParachute, checkPassCharge, checkPickUpCharge, checkStabilise, checkSuppress, checkThrowStone,
  createUnits, fillActionPoints, lineFor, onBoard, overloadApLoss, unitById,
} from './units.js';

/**
 * `traits` is the validated table from traits.js validateTraits. `seed` feeds
 * rng.js; the drop is the only thing that rolls, and the seed alone plus the
 * run chosen reproduces it.
 */
export function createInitialState(roster, traits, rules, map, seed = 0) {
  validateRules(rules);
  validateSabotage(map, rules);
  const units = createUnits(roster, traits, rules);
  validateDrop(map, rules, units.length);
  return {
    turn: 1,
    phase: 'drop',
    seed,
    // The run the player is looking at before jumping (SPEC.md §9).
    dropRunId: null,
    units,
    enemies: createEnemies(map),
    alert: createAlert(),
    // The most recent noise the garrison heard: { q, r, searched }, or null.
    // Every patrol hunts it at Alarmed (SPEC.md §6).
    contact: null,
    // Noises made since the last enemy phase, heard in it: { kind, q, r }.
    noises: [],
    // SPEC.md §5: the dead leave bodies; the wounded and the dead drop charges.
    bodies: [],
    droppedCharges: [],
    // SPEC.md §9: { unitId, name, q, r }, one per man until packed or found.
    parachutes: [],
    // Where charges have gone off (M41b, art only): { q, r }, a soot mark each.
    scorched: [],
    // The turn a man signalled the boat (SPEC.md §10, M41b), or null.
    boatCalledTurn: null,
    // SPEC.md §9 Supply canisters (M40): { id, q, r, found }, each until it is
    // emptied. Its charges lie on its hex in `droppedCharges`.
    canisters: [],
    // Tracks in the snow (SPEC.md §9 Tracks, M57): the prints on the board
    // (tracks.js), and how many moves have laid any, which names each trail.
    prints: [],
    trailsLaid: 0,
    // The night's first shot (M57): { unitId, turn }, or null while no man has
    // fired. The no-shot clean run (scoring.cleanNoShot) and the card before
    // the first shot (confirmShot) ask it.
    firstShot: null,
    reserveDeployed: false,
    // A bonus target's payoff has kept the reserve away (SPEC.md §7, M11b).
    reserveCancelled: false,
    // Squads called up by a bang and not yet on, and how many posts are taken (M21b).
    reinforcementsDue: 0,
    // Squads called for a body found (M42c): where each is to stand, and how many have come.
    bodySquadsDue: [],
    bodySquadsSent: 0,
    reinforcementsSent: 0,
    // SPEC.md §7: the objectives as they stand, and charges set and burning:
    // { objectiveId, q, r, fuse, length, unitId } (`length`, M30: the fuse it was set with). `explosions` counts bangs, for the
    // explosion floor (§6).
    objectives: createObjectives(map),
    charges: [],
    explosions: 0,
    diversionsCalled: 0, // the RAF diversion, rules.diversion.uses per mission (§4)
    // Null while the mission is on; set once by settleMission (§10).
    outcome: null,
    // What happened at the last turn boundary, for the turn report.
    report: [],
    // Dialogue on the board (SPEC.md §5, §11): { unitId, line }, at most one
    // per man, his latest. Set when a man lands, places a charge or is wounded.
    // The board shows it while he is selected or under the mouse; once the
    // player has looked away from him it is heard and goes (silenceUnits), and
    // any left unheard go at the turn boundary.
    speech: [],
    selectedUnitId: null,
    selectedHex: null, // hex inspection, from M0; survives alongside unit selection
    hoverHex: null,
    showRoutes: false, // the R overlay, SPEC.md §4
    // An action waiting for the player to click its target: 'suppress',
    // 'stone' or 'stabilise'. Interface state, like the hover.
    targeting: null,
  };
}

/**
 * The turn clock is a balance number like any other and lives in
 * data/rules.json. A missing one would silently make dawn never arrive.
 */
function validateRules(rules, rulesUrl = 'data/rules.json') {
  if (!Number.isInteger(rules?.turnLimit) || rules.turnLimit <= 0) {
    throw new Error(`${rulesUrl}: "turnLimit" must be a positive integer, got ${JSON.stringify(rules?.turnLimit)}`);
  }
  if (!rules.roles || typeof rules.roles !== 'object') {
    throw new Error(`${rulesUrl}: expected a "roles" object`);
  }
  for (const [id, role] of Object.entries(rules.roles)) {
    if (!Number.isInteger(role.actionPoints) || role.actionPoints <= 0) {
      throw new Error(`${rulesUrl}: role "${id}" needs a positive integer "actionPoints", got ${JSON.stringify(role.actionPoints)}`);
    }
    requireCount(role.spotRadius, `role "${id}" "spotRadius"`, rulesUrl);
    requireCount(role.charges, `role "${id}" "charges"`, rulesUrl);
  }
  // The bases the trait hooks modify (SPEC.md §5). Nothing acts on most of
  // them until M4–M6, which is exactly when a missing one would go unnoticed.
  requireCount(rules.charges?.placeApCost, '"charges.placeApCost"', rulesUrl);
  requireCount(rules.charges?.fuseTurns, '"charges.fuseTurns"', rulesUrl);
  requireCount(rules.charges?.carryAtLeast, '"charges.carryAtLeast"', rulesUrl);
  requireCount(rules.charges?.overloadApLoss, '"charges.overloadApLoss"', rulesUrl);
  requireCount(rules.alert?.gunfire, '"alert.gunfire"', rulesUrl);
  requireCount(rules.alert?.silenced, '"alert.silenced"', rulesUrl);
  requireCount(rules.landing?.badLandingTurnsLost, '"landing.badLandingTurnsLost"', rulesUrl);
  for (const id of Object.keys(rules.roles)) {
    requireCount(rules.roles[id].concealment, `role "${id}" "concealment"`, rulesUrl);
  }

  // Detection and alert, SPEC.md §6.
  requireCount(rules.detection?.threshold, '"detection.threshold"', rulesUrl);
  for (const cover of ['none', 'light', 'heavy']) {
    requireCount(rules.detection?.cover?.[cover], `"detection.cover.${cover}"`, rulesUrl);
  }
  if (!Array.isArray(rules.detection?.proximity)) {
    throw new Error(`${rulesUrl}: "detection.proximity" must be an array of bonuses by distance`);
  }
  rules.detection.proximity.forEach((v, i) => requireCount(v, `"detection.proximity[${i}]"`, rulesUrl));
  requireCount(rules.alert.spotted, '"alert.spotted"', rulesUrl);
  requireCount(rules.alert.quietTurnsToDecay, '"alert.quietTurnsToDecay"', rulesUrl);
  // The behaviours in enemy.js key off these four ids; their thresholds and
  // bonuses are free to change.
  const ids = ['calm', 'suspicious', 'alert', 'alarmed'];
  const states = rules.alert.states;
  if (!Array.isArray(states) || states.map((s) => s?.id).join() !== ids.join()) {
    throw new Error(`${rulesUrl}: "alert.states" must be the four states ${ids.join(', ')}, in that order`);
  }
  states.forEach((s, i) => {
    requireCount(s.from, `"alert.states[${i}].from"`, rulesUrl);
    requireCount(s.visionBonus, `"alert.states[${i}].visionBonus"`, rulesUrl);
    requireCount(s.detectionBonus, `"alert.states[${i}].detectionBonus"`, rulesUrl);
    if (i === 0 ? s.from !== 0 : s.from <= states[i - 1].from) {
      throw new Error(`${rulesUrl}: "alert.states" must start from 0 and rise, got ${states.map((x) => x.from).join(', ')}`);
    }
  });
  if (!Number.isInteger(rules.patrols?.suspiciousPauseEvery) || rules.patrols.suspiciousPauseEvery < 1) {
    throw new Error(`${rulesUrl}: "patrols.suspiciousPauseEvery" must be a positive integer`);
  }
  requireCount(rules.patrols.sweepRotation, '"patrols.sweepRotation"', rulesUrl);
  if (!Number.isInteger(rules.patrols.setOutTurn) || rules.patrols.setOutTurn < 1) {
    throw new Error(`${rulesUrl}: "patrols.setOutTurn" must be a positive integer (1: the patrols walk from the start)`);
  }
  states.forEach((s, i) => requireCount(s.hearingBonus, `"alert.states[${i}].hearingBonus"`, rulesUrl));
  requireCount(rules.alert.stone, '"alert.stone"', rulesUrl);
  requireCount(rules.alert.bodyFound, '"alert.bodyFound"', rulesUrl);
  requireCount(rules.alert.parachuteFound, '"alert.parachuteFound"', rulesUrl);
  requireCount(rules.alert.lineCut, '"alert.lineCut"', rulesUrl);
  requireCount(rules.alert.knife, '"alert.knife"', rulesUrl);

  // Noise, contact and wounds, SPEC.md §5 and §6.
  for (const kind of ['found', 'stone', 'gunfire', 'silenced']) {
    requireCount(rules.noise?.[kind], `"noise.${kind}"`, rulesUrl);
  }
  // M48l: null is the silent knife; a number is how far off it is heard.
  if (rules.noise.knife !== null) requireCount(rules.noise.knife, '"noise.knife" (or null)', rulesUrl);
  if (!Number.isInteger(rules.combat?.hitsToKill) || rules.combat.hitsToKill < 1) {
    throw new Error(`${rulesUrl}: "combat.hitsToKill" must be a positive integer`);
  }
  requireCount(rules.combat.woundedActionPoints, '"combat.woundedActionPoints"', rulesUrl);
  requireCount(rules.combat.pinnedApLoss, '"combat.pinnedApLoss"', rulesUrl);
  for (const cover of ['none', 'light', 'heavy']) {
    if (!['hit', 'pinned'].includes(rules.combat.shotResult?.[cover])) {
      throw new Error(`${rulesUrl}: "combat.shotResult.${cover}" must be "hit" or "pinned"`);
    }
  }

  // Actions, SPEC.md §4.
  requireCount(rules.actions?.hide?.apCost, '"actions.hide.apCost"', rulesUrl);
  requireCount(rules.actions.hide.concealment, '"actions.hide.concealment"', rulesUrl);
  requireCount(rules.actions?.suppress?.apCost, '"actions.suppress.apCost"', rulesUrl);
  if (rules.actions.returnFire !== null) requireCount(rules.actions.returnFire?.apCost, '"actions.returnFire.apCost" (or "returnFire": null)', rulesUrl);
  requireCount(rules.actions?.kill?.apCost, '"actions.kill.apCost"', rulesUrl);
  requireCount(rules.actions?.throwStone?.apCost, '"actions.throwStone.apCost"', rulesUrl);
  requireCount(rules.actions.throwStone.range, '"actions.throwStone.range"', rulesUrl);
  requireCount(rules.actions?.pickUpCharge?.apCost, '"actions.pickUpCharge.apCost"', rulesUrl);
  requireCount(rules.actions?.packParachute?.apCost, '"actions.packParachute.apCost"', rulesUrl);

  // Sabotage, exfil, the diversion and the score, SPEC.md §4, §7, §10. The
  // objectives themselves are checked against map.json in sabotage.js.
  requireCount(rules.noise.explosion, '"noise.explosion"', rulesUrl);
  for (const key of ['win', 'perTrooperOut', 'perTrooperOutWounded', 'perTrooperUnseen', 'clean']) {
    requireCount(rules.scoring?.[key], `"scoring.${key}"`, rulesUrl);
  }
  if (!rules.alert.states.some((s) => s.id === rules.scoring.cleanNeverReached)) {
    throw new Error(`${rulesUrl}: "scoring.cleanNeverReached" must be an alert state id`);
  }
  // The goods train (M34): null, or its timetable and score.
  if (rules.train !== null) {
    for (const key of ['turn', 'window', 'score', 'speed', 'length']) requireCount(rules.train?.[key], `"train.${key}"`, rulesUrl);
    if (typeof rules.train.label !== 'string' || !rules.objectives[rules.train.objective]) {
      throw new Error(`${rulesUrl}: "train" needs a "label" and the objective kind it crosses`);
    }
  }
  // Supply canisters (M40): null, or how many, what each holds and how far they drift.
  if (rules.canisters !== null) {
    for (const key of ['count', 'charges']) {
      if (!Number.isInteger(rules.canisters?.[key]) || rules.canisters[key] < 1) throw new Error(`${rulesUrl}: "canisters.${key}" must be a positive integer`);
    }
    const weights = rules.canisters.scatterWeights;
    if (!Array.isArray(weights) || !weights.every((w) => Number.isInteger(w) && w >= 0) || !weights.some((w) => w > 0)) {
      throw new Error(`${rulesUrl}: "canisters.scatterWeights" must be a list of non-negative integers, one per scatter distance from 0, with at least one above 0`);
    }
  }
  // The way out on a timetable (M40): null, or the turn the exfil opens.
  const opens = rules.exfil?.opensTurn;
  if (opens !== null && !(Number.isInteger(opens) && opens >= 1 && opens <= rules.turnLimit)) {
    throw new Error(`${rulesUrl}: "exfil.opensTurn" must be null or a turn from 1 to the turn limit, got ${JSON.stringify(opens)}`);
  }
  // How long the boat stays, and whether it can be called in early (M41b).
  const stays = rules.exfil.openFor ?? null;
  if (stays !== null && !(Number.isInteger(stays) && stays >= 1)) throw new Error(`${rulesUrl}: "exfil.openFor" must be null or a whole number of turns, at least 1`);
  const call = rules.exfil.call ?? null;
  if (call !== null) {
    requireCount(call.apCost, '"exfil.call.apCost"', rulesUrl);
    if (!Number.isInteger(call.leadTurns) || call.leadTurns < 1) throw new Error(`${rulesUrl}: "exfil.call.leadTurns" must be a whole number of turns, at least 1`);
  }
  requireCount(rules.reserve?.replacements, '"reserve.replacements"', rulesUrl);
  requireCount(rules.mission?.minimumOut, '"mission.minimumOut"', rulesUrl);
  // Tracks in the snow (M57): null, or how long prints last and what a find raises.
  if (rules.tracks !== null) {
    if (!Number.isInteger(rules.tracks?.turns) || rules.tracks.turns < 1) throw new Error(`${rulesUrl}: "tracks.turns" must be a whole number of turns, at least 1`);
    requireCount(rules.tracks.alert, '"tracks.alert"', rulesUrl);
    requireCount(rules.tracks.alertPerPhase, '"tracks.alertPerPhase"', rulesUrl);
  }
  for (const key of ['cleanNoShot', 'confirmShot']) {
    const value = key === 'confirmShot' ? rules.confirmShot : rules.scoring.cleanNoShot;
    if (typeof value !== 'boolean') throw new Error(`${rulesUrl}: "${key === 'confirmShot' ? key : `scoring.${key}`}" must be true or false`);
  }
  requireCount(rules.diversion?.uses, '"diversion.uses"', rulesUrl);
  requireCount(rules.diversion.statesDown, '"diversion.statesDown"', rulesUrl);
  for (const [id, role] of Object.entries(rules.roles)) {
    for (const flag of ['suppress', 'kill', 'cutLine']) {
      if (role[flag] !== undefined && typeof role[flag] !== 'boolean') {
        throw new Error(`${rulesUrl}: role "${id}" "${flag}" must be true or false`);
      }
    }
  }
}

function requireCount(value, what, rulesUrl) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${rulesUrl}: ${what} must be a non-negative integer, got ${JSON.stringify(value)}`);
  }
}

// --- the drop (SPEC.md §9) -------------------------------------------------------

/** Look at a drop run before committing to it; null looks at none. */
export function chooseDropRun(state, map, runId) {
  if (state.phase !== 'drop') return state;
  if (runId !== null && !runById(map, runId)) return state;
  return { ...state, dropRunId: runId };
}

/**
 * Jump on the chosen run: scatter the stick with the seeded RNG, put everyone
 * on the ground, and start turn 1. `map` is the loaded map.
 */
export function jump(state, map, rules, fixed = null) {
  if (state.phase !== 'drop') return state;
  const run = runById(map, state.dropRunId);
  if (!run) return state;
  const rng = createRng(state.seed);
  // A lesson's drop lands each man where it says (`fixed`, lessons.js
  // lessonLandings; SPEC.md §15): nothing is rolled for them.
  const landings = fixed ?? scatterStick(map, rules, run, state.units, state.enemies, rng);
  const landed = landStick(state, landings, map, rules);
  let next = landed.state;
  // The canisters come down after the men, off the same generator, so a seed
  // lands the men the same way with or without them (SPEC.md §9, M40).
  if (rules.canisters) {
    next = landCanisters(next, scatterCanisters(map, rules, run, next.units, state.enemies, rng), rules).state;
  }
  return { ...next, speech: speechFrom(landed.events, next.units, state) };
}

/**
 * The lines said at a turn boundary or a landing: a man coming down says his
 * onLand line, or his wounded line if he came down wounded; a man hit says
 * his wounded line (units.js woundedLine: onWoundedCarrying if he still had a
 * charge and has that line). The event carries the line, chosen when it
 * happened, as by now his charge is already on the ground. The dead say nothing.
 * A man first seen says his onSpotted line (M26); if he was also hit it comes
 * later in the events than his sighting, so his wounded line replaces it.
 */
function speechFrom(events, units, state) {
  let speech = [];
  for (const event of events) {
    const unit = units.find((u) => u.id === event.unitId);
    if (!unit || !onBoard(unit)) continue;
    let line = null;
    if (event.kind === 'landed' || event.kind === 'wounded' || event.kind === 'blastWounded') line = event.line;
    else if (event.kind === 'spotted' && event.first) line = lineFor(unit, 'onSpotted', state);
    if (line) speech = say(speech, unit.id, line);
  }
  return speech;
}

/** Give a man a line, replacing any he was already saying; null silences him. */
function say(speech, unitId, line) {
  const others = (speech ?? []).filter((s) => s.unitId !== unitId);
  return line ? [...others, { unitId, line }] : others;
}

/**
 * These men's lines have been heard: the player selected or hovered each of
 * them and has since moved on, so the lines go and are not shown again.
 */
export function silenceUnits(state, unitIds) {
  const heard = new Set(unitIds);
  if (!state.speech.some((s) => heard.has(s.unitId))) return state;
  return { ...state, speech: state.speech.filter((s) => !heard.has(s.unitId)) };
}

export function selectUnit(state, unitId) {
  const unit = unitById(state.units, unitId);
  if (!unit || !onBoard(unit)) return state;
  return { ...state, selectedUnitId: unitId, selectedHex: null, targeting: null };
}

export function selectHex(state, q, r) {
  return { ...state, selectedHex: { q, r } };
}

/** Esc and right-click: back out of targeting first, then out of the selection. */
export function deselect(state) {
  if (state.targeting) return { ...state, targeting: null };
  return { ...state, selectedUnitId: null, selectedHex: null };
}

export function setHover(state, hex) {
  return { ...state, hoverHex: hex };
}

/**
 * Commit a move plan from units.js planMove. The plan already knows the move
 * is legal and affordable; this only spends the AP and puts the man down.
 *
 * A minimum-step move costs more than the unit has, so AP floors at zero
 * rather than going negative. Unused AP is not banked (SPEC.md §4) — the
 * refill at endTurn is unconditional.
 *
 * A man who ends his move on an exfil hex is out (SPEC.md §10): off the board
 * at once, safe, and never tested on the way — he is gone before the
 * detection phase. `map` may be omitted where exfil does not matter. Where the
 * way out waits for a boat (`rules` given, M49d), a man who ends his move there
 * before it is in only waits: he boards it when it comes (boardBoat).
 */
export function moveUnit(state, unitId, plan, map = null, rules = null) {
  const laid = printsFor(map, rules, unitById(state.units, unitId), plan.path, state.turn, `${unitId}:${state.trailsLaid ?? 0}`);
  if (laid.length > 0) state = { ...state, prints: layPrints(state.prints ?? [], laid), trailsLaid: (state.trailsLaid ?? 0) + 1 };
  const destination = plan.path[plan.path.length - 1];
  if (map && isExfil(map, destination) && (!rules || exfilOpen(state, rules))) {
    // Charges do not leave with him (M13b): he sets them down on the last hex
    // he crossed short of the exfil, where another man can pick them up — on
    // the exfil itself nobody could stand to take one without going out too.
    const mover = unitById(state.units, unitId);
    const left = plan.path.findLast((hex) => !isExfil(map, hex)) ?? destination;
    const dropped = Array.from({ length: mover.charges }, () => ({ q: left.q, r: left.r }));
    return {
      ...state,
      units: state.units.map((unit) => (
        unit.id === unitId
          ? { ...unit, q: destination.q, r: destination.r, ap: 0, out: true, hidden: false, inContact: false, trail: [], charges: 0 }
          : unit
      )),
      droppedCharges: [...state.droppedCharges, ...dropped],
      selectedUnitId: state.selectedUnitId === unitId ? null : state.selectedUnitId,
      speech: say(state.speech, unitId, null),
    };
  }
  return {
    ...state,
    // A line is said where he stands: once he moves off, it goes (M14).
    speech: say(state.speech, unitId, null),
    units: state.units.map((unit) => (
      unit.id === unitId
        ? {
          ...unit,
          q: destination.q,
          r: destination.r,
          ap: Math.max(0, unit.ap - plan.total),
          hidden: false, // spending AP brings him out of hiding (SPEC.md §4)
          // Every hex he entered, for the detection phase (enemy.js testedHexes).
          trail: [...unit.trail, ...plan.path.slice(1)],
        }
        : unit
    )),
  };
}

/** Hold position: this man is done for the turn. SPEC.md §4, the `H` key. */
export function holdUnit(state, unitId) {
  return {
    ...state,
    units: state.units.map((unit) => (unit.id === unitId ? { ...unit, ap: 0 } : unit)),
  };
}

// --- actions (SPEC.md §4) -------------------------------------------------------
//
// Each takes the check from units.js first and returns the state unchanged if
// it fails, so a stray key press can never make an illegal move. Spending AP
// on anything but hiding brings a man out of hiding.

function spend(state, unitId, cost, changes = {}) {
  return {
    ...state,
    units: state.units.map((u) => (
      u.id === unitId ? { ...u, ap: Math.max(0, u.ap - cost), hidden: false, ...changes } : u
    )),
  };
}

/** Go to ground: pay the cost, lose the rest of the turn, hidden on this hex. */
export function hideUnit(state, unitId, rules) {
  const unit = unitById(state.units, unitId);
  if (!checkHide(unit, rules).ok) return state;
  const hidden = spend(state, unitId, unit.ap, { hidden: true });
  return { ...hidden, speech: say(hidden.speech, unitId, lineFor(unit, 'onHide', state)) };
}

/**
 * A gunner fires on an enemy: it will not spot or fire at the next detection check or
 * move in the next enemy phase. Gunfire is loud — the onFire hook sets how
 * loud — and is heard from the gunner's hex.
 */
export function suppressEnemy(state, unitId, enemyId, map, rules) {
  const unit = unitById(state.units, unitId);
  const enemy = state.enemies.find((e) => e.id === enemyId);
  const check = checkSuppress(map, unit, enemy, rules);
  if (!check.ok) return state;
  const alert = applyHook(unit, 'onFire', 'alert', rules.alert.gunfire).value;
  const fired = {
    ...spend(state, unitId, check.cost),
    enemies: state.enemies.map((e) => (e.id === enemyId ? { ...e, suppressed: true } : e)),
    firstShot: firstShotOf(state, unitId),
  };
  return makeNoise(fired, 'gunfire', unit, alert, rules).state;
}

/**
 * A gunner kills an enemy under suppression (SPEC.md §4 Kill). It is gone from
 * the board, and whoever it had in its sights is free of it; its body is left
 * where it fell for the rest of the garrison to find. One aimed shot from a
 * silenced Sten: quieter than the suppressing burst, through the same onFire
 * hook.
 */
export function killEnemy(state, unitId, enemyId, map, rules) {
  const unit = unitById(state.units, unitId);
  const enemy = state.enemies.find((e) => e.id === enemyId);
  const check = checkKill(map, unit, enemy, rules);
  if (!check.ok) return state;
  const alert = applyHook(unit, 'onFire', 'alert', rules.alert.silenced).value;
  const fired = {
    ...spend(state, unitId, check.cost),
    enemies: state.enemies.filter((e) => e.id !== enemyId),
    bodies: [...state.bodies, { enemyId, name: `the ${enemy.label.toLowerCase()}`, q: enemy.q, r: enemy.r, found: false, facing: restFacing(enemy) }],
    firstShot: firstShotOf(state, unitId),
  };
  const shot = reserveLost(makeNoise(fired, 'silenced', unit, alert, rules).state, enemy, rules);
  return { ...shot, speech: say(shot.speech, unitId, lineFor(unit, 'onKill', state)) };
}

// Who fired first, and when (M57): kept once a man has fired, a suppress, a
// fire back or a kill alike.
function firstShotOf(state, unitId) {
  return state.firstShot ?? { unitId, turn: state.turn };
}

// The way a dead enemy looked at rest, kept on his body (M42c): a squad sent
// for him stands where he fell and looks the same way. A post's first facing,
// a walker's as he was.
function restFacing(enemy) {
  return enemy.speed === 0 ? (enemy.sweep?.[0] ?? enemy.homeFacing ?? enemy.facing) : enemy.facing;
}

/**
 * The knife (SPEC.md §4, M12b): an enemy beside him that cannot see him is
 * killed, and it ends his turn. Like a gunner's kill it leaves a body, which
 * the garrison finds the same way. Silent where `noise.knife` is null (no
 * alert, no noise); where a mission gives it a radius (M48l, the aqueduct) it
 * is heard from his hex that far off and raises `alert.knife`, as a shot is.
 */
export function knifeEnemy(state, unitId, enemyId, rules) {
  const unit = unitById(state.units, unitId);
  const enemy = state.enemies.find((e) => e.id === enemyId);
  const check = checkKnife(unit, enemy, rules);
  if (!check.ok) return state;
  // `knifed` is for the board only (M16): a stain is drawn under the body.
  const spent = reserveLost(spend(state, unitId, unit.ap), enemy, rules);
  const knifed = {
    ...spent,
    speech: say(spent.speech, unitId, lineFor(unit, 'onKill', state)),
    enemies: state.enemies.filter((e) => e.id !== enemyId),
    bodies: [...state.bodies, { enemyId, name: `the ${enemy.label.toLowerCase()}`, q: enemy.q, r: enemy.r, found: false, knifed: true, facing: restFacing(enemy) }],
  };
  return rules.noise.knife === null ? knifed : makeNoise(knifed, 'knife', unit, rules.alert.knife, rules).state;
}

/** Throw a stone: a noise on that hex for the next enemy phase. */
export function throwStone(state, unitId, hex, map, rules) {
  const unit = unitById(state.units, unitId);
  const check = checkThrowStone(map, unit, hex, rules);
  if (!check.ok) return state;
  const thrown = makeNoise(spend(state, unitId, check.cost), 'stone', hex, rules.alert.stone, rules).state;
  // The sentries in earshot turn to it now (M13b), not in the enemy phase.
  const { enemies, turned } = turnSentriesNow(thrown.enemies, 'stone', hex, thrown.alert.points, rules);
  const noises = thrown.noises.map((n, i) => (i === thrown.noises.length - 1 ? { ...n, turnedNow: turned } : n));
  return { ...thrown, enemies, noises };
}

/** Spend a full turn dressing a wound: his pool and his charges come back next turn. */
export function stabiliseUnit(state, unitId, patientId) {
  const unit = unitById(state.units, unitId);
  const patient = unitById(state.units, patientId);
  const check = checkStabilise(unit, patient);
  if (!check.ok) return state;
  const spent = spend(state, unitId, check.cost);
  return {
    ...spent,
    units: spent.units.map((u) => (u.id === patientId ? { ...u, stabilised: true } : u)),
  };
}

/** Pack up his own parachute from the hex he stands on (SPEC.md §9). */
export function packParachute(state, unitId, rules) {
  const unit = unitById(state.units, unitId);
  if (!checkPackParachute(state.parachutes, unit, rules).ok) return state;
  return {
    ...spend(state, unitId, rules.actions.packParachute.apCost),
    // One a time: the first on his hex, whoever's it was (M15).
    parachutes: state.parachutes.filter((p, i, all) => i !== all.findIndex((c) => c.q === unit.q && c.r === unit.r)),
  };
}

/**
 * Signal the boat (SPEC.md §10, M41b): it lands `call.leadTurns` turns from
 * now and stays `openFor`. The caller asks first (the card): it cannot be
 * taken back once the turn has gone.
 */
export function signalBoat(state, unitId, rules, map) {
  const unit = unitById(state.units, unitId);
  const check = checkSignalBoat(state, unit, rules, map);
  if (!check.ok) return state;
  return { ...spend(state, unitId, check.cost), boatCalledTurn: state.turn };
}

/**
 * Board the boat (M49d): a man waiting on the exfil goes out, as if he had
 * just stepped there. The caller asks first where it would end the mission
 * short (exfilWouldFail with boardPlan).
 */
export function boardBoat(state, unitId, rules, map) {
  const unit = unitById(state.units, unitId);
  if (!checkBoardBoat(state, unit, rules, map).ok) return state;
  return moveUnit(state, unitId, boardPlan(unit), map, rules);
}

/** Boarding as a move of no steps onto the hex he stands on, for exfilWouldFail. */
export function boardPlan(unit) {
  return { path: [{ q: unit.q, r: unit.r }], steps: 0, cost: 0, affordable: true };
}

/** Pick up one dropped charge from his own hex. */
export function pickUpCharge(state, unitId, rules) {
  const unit = unitById(state.units, unitId);
  const check = checkPickUpCharge(state.droppedCharges, unit, rules);
  if (!check.ok) return state;
  const index = state.droppedCharges.findIndex((c) => c.q === unit.q && c.r === unit.r);
  const picked = spend(state, unitId, check.cost, { charges: unit.charges + 1 });
  const droppedCharges = state.droppedCharges.filter((_, i) => i !== index);
  return {
    ...picked,
    units: picked.units.map((u) => (u.id === unitId ? takeWeight(u, rules) : u)),
    droppedCharges,
    // An emptied canister is pulled under cover: no longer there to find (M40).
    canisters: (state.canisters ?? []).filter((c) => !(c.q === unit.q && c.r === unit.r) || droppedCharges.some((d) => d.q === c.q && d.r === c.r)),
  };
}

/**
 * The weight of a charge just taken by a man who did not jump with one (M38):
 * it comes off what he has left this turn and off this turn's pool at once,
 * so a charge handed to a fast man does not get one fast turn for nothing.
 * `unit` already carries the charge.
 */
function takeWeight(unit, rules) {
  const loss = overloadApLoss(unit, rules);
  if (loss === 0) return unit;
  return { ...unit, ap: Math.max(0, unit.ap - loss), apMax: Math.max(1, unit.apMax - loss) };
}

/** Hand one charge to the man beside him (SPEC.md §4, M11b): the giver pays, the taker does not. */
export function passCharge(state, giverId, receiverId, rules) {
  const giver = unitById(state.units, giverId);
  const receiver = unitById(state.units, receiverId);
  const check = checkPassCharge(giver, receiver, rules);
  if (!check.ok) return state;
  const next = spend(state, giverId, check.cost, { charges: giver.charges - 1 });
  return { ...next, units: next.units.map((u) => (u.id === receiverId ? takeWeight({ ...u, charges: u.charges + 1 }, rules) : u)) };
}

/**
 * Set a charge on the objective this man is standing beside (SPEC.md §7). The
 * onPlaceCharge hook sets what it costs him and how long its fuse burns;
 * `fuse` is the time pencil he picked (M30), the default one if left out.
 */
export function placeCharge(state, unitId, rules, fuse = undefined) {
  const unit = unitById(state.units, unitId);
  const check = checkPlaceCharge(state, unit, rules, fuse);
  if (!check.ok) return state;
  const spent = spend(state, unitId, check.cost, { charges: unit.charges - 1 });
  return {
    ...spent,
    speech: say(spent.speech, unitId, lineFor(unit, 'onPlaceCharge', state)),
    charges: [...state.charges, { objectiveId: check.objective.id, q: unit.q, r: unit.r, fuse: check.fuse, length: check.fuse, unitId }],
  };
}

/**
 * A scout cuts the exchange line: a full turn, destroyed at once. No noise, so
 * nobody comes to look, but the garrison notices its telephones go dead:
 * alert.lineCut (M15).
 */
export function cutLine(state, unitId, rules) {
  const unit = unitById(state.units, unitId);
  const check = checkCutLine(state, unit, rules);
  if (!check.ok) return state;
  const cut = {
    ...spend(state, unitId, check.cost),
    alert: raiseAlert(state.alert, rules.alert.lineCut, rules),
    objectives: state.objectives.map((o) => (o.id === check.objective.id ? { ...o, destroyed: true, cut: true } : o)),
  };
  // Destroyed quietly, and it pays back all the same (SPEC.md §7), said in
  // the report at once, as the RAF diversion is.
  const paid = applyPayoff(cut, check.objective, rules);
  return { ...paid.state, report: [...state.report, ...paid.events] };
}

/**
 * Swim the canal (SPEC.md §4): a full turn, and he comes out on the far bank,
 * where the detection phase tests him like any hex he entered. `map` is the
 * effective map, where a blown bridge is water.
 */
export function swimAcross(state, unitId, target, map, rules) {
  const unit = unitById(state.units, unitId);
  if (!checkSwim(map, state, unit, target, rules).ok) return state;
  const spent = spend(state, unitId, unit.ap);
  return {
    ...spent,
    speech: say(spent.speech, unitId, null),
    units: spent.units.map((u) => (u.id === unitId ? { ...u, q: target.q, r: target.r, trail: [...u.trail, target] } : u)),
  };
}

/** Can the RAF diversion be called now (SPEC.md §4)? { ok, reason }. */
export function checkDiversion(state, rules) {
  if (state.outcome) return { ok: false, reason: 'the mission is over' };
  if (state.phase === 'drop') return { ok: false, reason: 'not before the drop' };
  if (rules.diversion.uses < 1) return { ok: false, reason: 'not on this mission' };
  if (state.diversionsCalled >= rules.diversion.uses) return { ok: false, reason: rules.diversion.uses === 1 ? 'already called' : 'all called' };
  if (!state.units.some((u) => u.leader && !u.dead)) return { ok: false, reason: 'the leader carried the radio, and he is dead' };
  return { ok: true, reason: null };
}

/** Call the RAF diversion: no AP, up to diversion.uses times, while the leader lives. */
export function callDiversion(state, rules) {
  if (!checkDiversion(state, rules).ok) return state;
  const diverted = divertGarrison(state, rules);
  return { ...diverted.state, diversionsCalled: state.diversionsCalled + 1, report: [...state.report, ...diverted.events] };
}

/** Wait for a click on the target of an action; null cancels. */
export function setTargeting(state, action) {
  return { ...state, targeting: action };
}

/** Show or hide every patrol route. SPEC.md §4, the `R` key. */
export function toggleRoutes(state) {
  return { ...state, showRoutes: !state.showRoutes };
}

/**
 * End the player phase and run the rest of the turn, then see whether the
 * mission is over. Turn 20 is the last playable turn: ending it is dawn
 * (SPEC.md §10), and the clock does not go past it.
 */
export function endTurn(state, rules, map) {
  if (state.outcome || state.phase !== 'play') return state;
  const dawn = isDawn(state, rules);
  return settleMission(playOutTurn(state, rules, map, dawn), rules, map, { dawn });
}

/**
 * The phases after the player phase, in SPEC.md §4's order: detection, enemy
 * phase, fuses, alert decay. `map` is the loaded map; each phase gets the map
 * as the demolitions have left it.
 */
function playOutTurn(state, rules, baseMap, dawn) {
  const map = effectiveMap(baseMap, state.objectives, rules, state);
  const detected = runDetection(state, map, rules);
  const moved = runEnemyPhase(detected.state, map, rules);
  // Detection before the enemy phase, so a man shot and killed is gone before
  // anyone walks up to him — and the enemy beside him then finds the body.
  const fused = runFusePhase(moved.state, rules);
  const decayed = decayAlert(fused.state, rules);
  // Prints at the end of their last turn are filled in (M57).
  const next = { ...decayed.state, prints: agePrints(decayed.state.prints ?? [], state.turn, rules) };

  return {
    ...next,
    turn: dawn ? state.turn : state.turn + 1,
    report: [...detected.events, ...moved.events, ...fused.events, ...decayed.events, ...trainEvents(state, next, rules, baseMap), ...boatEvents(state, { ...next, turn: dawn ? state.turn : state.turn + 1 }, rules, baseMap)],
    speech: speechFrom(detected.events, next.units, state),
    // Pools are refilled from where everyone is standing at the turn boundary,
    // so the leader's command radius is measured now, not mid-turn.
    // A turn lost to a bad landing is spent now.
    units: fillActionPoints(next.units.map(spendLostTurn), rules).map((unit) => ({ ...unit, trail: [] })),
    selectedHex: null,
    targeting: null,
    // A dead man cannot stay selected.
    selectedUnitId: next.units.some((u) => u.id === state.selectedUnitId && onBoard(u)) ? state.selectedUnitId : null,
  };
}

function spendLostTurn(unit) {
  return unit.turnsLost > 0 ? { ...unit, turnsLost: unit.turnsLost - 1 } : unit;
}

/**
 * Is the mission over (scoring.js missionCheck)? If so, settle it: men who
 * withdraw get out, charges still burning play out turn by turn until they
 * have all gone off or dawn comes, and the outcome is recorded. Called after
 * every turn and after every player action — the last man stepping onto the
 * exfil ends the mission there and then.
 */
export function settleMission(state, rules, map, { dawn = false } = {}) {
  if (state.outcome || state.phase !== 'play') return state;
  // An exercise is never settled (M47): nothing is at stake in a lesson.
  if (rules.mission.exercise) return state;
  const check = missionCheck(state, rules, { dawn });
  if (!check) return state;

  let next = state;
  if (check.withdraw) {
    next = { ...next, units: next.units.map((u) => (onBoard(u) ? { ...u, out: true, withdrew: true } : u)) };
  }
  const report = [...next.report];
  let endedAtDawn = dawn;
  while (!endedAtDawn && next.charges.length > 0) {
    endedAtDawn = isDawn(next, rules);
    next = playOutTurn(next, rules, map, endedAtDawn);
    report.push(...next.report);
  }
  return {
    ...next,
    report,
    outcome: finalOutcome(next, rules, check, next.turn, endedAtDawn),
    selectedUnitId: null,
    targeting: null,
  };
}

/**
 * A move onto the exfil that would end the mission short of success (M14, from
 * playtesting: a man walked out and the mission was lost): the outcome it
 * would settle on, or null. The same move and settleMission a click makes, so
 * charges still burning, which may yet finish the job, are counted.
 */
export function exfilWouldFail(state, unitId, plan, rules, map) {
  if (!isExfil(map, plan.path[plan.path.length - 1]) || !exfilOpen(state, rules)) return null;
  const { outcome } = settleMission(moveUnit(state, unitId, plan, map, rules), rules, map);
  return outcome && outcome.kind !== 'success' ? outcome : null;
}

export function isDawn(state, rules) {
  return state.turn >= lastTurn(state, rules);
}

export function selectedUnit(state) {
  return state.selectedUnitId === null ? null : unitById(state.units, state.selectedUnitId);
}

/**
 * The next trooper after the currently selected one, for Tab. Prefers troopers
 * with AP left, because cycling onto a man who cannot move is a wasted press;
 * falls back to plain order once everyone is spent.
 */
export function nextUnitId(state) {
  const units = state.units.filter(onBoard);
  if (units.length === 0) return null;
  const from = units.findIndex((u) => u.id === state.selectedUnitId);

  for (const onlyWithAp of [true, false]) {
    for (let i = 1; i <= units.length; i++) {
      const candidate = units[(from + i + units.length) % units.length];
      if (!onlyWithAp || candidate.ap > 0) return candidate.id;
    }
  }
  return units[0].id;
}
