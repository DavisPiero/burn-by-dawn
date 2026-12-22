// Sabotage: objectives, charges, fuses and explosions (SPEC.md §7), and the
// two ways over or round them that are not a charge — cutting the exchange
// line and swimming the canal once the bridge is down (§4 Actions).
//
// Pure functions over plain data. Where objectives stand is data/map.json;
// what each kind needs, how far it blasts and how loud it is lives in
// data/rules.json objectives. Nothing here knows an objective by id: the
// bridge is special only because its kind says its hexes become canal.

import { hexDistance, NEIGHBOR_DIRS } from './hex.js';
import { columnOf, hexKey, isInPlay, isPassable, reachableWithin, terrainAt, terrainIdAt } from './map.js';
import { applyHit, makeNoise, reserveLost } from './enemy.js';
import { applyHook } from './traits.js';
import { canAct, chargeCapacity, isWounded, occupiedHexes, onBoard, result, woundedLine } from './units.js';

// --- setup -------------------------------------------------------------------

/**
 * Check map.json objectives and exfil against rules.json. Called with both
 * files in hand (state.js createInitialState), since the kinds live in one and
 * the placements in the other.
 */
export function validateSabotage(map, rules, mapUrl = 'data/map.json', rulesUrl = 'data/rules.json') {
  const kinds = rules.objectives;
  if (!kinds || typeof kinds !== 'object') throw new Error(`${rulesUrl}: expected an "objectives" object of kinds`);
  for (const [id, kind] of Object.entries(kinds)) {
    for (const field of ['chargesNeeded', 'blastRadius', 'killRadius', 'alert', 'score']) {
      if (!Number.isInteger(kind[field]) || kind[field] < 0) {
        throw new Error(`${rulesUrl}: objectives.${id}.${field} must be a non-negative integer`);
      }
    }
    if (kind.killRadius > kind.blastRadius) throw new Error(`${rulesUrl}: objectives.${id}.killRadius must be no more than its blastRadius`);
    if (kind.chargesNeeded < 1) throw new Error(`${rulesUrl}: objectives.${id}.chargesNeeded must be at least 1`);
    if (typeof kind.cutLine !== 'boolean') throw new Error(`${rulesUrl}: objectives.${id}.cutLine must be true or false`);
    if (typeof kind.setsOff !== 'boolean') throw new Error(`${rulesUrl}: objectives.${id}.setsOff must be true or false`);
    if (kind.chargePointMoveCost != null && !(Number.isInteger(kind.chargePointMoveCost) && kind.chargePointMoveCost >= 1)) {
      // Pathing's heuristic needs every step to cost at least 1 (map.js enterCost).
      throw new Error(`${rulesUrl}: objectives.${id}.chargePointMoveCost must be a whole number, at least 1`);
    }
    // Only a kind this map places needs its ruins in the legend (M29: the
    // airfield has no canal for France's bridge to become).
    const placed = map.objectives?.some((o) => o.kind === id);
    if (placed && kind.destroyedTerrain !== null && !legendCharFor(map, kind.destroyedTerrain)) {
      throw new Error(`${rulesUrl}: objectives.${id}.destroyedTerrain "${kind.destroyedTerrain}" has no character in ${mapUrl} legend`);
    }
  }

  const hexList = (list, where, needPassable) => {
    if (!Array.isArray(list) || list.length === 0) throw new Error(`${where} must be a non-empty list of [q, r]`);
    list.forEach((hex, i) => {
      if (!Array.isArray(hex) || hex.length !== 2 || !hex.every(Number.isInteger)) {
        throw new Error(`${where}[${i}] must be a [q, r] pair of integers`);
      }
      if (!isInPlay(map, hex[0], hex[1])) throw new Error(`${where}[${i}] (${hex}) is off the map or out of play`);
      if (needPassable && !isPassable(terrainAt(map, hex[0], hex[1]))) {
        throw new Error(`${where}[${i}] (${hex}) is ${terrainIdAt(map, hex[0], hex[1])}, which nobody can stand on`);
      }
    });
  };

  if (!Array.isArray(map.objectives) || map.objectives.length === 0) throw new Error(`${mapUrl}: needs an "objectives" list`);
  const ids = new Set();
  const chargeHexes = new Set();
  map.objectives.forEach((o, i) => {
    const where = `${mapUrl}: objectives[${i}]`;
    if (typeof o.id !== 'string' || ids.has(o.id)) throw new Error(`${where} needs a unique "id"`);
    ids.add(o.id);
    if (typeof o.label !== 'string' || o.label === '') throw new Error(`${where} needs a "label"`);
    if (!kinds[o.kind]) throw new Error(`${where} has kind "${o.kind}", which ${rulesUrl} objectives does not define`);
    if (o.primary !== undefined && typeof o.primary !== 'boolean') throw new Error(`${where} "primary" must be true or false`);
    hexList(o.hexes, `${where} hexes`, false);
    hexList(o.chargeHexes, `${where} chargeHexes`, true);
    if (o.chargeHexes.length < kinds[o.kind].chargesNeeded) {
      throw new Error(`${where} needs ${kinds[o.kind].chargesNeeded} charges on separate hexes but lists ${o.chargeHexes.length} chargeHexes`);
    }
    for (const [q, r] of o.chargeHexes) {
      if (chargeHexes.has(hexKey(q, r))) throw new Error(`${where} charge hex (${q}, ${r}) belongs to two objectives`);
      chargeHexes.add(hexKey(q, r));
    }
  });
  // The map's targets must suit the mission's win condition (M28, missions.js):
  // destroyPrimary wants exactly one primary; destroyCount wants none, and at
  // least as many of its kind as it counts.
  const win = rules.mission?.win;
  const primaries = map.objectives.filter((o) => o.primary).length;
  if (win?.condition === 'destroyCount') {
    if (primaries !== 0) throw new Error(`${mapUrl}: a destroyCount mission has no "primary" objective`);
    const of = map.objectives.filter((o) => o.kind === win.kind).length;
    if (of < win.count) throw new Error(`${mapUrl}: the win wants ${win.count} "${win.kind}" objectives, and the map has ${of}`);
  } else if (primaries !== 1) {
    throw new Error(`${mapUrl}: exactly one objective must be "primary"`);
  }
  hexList(map.exfil, `${mapUrl}: exfil`, true);

  for (const [id, kind] of Object.entries(kinds)) {
    const payoff = kind.payoff;
    if (!payoff || typeof payoff.noReserve !== 'boolean' || !Number.isInteger(payoff.withdrawPatrols) || payoff.withdrawPatrols < 0) {
      throw new Error(`${rulesUrl}: objectives.${id}.payoff needs "noReserve" (true or false) and "withdrawPatrols" (a whole number, 0 for none)`);
    }
    if (!Number.isInteger(kind.reinforcements) || kind.reinforcements < 0) {
      throw new Error(`${rulesUrl}: objectives.${id} needs "reinforcements" (a whole number, 0 for none)`);
    }
  }

  // Time pencils (M30): null, or a range of whole turns that takes in the default fuse.
  const choice = rules.charges.fuseChoice;
  if (choice !== null && choice !== undefined) {
    const { min, max } = choice;
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || min > rules.charges.fuseTurns || max < rules.charges.fuseTurns) {
      throw new Error(`${rulesUrl}: charges.fuseChoice must be null or { min, max }, whole turns from 1, with fuseTurns (${rules.charges.fuseTurns}) between them`);
    }
  }

  const swim = rules.actions?.swim;
  if (!swim || !(swim.requiresDestroyed === null || kinds[swim.requiresDestroyed]) || !map.terrain[swim.across]) {
    throw new Error(`${rulesUrl}: actions.swim needs "requiresDestroyed" (an objective kind, or null for none) and "across" (a terrain id)`);
  }
  if (!rules.alert.states.some((s) => s.id === rules.explosionFloor)) {
    throw new Error(`${rulesUrl}: "explosionFloor" must be an alert state id`);
  }
}

function legendCharFor(map, terrainId) {
  return Object.keys(map.legend).find((c) => map.legend[c] === terrainId) ?? null;
}

/** The objectives as mission state: placement plus what has happened to them. */
export function createObjectives(map) {
  return map.objectives.map((o) => ({
    id: o.id,
    label: o.label,
    kind: o.kind,
    primary: o.primary ?? false,
    art: o.art ?? null, // which picture of its kind (art only, M29)
    hexes: o.hexes.map(([q, r]) => ({ q, r })),
    chargeHexes: o.chargeHexes.map(([q, r]) => ({ q, r })),
    detonated: 0, // charges that have gone off on it
    spent: [], // charge points that have gone off: nothing more is set there (M49d)
    destroyed: false,
    cut: false, // destroyed by a scout cutting the line, not by a charge
  }));
}

export function kindOf(objective, rules) {
  return rules.objectives[objective.kind];
}

const onHex = (hex) => (h) => h.q === hex.q && h.r === hex.r;

/** The objective this hex is a charge hex of, or null. */
export function objectiveForChargeHex(objectives, hex) {
  return objectives.find((o) => o.chargeHexes.some(onHex(hex))) ?? null;
}

/**
 * A charge point that has gone off (M49d, the operator's: two points blown
 * twice made four): spent, so nothing more is set on it.
 */
export function isSpentPoint(objective, hex) {
  return (objective.spent ?? []).some(onHex(hex));
}

/** The objective whose footprint or charge hexes include this hex, for hover. */
export function objectiveAt(objectives, hex) {
  return objectives.find((o) => o.hexes.some(onHex(hex))) ?? objectiveForChargeHex(objectives, hex);
}

export function isExfil(map, hex) {
  return map.exfil.some(([q, r]) => q === hex.q && r === hex.r);
}

/**
 * The turn the boat lands and the way out opens (SPEC.md §10), or null where
 * it is open all night: the mission's `exfil.opensTurn`, or sooner if a man
 * has signalled (state.boatCalledTurn, M41b), `call.leadTurns` after he did.
 */
export function boatLands(state, rules) {
  const opens = rules.exfil?.opensTurn ?? null;
  if (opens === null) return null;
  const called = state.boatCalledTurn ?? null;
  const lead = rules.exfil.call?.leadTurns ?? null;
  return called !== null && lead !== null ? Math.min(opens, called + lead) : opens;
}

/** Is the way out open this turn (SPEC.md §10)? Always, unless the mission has a boat that has not landed. */
export function exfilOpen(state, rules) {
  const lands = boatLands(state, rules);
  return lands === null || state.turn >= lands;
}

/**
 * The last turn of the night (SPEC.md §4, §10): the turn limit, or where the
 * boat stays only `exfil.openFor` turns, the last of those if that is sooner.
 */
export function lastTurn(state, rules) {
  const lands = boatLands(state, rules);
  const stays = rules.exfil?.openFor ?? null;
  return lands === null || stays === null ? rules.turnLimit : Math.min(rules.turnLimit, lands + stays - 1);
}

/** How much of the night has gone, 0 on the first turn to 1 on the last: what the board's light runs on. No rule reads it. */
export function nightGone(state, rules) {
  return Math.min(1, Math.max(0, (state.turn - 1) / Math.max(1, lastTurn(state, rules) - 1)));
}

/**
 * Signal the boat (SPEC.md §10, M41b): a man beside an exfil hex calls it in
 * early. Not where the mission has no call, once it has been called or is in,
 * or when it would land no sooner than it is coming anyway.
 */
export function checkSignalBoat(state, unit, rules, map) {
  const call = rules.exfil?.call ?? null;
  const cost = call?.apCost ?? 0;
  if (!call || boatLands(state, rules) === null) return result(cost, 'no boat to signal');
  const busy = canAct(unit, cost);
  if (busy) return result(cost, busy);
  if (exfilOpen(state, rules)) return result(cost, 'the boat is in');
  if ((state.boatCalledTurn ?? null) !== null) return result(cost, `the boat has the signal: in on turn ${boatLands(state, rules)}`);
  if (state.turn + call.leadTurns >= rules.exfil.opensTurn) return result(cost, `the boat is already on its way: in on turn ${rules.exfil.opensTurn}`);
  if (!map.exfil.some(([q, r]) => hexDistance(unit, { q, r }) <= 1)) return result(cost, 'he must be at the water by the exfil');
  return { ...result(cost, null), lands: state.turn + call.leadTurns, leaves: state.turn + call.leadTurns + (rules.exfil.openFor ?? 1) - 1 };
}

/**
 * Board the boat (SPEC.md §10, M49d, the operator's): a man waiting on an exfil
 * hex goes out once the boat is in, for no AP. Where the way out is open all
 * night, ending a move there is enough, and there is nothing to board.
 */
export function checkBoardBoat(state, unit, rules, map) {
  if (boatLands(state, rules) === null) return result(0, 'no boat to board');
  if (!unit || !onBoard(unit)) return result(0, 'not on the board');
  if (!isExfil(map, unit)) return result(0, 'he must be on the beach at the exfil');
  if (!exfilOpen(state, rules)) return result(0, `the boat is in on turn ${boatLands(state, rules)}: wait here for it`);
  return result(0, null);
}

/** The men waiting on the exfil for a boat that is in, who have only to board it (M49d). */
export function waitingToBoard(state, rules, map) {
  return state.units.filter((u) => checkBoardBoat(state, u, rules, map).ok);
}

// --- the map as the demolitions have left it -----------------------------------

const effectiveMaps = new WeakMap();

/**
 * The map with every destroyed objective's hexes turned into its kind's
 * `destroyedTerrain` (a blown bridge becomes canal), and with `moveCosts`: the
 * charge points of a kind with a `chargePointMoveCost` cost that to enter,
 * whatever their ground (M26d: the fuel dump's are on the ridge, and a man
 * beside it stalled). Everything that paths or looks — troopers, enemies, the
 * readout — should be handed this, not the loaded map. The same objectives
 * list always gives back the same map object, so callers can compare by
 * identity.
 *
 * The exfil's hexes are ground like any other before the boat is in (M49d, the
 * operator's): men may wait there, and go out once it lands (moveUnit,
 * checkBoardBoat). `state` is no longer read.
 */
export function effectiveMap(map, objectives, rules, state = null) {
  const cached = effectiveMaps.get(objectives);
  if (cached && cached.base === map) return cached.map;
  let rows = map.rows;
  for (const o of objectives) {
    const terrain = kindOf(o, rules).destroyedTerrain;
    if (!o.destroyed || terrain === null) continue;
    const char = legendCharFor(map, terrain);
    rows = rows.map((row, r) => {
      const hexes = o.hexes.filter((h) => h.r === r);
      if (hexes.length === 0) return row;
      const chars = row.split('');
      for (const h of hexes) chars[columnOf(h.q, r)] = char;
      return chars.join('');
    });
  }
  const moveCosts = new Map();
  for (const o of objectives) {
    const cost = kindOf(o, rules).chargePointMoveCost;
    if (cost != null) for (const h of o.chargeHexes) moveCosts.set(hexKey(h.q, h.r), cost);
  }
  const damaged = rows === map.rows && moveCosts.size === 0 ? map : { ...map, rows, moveCosts };
  effectiveMaps.set(objectives, { base: map, map: damaged });
  return damaged;
}

// --- checks --------------------------------------------------------------------

/** What placing a charge would cost this man and how long its fuse would be. */
export function chargeNumbers(unit, rules) {
  return {
    apCost: applyHook(unit, 'onPlaceCharge', 'apCost', rules.charges.placeApCost).value,
    fuse: pencilFuse(unit, rules.charges.fuseTurns),
  };
}

// A fuse of `turns` as this man sets it: his onPlaceCharge hook on it (Steady
// Hands takes a turn off), never below one fuse phase.
function pencilFuse(unit, turns) {
  return Math.max(1, applyHook(unit, 'onPlaceCharge', 'fuse', turns).value);
}

/**
 * The time pencils this man could set a charge with now (SPEC.md §7, M30):
 * one for each length in `charges.fuseChoice`, his hook applied to each, the
 * default (`fuseTurns`) marked. `blows` is the turn it goes off at the end
 * of; a pencil that would go off after dawn is `afterDawn` and cannot be
 * picked. With no choice (France) there is one pencil, the default, and dawn
 * does not strike it out: as it always was.
 */
export function pencils(state, unit, rules) {
  const choice = rules.charges.fuseChoice;
  const lengths = choice ? Array.from({ length: choice.max - choice.min + 1 }, (_, i) => choice.min + i) : [rules.charges.fuseTurns];
  return lengths.map((turns) => {
    const fuse = pencilFuse(unit, turns);
    const blows = state.turn + fuse - 1;
    return { fuse, blows, afterDawn: Boolean(choice) && blows > lastTurn(state, rules), isDefault: turns === rules.charges.fuseTurns };
  });
}

/**
 * The blasts a charge set on `objective` at `from` would make when it goes off
 * (M30b): its own, and if it would finish the objective (with the charges
 * already on it), every objective that sets off — each round its own hexes,
 * by its own radii. Each is { q, r, radius, killRadius, label }.
 */
export function blastsOfCharge(state, objective, from, rules) {
  const kind = kindOf(objective, rules);
  const on = state.charges.filter((c) => c.objectiveId === objective.id);
  const at = [{ q: from.q, r: from.r }, ...on.map((c) => ({ q: c.q, r: c.r }))];
  const blasts = at.map((h) => ({ q: h.q, r: h.r, radius: kind.blastRadius, killRadius: kind.killRadius, label: objective.label }));
  if (objective.detonated + on.length + 1 < kind.chargesNeeded) return blasts;
  for (const link of chainFrom(state.objectives, objective, at, rules)) {
    const k = kindOf(link.objective, rules);
    for (const h of link.at) blasts.push({ q: h.q, r: h.r, radius: k.blastRadius, killRadius: k.killRadius, label: link.objective.label });
  }
  return blasts;
}

/**
 * Who a charge set now with this fuse would catch (M30b, the operator's: "very
 * easy to have the team too close to the blasts"): every man on the board
 * inside its blasts who could not walk out of them before it goes off — this
 * turn's AP left (the setter's after placing it) and a full pool for each turn
 * after, over the ground's move costs. Returns the men's short names.
 */
export function caughtBy(state, map, setter, objective, fuse, rules) {
  const blasts = blastsOfCharge(state, objective, setter, rules);
  const placeCost = chargeNumbers(setter, rules).apCost;
  const caught = [];
  for (const man of state.units) {
    if (!onBoard(man) || !blastEffect(blasts, man)) continue;
    const now = man.id === setter.id ? Math.max(0, man.ap - placeCost) : man.ap;
    const budget = now + (fuse - 1) * man.apMax;
    const reach = reachableWithin(map, man, budget, null);
    const clear = [...reach.values()].some((h) => !blastEffect(blasts, h));
    if (!clear) caught.push(man.shortName);
  }
  return caught;
}

/**
 * The pencil that would go off with the charges already burning on this
 * man's target (M42): the same turn as the last of them, so the target goes
 * up in one bang (SPEC.md §7 "One objective, one explosion"). Null where no
 * charge burns on it, or none of his pencils reaches that turn.
 */
export function pencilWithTheOthers(state, unit, rules) {
  const objective = objectiveForChargeHex(state.objectives, unit);
  const on = objective ? state.charges.filter((c) => c.objectiveId === objective.id) : [];
  if (!rules.charges.fuseChoice || on.length === 0) return null;
  const blows = state.turn + Math.max(...on.map((c) => c.fuse)) - 1;
  return pencils(state, unit, rules).find((p) => !p.afterDawn && p.blows === blows) ?? null;
}

/**
 * The pencil the game offers first, the one C or Enter takes (M30b): the
 * default, or if that would catch one of the stick, the shortest longer one
 * that lets them all get clear. Where charges already burn on his target
 * (M42), the one that goes off with them, if it lets every man get clear.
 * With no choice (France), the one fuse.
 */
export function offeredPencil(state, map, unit, rules) {
  const plain = defaultPencil(state, unit, rules);
  const objective = objectiveForChargeHex(state.objectives, unit);
  if (!rules.charges.fuseChoice || !plain || !objective) return plain;
  const together = pencilWithTheOthers(state, unit, rules);
  if (together && caughtBy(state, map, unit, objective, together.fuse, rules).length === 0) return together;
  const longer = pencils(state, unit, rules).filter((p) => !p.afterDawn && p.fuse >= plain.fuse);
  return longer.find((p) => caughtBy(state, map, unit, objective, p.fuse, rules).length === 0) ?? plain;
}

/**
 * The blasts still to come from charges set and burning past this turn
 * (M30b): each charge's, and a chain's once its objective would be finished,
 * with `blows`, the turn it goes off at the end of, and `label`.
 */
export function laterBlasts(state, rules) {
  const blasts = [];
  for (const o of state.objectives) {
    const on = state.charges.filter((c) => c.objectiveId === o.id);
    if (on.length === 0 || o.destroyed) continue;
    const kind = kindOf(o, rules);
    for (const c of on) {
      if (c.fuse <= 1) continue;
      blasts.push({ q: c.q, r: c.r, radius: kind.blastRadius, killRadius: kind.killRadius, label: o.label, blows: state.turn + c.fuse - 1 });
    }
    const last = Math.max(...on.map((c) => c.fuse));
    if (last <= 1 || o.detonated + on.length < kind.chargesNeeded) continue;
    for (const link of chainFrom(state.objectives, o, on, rules)) {
      const k = kindOf(link.objective, rules);
      for (const h of link.at) blasts.push({ q: h.q, r: h.r, radius: k.blastRadius, killRadius: k.killRadius, label: link.objective.label, blows: state.turn + last - 1 });
    }
  }
  return blasts;
}

/**
 * The pencil C or Enter takes: the default, or if dawn strikes that out, the
 * longest still in time. Null when every pencil is struck out.
 */
export function defaultPencil(state, unit, rules) {
  const open = pencils(state, unit, rules).filter((p) => !p.afterDawn);
  return open.find((p) => p.isDefault) ?? open[open.length - 1] ?? null;
}

/**
 * Place a charge (SPEC.md §4, §7): carrying one, on a charge hex of an
 * objective that still needs charges, with no charge already on that hex.
 * `fuse` is the pencil picked (M30); left out, the default one. Adds
 * `objective` and `fuse` to the usual { ok, cost, reason }.
 */
export function checkPlaceCharge(state, unit, rules, fuse = undefined) {
  const { apCost } = chargeNumbers(unit, rules);
  const choices = unit ? pencils(state, unit, rules) : [];
  const picked = fuse === undefined ? (unit ? defaultPencil(state, unit, rules) : null) : choices.find((p) => p.fuse === fuse) ?? null;
  const out = (reason, objective = null) => ({ ...result(apCost, reason), fuse: picked?.fuse ?? fuse ?? rules.charges.fuseTurns, objective });
  const busy = canAct(unit, apCost);
  if (busy) return out(busy);
  if (unit.charges <= 0) return out('carrying no charge');
  const objective = objectiveForChargeHex(state.objectives, unit);
  if (!objective) return out('not on a charge hex');
  if (objective.destroyed) return out(`${objective.label} is already destroyed`, objective);
  if (state.charges.some(onHex(unit))) return out('a charge is already set here', objective);
  if (isSpentPoint(objective, unit)) return out('this point has gone off already — set it on another', objective);
  const set = state.charges.filter((c) => c.objectiveId === objective.id).length;
  if (objective.detonated + set >= kindOf(objective, rules).chargesNeeded) return out(`${objective.label} has all the charges it needs`, objective);
  if (!picked) return out(fuse === undefined ? 'every pencil would go off after dawn' : `no ${fuse}-turn pencil`, objective);
  if (picked.afterDawn) return out(`a ${picked.fuse}-turn pencil would go off after dawn`, objective);
  return out(null, objective);
}

/** A full turn: nothing spent yet, and it takes the whole pool. */
function fullTurn(unit) {
  if (!unit || !onBoard(unit)) return 'not on the board';
  if (unit.ap === 0 || unit.ap < unit.apMax) return 'takes a full turn — he has already spent AP';
  return null;
}

/** Cut the line (SPEC.md §4, §7): a scout, a full turn, on a charge hex of a cuttable objective. */
export function checkCutLine(state, unit, rules) {
  const cost = unit ? unit.apMax : 0;
  if (!unit || !rules.roles[unit.role].cutLine) return result(cost, `a ${unit ? unit.roleLabel.toLowerCase() : 'trooper'} cannot cut the line`);
  const objective = objectiveForChargeHex(state.objectives, unit);
  if (!objective || !kindOf(objective, rules).cutLine) {
    const cuttable = state.objectives.find((o) => kindOf(o, rules).cutLine);
    return result(cost, `not on a charge point of ${cuttable ? `the ${cuttable.label}` : 'anything he can cut'}`);
  }
  if (objective.destroyed) return result(cost, `${objective.label} is already destroyed`);
  if (state.charges.some((c) => c.objectiveId === objective.id)) return result(cost, 'a charge is already set on it');
  // Said plainly (M20: a playtester took it for being seen, as a man who has
  // just walked onto the point is often spotted there): it wants a whole turn.
  const busy = fullTurn(unit);
  if (busy && onBoard(unit) && unit.ap > 0) return { ...result(cost, 'it takes his whole turn, and he has spent AP getting here — stay on this point and cut it at the start of next turn'), objective };
  return { ...result(cost, busy), objective };
}

/**
 * The hexes this man could swim to (SPEC.md §4, M16): any free hex on the far
 * bank that shares a hex of water with his own — across one canal hex, at any
 * angle, not only straight over (straight over offered one landing, often not
 * the nearest). Never onto a crossing (`swim.crossings`, the bridge and the
 * lock): that is not a bank, and the lock sits in the water, so it offered a
 * swim onto water. The far bank is the ground he cannot walk to without a
 * crossing. A man on a crossing walks off it to swim.
 */
export function swimTargets(map, state, unit, rules) {
  const { across, crossings } = rules.actions.swim;
  const isCrossing = (q, r) => crossings.includes(terrainIdAt(map, q, r));
  if (isCrossing(unit.q, unit.r)) return [];
  const blocked = occupiedHexes(state.units, unit.id, state.enemies);
  const bank = bankOf(map, unit, isCrossing);
  const targets = new Map();
  for (const d of NEIGHBOR_DIRS) {
    const water = { q: unit.q + d.q, r: unit.r + d.r };
    if (terrainIdAt(map, water.q, water.r) !== across) continue;
    for (const e of NEIGHBOR_DIRS) {
      const land = { q: water.q + e.q, r: water.r + e.r };
      const key = hexKey(land.q, land.r);
      if (targets.has(key) || bank.has(key)) continue;
      if (!isInPlay(map, land.q, land.r) || !isPassable(terrainAt(map, land.q, land.r))) continue;
      if (isCrossing(land.q, land.r) || blocked.has(key)) continue;
      targets.set(key, land);
    }
  }
  return [...targets.values()];
}

// The ground a man can walk to from where he stands without using a crossing:
// his own bank.
function bankOf(map, from, isCrossing) {
  const seen = new Set([hexKey(from.q, from.r)]);
  const queue = [from];
  while (queue.length) {
    const h = queue.pop();
    for (const d of NEIGHBOR_DIRS) {
      const n = { q: h.q + d.q, r: h.r + d.r };
      const key = hexKey(n.q, n.r);
      if (seen.has(key) || !isInPlay(map, n.q, n.r) || !isPassable(terrainAt(map, n.q, n.r)) || isCrossing(n.q, n.r)) continue;
      seen.add(key);
      queue.push(n);
    }
  }
  return seen;
}

/** Swim (SPEC.md §4): a full turn, not wounded, and only once `requiresDestroyed` is down if it names one. */
export function checkSwim(map, state, unit, target, rules) {
  const cost = unit ? unit.apMax : 0;
  const needed = rules.actions.swim.requiresDestroyed;
  if (needed && !state.objectives.some((o) => o.kind === needed && o.destroyed)) {
    return result(cost, `only once the ${rules.objectives[needed].label} is down`);
  }
  const busy = fullTurn(unit);
  if (busy) return result(cost, busy);
  if (isWounded(unit)) return result(cost, 'wounded — he would drown');
  const targets = swimTargets(map, state, unit, rules);
  if (rules.actions.swim.crossings.includes(terrainIdAt(map, unit.q, unit.r))) return result(cost, `he is on the ${terrainAt(map, unit.q, unit.r).label.toLowerCase()} — step onto a bank to swim`);
  if (targets.length === 0) return result(cost, 'no far bank one hex of water away');
  if (target && !targets.some(onHex(target))) return result(cost, 'pick a hex on the far bank');
  return result(cost, null);
}

// --- fuse phase ----------------------------------------------------------------

/**
 * Phase 4 (SPEC.md §4, §7). Every fuse burns down one; a charge at 0 goes off.
 * Charges on one objective going off in the same phase are one explosion: one
 * alert rise, one noise, heard from the objective in the next enemy phase. An
 * objective is destroyed once as many of its charges have gone off as its kind
 * needs. A trooper within the kind's killRadius of a charge that goes off
 * dies, wounded or not, leaving a body; one further off but inside its blast
 * radius takes a hit (M20). An enemy of a killable type anywhere in the blast
 * dies, leaving a body already found (M49b), since the explosion itself is
 * what the garrison hears.
 * An enemy that cannot be killed (the reserve, enemies.json) is not harmed.
 *
 * A kind that `setsOff` (M30, the airfield's bowser): when one is destroyed,
 * every intact objective with a hex inside its blast goes up with it —
 * destroyed, its own blast felt round its own hexes, its payoff paid — but it
 * is still the one explosion, so no alert or noise of its own. A charge set on
 * a caught objective is spent with it. A caught objective whose kind sets off
 * carries the chain on.
 */
export function runFusePhase(state, rules) {
  const events = [];
  const burning = state.charges.map((c) => ({ ...c, fuse: c.fuse - 1 }));
  const going = burning.filter((c) => c.fuse <= 0);
  let next = { ...state, charges: burning.filter((c) => c.fuse > 0) };
  if (going.length === 0) return { state: next, events };

  for (const objective of state.objectives) {
    const charges = going.filter((c) => c.objectiveId === objective.id);
    if (charges.length === 0) continue;
    // Gone up already this phase, set off by a neighbour: its charges went with it.
    if (next.objectives.find((o) => o.id === objective.id).destroyed) continue;
    const kind = kindOf(objective, rules);
    const detonated = objective.detonated + charges.length;
    const destroyed = detonated >= kind.chargesNeeded;
    next = {
      ...next,
      // How high the alert had been when the first bang went (M32): the
      // clean-run score of a mission whose `scoring.cleanUntil` is the first
      // explosion asks only about the night before it (scoring.js).
      alert: next.explosions === 0 ? { ...next.alert, peakBeforeBang: next.alert.peak ?? 0 } : next.alert,
      explosions: next.explosions + 1,
      objectives: next.objectives.map((o) => (o.id === objective.id ? { ...o, detonated, destroyed, spent: [...(o.spent ?? []), ...charges.map((c) => ({ q: c.q, r: c.r }))] } : o)),
    };
    // Every charge that went off, and its blast radius, so the board can
    // show each bang where it happened, as big as it was (M11).
    const at = charges.map((c) => ({ q: c.q, r: c.r }));
    // Where each went off stays marked on the ground (M41b, art only).
    next = { ...next, scorched: [...(next.scorched ?? []), ...at] };
    events.push({ kind: 'explosion', label: objective.label, destroyed, q: at[0].q, r: at[0].r, at, blastRadius: kind.blastRadius });

    const centre = objective.hexes[Math.floor(objective.hexes.length / 2)];
    const noise = makeNoise(next, 'explosion', centre, kind.alert, rules);
    next = noise.state;
    events.push(...noise.events);

    const felt = feelBlast(next, at, kind, objective.label, rules);
    next = felt.state;
    events.push(...felt.events);
    if (!destroyed) continue;
    const paid = applyPayoff(next, objective, rules);
    next = paid.state;
    events.push(...paid.events);

    for (const link of chainFrom(next.objectives, objective, at, rules)) {
      const caught = link.objective;
      const caughtKind = kindOf(caught, rules);
      next = {
        ...next,
        objectives: next.objectives.map((o) => (o.id === caught.id ? { ...o, detonated: caughtKind.chargesNeeded, destroyed: true } : o)),
        charges: next.charges.filter((c) => c.objectiveId !== caught.id),
      };
      events.push({
        kind: 'explosion', label: caught.label, destroyed: true, setOffBy: link.by.label, q: link.at[0].q, r: link.at[0].r, at: link.at, blastRadius: caughtKind.blastRadius,
      });
      const caughtFelt = feelBlast(next, link.at, caughtKind, caught.label, rules);
      next = caughtFelt.state;
      events.push(...caughtFelt.events);
      const caughtPaid = applyPayoff(next, caught, rules);
      next = caughtPaid.state;
      events.push(...caughtPaid.events);
    }
  }
  // Which fuse phase each objective went up in (M33): targets that go up in
  // one phase are one salvo on the score sheet (scoring.js), a chain's too.
  const phase = (state.fusePhases ?? 0) + 1;
  const stood = new Set(state.objectives.filter((o) => !o.destroyed).map((o) => o.id));
  next = {
    ...next,
    fusePhases: phase,
    // And the turn (M34): the goods train asks whether the bridge went under it,
    // and since I5 when it was first damaged, a charge gone off and more wanted.
    objectives: next.objectives.map((o) => (o.destroyed && stood.has(o.id) ? { ...o, wentUp: phase, downTurn: state.turn }
      : o.detonated > 0 && !o.destroyed && o.damagedTurn == null ? { ...o, damagedTurn: state.turn } : o)),
  };
  return { state: next, events };
}

/**
 * What one blast does round these hexes (its charges, or a set-off
 * objective's own hexes): the men inside it killed or hit by the kind's
 * radii, the killable enemies inside it dead.
 */
function feelBlast(state, at, kind, label, rules) {
  const events = [];
  let next = state;
  const blasts = at.map((h) => ({ q: h.q, r: h.r, radius: kind.blastRadius, killRadius: kind.killRadius }));
  for (const unit of next.units) {
    if (!onBoard(unit)) continue;
    const effect = blastEffect(blasts, unit);
    if (!effect) continue;
    const hit = effect === 'wounded' ? applyHit(unit, rules) : null;
    if (hit && !hit.dead) {
      // The edge of the blast (M20): a hit, as from a shot, but nobody has
      // him in their sights for it. His charges drop on his hex.
      next = woundInBlast(next, unit, { ...hit, inContact: unit.inContact });
      events.push({ kind: 'blastWounded', unitId: unit.id, unitName: unit.shortName, label, line: woundedLine(unit, state) });
      continue;
    }
    next = killInBlast(next, unit);
    events.push({ kind: 'blastKilled', unitId: unit.id, unitName: unit.shortName, label });
  }
  const caught = next.enemies.filter((e) => e.killable && inBlast(blasts, e));
  if (caught.length > 0) {
    // Each leaves a body where he fell (M49b, the operator's: they vanished),
    // already counted as found: the bang is what the garrison heard, so it
    // raises nothing more, calls no squad, and scores nothing.
    next = {
      ...next,
      enemies: next.enemies.filter((e) => !caught.includes(e)),
      bodies: [...next.bodies, ...caught.map((e) => ({ enemyId: e.id, name: `the ${e.label.toLowerCase()}`, q: e.q, r: e.r, found: true, blast: true }))],
    };
    for (const e of caught) next = reserveLost(next, e, rules);
    for (const e of caught) events.push({ kind: 'enemyBlastKilled', enemyId: e.id, enemyLabel: e.label, label, q: e.q, r: e.r });
  }
  return { state: next, events };
}

/**
 * The objectives a destroyed objective sets off (M30), in the order they go:
 * if its kind `setsOff`, every intact objective with a hex inside its blast
 * from `at` (the hexes it blew from), then the ones any of those set off in
 * turn, round their own hexes. Each is { objective, at, by }. Empty for a
 * kind that does not set off.
 */
export function chainFrom(objectives, setter, at, rules) {
  const links = [];
  const gone = new Set([setter.id]);
  const queue = [{ objective: setter, at }];
  while (queue.length) {
    const { objective, at: from } = queue.shift();
    const kind = kindOf(objective, rules);
    if (!kind.setsOff) continue;
    for (const o of objectives) {
      if (o.destroyed || gone.has(o.id)) continue;
      if (!o.hexes.some((h) => from.some((f) => hexDistance(f, h) <= kind.blastRadius))) continue;
      gone.add(o.id);
      const link = { objective: o, at: o.hexes.map((h) => ({ q: h.q, r: h.r })), by: objective };
      links.push(link);
      queue.push(link);
    }
  }
  return links;
}

/**
 * What destroying a bonus target does for the stick (SPEC.md §7, M11b), by
 * its kind's `payoff` in rules.json — never a branch for one objective. Called
 * once, when it is destroyed, whether blown or cut. `noReserve`: the reserve
 * is never called up (one already out stays). `withdrawPatrols`: that many
 * patrols, nearest the objective first, leave the board. And its cost
 * (M21b, Hard): `reinforcements` squads are called up, to come on in the next
 * enemy phase — none once the exchange's noReserve has cut the telephones.
 */
export function applyPayoff(state, objective, rules) {
  const { noReserve, withdrawPatrols } = kindOf(objective, rules).payoff;
  const calls = kindOf(objective, rules).reinforcements ?? 0;
  const events = [];
  let next = state;
  const centre = objective.hexes[Math.floor(objective.hexes.length / 2)];
  if (noReserve && !next.reserveCancelled) {
    next = { ...next, reserveCancelled: true };
    events.push({ kind: 'noReserve', label: objective.label, deployed: next.reserveDeployed, q: centre.q, r: centre.r });
  }
  if (withdrawPatrols > 0) {
    const leaving = next.enemies
      .filter((e) => e.speed > 0 && e.killable)
      .sort((a, b) => hexDistance(a, centre) - hexDistance(b, centre))
      .slice(0, withdrawPatrols);
    if (leaving.length) {
      next = { ...next, enemies: next.enemies.filter((e) => !leaving.includes(e)) };
      for (const e of leaving) events.push({ kind: 'withdrawn', enemyId: e.id, enemyLabel: e.label, label: objective.label, q: e.q, r: e.r });
    }
  }
  if (calls > 0 && !next.reserveCancelled) {
    next = { ...next, reinforcementsDue: (next.reinforcementsDue ?? 0) + calls };
    events.push({ kind: 'reinforcementsCalled', count: calls, label: objective.label, q: centre.q, r: centre.r });
  }
  return { state: next, events };
}

function killInBlast(state, unit) {
  return {
    ...state,
    units: state.units.map((u) => (
      u.id === unit.id ? { ...u, dead: true, ap: 0, apMax: 0, charges: 0, hidden: false, inContact: false } : u
    )),
    bodies: [...state.bodies, { unitId: unit.id, name: unit.shortName, q: unit.q, r: unit.r, found: false }],
    droppedCharges: [...state.droppedCharges, ...Array.from({ length: unit.charges }, () => ({ q: unit.q, r: unit.r }))],
  };
}

function woundInBlast(state, unit, hit) {
  return {
    ...state,
    units: state.units.map((u) => (u.id === unit.id ? { ...u, ...hit } : u)),
    droppedCharges: [...state.droppedCharges, ...Array.from({ length: unit.charges }, () => ({ q: unit.q, r: unit.r }))],
  };
}

/**
 * The blasts of the coming fuse phase, each with how far it blasts and how far
 * it kills a man: every charge going off, and every objective a destroyed one
 * would set off (M30), round its own hexes, so a man in the next pen is never
 * caught unwarned.
 */
export function blastHexesThisTurn(state, rules) {
  const hexes = [];
  const reach = (h, kind) => ({ q: h.q, r: h.r, radius: kind.blastRadius, killRadius: kind.killRadius });
  const going = state.charges.filter((c) => c.fuse <= 1);
  for (const c of going) hexes.push(reach(c, kindOf(state.objectives.find((o) => o.id === c.objectiveId), rules)));
  const caught = new Set();
  for (const o of state.objectives) {
    const on = going.filter((c) => c.objectiveId === o.id);
    if (on.length === 0 || o.destroyed || caught.has(o.id) || o.detonated + on.length < kindOf(o, rules).chargesNeeded) continue;
    for (const link of chainFrom(state.objectives, o, on, rules)) {
      if (caught.has(link.objective.id)) continue;
      caught.add(link.objective.id);
      for (const h of link.at) hexes.push(reach(h, kindOf(link.objective, rules)));
    }
  }
  return hexes;
}

export function inBlast(blasts, hex) {
  return blasts.some((b) => hexDistance(b, hex) <= b.radius);
}

/**
 * What these blasts do to a trooper on this hex: 'killed' within any one's
 * killRadius, 'wounded' elsewhere inside one (a hit: it kills a man already
 * wounded), or null outside them all.
 */
export function blastEffect(blasts, hex) {
  if (blasts.some((b) => hexDistance(b, hex) <= (b.killRadius ?? b.radius))) return 'killed';
  return inBlast(blasts, hex) ? 'wounded' : null;
}
