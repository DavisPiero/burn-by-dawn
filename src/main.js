// Bootstrap: owns the state, the input handling and the render loop. The
// render modules only draw; this module is the one place state actually
// changes (CLAUDE.md rule 7), and the one place game rules and rendering meet.

import {
  alertIndex, busyFor, createEnemies, decayTarget, detectionAt, fireRivals, fireTargetOf, hearingRadius, huntedContact, listeners, routePath, runDetection, runEnemyPhase, shotResultOf, testedHexes, visibleHexes, visionRadiusOf,
} from './enemy.js';
import { canLandOn, canisterPoints, dropArea, jumpPoints, runById } from './drop.js';
import { applyDifficulty, difficultyFromQuery, levelById, validateDifficulty } from './difficulty.js';
import { DIRECTION_NAMES, axialToPixel, hexDistance } from './hex.js';
import { checkPanelNames, panelsDue } from './panels.js';
import { checkMap, forEachCell, hexKey, isInPlay, loadMap, loadJson, loadOptionalJson, terrainAt } from './map.js';
import { createRng, freshSeed, seedFromQuery } from './rng.js';
import {
  callDiversion, checkDiversion, chooseDropRun, createInitialState, cutLine, deselect, endTurn, hideUnit,
  jump, killEnemy, knifeEnemy, moveUnit, nextUnitId, packParachute, passCharge, pickUpCharge, placeCharge, selectHex, selectUnit, selectedUnit, setHover,
  boardBoat, boardPlan, exfilWouldFail, setTargeting, settleMission, signalBoat, silenceUnits, stabiliseUnit, suppressEnemy, swimAcross, throwStone, toggleRoutes,
} from './state.js';
import {
  blastEffect, blastHexesThisTurn, checkCutLine, checkPlaceCharge, checkSwim, boatLands, checkBoardBoat, checkSignalBoat, effectiveMap, inBlast, exfilOpen, isExfil, isSpentPoint, waitingToBoard, kindOf, lastTurn, nightGone,
  objectiveAt, objectiveForChargeHex, swimTargets, blastsOfCharge, caughtBy, chainFrom, laterBlasts, offeredPencil, pencilWithTheOthers, pencils,
} from './sabotage.js';
import { canPlay, chargeToSpareFor, isWinTarget, missionById, missionEnemyTypes, missionFromQuery, missionLevels, missionRoster, missionRules, ratingOf, validateMissions, winShortfall, winTargets, winMet, winWords } from './missions.js';
import { aidPrompts, aidWords, diversionPrompt, ordersWords, pointedHints, reserveWords } from './hints.js';
import { dangerWash, firedOn, hideSaves } from './sight.js';
import { alertOrigins, canSwimHere, canSwimNow, getClear, opportunities, wayOut } from './cues.js';
import { POINT_KINDS, advance, allows, back, beginLesson, hold, caughtOut, lessonLandings, lessonStart, live, qualifications, stepMet, stepStart, umpireSays, validateLessons } from './lessons.js';
import { boatAt } from './boat.js';
import { clearHexes, contentsOffset, dropCueAt, labelsOf, noteNudge, validateLayout } from './layout.js';
import { layoutFromQuery, startLayoutTool } from './render/layout-tool.js';
import { newRecord, note, playtestFromQuery, recordText } from './playtest.js';
import { startPlaytestPanel } from './render/playtest-panel.js';
import { helpFrames, helpLines, sceneMap } from './help.js';
import { printAge, printFillsTurn, takesPrints, watchedSnow } from './tracks.js';
import { cleanRun } from './scoring.js';
import { railwayLine, trainAt, trainCaught, trainObjective } from './train.js';
import { applyHook, validateTraits } from './traits.js';
import { createUnits, largestPool } from './units.js';
import {
  chargeCapacity, chargeRoom, checkHide, checkKill, checkKnife, checkPackParachute, checkPassCharge, checkPickUpCharge, checkStabilise, checkSuppress, checkThrowStone,
  hasInSights, onBoard, overloadApLoss, planMove, reachableFor, returnsFire, traitEffects, unitAt,
} from './units.js';
// The board is asked for by the contract only (I1, ART-ISO.md), so the paper
// board and the iso board are swapped by changing `board`. The counter key and
// the ? pages' scenes are paper in both views, so they come from paper's own.
import * as paperBoard from './render/board.js';
import { drawCounterKey, drawHelpScene } from './render/board.js';
import { createSpriteDefs } from './render/theme.js';
import { isMuted, loadSuppliedSounds, playCue, setMuted, startMusic, stopMusic, unlockSound } from './render/sound.js';
import { describeUnitReadout, renderRoster } from './render/roster.js';
import {
  BLAST, CUE, DEATH, DROP_SHOW, GARRISON_SHOW, KNIFE_SPLAT, POWER_CUT, SHOT, TRAIN, applyCounterColour, applyDocumentTheme, applyDropCueColour, applyGround, firstPicture, loadSuppliedAircraft, loadSuppliedClipboard, loadSuppliedBlast, loadSuppliedEnemyChips, loadSuppliedFonts, loadSuppliedPaper, loadSuppliedPortraits, loadSuppliedTitlePainting, loadSuppliedTitleCard, loadSuppliedVehicle,
} from './render/theme.js';
import {
  attachPopup, attachReportScroll, describeAlertStates, dropStalePopup, fitSpread, describeDetection, describePlan, describeRisk, describeRun,
  describeDiversion, hidePopup, markedReport, placeName, renderActions, renderBriefing, renderAlertDial, renderDawnStrip, renderDiversion, renderDropRuns,
  renderEndTurnButton, renderError, renderUndoButton, describeUndo, renderGutter, renderKeys, renderMission, renderReadout, renderReport,
  capitalise, renderContentsBack, renderComicPanel, renderLesson, renderLessonArrow, renderRestart, renderResults, renderTimerTin, renderMusicToggle, renderSeed, renderSoundToggle, renderTipsToggle, renderViewToggle, renderTurnCounter, renderVersion, showPopup, titled, useMissionWords,
} from './render/ui.js';

// The board's frame (I1): whichever board is drawn, it is drawn in here.
const boardFrame = document.getElementById('board-frame');
// The sprites are the page's, not the board's (I1): the right page draws with them too.
const spriteHolder = document.getElementById('sprites');
const readout = document.getElementById('coord-readout');
const errorBox = document.getElementById('error');
const turnCounter = document.getElementById('turn-counter');
const endTurnButton = document.getElementById('end-turn');
const undoButton = document.getElementById('undo');
const rosterList = document.getElementById('roster');
const alertDial = document.getElementById('alert-dial');
const alertCaption = document.getElementById('alert-caption');
const reportList = document.getElementById('report');
const reportScroll = document.getElementById('report-scroll');
const actionBar = document.getElementById('actions');
const diversionButton = document.getElementById('diversion');
const missionList = document.getElementById('mission');
const resultsBox = document.getElementById('results');
const comicPanelBox = document.getElementById('comic-panel');
const seedBox = document.getElementById('seed');
const soundToggle = document.getElementById('sound-toggle');
const tipsToggleButton = document.getElementById('tips-toggle');
const viewToggleButton = document.getElementById('view-toggle');
const musicToggleButton = document.getElementById('music-toggle');
const settingsOpenButton = document.getElementById('settings-open');
const settingsCloseButton = document.getElementById('settings-close');
const settingsPanel = document.getElementById('settings');
const restartButton = document.getElementById('restart');
const contentsBackButton = document.getElementById('contents-back');
const timerTinBox = document.getElementById('timer-tin');
const dawnStrip = document.getElementById('dawn-strip');
const gutterNote = document.getElementById('gutter-note');
const keysTab = document.getElementById('keys-tab');
const helpTab = document.getElementById('help-tab');
const alertBox = document.getElementById('alert');
const briefingBackdrop = document.getElementById('briefing-backdrop');
const briefingCard = document.getElementById('briefing');
const lessonCard = document.getElementById('lesson');
// A render during the scale-in measured the card small: place it and its arrow again at full size.
lessonCard.addEventListener('animationend', () => placeLessonCard(lessonPointed));
const lessonArrow = document.getElementById('lesson-arrow');
// The parts of the page a lesson's step may point at (lessons.js POINT_KINDS).
const LESSON_POINTS = {
  roster: document.getElementById('roster'),
  alert: document.getElementById('alert'),
  clock: document.getElementById('clock'),
  readout: document.getElementById('coord-readout'),
  actions: document.getElementById('actions'),
  radio: document.getElementById('diversion'),
};

// The night's last turns (M46): the dawn strip reddens through them, and a
// man who can no longer reach the way out wears a clock. Display only.
const CLOSING_TURNS = 3;

// The game's title, set over the title card on the orders and the back page.
const GAME_TITLE = 'BURN BY DAWN';
// The contents page's strapline (M27): the game's, not any one mission's.
const CONTENTS_TAGLINE = 'PARATROOPER RAIDS BEHIND ENEMY LINES';

let state = null;
// `baseMap` is data/map.json as loaded; `map` is the board as the demolitions
// have left it (sabotage.js effectiveMap), refreshed on every render. Every
// rule is handed `map`; the terrain layer is drawn once from `baseMap`.
let baseMap = null;
let map = null;
let rules = null;
let layers = null;
// Which board draws (I1): PAPER, or ISOMETRIC from `?skin=iso`. The iso board's
// module is loaded only when it is chosen, so the paper view never loads 3D.
let board = paperBoard;
let skin = 'paper';
// The view asked for, kept from mission to mission: a mission not yet drawn in
// 3D (`iso` in missions.json) is played on paper meanwhile. And why the iso
// board could not be had, once it has failed.
let skinAsked = 'paper';
let isoFailed = null;
// The files as loaded, before the difficulty level's patches (difficulty.js),
// kept so the level can be changed on the orders before the jump. `level` is
// the level in play; `rules` and `baseMap` above are already patched by it.
let rawRules = null;
let rawMap = null;
// The mission's lessons file as loaded, or null (M47); and its map's rows as
// the file has them, which the terrain painter (M59c) paints over and puts back.
let missionLessons = null;
let fileRows = null;
let difficulty = null;
// The mission being played (data/missions.json, M27): its map, roster and
// patches are already in `rawMap`, `roster` and `rawRules`; this is its own
// words, title card and sounds. `missions` is the whole contents page.
let missions = null;
let mission = null;
// Where the things the operator places by hand sit (M48k, data/layout.json); `?layout` lets them drag them.
let layout = null;
// The build shown in the margin (data/version.json, M15).
let version = null;
// The playtest record (M49): with `?playtest` in the address, the moments a new player passes, timed. Null without it.
let playtest = playtestFromQuery(window.location.search) ? newRecord(Date.now()) : null;
// The man selected when the record last looked, so a new selection is noted once.
let playSelected = null;
let level = null;
let roster = null;
let traits = null;
// How to play's pages (M48i, data/help.json), and the one open, kept while the game is.
let help = null;
let helpPage = 0;
let helpPlay = null;
// Interface only, never game state: the hex a hovered report line points at,
// and the last derived view, for rollovers built when they are shown.
let highlightHex = null;
let currentView = null;
// The man whose roster row is under the mouse: he speaks, like the man selected.
let hoverUnitId = null;
// The man selected at the last draw. Once the selection moves off a man, his
// line has been heard and goes (SPEC.md §11).
let lastSelectedId = null;
// The drop being shown (SPEC.md §11): the run's line and where each man jumped
// and came down, and when. Display only: state already has them landed. Any
// key or click skips to the end.
let dropShow = null;
let dropShowTimer = null;
// The canisters' rings pop on with a thump each (M43b, the operator's), each
// as its canister lands (M43c): { since, at: { id: ms after `since` } }, and
// the thumps still to come.
let canisterCue = null;
let canisterThumps = [];
// The Dakota's drone over the drop (M15), cut short if the show is skipped.
let dropSound = null;
// The RAF flyover (M11): the Dakota over the garrison when the diversion is
// called, before its card. Display only; any key or click skips it.
let flyShow = null;
let flyShowTimer = null;
// A turn that ended with a bang (M11): its card waits until the explosion has
// been seen, instead of covering it at once. Any key or click brings it now.
let bangTimer = null;
// The garrison's turn shown on the board before its card (M15): who walked,
// who raised the alarm, what was heard. Display only.
let garrisonShow = null;
// Whether the player has picked out a man yet this game (M21): until then,
// once the stick is down, the men who can act are ringed as where to start.
let menPicked = false;
// HOVER A HEX. CLICK TO GO. under the selected man until the first move of
// the game (M45: the orders no longer say how, since M44).
let firstMoveMade = false;
// The play tip TRACKS! (M57): the first trail a man lays in a game, lettered
// in the pen while it is on the board that turn; `shown` once one has been.
let tracksTip = { shown: false, trail: null, turn: null };
// The danger wash and who is fired on, kept for the state they were worked
// out on: the mouse moving redraws the board, and neither changes with it.
let sightFor = { stamp: null, unitId: null, wash: null, firedStamp: null, firedOn: new Set() };
// What the board points at (M46, cues.js), kept the same way: who must get
// clear and the way out for the board as it stands, and for the selected man
// the enemies he could strike and the first move's ghost.
let cuesFor = { stamp: null, clear: [], out: null, unitStamp: null, unitId: null, strikes: null, ghost: null };
// Play tips (M46, the operator's): the pen's coaching on the board, the rings
// and words that say what to do next. On for everyone (M48b, the operator's:
// "on once the course is passed" could last only the visit, as nothing is
// stored), until switched off; that is carried in the address as `?tips=off`.
let tipsOn = new URLSearchParams(window.location.search).get('tips') !== 'off';
// The title music turned off from the orders (M21, the operator's): music
// only, for the session; M still turns every sound off. Carried in the
// address as `?music=off` when the contents page loads another mission (M29b).
let musicOff = new URLSearchParams(window.location.search).get('music') === 'off';
// Comic panels at story moments (M52, the operator's): a mission's
// `comicPanels` names a painting and its caption for each moment (the landing,
// the mission accomplished); each is shown once a game, over the board, until a
// click or key, and a painting not yet supplied shows nothing. Display only.
// More moments come from the mission's `when` (M61, panels.js); one due while
// another is up waits in `panelQueue` until that one is put away.
let comicPanel = null;
let panelsSeen = new Set();
let panelTimers = [];
let panelQueue = [];
let panelsShown = 0;
// The turns before this one, newest first, for the report's log (M21b): display only.
let earlierReports = [];
// Brings the report's ▲ ▼ up to date after a redraw (M22).
let syncReportScroll = null;
// Shots fired (M13): the flash and tracer of a suppress or a kill, display
// only, cleared once it has played.
let shotShow = null;
let shotShowTimer = null;
// A knife's splat or the line cut's power failing (M16), on the board for a moment.
let strikeShow = null;
let strikeShowTimer = null;
// CHARGE IS SET. GET CLEAR! in the player's pen over a target that has just
// been given the last charge it needs (M37, the operator's: on Easy a second
// man on the bridge's other point could not tell why he had nothing to set),
// until the next click or key. Display only.
let chargeSetNote = null;
let chargeNoteTimer = null;
// The briefing card (SPEC.md §11): which one is open, if any, whether turn
// updates are wanted this session, and whether one is waiting for the drop
// to finish being shown. Interface only, never game state.
let briefing = null;
let briefingsOn = true;
// Undo (SPEC.md §4): the states before this turn's moves and actions, most
// recent last, kept to rules.json `undo.steps` (one on Normal, the whole turn
// on Easy). Emptied when the turn ends and when the stick jumps, so it can
// never take back what the garrison has seen — and the player phase rolls no
// dice, so taking a move back can never re-roll anything.
let undoStack = [];
// The time pencils open in the action strip (M30): the id of the man setting a
// charge, while he picks its length; null otherwise. Where it is shown, not
// what happens, so it lives here and not in the game state.
let pencilsFor = null;
// The pencil lifted out of the tin (M31d): picked by a click or its number,
// set by SET, Enter or C. The one offered first when the tin opens.
let pencilLifted = null;
let briefingAfterDrop = false;
// Which card or page was last on show, so each one rustles once as it opens.
let cardShown = null;
// What the lesson card last said (M54b), so it comes up only when that changes,
// and what it points at, to place it again once its scale-in is over.
let lessonSaid = null;
let lessonPointed = null;

// The course (M47, SPEC.md §15): where a mission names a lessons file, its
// lessons, those passed this session (nothing is stored), the lesson being
// taken and where the player is in it (lessons.js), and the umpire's word if
// the last try was whistled. Null in every other mission.
let course = null;
// The lessons passed this session (§15): kept here, as `course` is laid afresh each time the course is opened from the contents page.
const coursePassed = new Set();
// The state the lesson was last checked at, so the umpire can say what the last thing done changed (M48f).
let lessonSeen = null;
// Every action a step may allow, for checking a lessons file.
const ACTION_IDS = ['hide', 'suppress', 'knife', 'kill', 'stone', 'stabilise', 'signal', 'board', 'pack', 'pickUp', 'pass', 'charge', 'cut', 'swim', 'diversion'];

// What the board's sums depend on. The mouse moving makes a new state (its
// hover) but none of these, so what was worked out for them is kept.
function boardStamp() {
  return [state.units, state.enemies, state.alert, state.charges, state.objectives, state.turn, state.outcome, state.boatCalledTurn, map];
}
const sameStamp = (a, b) => Boolean(a) && a.every((part, i) => part === b[i]);

// Vision only changes when an enemy moves or the alert changes, not on every
// hover, so it is worked out once per enemy phase rather than per mouse move.
let visionCache = { enemies: null, points: null, map: null, byId: null };

function visionById() {
  if (visionCache.enemies !== state.enemies || visionCache.points !== state.alert.points || visionCache.map !== map) {
    visionCache = {
      enemies: state.enemies,
      points: state.alert.points,
      map,
      // A suppressed enemy sees nothing until its head comes up (M15).
      byId: new Map(state.enemies.map((e) => [e.id, e.suppressed ? new Map() : visibleHexes(map, e, state.alert.points, rules)])),
    };
  }
  return visionCache.byId;
}

// Where each enemy will be and which way it will face after the coming
// detection check and enemy phase, if the turn ended now (M13b: players found
// the garrison turned "unpredictably"). The rules are pure, so this is the
// same sum the turn will do; it changes as the men move, so it is worked out
// again only when the enemies, the men, the noises or the alert do.
let forecastCache = { keys: null, byId: null, trailsFound: null, printWatch: null };

function forecast() {
  if (state.phase === 'drop' || state.outcome) return null;
  const keys = [state.enemies, state.units, state.noises, state.alert, state.prints, map];
  if (forecastCache.keys && keys.every((k, i) => k === forecastCache.keys[i])) return forecastCache.byId;
  const detected = runDetection(state, map, rules).state;
  const phase = runEnemyPhase(detected, map, rules);
  const byId = new Map(phase.state.enemies.map((e) => [e.id, e]));
  forecastCache = { keys, byId, trailsFound: trailFinders(phase.events), printWatch: watchedSnow(map, rules, detected.enemies, phase.state.enemies) };
  return byId;
}

// Who would find each trail in the coming enemy phase (M57): trail id to the
// finder's label, from a forecast's events.
function trailFinders(events) {
  const finders = new Map();
  for (const e of events) if (e.kind === 'tracksFound') finders.set(e.trail, e.label);
  return finders;
}

// Who would find the prints a hovered move lays, in the coming enemy phase if
// the turn ended after it (M57; SPEC.md §9 Tracks): the same sum the turn will
// do, as next turn's facings are. Kept for the state and plan it was worked on.
let tracksAhead = { state: null, key: null, finder: null };
function tracksFinder(unit, plan) {
  const key = plan.path.map((h) => hexKey(h.q, h.r)).join(' ');
  if (tracksAhead.state === state && tracksAhead.key === key) return tracksAhead.finder;
  const moved = moveUnit(state, unit.id, plan, baseMap, rules);
  const trail = `${unit.id}:${state.trailsLaid ?? 0}`;
  const detected = runDetection(moved, map, rules).state;
  const found = runEnemyPhase(detected, map, rules).events.find((e) => e.kind === 'tracksFound' && e.trail === trail);
  tracksAhead = { state, key, finder: found?.label ?? null };
  return tracksAhead.finder;
}

/**
 * Everything the renderers need that is derived rather than stored: where the
 * selected trooper can go, what the hovered move would cost and how likely it
 * is to get him seen, and what every enemy can see. Pathing, vision and
 * detection are game rules, so they are computed here and handed to the
 * render modules already worked out.
 */
function deriveView() {
  // What each man's traits do to his numbers, for the roster. Base values come
  // from rules.json, which the render modules do not read.
  const traitEffectsById = new Map(state.units.map((u) => [u.id, traitEffects(u, rules)]));

  const hex = state.hoverHex;
  const enemyUnderMouse = hex ? state.enemies.find((e) => e.q === hex.q && e.r === hex.r) ?? null : null;
  // Aiming at an enemy shows a crosshair on it, not its route and view (M15).
  const hoverEnemy = AIMED.has(state.targeting) ? null : enemyUnderMouse;
  const routes = (state.showRoutes ? state.enemies : hoverEnemy ? [hoverEnemy] : [])
    .map((e) => routePath(map, e))
    .filter(Boolean);
  // Every hex the garrison is on its way to search, plus the last known
  // contact while it is being hunted. One "?" ring each. Below Alarmed nobody
  // goes to the last contact, so it is not marked (m26b, the operator's: a
  // sighting left a "?" under a man, found when he moved off it, for good).
  const searchHexes = new Map();
  for (const e of state.enemies) if (e.investigating && !e.investigating.searched) searchHexes.set(hexKey(e.investigating.q, e.investigating.r), e.investigating);
  const hunted = huntedContact(state, rules);
  if (hunted) searchHexes.set(hexKey(hunted.q, hunted.r), hunted);

  const exfil = baseMap.exfil.map(([q, r]) => ({ q, r }));
  const view = {
    traitEffectsById,
    // Ground dearer than any pool is a climb, worded as a whole turn (M58).
    climbAbove: largestPool(rules),
    // The goods train where it stands (M34), each car with the line's direction under it.
    train: trainView(),
    // How far on the night is (I4): the iso board's light.
    night: nightGone(state, rules),
    // Tracks in the snow (M57): each print with how faded it is, full ink the
    // turn it is laid and a step fainter each turn after, gone with its last.
    prints: (state.prints ?? []).map((p) => ({ ...p, strength: 1 - printAge(p, state.turn) / rules.tracks.turns })),
    hoverTrail: null,
    // The boat coming in, and what the exfil is called while it is shut (M41).
    boat: boatAt(state, rules, baseMap),
    exfilLabel: exfilOpen(state, rules) ? 'EXFIL' : `BOAT · TURN ${boatLands(state, rules)}`,
    // Shut until the boat lands: the board prints it in red (M41b, the operator's).
    exfilShut: !exfilOpen(state, rules),
    // What the win needs, for the board's star (M28: no longer the map's primary flag).
    winTargetIds: new Set(winTargets(state, rules).targets.map((o) => o.id)),
    // Hexes carry no printed coordinates (SPEC.md §11), so text names places.
    place: (h) => placeName(map, state.objectives, exfil, h),
    highlightHex,
    // Speech bubbles show for the man selected and the man under the mouse,
    // on the board or in the roster (SPEC.md §11).
    speakers: new Set([
      state.selectedUnitId,
      hoverUnitId,
      hex ? unitAt(state.units, hex.q, hex.r)?.id : null,
    ].filter(Boolean)),
    visionById: visionById(),
    garrisonShow,
    // Why each enemy wears the red "!", for its rollover and readout (M20).
    alarmed: alarmReasons(),
    // What each of them called out (M41b): the mission's own words.
    cries: enemyCries(),
    hoverEnemy,
    hoverEnemyVision: hoverEnemy ? visionRadiusOf(map, hoverEnemy, state.alert.points, rules) : null,
    hoverEnemyFacing: hoverEnemy ? DIRECTION_NAMES[hoverEnemy.facing] : null,
    // Next turn's facing for every enemy, and for the one hovered what it
    // will see from where it will stand (M13b).
    nextFacing: null,
    hoverEnemyNext: null,
    hoverEnemyNextArea: null,
    routes,
    searchHexes: [...searchHexes.values()],
    alert: {
      index: alertIndex(state.alert.points, rules),
      states: rules.alert.states,
      points: state.alert.points,
      quietTurns: state.alert.quietTurns,
      quietTurnsToDecay: rules.alert.quietTurnsToDecay,
      floor: state.explosions > 0 ? rules.alert.states.find((s) => s.id === rules.explosionFloor)?.label ?? null : null,
      // Whether quiet turns can still bring it down (not at 0, not held by the explosion floor).
      canEase: decayTarget(state, rules) < state.alert.points,
      // What puts points on, for the dial's rollover, from rules.json.
      sources: alertSources(),
    },
    reachable: null,
    swimArea: null,
    commandArea: null,
    commandCloseArea: null,
    commandLabel: null,
    plan: null,
    moveLabel: null,
    risk: null,
    riskLabel: null,
    // Aiming a swim: the far bank's risk, drawn like a move's (M20).
    landing: null,
    hideLabel: null,
    actions: null,
    targets: null,
    targetLabel: null,
    hearsIds: null,
    // Aiming a stone: the lob from the man to the hex, and the ground in
    // earshot of where it lands (SPEC.md §4), so it never reads as a move.
    throwPreview: null,
    // SPEC.md §7, §10: the exfil, what the hovered objective needs, and the
    // ground a charge going off this turn would kill a man on.
    exfil,
    blastArea: areaAround(blastHexesThisTurn(state, rules)),
    // Where it kills a man, not only wounds him (M20: the fuel dump's outer ring wounds).
    blastKillArea: areaAround(blastHexesThisTurn(state, rules).map((b) => ({ ...b, radius: b.killRadius }))),
    // Where a charge burning past this turn will go off (M30b, the operator's:
    // men were caught too close), drawn faintly until its turn comes.
    laterBlastArea: areaAround(laterBlasts(state, rules)),
    // An objective with every charge it needs set takes no more, so its empty
    // charge points are no longer drawn: "put one here" would be a lie.
    chargedObjectiveIds: new Set(state.objectives.filter((o) => !o.destroyed && chargesWanted(o) === 0).map((o) => o.id)),
    // The leader's orders, for his rollover in the roster (SPEC.md §5 Command).
    command: rules.command,
    diversionUses: rules.diversion.uses,
    diversionName: mission.words.diversionName,
    // What the leader calls it with, and the verb (M60: the heavy water plant's flare pistol, fired).
    diversionDevice: mission.words.diversionDevice ?? 'radio',
    diversionVerb: mission.words.diversionVerb ?? 'call',
    // The stealth score (SPEC.md §10, M11b), for each man's roster rollover.
    unseenPoints: rules.scoring.perTrooperUnseen,
    // A spotted man can fire back himself (M36), for the words about contact.
    returnFire: Boolean(rules.actions.returnFire),
    // The AP a charge's weight is costing each man who did not jump with one (M38), by id.
    weightById: new Map(state.units.map((u) => [u.id, overloadApLoss(u, rules)]).filter(([, loss]) => loss > 0)),
    // The turn the patrols set out on, while they have not (M36): an enemy's hover says it stands until then.
    garrisonSetsOut: state.phase !== 'drop' && state.turn < rules.patrols.setOutTurn ? rules.patrols.setOutTurn : null,
    // Stabilise and Pass a charge, wherever one could be taken now (M26): the
    // roster, the readout and the man's own rows all point at them.
    aid: aidPrompts(state, rules).map((p) => ({ ...p, words: aidWords(p, state.units, rules) })),
    hoverObjective: null,
    previewBlastArea: null,
    previewBlastKillArea: null,
    // What stands on the hovered hex (M22): { title, rows: [{ label, text }] }.
    site: null,
    // The man under the mouse (M23): his id for the ring, his rows for the readout.
    hoverManId: null,
    aidTargetIds: null,
    manReadout: null,
    blastLabel: null,
    noiseLabel: null,
    searchLabel: null,
    mission: describeMissionState(),
    drop: null,
    dropRuns: null,
    dropLabel: null,
    dropShow,
    flyShow,
    shotShow,
    strikeShow,
    chargeNote: chargeSetNote,
    targetRings: null,
    timerTin: null, // M31d: the tin of time pencils, while its timers are open
    dropCue: null,
    dropCueAt: null, // where the drop cue centres and its key for the layout tool (M48k)
    labels: labelsOf(layout, mission.id), // where the targets' names and EXFIL sit (M59d)
    selectCue: false,
  };

  if (state.phase === 'drop') return deriveDrop(view, hex);

  // Where to start (M21, from playtesting: a first-timer spent minutes trying
  // to move the Germans). Ringed until the player first selects a man.
  if (state.selectedUnitId) menPicked = true;
  view.selectCue = !menPicked && !dropShow && !state.outcome;
  // The canisters' rings are there from the drop, each as it lands (M43c).
  view.canisterRings = !menPicked && !state.outcome && Boolean(state.canisters?.length);
  view.canisterCue = canisterCue;
  // The men in contact who will be fired on as things stand (M45): a crosshair on each.
  const stamp = boardStamp();
  if (!sameStamp(sightFor.firedStamp, stamp)) sightFor = { ...sightFor, firedStamp: stamp, firedOn: state.outcome ? new Set() : firedOn(map, rules, state) };
  view.firedOn = sightFor.firedOn;
  // A blast this turn and the way out (M46): the ground throbs whatever the
  // tips; the pen's words and arrows are tips.
  if (!sameStamp(cuesFor.stamp, stamp)) {
    cuesFor = {
      ...cuesFor, stamp, clear: getClear(map, rules, state), out: wayOut(map, rules, state, CLOSING_TURNS),
      // Every man at the water's edge who could swim it with his turn unspent (M49b).
      banks: new Set(state.units.filter((u) => canSwimHere(map, rules, state, u)).map((u) => u.id)),
      // And those who could swim it now (third notes): theirs is full, selected or not.
      swimNow: new Set(state.units.filter((u) => canSwimNow(map, rules, state, u)).map((u) => u.id)),
    };
  }
  // A wave on each of them (M49b, the operator's), unless the lesson would not
  // let him swim: full on every man who can swim now, faint on one who has
  // spent part of his turn.
  const swimAllowed = !lessonStep() || lessonLive({ kind: 'action', id: 'swim' });
  view.swimMarks = new Map(swimAllowed ? [...cuesFor.banks].map((id) => [id, cuesFor.swimNow.has(id) ? 'now' : 'faint']) : []);
  view.blastPulse = !state.outcome && view.blastArea.size > 0;
  view.getClear = tipsOn ? cuesFor.clear : null;
  view.goOut = cuesFor.out.go ? { words: tipsOn ? 'GET OUT!' : null } : null;
  view.late = cuesFor.out.late;
  view.manNotes = tipsOn ? cuesFor.clear.map((c) => ({ q: c.q, r: c.r, words: 'GET CLEAR!' })) : [];
  // A man on the beach with the boat in (M49d, the operator's: elsewhere he
  // would be out already): told to board, tips or not.
  if (!state.outcome && state.phase !== 'drop') view.manNotes = [...view.manNotes, ...waitingToBoard(state, rules, baseMap).map((u) => ({ q: u.q, r: u.r, words: 'BOARD! [B]' }))];
  // TRACKS! (M57, a tip): beside the first trail of the game, the turn it is
  // laid, under its first print: the man stands on its last.
  const tipTrail = tipsOn && tracksTip.trail && state.turn === tracksTip.turn ? (state.prints ?? []).filter((p) => p.trail === tracksTip.trail) : [];
  if (tipTrail.length > 0) view.manNotes.push({ q: tipTrail[0].q, r: tipTrail[0].r, words: 'TRACKS!', under: 'the patrols will follow them' });
  // What the turn card's hint is about, ringed while the card is up (M46).
  if (briefing?.kind === 'turn') view.hintRings = hintRings(view);
  // A lesson's step (M47): what it rings, and its line in the pen.
  const step = lessonStep();
  // Not while the stick is coming down: the step's line is for the ground.
  // Still there once the step is done (M49b, the operator's fourth note of a
  // thing gone from under them: the ring, the line and the card's words went
  // at the hover). A step done adds to what is shown, and takes nothing away.
  if (step && !briefing && !dropShow) {
    const men = state.units.filter(onBoard);
    // "men" rings the man the step is about, where it names one (M48e, the
    // operator's: CLICK FITCH stood under two rings, and one hid a wound).
    const named = men.filter((u) => u.id === step.until.unit);
    view.hintRings = step.ring === 'men' ? (named.length ? named : men).map((u) => ({ q: u.q, r: u.r, wide: true })) : (step.ring ?? []).map(([q, r]) => ({ q, r }));
    // A free step's rings are where its charges go (M48g, the operator's: it
    // was not clear both points wanted one): a point with its charge set is done.
    if (step.free) view.hintRings = view.hintRings.filter((h) => !state.charges.some((c) => c.q === h.q && c.r === h.r));
    const about = step.at ? { q: step.at[0], r: step.at[1] } : men.find((u) => u.id === (step.until.unit ?? state.selectedUnitId)) ?? men[0];
    // A step that points at the page says its line on the lesson card only.
    // Nor does a free step write on the board: nobody's hand is held (M48f).
    if (about && (step.at || !step.point) && !step.free) view.manNotes.push({ q: about.q, r: about.r, words: course.progress.met ? `✓ ${step.say}` : step.say, low: step.ring === 'men' && !step.at });
  }

  const next = forecast();
  if (next) {
    view.nextFacing = new Map([...next].map(([id, e]) => [id, e.facing]));
    const ahead = hoverEnemy && next.get(hoverEnemy.id);
    if (ahead) {
      view.hoverEnemyNext = { q: ahead.q, r: ahead.r, facing: DIRECTION_NAMES[ahead.facing], moves: ahead.q !== hoverEnemy.q || ahead.r !== hoverEnemy.r };
      view.hoverEnemyNextArea = visibleHexes(map, ahead, state.alert.points, rules);
    }
  }

  const objective = hex && !hoverEnemy ? objectiveAt(state.objectives, hex) : null;
  if (objective) {
    view.hoverObjective = objective;
    // In short labelled rows under the target's own name (M22: one run-on
    // line ran off the bottom of the box).
    const onPoint = !objective.destroyed && objectiveForChargeHex(state.objectives, hex) === objective;
    view.site = { title: objective.label, rows: describeObjective(objective, onPoint, Boolean(state.selectedUnitId)) };
    if (!objective.destroyed) {
      const { blastRadius, killRadius } = kindOf(objective, rules);
      view.previewBlastArea = areaAround(objective.chargeHexes.map((h) => ({ ...h, radius: blastRadius })));
      if (killRadius < blastRadius) view.previewBlastKillArea = areaAround(objective.chargeHexes.map((h) => ({ ...h, radius: killRadius })));
    }
  } else if (hex && state.parachutes.some((p) => p.q === hex.q && p.r === hex.r)) {
    const chute = state.parachutes.find((p) => p.q === hex.q && p.r === hex.r);
    view.site = { title: `${chute.name}'s parachute`, rows: [
      { label: 'HERE', text: `found by an enemy on or next to it: alert +${rules.alert.parachuteFound}` },
      { label: 'PACK', text: `any man standing here can pack it: [U] ${rules.actions.packParachute.apCost} AP` },
    ] };
  } else if (hex && (state.canisters ?? []).some((c) => c.q === hex.q && c.r === hex.r)) {
    // A supply canister (SPEC.md §9, M41): what is in it, and that it is evidence.
    const canister = state.canisters.find((c) => c.q === hex.q && c.r === hex.r);
    const inside = state.droppedCharges.filter((c) => c.q === hex.q && c.r === hex.r).length;
    view.site = { title: 'Supply canister', rows: [
      { label: 'HERE', text: `${inside} ${inside === 1 ? 'charge' : 'charges'}: a man standing here takes one, [P] ${rules.actions.pickUpCharge.apCost} AP` },
      canister.found
        ? { label: 'FOUND', text: 'The garrison has found it. Its charges are still in it' }
        : { label: 'RISK', text: `found by an enemy on or next to it: alert +${rules.alert.parachuteFound}. It keeps its charges` },
      { label: 'EMPTY', text: 'Once its last charge is taken it is pulled under cover: nothing left to find' },
    ] };
  } else if (hex && (state.prints ?? []).some((p) => p.q === hex.q && p.r === hex.r)) {
    // Prints in the snow (M57): whose, when they fill in, who finds them next.
    const print = state.prints.find((p) => p.q === hex.q && p.r === hex.r);
    const finder = forecastCache.trailsFound?.get(print.trail);
    const fills = printFillsTurn(print, rules);
    view.hoverTrail = print.trail;
    view.site = { title: `${print.name}'s tracks`, rows: [
      { label: 'HERE', text: `found by an enemy on or looking at any of them: alert +${rules.tracks.alert}, and his whole trail from that move goes` },
      { label: 'FILLS', text: fills === state.turn ? 'snowed over at the end of this turn' : `snowed over at the end of turn ${fills}` },
      finder
        ? { label: 'NEXT', text: `found next turn by the ${finder.toLowerCase()}`, tone: 'danger' }
        : { label: 'NEXT', text: 'no patrol passes them next turn' },
    ] };
  } else if (hex && view.train?.cars.some((c) => c.q === hex.q && c.r === hex.r)) {
    view.site = { title: rules.train.label, rows: trainRows(view.train) };
  } else if (hex && isExfil(baseMap, hex)) {
    view.site = { title: 'Exfil', rows: [
      exfilOpen(state, rules)
        ? { label: 'HERE', text: `a man who ends his move here is out${rules.exfil.opensTurn ? `, and one already here boards [B]: the boat leaves at the end of turn ${lastTurn(state, rules)}` : ''}` }
        : { label: 'HERE', text: `NO WAY OUT YET. Men may wait here: the boat is in on turn ${boatLands(state, rules)}, and then each boards it [B]. Gone at the end of turn ${lastTurn(state, rules)}`, tone: 'warn' },
      // Calling it in early (M41b): what that buys and what it costs, before anyone does.
      ...(rules.exfil.call && !exfilOpen(state, rules) ? [{ label: 'SIGNAL', text: (state.boatCalledTurn ?? null) !== null
        ? 'The boat has the signal'
        : `a man beside the water can signal it in early [B]: in ${rules.exfil.call.leadTurns} turns from then, and gone ${rules.exfil.openFor} turns after it lands, with everyone who is going` }] : []),
      { label: 'NEEDS', text: `${rules.mission.minimumOut} men out, with ${winWords(state, rules)} down, by dawn` },
      // Only for a man with a charge to leave, or nobody picked (M22: room).
      ...(selectedUnit(state)?.charges === 0 ? [] : [{ label: 'CHARGE', text: 'a man carrying one leaves it on the hex he stepped off, for another to pick up [P]' }]),
    ] };
  }

  // A noise waiting to be heard (M15: the ring on a blown fuel dump was taken
  // for a leftover stone): what it was and who comes for it.
  const noise = hex && state.noises.findLast((n) => n.q === hex.q && n.r === hex.r);
  if (noise) {
    const what = { explosion: 'a bang', stone: 'a thrown stone', gunfire: 'gunfire', silenced: 'a silenced shot', knife: 'a cry', found: 'something found here' }[noise.kind] ?? 'a noise';
    const radius = hearingRadius(noise.kind, state.alert.points, rules);
    view.noiseLabel = `HEARD — ${what}: in the enemy phase, patrols within ${radius} hexes come here to look, and sentries in earshot turn to face it`;
  }
  // The "?" ring (m26b): who is on the way to search here.
  const searchHere = hex && searchHexes.get(hexKey(hex.q, hex.r));
  if (searchHere) {
    const coming = state.enemies.filter((e) => e.investigating && !e.investigating.searched && e.investigating.q === hex.q && e.investigating.r === hex.r);
    view.searchLabel = searchHere === hunted
      ? 'last known contact: at Alarmed every patrol hunts it until one gets here'
      : `the ${coming.map((e) => e.label.toLowerCase()).join(' and the ')} ${coming.length === 1 ? 'is' : 'are'} on the way to look here`;
  }

  const unit = selectedUnit(state);
  // The leader selected, or under the mouse (M12): where a man must stand at
  // the start of a turn to get his orders (SPEC.md §5 Command, M11). A flag,
  // never a name (CLAUDE.md rule 6).
  view.chargeCue = tipsOn ? chargeCue(unit) : null;
  const leader = unit?.leader ? unit : (!state.targeting && leaderAt(hex));
  if (leader) {
    const hexes = new Map();
    forEachCell(map, (q, r) => {
      if (isInPlay(map, q, r) && hexDistance(leader, { q, r }) <= rules.command.radius) hexes.set(hexKey(q, r), { q, r });
    });
    view.commandArea = hexes;
    const { closeRadius } = rules.command;
    if (closeRadius != null) view.commandCloseArea = new Map([...hexes].filter(([, h]) => hexDistance(leader, h) <= closeRadius));
    // In the readout off the board, or over his own hex (M22: on every hex it crowded the box).
    if (unit?.leader && (!hex || (hex.q === unit.q && hex.r === unit.r))) view.commandLabel = `blue dashes: ${leaderOrdersWords(unit)}`;
  }
  // A man under the mouse (M23, the operator's): his particulars in the readout
  // and a dashed ring on his counter, where M22 put his card in a popup over
  // the board. Not while aiming, which has its own words.
  const hoverMan = hex && !state.targeting && !dropShow && (!briefing || CARDS_CLICKED_THROUGH.has(briefing.kind))
    ? unitAt(state.units, hex.q, hex.r)
    : null;
  if (hoverMan) {
    view.hoverManId = hoverMan.id;
    view.manReadout = describeUnitReadout(hoverMan, state.units.indexOf(hoverMan) + 1, state, map, view);
  }
  if (!unit) return view;

  view.actions = pencilsOpen(unit) ? pencilActions(unit) : actionsFor(unit);
  // In a lesson only what would do something is a button (M48c, the
  // operator's); the rest are their keys, as what he cannot do is anywhere.
  if (lessonStep() && !pencilsOpen(unit)) {
    view.actions = view.actions.map((a) => (a.active || lessonLive({ kind: 'action', id: a.id }) ? a : { ...a, ok: false, suggest: null, reason: 'not part of this step' }));
  }
  // The timers open (M30b): the charge's blast, chain and all, on the board,
  // and what to do in the readout.
  if (pencilsOpen(unit)) {
    const objective = objectiveForChargeHex(state.objectives, unit);
    const blasts = blastsOfCharge(state, objective, unit, rules);
    // Drawn as a blast is, not a hover's faint preview: this is the ground to get off.
    view.blastArea = new Map([...view.blastArea, ...areaAround(blasts)]);
    view.blastKillArea = new Map([...view.blastKillArea, ...areaAround(blasts.map((b) => ({ ...b, radius: b.killRadius })))]);
    view.targetLabel = `SET THE TIMER for the charge on the ${objective.label}: pick a time pencil from the tin, how many turns until it goes off, then SET. A number picks one, Enter or C sets it. `
      + 'The red ground is its blast: every man must be off it by then. Esc: don\'t set it.';
    // The tin beside him (M31d), clear of the red ground where it can be; it
    // took the place of M31b's SET THE TIMER in the pen beside him.
    view.timerTin = { ...timerTin(unit, objective), keepClear: [...view.blastArea.values()] };
    return view;
  }
  // Over an enemy, what the selected man can do to it, and why not (M26d: a
  // playtester could not tell why Speers could kill one two hexes off and not
  // the two beside him — those had not been suppressed, and could see him).
  if (hoverEnemy && !state.targeting) view.enemyActs = enemyActsFor(unit, hoverEnemy);
  view.aidLabel = [...['stabilise', 'pass'].map((kind) => aidFor(unit, kind)), signalFor(unit), boardFor(unit)].filter(Boolean).join(' ');
  if (state.targeting) return deriveTargeting(view, unit, hex, enemyUnderMouse);

  view.reachable = reachableFor(map, state.units, unit, rules, state.enemies);
  // Where he could swim to this turn, dotted beyond his move range (M49d, the
  // operator's: the range stopped at the water's edge), unless the lesson would
  // not let him swim.
  const swimOpen = !lessonStep() || lessonLive({ kind: 'action', id: 'swim' });
  view.swimArea = swimOpen && canSwimNow(map, rules, state, unit)
    ? new Map(swimTargets(map, state, unit, rules).map((h) => [hexKey(h.q, h.r), h])) : null;
  // What going to each of those hexes would do (M45): red where he would be
  // spotted, green where a man in contact would break it.
  if (!sameStamp(sightFor.stamp, stamp) || sightFor.unitId !== unit.id) sightFor = { ...sightFor, stamp, unitId: unit.id, wash: dangerWash(map, rules, state, unit, view.reachable) };
  view.dangerWash = sightFor.wash;
  // The snow where his prints would be found next turn (M58c), while he is selected.
  view.printWatch = rules.tracks && forecast() ? forecastCache.printWatch : null;
  // The enemies he could strike now, marked on their chips (M46), and the
  // first move's ghost.
  if (!sameStamp(cuesFor.unitStamp, stamp) || cuesFor.unitId !== unit.id) {
    cuesFor = { ...cuesFor, unitStamp: stamp, unitId: unit.id, strikes: opportunities(map, rules, state, unit), ghost: firstMoveGhost(unit, view.reachable, sightFor.wash) };
  }
  view.strikes = cuesFor.strikes;
  // A few words under him, with the tips on: how to move, until the first
  // move of the game; then, for a man about to be fired on, what to do about
  // it. GET CLEAR! comes before either.
  const moving = hex && !hoverEnemy && (hex.q !== unit.q || hex.r !== unit.r);
  if (tipsOn && !view.manNotes.some((n) => n.q === unit.q && n.r === unit.r)) {
    if (!firstMoveMade && unit.ap > 0) view.manNotes.push({ q: unit.q, r: unit.r, words: 'HOVER A HEX. CLICK TO GO.' });
    else if (view.firedOn.has(unit.id) && !moving) view.manNotes.push({ q: unit.q, r: unit.r, words: 'BREAK CONTACT!' });
  }
  // The ghost shows the move until the player tries one himself.
  if (tipsOn && !firstMoveMade && !moving && !briefing) view.ghost = cuesFor.ghost;
  if (!hex || hoverEnemy) return view;

  const plan = planMove(map, state.units, unit, hex, rules, state.enemies);
  view.plan = plan;
  // In a lesson no path is drawn to a hex he may not go to now (M48e, the
  // operator's), but for the hexes a hover step asks for, whose cards speak
  // of the path. The readout still says what the hex is.
  const asked = lessonStep()?.until.kind === 'hovered' && lessonStep().until.hexes.some(([q, r]) => q === hex.q && r === hex.r);
  const barred = Boolean(lessonStep()) && !lessonLive({ kind: 'move', to: hex });
  view.planHidden = barred && !asked;
  // Nor does the readout offer a click that would do nothing there.
  view.moveLabel = barred ? describePlan(plan, unit).replace('· click to move', '· no movement on this lesson step') : describePlan(plan, unit);
  if (plan) {
    // The detection phase tests every hex he enters, or the hex he stands on
    // if he stays put (enemy.js testedHexes), so that is what gets pips. A man
    // already in contact is shot on any of them where a free enemy would spot
    // him again (SPEC.md §6), and the pips say so.
    const busy = busyNow(unit);
    view.risk = plan.path.map((step, i) => {
      if (i === 0 && plan.steps > 0) return null;
      // Moving brings him out of hiding, so only standing still keeps it.
      const mover = plan.steps > 0 ? { ...unit, hidden: false } : unit;
      const result = detectionAt(map, rules, state.enemies, state.alert.points, mover, step, busy);
      if (!result) return null;
      const shot = unit.inContact && result.spotted && result.firing;
      return { ...result, shot, shotResult: shot ? shotResultOf(result, rules) : null, drawnOff: shot ? null : drawnOff(unit, result) };
    });
    view.riskLabel = describeRisk(plan, view.risk, view.place);
    // Tracks in the snow (M57): a boot mark on each hex the move would leave
    // prints on, and who would find them next turn.
    view.bootHexes = plan.path.slice(1).filter((h) => takesPrints(baseMap, rules, h));
    if (view.bootHexes.length > 0 && plan.affordable) {
      const finder = tracksFinder(unit, plan);
      view.tracksLabel = finder
        ? { text: `found next turn by the ${finder.toLowerCase()}`, tone: 'danger' }
        : { text: `prints in the snow, ${rules.tracks.turns} turns: no patrol passes them next turn` };
    }
    const end = plan.path[plan.path.length - 1];
    // The cover where the move ends, as a shield on the hex (M45).
    if (plan.steps > 0) view.coverAt = { q: end.q, r: end.r, cover: terrainAt(map, end.q, end.r).cover ?? 'none' };
    // Out by then, unless he only waits there for a boat not yet in (M49d).
    const goesOut = isExfil(baseMap, end) && exfilOpen(state, rules);
    const blast = goesOut ? null : blastEffect(blastHexesThisTurn(state, rules), end);
    if (blast === 'killed' || (blast === 'wounded' && unit.hits > 0)) {
      view.blastLabel = `BLAST — a charge goes off this turn with him in it: KILLED${blast === 'wounded' ? ' (at its edge, but already wounded)' : ''}`;
    } else if (blast === 'wounded') {
      view.blastLabel = 'BLAST — a charge goes off this turn with him at its edge: WOUNDED';
    } else if (!goesOut) {
      // Inside a blast to come (M30b): say when, so he is off it by then.
      const later = laterBlasts(state, rules).filter((b) => blastEffect([b], end)).sort((a, b) => a.blows - b.blows)[0];
      if (later) view.blastLabel = `BLAST — to come: the ${later.label} goes up at the end of turn ${later.blows} with this ground in its blast; get him clear by then`;
    }
    const failure = exfilFailure(unit, plan);
    if (failure) view.blastLabel = `MISSION NOT YET COMPLETE — out now, it ends ${failure.kind.toUpperCase()}: ${failure.reason}`;
    // Not where nobody can see him: hiding would add nothing (M22: room).
    const seenHere = plan.steps === 0 && detectionAt(map, rules, state.enemies, state.alert.points, { ...unit, hidden: false }, unit);
    if (seenHere && checkHide(unit, rules).ok) view.hideLabel = `[H] ${hideEffect(unit)}`;
  }
  return view;
}

/**
 * Each enemy fires at one man a turn (SPEC.md §6, M26d). `busyNow` is the
 * test for this man: is an enemy firing at another man ahead of him, as the
 * others stand now? Kept for the state it was worked out on.
 */
let rivalsFor = { state: null, rivals: null };
function busyNow(unit) {
  if (!unit.inContact) return null;
  if (rivalsFor.state !== state) rivalsFor = { state, rivals: fireRivals(map, rules, state) };
  return busyFor(rivalsFor.rivals, state, unit);
}

/**
 * A man in contact whom the enemies seeing him will not fire on, as each is
 * firing at someone else: "the sentry is firing at BARROW". Null if not so.
 */
function drawnOff(unit, result) {
  if (!unit.inContact || !result.spotted || result.firing || result.spotters.length === 0) return null;
  if (rivalsFor.state !== state) rivalsFor = { state, rivals: fireRivals(map, rules, state) };
  const words = result.spotters.map((id) => {
    const enemy = state.enemies.find((e) => e.id === id);
    const target = fireTargetOf(rivalsFor.rivals, state, enemy, unit.id);
    return target && `the ${enemy.label.toLowerCase()} is firing at ${state.units.find((u) => u.id === target).shortName}`;
  }).filter(Boolean);
  return words.length ? words.join(', ') : null;
}

/** A move onto the exfil that would lose the mission (state.js exfilWouldFail), or null. */
function exfilFailure(unit, plan) {
  return plan?.affordable ? exfilWouldFail(state, unit.id, plan, rules, baseMap) : null;
}

/** The signal card's Signal: call the boat in. */
function confirmSignal() {
  const { unitId } = briefing;
  briefing = null;
  commit(signalBoat(state, unitId, rules, baseMap));
  render();
}

/** The first shot's card (M57): fire it, as the click it held back would have. */
function confirmFirstShot() {
  const { q, r } = briefing;
  briefing = null;
  handleTargetClick(q, r, true);
  render();
}

/** The exfil card's Exfil anyway: make the move it held back. */
function confirmExfil() {
  const { unitId, plan } = briefing;
  briefing = null;
  commitMove(unitId, plan);
  render();
}

/**
 * The drop phase (SPEC.md §9): every run's line and wind, and for the run being
 * looked at, the jump points and every hex a man could come down on. Hovering a
 * hex says what landing there would do. It never shows the roll.
 */
function deriveDrop(view, hex) {
  const selected = runById(baseMap, state.dropRunId);
  const count = state.units.length;
  view.dropRuns = baseMap.dropRuns.map((run, i) => ({
    id: run.id, key: String(i + 1), label: run.label, tag: run.tag, description: run.description, wind: run.wind, selected: run.id === state.dropRunId,
  }));
  // Nothing of the drop is drawn on the board under the orders: a run's line
  // showed through the title card as if it were part of the picture, and the
  // rings are drawn on as the card is put away, where they can be seen.
  if (briefing?.kind === 'orders' || briefing?.kind === 'help') return view;
  // What to do next, in big pen lettering among the runs' names (M21).
  view.dropCue = selected ? 'jump' : 'pick';
  view.dropCueAt = { at: dropCueAt(layout, mission.id), layoutKey: `mission:${mission.id}:dropCue` };
  // In a lesson the board urges only what the step asks for now (M48b, the
  // operator's: HIT SPACE TO JUMP stood over a step that had not got to it).
  const step = lessonStep();
  if (step && (course.progress.met || !allows(step, { kind: selected ? 'jump' : 'run' }))) view.dropCue = null;
  view.drop = {
    runs: baseMap.dropRuns.map((run) => ({
      id: run.id, label: run.label, tag: run.tag, wind: run.wind, labelAlong: run.labelAlong ?? null, labelNudge: view.labels.runTabs[run.id] ?? null, layoutKey: `${view.labels.layoutKey}:runTabs:${run.id}`, windAlong: run.windAlong ?? null,
      from: { q: run.from[0], r: run.from[1] }, to: { q: run.to[0], r: run.to[1] },
      jumps: jumpPoints(run, count), selected: run.id === state.dropRunId,
    })),
    area: selected ? dropArea(map, rules, selected, state.units, state.enemies) : null,
  };
  // Before a run is picked, the targets and the exfil are ringed in marker pen
  // (SPEC.md §11), so the first thing the player sees is where to go.
  if (!selected) {
    const { targets, needed } = winTargets(state, rules);
    const single = rules.mission.win.condition === 'destroyPrimary';
    view.targetRings = [
      ...state.objectives.map((o) => ({
        // The primary is ringed twice; where any few of many will do (M28),
        // each is ringed once and the first carries the note for them all.
        // Where there are many (M29b, the operator's), a tight ring takes in
        // each target's charge points with it, so the two read as one thing;
        // so does a target whose map says `ringCharges` (M58e, art only: the
        // cell hall's points sat outside its ring).
        hexes: !single || baseMap.objectives.find((m) => m.id === o.id)?.ringCharges ? [...o.hexes, ...o.chargeHexes] : o.hexes, tight: !single,
        primary: single && targets.includes(o), colour: 'red',
        noteNudge: noteNudge(layout, mission.id, o.id), layoutKey: `mission:${mission.id}:${o.id}`,
        // The charges it takes, so three dashed points never read as three charges.
        // The primary's in two lines (M26d, the operator's): what it is, and how.
        // Where there are many targets (M29c, the operator's: a note moved
        // into clear ground lost its target), a bonus says whose it is.
        note: !targets.includes(o)
          ? [`${single ? '' : `${o.label.toUpperCase()}: `}BONUS +${kindOf(o, rules).score}`, ...payoffNote(kindOf(o, rules)), ...setsOffNote(o), ...chargeNote(kindOf(o, rules))].filter(Boolean)
          : single
            ? ['PRIMARY TARGET!', `BLOW IT WITH ${chargeCount(kindOf(o, rules).chargesNeeded).replace(/^USE /, '')}!`]
            : o === targets[0]
              ? [`ANY ${countWord(needed)} ${kindOf(o, rules).label.toUpperCase()}!`, `${chargeCount(kindOf(o, rules).chargesNeeded).replace(/^USE /, '')} EACH!`]
              : null,
      })),
      // Beside the exfil on its right, so it plainly means the exfil (M13).
      // data/layout.json (M48k) may move it, as it does an objective's.
      { hexes: view.exfil, primary: false, colour: 'green', beside: true, noteNudge: noteNudge(layout, mission.id, 'exfil'), layoutKey: `mission:${mission.id}:exfil`, note: [`GET AT LEAST ${rules.mission.minimumOut} MEN`, 'OUT THROUGH HERE'],
        // In bigger letters (M41b, the operator's: the shut beach was a surprise).
        bigNote: rules.exfil.opensTurn ? [`NO WAY OUT BEFORE THE BOAT: TURN ${rules.exfil.opensTurn}`, ...(rules.exfil.call ? ['OR SIGNAL IT IN FROM THE BEACH'] : [])] : null },
    ];
  }
  if (!hex) {
    view.dropLabel = selected
      ? `${selected.label}, ${selected.tag.toUpperCase()}: ${selected.description} Wind ${selected.wind}. Press SPACE to jump, or click the run again.`
      : null;
    return view;
  }
  const terrain = terrainAt(map, hex.q, hex.r);
  if (!terrain) return view;
  const inArea = view.drop.area?.has(hexKey(hex.q, hex.r));
  let landing;
  if (!canLandOn(map, rules, hex, new Set(), state.enemies)) landing = 'nobody lands here';
  else if (terrain.landing === 'wounds') landing = 'a man landing here is WOUNDED and drags himself out on the nearest bank';
  else if (terrain.landing === 'bad') landing = `a bad landing: loses ${rules.landing.badLandingTurnsLost === 1 ? 'his first turn' : `${rules.landing.badLandingTurnsLost} turns`}`;
  else landing = 'a clean landing';
  view.dropLabel = selected
    ? `${inArea ? 'in reach of the ' : 'out of reach of the '}${selected.label.toLowerCase()} — ${landing}`
    : landing;
  return view;
}

/** Every hex within each blast's radius, as a Map for the board's area drawing. */
function areaAround(blasts) {
  const area = new Map();
  forEachCell(map, (q, r) => {
    if (isInPlay(map, q, r) && inBlast(blasts, { q, r })) area.set(hexKey(q, r), { q, r });
  });
  return area;
}

/** A count in the pen's capitals: FOUR, not 4, which a lettered 1 and I make hard to read. */
function countWord(n) {
  return ['NO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'][n] ?? String(n);
}

/** What raises the alert, and by how much, in words, from rules.json (SPEC.md §6). */
function alertSources() {
  const a = rules.alert;
  const bangs = [...new Set(Object.values(rules.objectives).map((k) => k.alert))].sort((x, y) => x - y);
  return [
    `seen +${a.spotted}`, `stone +${a.stone}`, `parachute${rules.canisters ? ', canister' : ''} or body found +${a.parachuteFound}`,
    `silenced shot +${a.silenced}`, ...(knifeHeard() ? [`a knife +${a.knife}`] : []), `gunfire +${a.gunfire}`, `a bang +${bangs.join(' or +')}`,
  ];
}

/**
 * "USE ONE CHARGE", "USE TWO CHARGES": the marker-pen count on a target ring,
 * in words, since a lettered 1 is too easily read as I.
 */
function chargeCount(n) {
  return `USE ${countWord(n)} CHARGE${n === 1 ? '' : 'S'}`;
}

/**
 * The charge count on a ring, and for a target a scout can cut instead, the
 * other way in (M12: the operator wanted Cut the line on the rings):
 * "USE ONE CHARGE," / "OR HAVE A SCOUT CUT THE LINES".
 */
function chargeNote(kind) {
  const count = chargeCount(kind.chargesNeeded);
  const cutter = Object.values(rules.roles).find((role) => role.cutLine);
  // Where every target takes one charge (M29b, the operator's: the airfield's
  // board was all words), the win's note says so once, and the rest leave it out.
  if (oneChargeEach()) return kind.cutLine && cutter ? [`A ${cutter.label.toUpperCase()} CAN CUT ITS LINES`] : [];
  if (!kind.cutLine || !cutter) return [count];
  return [`${count},`, `OR HAVE A ${cutter.label.toUpperCase()} CUT THE LINES`];
}

/** Whether every objective on the board takes exactly one charge. */
function oneChargeEach() {
  return state.objectives.every((o) => kindOf(o, rules).chargesNeeded === 1);
}

/** Charges an objective still wants: what it needs, less those gone off or burning. */
function chargesWanted(o) {
  const set = state.charges.filter((c) => c.objectiveId === o.id).length;
  return Math.max(0, kindOf(o, rules).chargesNeeded - o.detonated - set);
}

/**
 * What an objective needs, against its charge points: "1 charge, on any one
 * of its 3 charge points", "2 charges, one on each of its 2 charge points".
 * There are more points than charges on purpose, so the player must be told
 * he does not have to fill them all.
 */
function chargesOnPoints(o) {
  const needed = kindOf(o, rules).chargesNeeded;
  const points = o.chargeHexes.length;
  const charges = `${needed} charge${needed === 1 ? '' : 's'}`;
  if (needed === points) return needed === 1 ? `${charges}, on its charge point` : `${charges}, one on each of its ${points} charge points`;
  return `${charges}, on any ${needed === 1 ? 'one' : needed} of its ${points} charge points`;
}

/**
 * SPEC.md §4: hovering an objective shows what it needs, as the readout's
 * rows (M22). `onPoint`: the mouse is on one of its charge points. `brief`:
 * a man is selected, so the move and its risk come first and only what bears
 * on acting here is added; the rest is the mission panel's rollover.
 */
function describeObjective(o, onPoint, brief = false) {
  const kind = kindOf(o, rules);
  const worth = !isWinTarget(state, rules, o)
    ? `bonus, +${kind.score} score`
    : rules.mission.win.condition === 'destroyPrimary'
      ? 'PRIMARY: needed to win'
      : `counts toward the job, ${winWords(state, rules)}; +${kind.score} score`;
  const payoff = payoffWords(kind);
  if (o.destroyed) return [{ label: 'DONE', text: `DESTROYED${o.cut ? ', line cut' : ''}` }, { label: 'WORTH', text: worth }];
  const wanted = chargesWanted(o);
  const set = state.charges.filter((c) => c.objectiveId === o.id);
  // When each blows (M30): the end of this turn, or of turn N.
  const blows = (c) => (c.fuse <= 1 ? 'blows this turn' : `blows turn ${state.turn + c.fuse - 1}`);
  const burning = set.length ? `; ${set.length} set, ${set.map(blows).join(', ')}` : '';
  const rows = [];
  // The goods train's turn, on the target it crosses (M34), while it can still be caught.
  if (trainObjective(state, rules) === o && state.turn <= rules.train.turn + rules.train.window) rows.push({ label: 'TRAIN', text: trainDue() });
  if (onPoint) {
    // The cut, when the rows below leave it out (M22: said twice otherwise).
    const scout = rules.roles[selectedUnit(state)?.role]?.cutLine;
    const cut = kind.cutLine && brief && scout ? ', or a scout cuts the line [X]' : '';
    rows.push({ label: 'HERE', text: wanted > 0 ? `charge point: place a charge [C]${cut}` : 'charge point: it has all the charges it needs' });
  }
  rows.push({ label: 'NEEDS', text: `${o.detonated || set.length ? `${wanted} more: ` : ''}${chargesOnPoints(o)}${o.detonated ? `; ${o.detonated} gone off` : ''}${burning}` });
  if (brief) {
    const takes = setsOffWords(o);
    if (takes) rows.push({ label: 'TAKES', text: takes });
    return rows;
  }
  const choice = rules.charges.fuseChoice;
  rows.push({ label: 'BANG', text: `${choice ? `timer ${choice.min}–${choice.max} turns` : `fuse ${rules.charges.fuseTurns} turns`} · ${blastWords(kind)} · alert +${kind.alert}` });
  const takes = setsOffWords(o);
  if (takes) rows.push({ label: 'TAKES', text: takes });
  if (kind.cutLine) rows.push({ label: 'CUT', text: `or a scout cuts the line [X]: a whole turn on a charge point, quiet, alert +${rules.alert.lineCut}` });
  rows.push({ label: 'WORTH', text: worth });
  if (payoff) rows.push({ label: 'DOWN', text: `it ${payoff}` });
  return rows;
}

/**
 * What an objective that sets off its neighbours (M30, the bowser) would take
 * with it, blown from its charge point: "sets off the 2 Ju 52s beside it,
 * which count toward the job: one explosion, alert +4", or null.
 */
function setsOffList(o) {
  if (o.destroyed || !kindOf(o, rules).setsOff) return [];
  return chainFrom(state.objectives, o, o.chargeHexes, rules).map((l) => l.objective);
}

function namesOf(objectives) {
  const counts = new Map();
  for (const o of objectives) counts.set(o.label, (counts.get(o.label) ?? 0) + 1);
  const names = [...counts].map(([label, n]) => (n === 1 ? `the ${label}` : `the ${n} ${label}s`));
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
}

function setsOffWords(o) {
  const caught = setsOffList(o);
  if (caught.length === 0) return null;
  const counted = caught.filter((c) => isWinTarget(state, rules, c)).length;
  const toward = counted === 0 ? '' : counted === caught.length ? `, which count toward the job` : `, ${counted} of them toward the job`;
  return `sets off ${namesOf(caught)} beside it${toward}: one explosion, alert +${kindOf(o, rules).alert}`;
}

/** How far a kind's blast reaches and what it does (SPEC.md §7; M20, a ring that only wounds our men). */
function blastWords(kind) {
  const hexes = (n) => `${n} hex${n === 1 ? '' : 'es'}`;
  if (kind.killRadius >= kind.blastRadius) return `kills anyone within ${hexes(kind.blastRadius)}`;
  return `kills all within ${hexes(kind.killRadius)} (darker); to ${hexes(kind.blastRadius)} kills enemies, wounds ours`;
}

/** What destroying an objective of this kind does for the stick (SPEC.md §7 payoffs), or null. */
function payoffWords(kind) {
  const { noReserve, withdrawPatrols } = kind.payoff;
  const words = [];
  // On a level where bangs call up reinforcements (M21b, Hard), the telephones stop those too.
  const anyCalled = Object.values(rules.objectives).some((k) => k.reinforcements > 0);
  if (noReserve) words.push(`keeps the reserve squad${anyCalled ? ' and any reinforcements' : ''} from being called up`);
  if (withdrawPatrols > 0) words.push(`draws the nearest ${withdrawPatrols === 1 ? 'patrol' : `${withdrawPatrols} patrols`} off the board`);
  if (kind.reinforcements > 0) words.push(`calls up ${kind.reinforcements === 1 ? 'a squad' : `${kind.reinforcements} squads`} of reinforcements to guard the way to the exfil, unless ${mission.words.lineIsDown}`);
  return words.length ? words.join(' and ') : null;
}

/** The same, lettered on its target ring before the drop: "STOPS THE RESERVE", "MAKES A PATROL LEAVE", "CALLS UP 2 SQUADS". */
function payoffNote(kind) {
  const { noReserve, withdrawPatrols } = kind.payoff;
  const notes = [];
  if (noReserve) notes.push('STOPS THE RESERVE');
  if (withdrawPatrols > 0) notes.push(withdrawPatrols === 1 ? 'MAKES A PATROL LEAVE' : `MAKES ${withdrawPatrols} PATROLS LEAVE`);
  // Hard (M21b): what it calls up, on the ring before the drop.
  if (kind.reinforcements > 0) notes.push(`CALLS UP ${kind.reinforcements === 1 ? 'A SQUAD' : `${kind.reinforcements} SQUADS`}`);
  return notes;
}

/** What it sets off, on its ring before the drop (M30): "SETS OFF 2 JU 52S". */
function setsOffNote(o) {
  const caught = setsOffList(o);
  return caught.length ? [`SETS OFF ${namesOf(caught).replace(/^the /, '').toUpperCase()}`] : [];
}

/** The RAF button: can it be called, how often more, and whether now is the time (M26d). */
function diversionView() {
  const check = checkDiversion(state, rules);
  const leader = state.units.find((u) => u.leader && onBoard(u));
  return { ...check, left: rules.diversion.uses - state.diversionsCalled, suggest: leader ? diversionPrompt(state, rules, check.ok) : null };
}

/** The mission at a glance for the panel: objectives, men out, the diversion. */
function describeMissionState() {
  const out = state.units.filter((u) => u.out).length;
  return {
    objectives: missionPanelObjectives(),
    out,
    minimumOut: rules.mission.minimumOut,
    shortfall: winShortfall(state, rules),
    diversion: diversionView(),
  };
}

/**
 * The panel's lines: one per objective, except that where any few of a kind
 * will do (M28, destroyCount) the kind is one line, so eight aircraft do not
 * read as a checklist of eight.
 */
function missionPanelObjectives() {
  const { targets, needed } = winTargets(state, rules);
  const grouped = rules.mission.win.condition === 'destroyCount';
  const lines = [];
  if (grouped) {
    const kind = kindOf(targets[0], rules);
    const done = targets.filter((o) => o.destroyed).length;
    const burning = state.charges.filter((c) => targets.some((o) => o.id === c.objectiveId)).length;
    lines.push({
      label: kind.label, win: true, destroyed: done >= needed, cut: false, points: kind.score,
      detail: `${done} of ${needed} needed destroyed, of the ${targets.length} on the field${burning ? `; ${burning} ${burning === 1 ? 'charge' : 'charges'} burning` : ''}. Each takes ${chargeCount(kind.chargesNeeded).replace(/^USE /, '').toLowerCase()}`,
      progress: `${done}/${needed}${burning ? ' ●' : ''}`,
    });
  }
  for (const o of state.objectives) {
    if (grouped && targets.includes(o)) continue;
    lines.push(describePanelObjective(o, targets.includes(o)));
  }
  // The boat (M41): when it is in, and that it goes at dawn.
  if (rules.exfil.opensTurn) {
    const open = exfilOpen(state, rules);
    const lands = boatLands(state, rules), leaves = lastTurn(state, rules);
    lines.push({
      label: 'Boat', win: false, destroyed: false, cut: false, points: null,
      detail: open ? `The boat is in. It leaves at the end of turn ${leaves}` : `The boat is in on turn ${lands} and leaves at the end of turn ${leaves}. No way out before it${rules.exfil.call && (state.boatCalledTurn ?? null) === null ? '. A man beside the water can signal it in early [B]' : ''}`,
      progress: open ? `in · to ${leaves}` : `turn ${lands}–${leaves}`,
    });
  }
  // The goods train (M34): its turn, and whether it was caught.
  const crossed = trainObjective(state, rules);
  if (crossed) {
    const caught = trainCaught(state, rules);
    const missed = !caught && (crossed.destroyed || state.turn > rules.train.turn + rules.train.window + 1);
    const stoppedShort = missed && !crossed.destroyed && trainStopsShort();
    lines.push({
      label: rules.train.label, win: false, destroyed: caught, cut: false, points: rules.train.score,
      detail: caught ? `Wrecked with the ${crossed.label}` : stoppedShort ? `Not caught: it stopped short of the damaged ${crossed.label}` : missed ? `Not caught: the ${crossed.label} went ${crossed.destroyed ? 'at the wrong time' : 'on standing'}` : capitalise(trainDue()),
      progress: caught ? 'done' : missed ? 'missed' : `turn ${rules.train.turn}`,
    });
  }
  return lines;
}

/** The turns a charge must be set on to bring the train's target down under it, by the usual fuse. */
function trainSetTurns() {
  const { turn, window } = rules.train;
  const burn = rules.charges.fuseTurns - 1;
  return { from: turn - window - burn, to: turn + window - burn, downFrom: turn - window, downTo: turn + window };
}

/** Whether the bridge is damaged, not down, and the train will not cross it (I5). */
function trainStopsShort() {
  const crossed = trainObjective(state, rules);
  return !crossed.destroyed && crossed.damagedTurn != null && trainAt(state, rules, baseMap, rules.train.turn)?.status === 'halted';
}

/** "crosses on turn 14: the Rail Bridge down on turns 13 to 15 wrecks it, +5 (charges set on turns 11 to 13)". */
function trainDue() {
  const t = trainSetTurns();
  const crossed = trainObjective(state, rules);
  if (trainStopsShort()) return `will stop short of the damaged ${crossed.label}: the rest of it down on turns ${t.downFrom} to ${t.downTo} still wrecks it, +${rules.train.score} (charges set on turns ${t.from} to ${t.to})`;
  return `crosses on turn ${rules.train.turn}: the ${crossed.label} down on turns ${t.downFrom} to ${t.downTo} wrecks it, +${rules.train.score} (charges set on turns ${t.from} to ${t.to})`;
}

/** The train's hover rows: what it is doing, and that it is only scenery. */
function trainRows(train) {
  const doing = {
    running: train.head >= train.objective.hexes.length && state.turn > rules.train.turn ? 'crossing' : `on its way: ${trainDue()}`,
    halted: train.objective.destroyed ? (train.head < train.stopAt ? `slowing: the ${train.objective.label} is gone, and it will stop short of it`
      : `stopped short: the ${train.objective.label} went ${train.damaged ? 'at the wrong time' : 'before it got near'}`)
      : state.turn > rules.train.turn + rules.train.window ? `stopped short: the ${train.objective.label} is damaged, and it will not cross`
        : `${train.head < train.stopAt ? 'slowing' : 'stopped short'}: it ${trainDue().replace(/^will stop short of the damaged/, 'will not cross the damaged')}`,
    wrecked: `wrecked with the ${train.objective.label}: +${rules.train.score}`,
  }[train.status];
  return [
    { label: 'DOING', text: doing },
    { label: 'HERE', text: 'only scenery: it sees nobody, and a man may stand on the line' },
  ];
}

/** trainAt for the board: the line it runs, its pace and length, and whether each car lies over water. */
function trainView() {
  if (!rules.train || state.phase === 'drop') return null;
  const train = trainAt(state, rules, baseMap);
  if (!train) return null;
  const fallen = (car) => train.objective.destroyed && train.objective.hexes.some((h) => h.q === car.q && h.r === car.r);
  return { ...train, cars: train.cars.map((car) => ({ ...car, sunk: fallen(car) })), line: railwayLine(baseMap), speed: rules.train.speed, length: rules.train.length };
}

function describePanelObjective(o, win) {
  const kind = kindOf(o, rules);
  const set = state.charges.filter((c) => c.objectiveId === o.id).length;
  return {
    label: o.label, win, destroyed: o.destroyed, cut: o.cut,
    points: kind.score,
    detail: (o.destroyed ? (o.cut ? 'Line cut' : 'Destroyed') : `${o.detonated + set} of ${kind.chargesNeeded} charges set${set ? `, ${set} burning` : ''}`)
      + (payoffWords(kind) ? `. Destroying it ${payoffWords(kind)}` : '')
      + (setsOffWords(o) ? `. It ${setsOffWords(o)}` : ''),
    progress: o.destroyed ? (o.cut ? 'cut' : 'done') : `${o.detonated + set}/${kind.chargesNeeded}${set ? ' ●' : ''}`,
  };
}

// SPEC.md §4 Actions, for the selected man: what each costs and, if he cannot
// take it, why not. Suppress, stone and stabilise need a target, so here
// "ok" means he could take them against something. Actions his role or
// loadout can never allow are left off, so the strip keeps to three rows.
function actionsFor(unit) {
  const role = rules.roles[unit.role];
  const never = new Set([
    // A man who is no gunner has it too, to return fire (M36), where the rules allow.
    ...(role.suppress || returnsFire(unit, rules) ? [] : ['suppress']),
    ...(role.kill ? [] : ['kill']),
    // Signal the boat (M41b): only where there is one to call, and until it is called.
    ...(rules.exfil.call && !exfilOpen(state, rules) && (state.boatCalledTurn ?? null) === null ? [] : ['signal']),
    // Board the boat (M49d): where there is a boat, once it is in; B, as Signal was.
    ...(rules.exfil.opensTurn && exfilOpen(state, rules) ? [] : ['board']),
    // Nor where the map has no line to cut (M41: the aqueduct).
    ...(role.cutLine && state.objectives.some((o) => kindOf(o, rules).cutLine) ? [] : ['cut']),
    // A man whose loadout is no charges (M37) can still carry one he picks up
    // or is handed: Pick up shows while one lies on his hex, Charge and Pass
    // while he carries one, so his strip stays short the rest of the time.
    ...(chargeCapacity(unit, rules) > 0 || unit.charges > 0 || (chargeRoom(unit, rules) > 0 && state.droppedCharges.some((c) => c.q === unit.q && c.r === unit.r)) ? [] : ['pickUp']),
    ...(chargeCapacity(unit, rules) > 0 || unit.charges > 0 ? [] : ['charge', 'pass']),
    // No water on the map to swim (M29, the airfield): no Swim button at all.
    ...(Object.values(baseMap.legend).includes(rules.actions.swim.across) ? [] : ['swim']),
  ]);
  const patients = state.units.filter((u) => (
    onBoard(u) && u.id !== unit.id && hexDistance(u, unit) === 1 && u.hits > 0 && !u.stabilised
  ));
  const stabilise = patients.length === 0
    ? { ok: false, cost: unit.apMax, reason: 'no wounded man beside him' }
    : patients.map((patient) => checkStabilise(unit, patient)).find((c) => c.ok) ?? checkStabilise(unit, patients[0]);
  // Returning fire (M36), the enemies that count are those with him in their
  // sights: if none can be fired on, the button says why of the first.
  const back = returnsFire(unit, rules);
  const fireAt = back ? state.enemies.filter((e) => hasInSights(e, unit)) : state.enemies;
  const canSuppress = fireAt.map((e) => checkSuppress(map, unit, e, rules));
  const suppress = canSuppress.find((c) => c.ok) ?? (back ? canSuppress[0] : undefined) ?? checkSuppress(map, unit, null, rules);
  const fireAlert = applyHook(unit, 'onFire', 'alert', rules.alert.gunfire).value;
  const kill = state.enemies.map((e) => checkKill(map, unit, e, rules)).find((c) => c.ok)
    ?? checkKill(map, unit, null, rules);
  // The knife: ok if any enemy beside him could be knifed; otherwise the
  // reason for the nearest one beside him, or that there is none.
  const beside = state.enemies.filter((e) => hexDistance(e, unit) === 1);
  const knife = beside.map((e) => checkKnife(unit, e, rules)).find((c) => c.ok)
    ?? (beside.length ? checkKnife(unit, beside[0], rules) : checkKnife(unit, null, rules));
  // Every man has somewhere in range to throw, so only his AP can stop him.
  const stoneCheck = checkThrowStone(map, unit, nearestInPlay(unit), rules);
  const ap = (n) => `${n} AP`;
  return [
    {
      // Set in red while hiding here would turn SPOTTED into unseen (M45).
      id: 'hide', key: 'H', label: 'Hide', suggest: hideSaves(map, rules, state, unit), ...withCost(checkHide(unit, rules), ap),
      help: `Go to ground: +${rules.actions.hide.concealment} concealment on this hex only, and it ends his turn. `
        + `It does not cover the hexes he crossed to get here. Here: ${hideEffect(unit)}`,
    },
    back
      ? {
        // One line, so its cost always shows: "Fire back", or "Fire" where the strip has four columns.
        id: 'suppress', key: 'S', label: 'Return fire', short: 'Fire back', tight: 'Fire',
        help: `Fire back at an enemy that has him in its sights. It keeps its head down — it will not see, fire or move until its next go — so he can get away, or a gunner can kill it. Only a gunner fires first. Loud: alert +${fireAlert}, and the patrols in earshot come.`,
        ...withCost(suppress.reason === 'pick an enemy' ? { ...suppress, reason: 'the enemy that saw him is gone' } : suppress, ap),
      }
      : { id: 'suppress', key: 'S', label: 'Suppress', help: `Fire on an enemy he can see. It keeps its head down — it will not see, fire or move until its next go — so the others can slip past, or a gunner can kill it. Loud: alert +${fireAlert}, and the patrols in earshot come.`, ...withCost(suppress.reason === 'pick an enemy' ? { ...suppress, reason: 'no enemy in range and sight' } : suppress, ap) },
    {
      id: 'knife', key: 'N', label: 'Knife', ...withCost(knife.reason === 'pick an enemy beside him' ? { ...knife, reason: 'no enemy beside him' } : knife, rules.actions.knife.fullTurn ? () => 'full turn' : ap),
      help: `${knifeNoiseWords('help')}`
        + `It leaves a body, and ${knifeTurnWords()}. Not while he is spotted. ${reserveWords(baseMap.enemyTypes)}${killScoreWords()} Press N, then click the enemy`,
    },
    { id: 'kill', key: 'K', label: 'Kill', help: `Finish an enemy suppressed this turn or last with one silenced shot: quieter than suppressing, but it leaves a body. ${reserveWords(baseMap.enemyTypes)}${killScoreWords()}`, ...withCost(kill.reason === 'pick an enemy' ? { ...kill, reason: 'no suppressed enemy in range and sight' } : kill, ap) },
    {
      id: 'stone', key: 'T', label: 'Throw stone', short: 'Stone', ...withCost(stoneCheck, ap),
      help: `He stays put and lobs a stone up to ${rules.actions.throwStone.range} hexes, over anything. Sentries in earshot turn to face it at once, for the rest of this turn; patrols walk over to look in the enemy phase. It turns a sentry's back now, or pulls a patrol off your path. Alert +${rules.alert.stone}. Press T, then click where it lands`,
    },
    { id: 'stabilise', key: 'A', label: 'Stabilise', short: 'Aid', help: 'Dress the wound of a man beside him: it takes his whole turn, and the wounded man gets his full AP back. He is still one hit from death', suggest: aidFor(unit, 'stabilise'), ...withCost(stabilise, () => 'full turn') },
    { id: 'signal', key: 'B', label: 'Signal boat', tight: 'Signal', help: rules.exfil.call ? `Signal the boat in early from beside the water: it lands ${rules.exfil.call.leadTurns} turns from now and stays only ${rules.exfil.openFor}. It asks first` : '', suggest: signalFor(unit), ...withCost(checkSignalBoat(state, unit, rules, baseMap), ap) },
    { id: 'board', key: 'B', label: 'Board boat', short: 'Board', tight: 'Board', help: 'A man on the beach at the exfil gets into the boat: he is out. No AP. It asks first if that would end the mission short', suggest: boardFor(unit), ...withCost(checkBoardBoat(state, unit, rules, baseMap), () => '0 AP') },
    { id: 'pack', key: 'U', label: 'Pack chute', tight: 'Pack', help: 'Pack up the parachute on this hex, his or anyone\'s, so no patrol finds it', ...withCost(checkPackParachute(state.parachutes, unit, rules), ap) },
    { id: 'pickUp', key: 'P', label: 'Pick up charge', lines: ['Pick up', 'charge'], help: `Take a dropped charge from this hex.${weightFor(unit)}`, ...withCost(checkPickUpCharge(state.droppedCharges, unit, rules), ap) },
    passChargeAction(unit),
    placeChargeAction(unit),
    { id: 'cut', key: 'X', label: 'Cut the line', short: 'Cut line', help: cutLineHelp(), ...withCost(checkCutLine(state, unit, rules), () => `full turn, no noise, alert +${rules.alert.lineCut}`) },
    // Shown greyed where he could swim with his turn unspent (M49b, the operator's).
    { id: 'swim', key: 'W', label: 'Swim', help: `A full turn: across the ${map.terrain[rules.actions.swim.across]?.label.toLowerCase() ?? 'water'} to the far bank`, shown: canSwimHere(map, rules, state, unit) && (!lessonStep() || lessonLive({ kind: 'action', id: 'swim' })), ...withCost(checkSwim(map, state, unit, null, rules), () => 'full turn') },
  ].filter((a) => !never.has(a.id)).map((a) => ({ ...a, ...loudShot(a, unit) })).map((a) => ({ ...a, apLabel: apLabel(a), active: state.targeting === a.id }));
}

/** The gun's button where a shot is heard by the whole garrison (M60): its cost in red, and said in red in its rollover. */
function loudShot(action, unit) {
  const loud = action.id === 'suppress' && loudShotWords(unit);
  if (!loud) return {};
  const bonus = state.firstShot ? '' : `, and the bonus for ${mission.words.cleanBonus ?? 'a clean run'} is lost`;
  return { danger: true, warn: `${loud.toUpperCase()}${bonus}.`, shotAlert: shotCost(unit).alert };
}

// Stabilise or Pass, if this man could take it right now (M26): the words for
// the button's mark and the readout, or null.
function aidFor(unit, kind) {
  const prompt = aidPrompts(state, rules).find((p) => p.unitId === unit.id && p.kind === kind);
  return prompt ? aidWords(prompt, state.units, rules) : null;
}

// Signal the boat, if this man could right now (M41c, the operator's: it was
// easy to miss): the words for the button's red mark and the readout, or null.
/**
 * A man on the exfil (M49d, the operator's: on the other maps he would be out
 * already, so he must be told): boarding is his to do, or the boat's time.
 */
function boardFor(unit) {
  if (!rules.exfil.opensTurn || !unit || !isExfil(baseMap, unit) || state.outcome) return null;
  if (checkBoardBoat(state, unit, rules, baseMap).ok) return `The boat is in: ${unit.shortName} is on the beach and boards it with [B]. He is not out until he does.`;
  return `${unit.shortName} waits on the beach. The boat is in on turn ${boatLands(state, rules)}: then he boards it with [B].`;
}

function signalFor(unit) {
  const check = checkSignalBoat(state, unit, rules, baseMap);
  return check.ok ? `${unit.shortName} is beside the water and can signal the boat in early: [B]. In on turn ${check.lands}, gone after turn ${check.leaves}. It asks first.` : null;
}

// What an action costs, under its name on the button (M19, the operator's):
// "2 AP", or "all AP" for those that take his whole turn. The rollover still
// has the full cost and what else it does.
function apLabel(action) {
  const wholeTurn = ['stabilise', 'cut', 'swim'].includes(action.id) || (action.id === 'knife' && rules.actions.knife.fullTurn);
  // Greyed for want of a whole turn (M49b): said so.
  if (wholeTurn && action.shown && !action.ok) return 'full turn';
  // A shot heard by the whole garrison (M60): its alert beside its AP, in red.
  if (action.shotAlert) return `${action.apCost} AP +${action.shotAlert}`;
  return wholeTurn ? 'all AP' : `${action.apCost} AP`;
}

// Whether the knife is heard tonight (M48l): null where it is silent (France,
// the airfield), else { alert, radius } at the alert as it stands.
function knifeHeard() {
  if (rules.noise.knife === null) return null;
  return { alert: rules.alert.knife, radius: hearingRadius('knife', state.alert.points, rules) };
}

// The knife's noise in words, for its button ('help') and its rollover.
function knifeNoiseWords(where) {
  const heard = knifeHeard();
  if (where === 'help') {
    return heard
      ? `From behind: an enemy beside him that is looking the other way. Not silent here: he cries out, alert +${heard.alert}, heard ${heard.radius} hexes off, and the patrols in earshot come. `
      : 'From behind, without a sound: an enemy beside him that is looking the other way. No alert and no noise. ';
  }
  return heard ? `He cries out: alert +${heard.alert}, heard ${heard.radius} hexes off.` : 'Silent: no alert, no noise.';
}

// What the knife takes of his turn (m26b): all of it, from a standing start,
// while `knife.fullTurn` is on; otherwise its AP, and it ends his turn.
function knifeTurnWords() {
  return rules.actions.knife.fullTurn
    ? 'it takes his whole turn: he must start the turn beside it, before he moves'
    : 'it ends his turn';
}

// What a kill is worth on the back page (M16), from rules.json scoring.
function killScoreWords() {
  const { perKill, perKillFound } = rules.scoring;
  return `+${perKill} score, ${perKillFound} if its body is found.`;
}

/**
 * What going to ground would do for him where he stands, in words (SPEC.md §4
 * Hide): the detection check tests every hex he entered this turn, and hiding
 * helps only on the last, so a man seen on the way is seen whatever he does
 * now. Players hid and were shot anyway without knowing why (M11).
 */
function hideEffect(unit) {
  const seenOnTheWay = testedHexes(unit)
    .filter((h) => h.q !== unit.q || h.r !== unit.r)
    .map((h) => ({ h, d: detectionAt(map, rules, state.enemies, state.alert.points, unit, h) }))
    .find(({ d }) => d?.spotted);
  if (seenOnTheWay) {
    return `too late: the ${seenOnTheWay.d.enemyLabel.toLowerCase()} sees him on his way, in ${placeName(map, state.objectives, baseMap.exfil.map(([q, r]) => ({ q, r })), seenOnTheWay.h)}${unit.inContact ? ', and will fire' : ''}`;
  }
  const busy = busyNow(unit);
  const open = detectionAt(map, rules, state.enemies, state.alert.points, { ...unit, hidden: false }, unit, busy);
  const hidden = detectionAt(map, rules, state.enemies, state.alert.points, { ...unit, hidden: true }, unit, busy);
  if (!hidden) return 'no enemy can see this hex: hiding adds nothing';
  if (hidden.spotted) {
    return `still SPOTTED hidden, too close for this cover${unit.inContact && hidden.firing ? ', and fired on' : ''}: ${describeDetection(hidden)}`;
  }
  if (open?.spotted) return `NOT spotted once hidden${unit.inContact ? ', which breaks contact' : ''}: ${describeDetection(hidden)}`;
  return `not spotted either way: ${describeDetection(hidden)}`;
}

// Cut the line, in words that say why it is worth a turn: what it takes, and
// what it gives over a charge, from rules.json (the kinds a scout can cut).
function cutLineHelp() {
  const kind = Object.values(rules.objectives).find((k) => k.cutLine);
  const target = kind ? `the ${kind.label}` : 'the target';
  const payoff = kind ? payoffWords(kind) : null;
  return `Scouts only. Start his turn on one of ${target}'s charge points and spend the whole turn: it is destroyed at once, quietly. `
    + `No noise, so nobody comes to look, though the garrison notices ${mission.words.lineGoesDead} (alert +${rules.alert.lineCut}); no charge used, and the same bonus as blowing it${payoff ? `. It also ${payoff}` : ''}.`;
}

// Pass a charge to a man beside him (M11b): ok if there is anyone he could
// hand one to; the reason otherwise is the first man's, or why he cannot at all.
function passChargeAction(unit) {
  const beside = state.units.filter((u) => u.id !== unit.id && onBoard(u) && hexDistance(u, unit) === 1);
  const checks = beside.map((u) => checkPassCharge(unit, u, rules));
  const check = checks.find((c) => c.ok) ?? checks[0] ?? checkPassCharge(unit, null, rules);
  const reason = check.reason === 'pick a man beside him' ? 'nobody beside him' : check.reason;
  return {
    id: 'pass', key: 'E', label: 'Pass charge', lines: ['Pass', 'charge'], ok: check.ok, reason, cost: `${check.cost} AP`, apCost: check.cost, suggest: aidFor(unit, 'pass'),
    help: `Hand one of his charges to a man beside him who can carry it. He pays ${check.cost} AP; the man taking it pays nothing${weightWords()}. Press E, then click the man.`,
  };
}

// Place a charge, with its fuse — and a warning if setting it on a secondary
// would leave too few for the primary, which ends the mission (SPEC.md §10).
function placeChargeAction(unit) {
  const check = checkPlaceCharge(state, unit, rules);
  const choice = rules.charges.fuseChoice;
  const lengths = pencils(state, unit, rules).map((p) => p.fuse);
  let cost = choice ? `${check.cost} AP, then set its timer: ${lengths[0]} to ${lengths[lengths.length - 1]} turns` : `${check.cost} AP, fuse ${check.fuse}`;
  if (check.ok && !winTargets(state, rules).targets.includes(check.objective) && winShortfall(placeCharge(state, unit.id, rules), rules) > 0) {
    cost += ` — leaves too few for ${winWords(state, rules)}: WITHDRAWS`;
  }
  return {
    id: 'charge', key: 'C', label: 'Place charge', short: 'Charge',
    // Two steps where there is a timer to set (M30b, the operator's: it was not clear a second was needed).
    ...(choice ? { lines: ['Charge', '+ timer'] } : {}),
    help: choice
      ? `Two steps: press C, then set its timer — how many turns until it goes off, ${lengths[0]} to ${lengths[lengths.length - 1]}, this turn's included. Give every man time to get clear of its blast.`
      : `Set a charge here: it goes off in ${check.fuse} fuse phase${check.fuse === 1 ? '' : 's'}, this turn's included`,
    ok: check.ok, reason: check.reason, cost, apCost: check.cost,
  };
}

/** Are the time pencils open for this man, and can he still set a charge? */
function pencilsOpen(unit) {
  return Boolean(unit && pencilsFor === unit.id && rules.charges.fuseChoice && checkPlaceCharge(state, unit, rules).ok);
}

/**
 * The tin of time pencils (SPEC.md §7; M31d, the operator's: the timer as a
 * period object, pick one then SET): one pencil a length, coloured as the
 * No. 10's were, with the turn it goes off; the one lifted is the one SET
 * takes, the one offered first when it opens; one that would catch a man who
 * cannot get clear of the blast in time says TOO SHORT and names him; one
 * that would go off after dawn is struck out and cannot be picked.
 */
function timerTin(unit, objective) {
  const choices = pencils(state, unit, rules);
  const open = choices.filter((p) => !p.afterDawn).map((p) => p.fuse);
  const lifted = open.includes(pencilLifted) ? pencilLifted : offeredPencil(state, map, unit, rules)?.fuse ?? null;
  return {
    anchor: { q: unit.q, r: unit.r },
    title: `CHARGE ON THE ${objective.label.toUpperCase()}`,
    // Why his pencils are not the next man's (M41b, the operator's: Dutch's run 1 to 5
    // where the others' run 2 to 6): the trait that changes them, by name.
    why: (() => {
      const base = rules.charges.fuseChoice?.min ?? rules.charges.fuseTurns;
      const his = choices[0]?.fuse ?? base;
      const trait = unit.traits.find((t) => t.hook === 'onPlaceCharge' && t.modifier?.stat === 'fuse') ?? unit.traits.find((t) => t.hook === 'onPlaceCharge');
      const hisOwn = his === base ? null : `${unit.shortName}'s timers run ${Math.abs(base - his)} ${Math.abs(base - his) === 1 ? 'turn' : 'turns'} ${his < base ? 'shorter' : 'longer'} than the others'${trait?.name ? `: ${trait.name}` : ''}.`;
      // Which pencil makes one bang of it (M42): the one that goes off with
      // the charges already burning on this target, the one offered first.
      const together = pencilWithTheOthers(state, unit, rules);
      const oneBang = together ? `${together.fuse} ${together.fuse === 1 ? 'turn' : 'turns'} goes off with the charges already set: one bang.` : null;
      return [hisOwn, oneBang].filter(Boolean).join(' ') || null;
    })(),
    range: open.length > 1 ? `${open[0]}–${open.at(-1)}` : `${open[0] ?? ''}`,
    pencils: choices.map((p) => {
      const caught = p.afterDawn ? [] : caughtBy(state, map, unit, objective, p.fuse, rules);
      return {
        fuse: p.fuse,
        blows: p.blows,
        words: p.afterDawn ? 'after dawn' : caught.length ? `too short: ${listNames(caught)}` : `on turn ${p.blows}`,
        ok: !p.afterDawn,
        danger: caught.length > 0,
        lifted: p.fuse === lifted,
      };
    }),
    lifted,
  };
}

/**
 * The action strip while the tin is open (M31d): what to do, SET for the
 * pencil lifted, and Back. The pencils themselves are in the tin on the map.
 */
function pencilActions(unit) {
  const tin = timerTin(unit, objectiveForChargeHex(state.objectives, unit));
  const lifted = tin.pencils.find((p) => p.lifted);
  return [
    { heading: `SET THE TIMER: PICK A PENCIL (${tin.range}), THEN SET` },
    {
      id: 'pencil-set', key: 'Enter', label: 'Set the charge', short: 'SET', apLabel: lifted ? `${lifted.fuse} turns` : 'no pencil',
      ok: Boolean(lifted), active: Boolean(lifted), danger: Boolean(lifted?.danger),
      reason: 'pick a pencil first', cost: lifted ? `${checkPlaceCharge(state, unit, rules, lifted.fuse).cost} AP; it goes off at the end of turn ${lifted.blows}` : 'nothing',
      help: lifted ? `Set the charge with the ${lifted.fuse}-turn pencil: it goes off at the end of turn ${lifted.blows}.` : 'Pick a pencil in the tin first',
    },
    { id: 'pencil-back', key: 'Esc', label: 'Back', short: 'Back', apLabel: 'no charge', ok: true, cost: 'nothing', help: 'Put the tin away without setting the charge' },
  ];
}

/** Lift a pencil out of the tin (M31d): the one SET will take. */
function liftPencil(unit, fuse) {
  const pencil = pencils(state, unit, rules).find((p) => p.fuse === fuse);
  if (pencil && !pencil.afterDawn) pencilLifted = fuse;
}

function listNames(names) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
}

/** Set the charge with this pencil, or the one offered first. */
function setCharge(unit, fuse) {
  // A lesson's step may name the one pencil (M48c): the tin stays open on another.
  if (lessonStep() && !lessonAllows({ kind: 'fuse', turns: fuse ?? offeredPencil(state, map, unit, rules)?.fuse })) return;
  pencilsFor = null;
  pencilLifted = null;
  const before = state.charges;
  commit(placeCharge(state, unit.id, rules, fuse ?? offeredPencil(state, map, unit, rules)?.fuse));
  const set = state.charges.find((c) => !before.includes(c));
  if (set) notePlay('charge');
  if (set && !state.outcome) chargeSetNote = describeChargeNote(set);
  // It goes of itself after a moment (M48), if nothing has put it away.
  clearTimeout(chargeNoteTimer);
  if (chargeSetNote) chargeNoteTimer = setTimeout(dropChargeNote, CUE.chargeNoteMs);
}

/**
 * The pen note over a target once it has every charge it needs (M37, the
 * operator's): that they are set, and to get clear. A target that wants more
 * than one (the Rail Bridge on Normal and Hard) says nothing until the last
 * is set, and then says CHARGES.
 */
function describeChargeNote(charge) {
  const objective = state.objectives.find((o) => o.id === charge.objectiveId);
  if (!objective) return null;
  const needed = kindOf(objective, rules).chargesNeeded;
  const set = state.charges.filter((c) => c.objectiveId === objective.id).length;
  if (objective.detonated + set < needed) return null;
  return { hexes: objective.hexes, lines: [needed > 1 ? 'CHARGES ARE SET.' : 'CHARGE IS SET.', 'GET CLEAR!'] };
}

/**
 * The player's next click or key puts the charge note away (M37), and it goes
 * of itself after a moment. Space or Esc pressed at it does only that (M48,
 * the operator's: Space, pressed to clear GET CLEAR!, ended the turn).
 */
function dropChargeNote(event) {
  if (!chargeSetNote) return;
  clearTimeout(chargeNoteTimer);
  chargeSetNote = null;
  renderBoard();
  if (event?.type === 'keydown' && (event.key === ' ' || event.key === 'Escape')) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}

/**
 * The selected man against the enemy under the mouse: one readout row for each
 * of Suppress, Kill and Knife his role has, saying he can (with its key and
 * cost) or why not.
 */
function enemyActsFor(unit, enemy) {
  const role = rules.roles[unit.role];
  const acts = [
    role.suppress && { label: 'SUPPRESS', key: 'S', check: checkSuppress(map, unit, enemy, rules) },
    // A man who is no gunner can fire back at an enemy that has seen him (M36).
    returnsFire(unit, rules) && { label: 'FIRE', key: 'S', check: checkSuppress(map, unit, enemy, rules) },
    role.kill && { label: 'KILL', key: 'K', check: checkKill(map, unit, enemy, rules) },
    { label: 'KNIFE', key: 'N', check: checkKnife(unit, enemy, rules) },
  ].filter(Boolean);
  const loud = loudShotWords(unit);
  return acts.map(({ label, key, check }) => {
    // A shot where it is heard by the whole garrison (M60): its cost, in red.
    const gun = loud && key === 'S' && check.ok;
    return {
      label,
      text: check.ok
        ? `${unit.shortName} can, now [${key}]: ${label === 'KNIFE' && rules.actions.knife.fullTurn ? 'his whole turn' : `${check.cost} AP`}${gun ? `, ${loud}` : ''}`
        : `${unit.shortName} can't: ${check.reason}`,
      tone: gun ? 'danger' : check.ok ? 'prompt' : null,
    };
  });
}

/** A cue by name, or the one the mission puts in its place (M60, `cues`: the heavy water plant's echo and wind). */
function cueFor(name) {
  return mission.cues?.[name] ?? name;
}

/**
 * The back page's line under the score where a shot cost the no-shot bonus
 * (M60, `scoring.cleanNoShot`): "Speers fired on turn 9: the whole valley
 * heard it". Null where nobody fired, or the mission does not ask.
 */
function firstShotNote() {
  const shot = state.outcome && rules.scoring.cleanNoShot && state.firstShot;
  if (!shot) return null;
  const man = state.units.find((u) => u.id === shot.unitId);
  return `${man?.shortName ?? 'A man'} fired on turn ${shot.turn}: ${mission.words.firstShotHeard ?? 'the whole garrison heard it'}.`;
}

/**
 * A shot's cost where the mission asks before the first one (M60, `confirmShot`,
 * the heavy water plant): "+6 alert · heard everywhere", said in red on the
 * gun's button, its rollover and the enemy's hover row. Null elsewhere, so
 * the other missions read as they did.
 */
function loudShotWords(unit) {
  const cost = shotCost(unit);
  return cost && `+${cost.alert} alert · heard ${cost.everywhere ? 'everywhere' : `${cost.radius} hexes off`}`;
}

/** What his shot would cost, where the first shot asks first (M60): { alert, radius, everywhere }, or null. */
function shotCost(unit) {
  if (!rules.confirmShot) return null;
  const radius = hearingRadius('gunfire', state.alert.points, rules);
  return { alert: applyHook(unit, 'onFire', 'alert', rules.alert.gunfire).value, radius, everywhere: radius >= Math.max(map.width, map.height) };
}

/** What a spotted man can do with a gun (M36): fire back himself, where the rules allow; else a gunner's job. */
function fireBackWords() {
  return rules.actions.returnFire
    ? `fire back at it [S]: loud, alert +${rules.alert.gunfire}, but it keeps its head down for a turn`
    : 'have a gunner suppress it [S]';
}

/** The weight rule in a clause (M38), where it is on: ", but a man who did not jump with a charge is 1 AP slower while he carries one". */
function weightWords() {
  const loss = rules.charges.overloadApLoss;
  return loss > 0 ? `, but a man who did not jump with a charge is ${loss} AP slower while he carries one` : '';
}

/** What taking one more charge would cost this man in AP (M38), as a sentence, or nothing. */
function weightFor(unit) {
  const loss = overloadApLoss({ ...unit, charges: unit.charges + 1 }, rules) - overloadApLoss(unit, rules);
  return loss > 0 ? ` He did not jump with one: its weight costs him ${loss} AP a turn while he carries it.` : '';
}

function withCost(check, format) {
  return { ok: check.ok, reason: check.reason, cost: format(check.cost), apCost: check.cost };
}

function nearestInPlay(unit) {
  for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]) {
    if (isInPlay(map, unit.q + d[0], unit.r + d[1])) return { q: unit.q + d[0], r: unit.r + d[1] };
  }
  return null;
}

/**
 * Aiming an action: outline every legal target, and say what the hovered one
 * would do. For a stone, ring the enemies that would hear it (SPEC.md §4: the
 * readout shows who would hear it before the player commits).
 */
// The actions aimed at an enemy (M15: a crosshair while aiming).
const AIMED = new Set(['suppress', 'kill', 'knife']);

/** What finding a body brings, where a mission says it brings anything (M42b): for the knife's and the kill's rollovers. */
function bodyFoundWords() {
  const squads = rules.bodyFound.reinforcements;
  return squads > 0 ? `: found, it brings ${squads === 1 ? 'a squad' : `${squads} squads`} of reinforcements` : '';
}

function deriveTargeting(view, unit, hex, hoverEnemy) {
  const targets = new Map();
  const add = (h) => targets.set(hexKey(h.q, h.r), { q: h.q, r: h.r });
  const kind = state.targeting;

  if (kind === 'suppress') {
    for (const e of state.enemies) if (checkSuppress(map, unit, e, rules).ok) add(e);
    if (hoverEnemy) {
      const check = checkSuppress(map, unit, hoverEnemy, rules);
      view.aim = { q: hoverEnemy.q, r: hoverEnemy.r, ok: check.ok };
      const verb = returnsFire(unit, rules) ? 'Return fire at' : 'Suppress';
      view.targetLabel = check.ok
        ? `${verb} ${hoverEnemy.label} — ${check.cost} AP, gunfire: alert rises and it is heard. Click to fire.`
        : `${verb} ${hoverEnemy.label}: ${check.reason}.`;
    } else if (returnsFire(unit, rules)) {
      view.targetLabel = `Return fire: click an enemy that has ${unit.shortName} in its sights, inside his spot radius with a clear line. Esc to cancel.`;
    } else {
      view.targetLabel = `Suppress: click an enemy inside ${unit.shortName}'s spot radius with a clear line. Esc to cancel.`;
    }
  } else if (kind === 'kill') {
    for (const e of state.enemies) if (checkKill(map, unit, e, rules).ok) add(e);
    if (hoverEnemy) {
      const check = checkKill(map, unit, hoverEnemy, rules);
      view.aim = { q: hoverEnemy.q, r: hoverEnemy.r, ok: check.ok };
      view.targetLabel = check.ok
        ? `Kill the ${hoverEnemy.label.toLowerCase()} — ${check.cost} AP, one silenced shot: alert +${applyHook(unit, 'onFire', 'alert', rules.alert.silenced).value}, heard ${hearingRadius('silenced', state.alert.points, rules)} hexes off. Leaves a body${bodyFoundWords()}. Click to fire.`
        : `Kill: ${check.reason}.`;
    } else {
      view.targetLabel = `Kill: click a suppressed enemy inside ${unit.shortName}'s spot radius with a clear line. Esc to cancel.`;
    }
  } else if (kind === 'knife') {
    for (const e of state.enemies) if (checkKnife(unit, e, rules).ok) add(e);
    if (hoverEnemy) {
      const check = checkKnife(unit, hoverEnemy, rules);
      view.aim = { q: hoverEnemy.q, r: hoverEnemy.r, ok: check.ok };
      view.targetLabel = check.ok
        ? `Knife the ${hoverEnemy.label.toLowerCase()} — ${rules.actions.knife.fullTurn ? 'all' : `${check.cost} AP and the rest`} of ${unit.shortName}'s turn. ${knifeNoiseWords('hover')} Leaves a body${bodyFoundWords()}. Click to strike.`
        : `Knife: ${check.reason}.`;
    } else {
      view.targetLabel = `Knife: click an enemy beside ${unit.shortName} that is looking the other way. Esc to cancel.`;
    }
  } else if (kind === 'stone') {
    forEachCell(map, (q, r) => { if (checkThrowStone(map, unit, { q, r }, rules).ok) add({ q, r }); });
    const check = hex ? checkThrowStone(map, unit, hex, rules) : null;
    if (check?.ok) {
      const hears = listeners(state.enemies, 'stone', hex, state.alert.points, rules);
      view.hearsIds = new Set(hears.map((e) => e.id));
      const earshot = new Map();
      const heard = hearingRadius('stone', state.alert.points, rules);
      forEachCell(map, (q, r) => { if (isInPlay(map, q, r) && hexDistance({ q, r }, hex) <= heard) earshot.set(hexKey(q, r), { q, r }); });
      view.throwPreview = { from: { q: unit.q, r: unit.r }, to: { q: hex.q, r: hex.r }, earshot };
      const who = hears.length === 0
        ? 'nobody is in earshot, so it only costs alert'
        : hears.map((e) => `the ${e.label.toLowerCase()} ${e.speed === 0 ? 'turns to face it at once, until the garrison next moves' : 'walks over to look in the enemy phase'}`).join(', ');
      view.targetLabel = `${unit.shortName} stays put and lobs a stone into ${view.place(hex)} — ${check.cost} AP, alert +${rules.alert.stone}. `
        + `Heard ${heard} hexes round (shaded): ${who}. Click to throw.`;
    } else {
      view.targetLabel = check
        ? `Throw a stone: ${check.reason}.`
        : `THROW A STONE — ${unit.shortName} stays where he is and lobs it onto any outlined hex, up to ${rules.actions.throwStone.range} away; `
          + 'no line of sight needed. The noise draws patrols to it and turns sentries toward it. Hover a hex to see who would hear. Esc to cancel.';
    }
  } else if (kind === 'swim') {
    for (const h of swimTargets(map, state, unit, rules)) add(h);
    const check = hex ? checkSwim(map, state, unit, hex, rules) : null;
    view.targetLabel = check ? `Swim: ${check.reason}.` : 'Swim: click a hex on the far bank. Esc to cancel.';
    // The far bank's risk, drawn as a move's last hex would be (M20, the
    // operator's): he comes out of the water unhidden and is tested there.
    if (check?.ok) {
      const plan = { steps: 1, path: [{ q: unit.q, r: unit.r }, { q: hex.q, r: hex.r }] };
      const result = detectionAt(map, rules, state.enemies, state.alert.points, { ...unit, hidden: false }, hex, busyNow(unit));
      const shot = Boolean(result && unit.inContact && result.spotted && result.firing);
      const risk = [null, result && { ...result, shot, shotResult: shot ? shotResultOf(result, rules) : null }];
      view.landing = { plan, risk };
      let seen = 'Unseen on the far bank.';
      if (risk[1]?.shot) {
        const { text, sum } = describeRisk(plan, risk, view.place);
        seen = `${text}: ${sum}.`;
      }
      else if (result?.spotted) seen = `SPOTTED as he comes out: ${describeDetection(result, { dots: true })}.`;
      else if (result) seen = `Seen, not spotted, as he comes out: ${describeDetection(result, { dots: true })}.`;
      view.targetLabel = `Swim across to ${view.place(hex)} — ${unit.shortName}'s whole turn. ${seen} Click to swim.`;
    }
  } else if (kind === 'pass') {
    for (const u of state.units) if (checkPassCharge(unit, u, rules).ok) add(u);
    view.aidTargetIds = new Set(state.units.filter((u) => u.id !== unit.id && checkPassCharge(unit, u, rules).ok).map((u) => u.id));
    const taker = hex ? unitAt(state.units, hex.q, hex.r) : null;
    const check = taker && taker.id !== unit.id ? checkPassCharge(unit, taker, rules) : null;
    view.targetLabel = check?.ok
      ? `Pass a charge to ${taker.shortName} — ${check.cost} AP of ${unit.shortName}'s.${weightFor(taker)} Click to hand it over.`
      : check ? `Pass a charge: ${check.reason}.` : 'Pass a charge: click a man beside him who can carry one. Esc to cancel.';
  } else if (kind === 'stabilise') {
    for (const u of state.units) if (checkStabilise(unit, u).ok) add(u);
    view.aidTargetIds = new Set(state.units.filter((u) => u.id !== unit.id && checkStabilise(unit, u).ok).map((u) => u.id));
    const patient = hex ? unitAt(state.units, hex.q, hex.r) : null;
    const check = patient ? checkStabilise(unit, patient) : null;
    // A red cross over the man under the mouse (M17), as the crosshair over an enemy.
    if (patient && patient.id !== unit.id) view.aim = { q: patient.q, r: patient.r, ok: check.ok, icon: 'heal' };
    view.targetLabel = check?.ok
      ? `Stabilise ${patient.shortName} — ${unit.shortName}'s whole turn. ${patient.shortName} gets his full AP back next turn. Click to start.`
      : check ? `Stabilise: ${check.reason}.` : 'Stabilise: click a wounded man beside him. Esc to cancel.';
  }
  view.targets = targets;
  return view;
}

function render() {
  lessonCheck();
  if (playtest && state.phase !== 'drop' && state.selectedUnitId && state.selectedUnitId !== playSelected) notePlay('select');
  playSelected = state.selectedUnitId;
  syncMusic();
  map = effectiveMap(baseMap, state.objectives, rules, state);
  const view = deriveView();
  currentView = view;
  noteHeard();
  // The hexes the operator left clear of the ground colour (M58e, art only).
  board.paintClearHexes(layers, clearHexes(layout, mission.id));
  // And its place names where it puts them (M59d).
  board.paintPlaces(layers, labelsOf(layout, mission.id));
  board.renderPieces(layers, state, view);
  renderAlertDial(alertDial, alertCaption, view.alert);
  renderReport(reportList, state, view.place, locateHex, earlierReports);
  syncReportScroll?.();
  // The clock runs to the night's last turn, which a boat called in early brings forward (M41b).
  const clock = { ...rules, turnLimit: lastTurn(state, rules) };
  renderTurnCounter(turnCounter, state, clock);
  // Its last turns redden once they are here (M46).
  renderDawnStrip(dawnStrip, state, clock, cuesFor.out?.closing && !state.outcome ? CLOSING_TURNS : 0);
  renderEndTurnButton(endTurnButton, state, clock, baseMap.dropRuns.length);
  // Nor does End turn look pressable in a lesson where it would do nothing (M48c).
  if (lessonStep() && !lessonLive({ kind: state.phase === 'drop' ? 'jump' : 'endTurn' })) endTurnButton.disabled = true;
  renderUndoButton(undoButton, state, undoStack.length > 0);
  renderRoster(rosterList, state, map, view, { onSelect: handleRosterClick, onHover: hoverRosterUnit });
  if (view.dropRuns) renderDropRuns(actionBar, view.dropRuns, handleChooseRun);
  else renderActions(actionBar, view.actions, handleAction, state.selectedUnitId);
  renderTimerTin(timerTinBox, view.timerTin, { toScreen: (h) => board.hexToScreen(layers, h.q, h.r), box: boardFrame.getBoundingClientRect() }, {
    pick: (fuse) => handleAction(`pencil-${fuse}`),
    set: () => handleAction('pencil-set'),
    back: () => handleAction('pencil-back'),
  });
  renderReadout(readout, state, map, view);
  renderMission(missionList, view.mission);
  // Nor the radio, in a lesson where it would do nothing (M48e: lesson 12 is the one that calls it).
  renderDiversion(diversionButton, lessonStep() && !lessonLive({ kind: 'action', id: 'diversion' })
    ? { ...view.mission.diversion, ok: false, reason: 'not part of this step' }
    : view.mission.diversion);
  renderResults(resultsBox, state.outcome, level.label, { title: GAME_TITLE, tagline: mission.tagline }, () => { notePlay('restart', mission.id); restartMission(); }, openContents,
    state.outcome?.kind === 'success' ? ratingOf(mission, state.outcome.score.total) : null, firstShotNote());
  // Every man's name is set in bold on the card, as in the report.
  // Mission accomplished (M52): its panel once the bang has been seen.
  const bang = state.report.some((e) => e.kind === 'explosion') ? BLAST.holdMs : 0;
  if (state.outcome?.kind === 'success') showComicPanel('success', bang);
  // The mission's own moments (M61): a shot's after its burst, the rest after the bang.
  if (!course?.lesson) {
    for (const moment of panelsDue(mission, state, map, panelsSeen)) {
      showComicPanel(moment, mission.comicPanels[moment].when.firstShot ? PANEL_AFTER_SHOT_MS : bang);
    }
  }
  renderComicPanel(comicPanelBox, comicPanel);
  const card = briefing && { names: state.units.map((u) => u.shortName), ...describeBriefing(briefing, view) };
  showCounterKey(briefing?.kind === 'help');
  renderBriefing(briefingBackdrop, briefingCard, card, (on) => { briefingsOn = on; });
  playHelpScene();
  briefingBackdrop.classList.toggle('click-through', CARDS_CLICKED_THROUGH.has(briefing?.kind));
  // A step may point at a part of the page (M48b): ringed in the pen while it is the step.
  // On the contents page there is no game to restart or to leave.
  restartButton.disabled = briefing?.kind === 'contents';
  contentsBackButton.disabled = briefing?.kind === 'contents';
  renderSkinToggle();
  const pointed = briefing ? null : lessonStep()?.point ?? null;
  // What a step done shows lights up too (M49b), but the card stays put.
  const lit = !briefing && course?.progress?.met ? lessonStep()?.show ?? null : null;
  for (const kind of POINT_KINDS) LESSON_POINTS[kind].classList.toggle('lesson-point', kind === pointed || kind === lit);
  const lessonShown = lessonView();
  renderLesson(lessonCard, lessonShown, { next: lessonNext, back: lessonBack, again: () => startLesson(course.lesson.id), course: openCourse });
  placeLessonCard(pointed);
  // It comes up when it appears or says something new (M54b), not at each render.
  const lessonSays = lessonShown && JSON.stringify(lessonShown);
  if (lessonSays && lessonSays !== lessonSaid) popLessonCard();
  lessonSaid = lessonSays;
  dropStalePopup();
  // A card laid down, or the back page turned over, rustles once.
  const shown = state.outcome ? 'results' : briefing?.kind ?? null;
  if (shown && shown !== cardShown) playCue('card');
  if (shown === 'results' && cardShown !== 'results') notePlay('end', `${mission.id}, ${state.outcome.kind}${state.outcome.score ? `, ${state.outcome.score.total}` : ''}`);
  if (shown === 'results' && cardShown !== 'results') playCue(state.outcome.kind === 'success' ? mission.endSounds.success : mission.endSounds.otherwise);
  cardShown = shown;
}

/**
 * A line is heard once its man has been selected and the selection has moved
 * off him; it is then silenced, so it does not come back every time he is
 * touched. Hovering a man shows his line but does not use it up. The view
 * being drawn already leaves him out, so nothing needs redrawing.
 */
function noteHeard() {
  const selected = state.selectedUnitId;
  if (lastSelectedId !== null && lastSelectedId !== selected) state = silenceUnits(state, [lastSelectedId]);
  lastSelectedId = selected;
}

/**
 * A hovered report line rings its hex. Only the board is redrawn, so the line
 * under the mouse is not rebuilt out from under it.
 */
function locateHex(hex) {
  highlightHex = hex;
  renderBoard();
}

/** A hovered roster row makes that man speak; again only the board is redrawn. */
function hoverRosterUnit(unitId) {
  hoverUnitId = unitId;
  renderBoard();
}

function renderBoard() {
  const view = deriveView();
  currentView = view;
  noteHeard();
  board.renderPieces(layers, state, view);
}

/**
 * The mouse has moved onto another hex: only the board and the readout under
 * it change (M26d). The rest of the page is not rebuilt, which on Safari made
 * every hover stutter.
 */
function renderHover() {
  // A step may wait for the mouse to be on a hex (M47): then the page is drawn again.
  if (lessonStep()?.until.kind === 'hovered' && lessonCheck()) return render();
  renderBoard();
  renderReadout(readout, state, map, currentView);
  dropStalePopup();
}

/**
 * Take a player action's result and see whether it ended the mission — the
 * last man stepping onto the exfil, say, or a charge set on a secondary that
 * leaves the primary short (SPEC.md §10). `cue` is the sound it makes
 * (render/sound.js), or null for none.
 */
function commit(next, cue = 'action') {
  if (next === state) return;
  undoStack.push(state);
  const { steps } = rules.undo;
  if (steps !== null && undoStack.length > steps) undoStack = undoStack.slice(-steps);
  const before = state;
  state = settleMission(next, rules, baseMap);
  if (cue) playCue(cueFor(cue));
  flyAlertPips(alertOrigins(before, state, selectedUnit(before)));
}

/** A move, in silence (M24, the operator's: neither M23's slides nor the snap before them suited it). */
function commitMove(unitId, plan) {
  const trails = state.trailsLaid ?? 0;
  commit(moveUnit(state, unitId, plan, baseMap, rules), null);
  if (!tracksTip.shown && (state.trailsLaid ?? 0) > trails) tracksTip = { shown: true, trail: `${unitId}:${trails}`, turn: state.turn };
  firstMoveMade = true;
  notePlay('move');
}

/** Sound on or off (M, or the word in the margin). Not remembered: the game stores nothing (CLAUDE.md rule 9). */
function toggleSound() {
  setMuted(!isMuted());
  renderSoundToggle(soundToggle, isMuted());
  syncMusic();
}

/**
 * The title music (M17, the operator's) plays over a new game's orders and the
 * run choice, and fades at the jump (M20, the operator's: M19 faded it with the
 * orders and played it between turns, which was not enjoyable). Sound turned
 * back on before the jump carries on where it faded; a new game starts it from
 * the top.
 */
function syncMusic() {
  if (!opened || state.phase !== 'drop' || state.outcome || isMuted() || musicOff) stopMusic();
  // The contents page has its own, and each mission its own (M48j, the operator's); the title music where none is named.
  else startMusic({ resume: briefing?.opening !== true, track: briefing?.kind === 'contents' ? 'music-contents' : mission.music ?? 'music-title' });
}

/** The sounds of a turn's report: a crump for any bang, a dog when the garrison stirs. */
function cueReport(report) {
  if (report.some((e) => e.kind === 'explosion')) playCue('explosion');
  if (report.some((e) => e.kind === 'alertRise')) playCue('alertRise');
  // The goods train's whistle as it comes onto the board (M35).
  if (report.some((e) => e.kind === 'train' && (e.what === 'comes' || e.what === 'comesShort'))) playCue('train');
  // The aqueduct's boat (M43): its oars far off as it is sighted or answers
  // the signal, the surf under them as it lands.
  if (report.some((e) => e.kind === 'boat' && e.what === 'in')) playCue('boatIn');
  else if (report.some((e) => e.kind === 'boat')) playCue('boatComing');
}

function showShot(kind, from, to) {
  shotShow = { kind, since: performance.now(), from: { q: from.q, r: from.r }, to: { q: to.q, r: to.r } };
  clearTimeout(shotShowTimer);
  shotShowTimer = setTimeout(() => {
    shotShow = null;
    renderBoard();
  }, SHOT.ms);
}

function showStrike(show, ms) {
  strikeShow = { ...show, since: performance.now() };
  clearTimeout(strikeShowTimer);
  strikeShowTimer = setTimeout(() => {
    strikeShow = null;
    renderBoard();
  }, ms);
}

/** Take back the last move or action, keeping where the mouse is. */
function undoLast() {
  // A lesson goes back by its steps, not by moves.
  if (course?.lesson) return;
  if (undoStack.length === 0 || state.outcome || briefing || dropShow || flyShow || bangTimer) return;
  const previous = undoStack.pop();
  notePlay('undo');
  pencilsFor = null;
  playCue('move');
  state = { ...previous, hoverHex: state.hoverHex, showRoutes: state.showRoutes, targeting: null };
  // The first trail taken back: TRACKS! is still to be shown (M57).
  if (tracksTip.trail && !(state.prints ?? []).some((p) => p.trail === tracksTip.trail) && (state.trailsLaid ?? 0) === 0) tracksTip = { shown: false, trail: null, turn: null };
  render();
}

// --- input ------------------------------------------------------------------

function handleHexClick(q, r) {
  if (dropShow) return endDropShow();
  if (flyShow) return endFlyShow();
  if (bangTimer) return endBangHold();
  if (state.outcome || state.phase === 'drop') return;
  // In a lesson only what the step asks for does anything (M47). A target
  // click belongs to the action that is being aimed, already allowed.
  if (lessonStep() && !state.targeting) {
    const man = unitAt(state.units, q, r);
    if (!lessonAllows(man ? { kind: 'select', unitId: man.id } : { kind: 'move', to: { q, r } })) return;
  }
  // An aimed action lands only where the step says, if it says (M48b); one of
  // the stick clicked while aiming is a man picked, as anywhere.
  if (lessonStep() && state.targeting && !unitAt(state.units, q, r) && !lessonAllows({ kind: 'target', at: { q, r } })) return;
  highlightHex = null;
  pencilsFor = null;
  if (state.targeting) {
    handleTargetClick(q, r);
    render();
    return;
  }
  const unit = unitAt(state.units, q, r);
  if (unit) {
    state = selectUnit(state, unit.id);
  } else {
    const mover = selectedUnit(state);
    const plan = mover ? planMove(map, state.units, mover, { q, r }, rules, state.enemies) : null;
    // An unaffordable target does nothing rather than moving part of the way:
    // a half-finished move the player did not ask for is worse than no move.
    if (plan && plan.affordable) {
      // Out now and the mission is lost: ask first (M14).
      const failure = exfilFailure(mover, plan);
      if (failure) briefing = { kind: 'exfil', unitId: mover.id, plan, failure };
      else commitMove(mover.id, plan);
    } else if (!mover) {
      state = selectHex(state, q, r);
    }
  }
  render();
}

// A click while aiming on another of the stick stops aiming and selects him,
// as it would anywhere else — a stone is never thrown at one of our own — but
// for stabilise, whose target is one of the stick, which selects him only if
// it cannot be done. Any other click takes the action if it can; a miss
// leaves the player aiming, and the readout already says why it would not work.
function handleTargetClick(q, r, shotConfirmed = false) {
  const mover = selectedUnit(state);
  if (!mover) return;
  const other = unitAt(state.units, q, r);
  if (other && other.id !== mover.id && state.targeting !== 'stabilise' && state.targeting !== 'pass') {
    state = selectUnit(state, other.id);
    return;
  }
  let next = state;
  if (state.targeting === 'suppress') {
    const enemy = state.enemies.find((e) => e.q === q && e.r === r);
    if (enemy) next = suppressEnemy(state, mover.id, enemy.id, map, rules);
  } else if (state.targeting === 'kill') {
    const enemy = state.enemies.find((e) => e.q === q && e.r === r);
    if (enemy) next = killEnemy(state, mover.id, enemy.id, map, rules);
  } else if (state.targeting === 'knife') {
    const enemy = state.enemies.find((e) => e.q === q && e.r === r);
    if (enemy) next = knifeEnemy(state, mover.id, enemy.id, rules);
  } else if (state.targeting === 'stone') {
    next = throwStone(state, mover.id, { q, r }, map, rules);
  } else if (state.targeting === 'stabilise') {
    const patient = unitAt(state.units, q, r);
    if (patient) next = stabiliseUnit(state, mover.id, patient.id);
  } else if (state.targeting === 'swim') {
    next = swimAcross(state, mover.id, { q, r }, map, rules);
  } else if (state.targeting === 'pass') {
    const taker = unitAt(state.units, q, r);
    if (taker) next = passCharge(state, mover.id, taker.id, rules);
  }
  if (next !== state) {
    // Gunfire is heard and seen (M13): a burst for suppressing, one muffled
    // shot for a kill, with the muzzle flash and tracer on the board.
    const kind = state.targeting;
    const gun = kind === 'suppress' || kind === 'kill';
    // The night's first shot asks first where the mission says so (M57,
    // `confirmShot`): only Enter or the card's button fires it.
    if (gun && rules.confirmShot && !state.firstShot && !shotConfirmed) {
      briefing = { kind: 'firstShot', unitId: mover.id, q, r, action: kind };
      return;
    }
    const target = gun ? state.enemies.find((e) => e.q === q && e.r === r) : null;
    commit(setTargeting(next, null), gun || kind === 'knife' ? kind : 'action');
    if (target) showShot(kind, mover, target);
    if (kind === 'knife') showStrike({ kind: 'knife', at: { q, r } }, KNIFE_SPLAT.ms);
  }
  else if (other && other.id !== mover.id) state = selectUnit(state, other.id);
}

/** An action button or its key. Aimed actions start aiming; the rest happen. */
function handleAction(id) {
  if (bangTimer) return endBangHold();
  if (state.outcome) return;
  // The tin's own buttons go with the charge that opened it.
  if (lessonStep() && !id.startsWith('pencil-') && !lessonAllows({ kind: 'action', id })) return;
  if (id === 'diversion') {
    if (flyShow) return;
    const before = state;
    commit(callDiversion(state, rules), mission.diversionSound ?? 'diversion');
    // The Dakota flies over the garrison, then the call is said on a card, so
    // it can never pass unnoticed and be made twice.
    if (state !== before) {
      // A heading of its own each time (M13: it flew the same line every
      // call), from the seed, the turn and the call, so a replay flies it again.
      const heading = createRng((state.seed ^ Math.imul(state.turn, 2654435761) ^ state.diversionsCalled) >>> 0).next() * Math.PI * 2;
      // Its engines are heard before it comes into sight (M17): the cue plays now.
      const lead = DROP_SHOW.flyoverSoundLeadMs;
      flyShow = { since: performance.now() + lead, before, heading, points: before.enemies.map((e) => ({ q: e.q, r: e.r })) };
      // A vehicle on the ground (M31) takes the line clear of the counters.
      const chips = [...before.enemies, ...before.units.filter((u) => u.landed && !u.out && !u.dead)];
      if (baseMap.diversionRun) flyShow.line = board.pickDiversionLine(baseMap, chips.map((c) => ({ q: c.q, r: c.r })));
      clearTimeout(flyShowTimer);
      flyShowTimer = setTimeout(endFlyShow, lead + board.diversionTimeline(baseMap, flyShow).length);
    }
    render();
    return;
  }
  const unit = selectedUnit(state);
  if (!unit) return;
  switch (id) {
    case 'hide':
      commit(hideUnit(state, unit.id, rules));
      break;
    case 'pickUp':
      commit(pickUpCharge(state, unit.id, rules));
      break;
    case 'pack':
      commit(packParachute(state, unit.id, rules));
      break;
    case 'board':
      // Out now and the mission is lost: the exfil card asks first, as a move does.
      if (checkBoardBoat(state, unit, rules, baseMap).ok) {
        const failure = exfilFailure(unit, boardPlan(unit));
        if (failure) {
          briefing = { kind: 'exfil', unitId: unit.id, plan: boardPlan(unit), failure };
          render();
        } else commit(boardBoat(state, unit.id, rules, baseMap), null);
      }
      break;
    case 'signal':
      // Never at once (M41b, the operator's): a card says what it starts, and Enter does it.
      if (checkSignalBoat(state, unit, rules, baseMap).ok) {
        briefing = { kind: 'signal', unitId: unit.id };
        render();
      }
      break;
    case 'charge':
      // Time pencils (M30): C opens them, and C again takes the default.
      if (rules.charges.fuseChoice && !pencilsOpen(unit)) {
        if (checkPlaceCharge(state, unit, rules).ok) {
          pencilsFor = unit.id;
          pencilLifted = offeredPencil(state, map, unit, rules)?.fuse ?? null;
        }
      } else {
        setCharge(unit, pencilLifted ?? undefined);
      }
      break;
    case 'pencil-set':
      if (pencilsOpen(unit) && pencilLifted != null) setCharge(unit, pencilLifted);
      break;
    case 'pencil-back':
      pencilsFor = null;
      pencilLifted = null;
      break;
    case 'cut': {
      const before = state;
      // The wire's crack and buzz (M48j), not the pencil.
      commit(cutLine(state, unit.id, rules), 'lineCut');
      const cut = state.objectives.find((o) => o.cut && !before.objectives.find((b) => b.id === o.id)?.cut);
      if (cut) showStrike({ kind: 'cut', objectiveId: cut.id }, POWER_CUT.ms);
      break;
    }
    case 'pass': {
      // Only one man beside him can take it (M26d, the operator's): it is
      // handed straight over, with no aiming. Undo takes it back.
      const takers = state.units.filter((u) => u.id !== unit.id && checkPassCharge(unit, u, rules).ok);
      if (state.targeting !== 'pass' && takers.length === 1) {
        commit(passCharge(state, unit.id, takers[0].id, rules));
        break;
      }
    }
    // falls through: more than one could take it, so he aims it
    case 'suppress':
    case 'kill':
    case 'knife':
    case 'stone':
    case 'swim':
    case 'stabilise': {
      // An action his role can never take is not in his list: its key does nothing.
      const action = actionsFor(unit).find((a) => a.id === id);
      if (state.targeting === id) state = setTargeting(state, null);
      else if (action?.ok) state = setTargeting(state, id);
      break;
    }
    default:
      // A pencil clicked in the tin is lifted, not set (M31d): SET sets it.
      if (!id.startsWith('pencil-') || !pencilsOpen(unit)) return;
      liftPencil(unit, Number(id.slice('pencil-'.length)));
  }
  render();
}

function handleHexHover(q, r) {
  state = setHover(state, { q, r });
  renderHover();
}

function handleHexLeave() {
  // A lesson's hover step done and held (M48b): what the mouse was on stays
  // shown while the card is read, though the mouse has gone to its NEXT.
  if (course?.progress?.met && lessonStep()?.until.kind === 'hovered') return;
  state = setHover(state, null);
  renderHover();
}

function handleRosterClick(unitId) {
  // A turn card is put away by picking a man from the roster too (M23).
  if (CARDS_CLICKED_THROUGH.has(briefing?.kind)) briefing = null;
  if (dropShow) return endDropShow();
  if (flyShow) return endFlyShow();
  if (bangTimer) return endBangHold();
  if (state.outcome) return;
  if (lessonStep() && !lessonAllows({ kind: 'select', unitId })) return;
  state = selectUnit(state, unitId);
  render();
}

function handleEndTurn() {
  // Or Enter, not a game key, would press it again.
  endTurnButton.blur();
  if (briefing) return closeBriefing();
  if (dropShow) return endDropShow();
  if (flyShow) return endFlyShow();
  if (bangTimer) return endBangHold();
  if (state.phase === 'drop') return jumpNow();
  endTurnNow();
}

/** The men waiting on the beach on the boat's last turn, who would be left behind. */
function boatGoesWithout() {
  if (!rules.exfil.opensTurn || state.outcome || state.turn < lastTurn(state, rules)) return [];
  return waitingToBoard(state, rules, baseMap);
}

function confirmBoatGoes() {
  briefing = null;
  // One card is enough: the men on the beach are the ones who have not moved.
  endTurnNow(true, true);
  render();
}

/**
 * The men who have not spent an AP this turn and could have (M58c, the
 * operator's: a man left in the cell hall as it went up, missed, not chosen).
 * Each with whether he stands where a charge kills this turn. None in a lesson,
 * whose steps say when the turn ends.
 */
function untouchedMen() {
  if (lessonStep() || state.phase !== 'play' || state.outcome) return [];
  const kills = blastHexesThisTurn(state, rules).map((b) => ({ ...b, radius: b.killRadius }));
  return state.units
    .filter((u) => onBoard(u) && u.apMax > 0 && u.ap === u.apMax)
    .map((u) => ({ unit: u, inBlast: inBlast(kills, u) }));
}

function confirmIdleEnd() {
  briefing = null;
  endTurnNow(true, true);
  render();
}

function endTurnNow(boatAsked = false, idleAsked = false) {
  if (lessonStep() && !lessonAllows({ kind: 'endTurn' })) return;
  // The boat's last turn with men still on the beach (M49d): asked first,
  // from the button or Space.
  if (!boatAsked && boatGoesWithout().length) {
    briefing = { kind: 'boatGoes' };
    return render();
  }
  // Men who have not moved at all this turn (M58c): asked first, once a turn.
  if (!idleAsked && untouchedMen().length) {
    briefing = { kind: 'idleMen' };
    return render();
  }
  undoStack = [];
  pencilsFor = null;
  const before = new Map(state.units.map((u) => [u.id, u.dead]));
  earlierReports = [{ turn: state.turn, events: state.report }, ...earlierReports].slice(0, 2);
  const trainWas = trainView();
  const ended = state;
  state = endTurn(state, rules, baseMap);
  flyAlertPips(alertOrigins(ended, state));
  // The goods train runs to its new place (M35): how far its engine went, or
  // its own pace where it has just come on or gone off.
  const trainNow = trainView();
  const trainSteps = !trainWas && !trainNow ? 0 : !trainWas || !trainNow ? rules.train.speed : trainNow.head - trainWas.head;
  cueReport(state.report);
  garrisonShow = describeGarrisonShow(state);
  // The card waits for the garrison's moves and any bang to be seen (M11, M15);
  // any key or click brings it at once.
  const hold = Math.max(
    garrisonShow.length,
    state.report.some((e) => e.kind === 'explosion') ? BLAST.holdMs : 0,
    trainSteps > 0 ? trainSteps * TRAIN.msPerHex + TRAIN.wreckMs + GARRISON_SHOW.tailMs : 0,
    // A man killed floats away before the card (M21).
    state.units.some((u) => u.dead && !before.get(u.id)) ? DEATH.delayMs + DEATH.floatMs : 0,
  );
  // No turn card in a lesson: its own card says what next.
  if (!state.outcome && briefingsOn && !course?.lesson) {
    if (hold > 0) {
      clearTimeout(bangTimer);
      bangTimer = setTimeout(endBangHold, hold);
    } else {
      briefing = { kind: 'turn' };
    }
  }
  render();
}

/**
 * Whatever raised the alert sends a red pip from its hex to the dial, which
 * jolts as each lands (M46: the cause is seen, not read off the log). Display
 * only, laid over the page; nothing waits for it.
 */
function flyAlertPips(origins) {
  if (!origins.length || typeof document.body.animate !== 'function') return;
  const dial = alertDial.getBoundingClientRect();
  const to = { x: dial.left + dial.width / 2, y: dial.top + dial.height / 2 };
  origins.forEach((hex, i) => {
    const from = board.hexToScreen(layers, hex.q, hex.r);
    if (!from) return;
    const pip = document.createElement('div');
    pip.className = 'alert-pip';
    pip.style.left = `${from.x}px`;
    pip.style.top = `${from.y}px`;
    document.body.appendChild(pip);
    const dx = to.x - from.x, dy = to.y - from.y;
    const flight = pip.animate([
      { transform: 'translate(0, 0) scale(0.4)', opacity: 0 },
      { transform: 'translate(0, -14px) scale(1.5)', opacity: 1, offset: 0.18 },
      { transform: `translate(${dx}px, ${dy}px) scale(1)`, opacity: 1 },
    ], { duration: CUE.pip.ms, delay: i * CUE.pip.staggerMs, easing: 'ease-in', fill: 'both' });
    flight.onfinish = () => {
      pip.remove();
      alertDial.classList.remove('jolt');
      // Read back, so the class going on again starts the jolt again.
      void alertDial.getBoundingClientRect();
      alertDial.classList.add('jolt');
    };
  });
}

// The counter key beside the orders (M15), drawn once per game from its men
// and garrison, so its examples are the real counters.
const counterKey = document.getElementById('counter-key');
let counterKeyDrawn = null;

function showCounterKey(on) {
  counterKey.hidden = !on;
  // The orders make room for it beside the crease (M17).
  briefingBackdrop.classList.toggle('with-key', on);
  // Again for a new game or a new level, whose arcs may differ.
  const drawnFor = `${state.seed}:${level.id}`;
  if (!on || counterKeyDrawn === drawnFor) return;
  counterKeyDrawn = drawnFor;
  const index = state.units.findIndex((u) => !u.leader && chargeCapacity(u, rules) > 0);
  const man = state.units[index];
  // Beside him, so two blue dots, one of them spent: both kinds show.
  const bonus = rules.command.closeBonusActionPoints ?? rules.command.bonusActionPoints;
  // A lesson may have no garrison on the board (M48b: ? threw an error in
  // lesson 1): then one of the map's own, which is all the key needs of it.
  const enemies = state.enemies.length ? state.enemies : createEnemies(baseMap);
  const enemy = enemies.find((e) => e.speed > 0) ?? enemies[0];
  drawCounterKey(document.getElementById('counter-key-art'), {
    // A man with a charge and the leader's orders, one AP spent.
    man: { ...man, apMax: man.apBase + bonus, ap: man.apBase + bonus - 1, commandBonus: bonus, charges: 1, hidden: false, hits: 0 },
    manNumber: index + 1,
    leader: state.units.find((u) => u.leader),
    enemy,
  }, { arc: enemy.arcDegrees });
}

/**
 * Why each enemy wears the red "!" that popped on it in the garrison's turn
 * (M15): what it saw or found, from the last turn's report, by enemy id. It
 * stays on the chip through the player phase with a rollover saying so (M20,
 * the operator's: it could not be asked what had alerted it). The RAF
 * diversion calls every enemy off, so it takes them away.
 */
function alarmReasons() {
  const reasons = new Map();
  if (state.phase === 'drop' || state.report.some((e) => e.kind === 'diversion')) return reasons;
  const place = (h) => placeName(map, state.objectives, baseMap.exfil.map(([q, r]) => ({ q, r })), h);
  const add = (id, words) => reasons.set(id, [...(reasons.get(id) ?? []), words]);
  for (const e of state.report) {
    if (e.kind === 'spotted') for (const id of e.enemyIds ?? []) add(id, { kind: 'spotted', words: `spotted ${e.unitName} in ${place(e)}` });
    if (e.kind === 'bodyFound' && e.enemyId) add(e.enemyId, { kind: 'found', words: `found ${e.name}'s body in ${place(e)}` });
    if (e.kind === 'parachuteFound' && e.enemyId) add(e.enemyId, { kind: 'found', words: `found ${e.name}'s parachute in ${place(e)}` });
    if (e.kind === 'canisterFound' && e.enemyId) add(e.enemyId, { kind: 'found', words: `found a canister in ${place(e)}` });
    if (e.kind === 'tracksFound' && e.enemyId) add(e.enemyId, { kind: 'tracks', words: `found ${e.name}'s tracks in ${place(e)}` });
  }
  return reasons;
}

/**
 * What each alarmed enemy calls out this turn (M41b, the operator's: a body
 * found went unnoticed), from the mission's `words.cries`: one of `spotted`
 * for a man seen, one of `found` for a body, parachute or canister. Which one
 * is fixed by the turn and the enemy, never rolled.
 */
function enemyCries() {
  const cries = new Map();
  const words = mission.words.cries;
  if (!words || state.phase !== 'play') return cries;
  const pick = (list, id) => {
    let hash = state.turn;
    for (const ch of String(id)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return list?.length ? list[hash % list.length] : null;
  };
  for (const [id, reasons] of alarmReasons()) {
    // Tracks have their own cry where the mission gives one (M57), else a find's.
    const found = reasons.every((r) => r.kind === 'tracks') && words.tracks ? words.tracks : words.found;
    const cry = pick(reasons.some((r) => r.kind === 'spotted') ? words.spotted : found, id);
    if (cry) cries.set(id, cry);
  }
  return cries;
}

/** The "!" on an enemy's chip in words: what raised it, and what comes of it (M20). */
function describeAlarm(enemy) {
  const reasons = currentView?.alarmed.get(enemy.id) ?? [];
  const what = reasons.map((r) => r.words).join(', and ');
  const after = [];
  if (enemy.watching) {
    const man = state.units.find((u) => u.id === enemy.holding?.unitId || (u.q === enemy.watching.q && u.r === enemy.watching.r));
    after.push(`It has ${man ? man.shortName : 'him'} in its sights (the dashed line): if it sees him again at the end of this turn it fires. Get him out of its view, hide him [H], or ${fireBackWords()}.`);
  }
  if (reasons.some((r) => r.kind === 'found')) after.push(`What it found put the alert up +${rules.alert.bodyFound}, and the patrols in earshot come to look.`);
  else if (reasons.some((r) => r.kind === 'tracks')) after.push(`It follows them: the patrols in earshot come to look where they were found.`);
  return titled('RAISED THE ALARM', `At the end of last turn the ${enemy.label.toLowerCase()} ${what}. ${after.join(' ')}`.trim());
}

/**
 * What the board shows of the garrison's turn (M15): each enemy walks its
 * `walked` steps; a "!" pops on each that spotted a man (at once) or found a
 * body or parachute (once it has walked there); a ripple runs out from each
 * noise heard. `length` is how long the walking takes, with a beat after.
 */
function describeGarrisonShow(after) {
  const steps = Math.max(0, ...after.enemies.map((e) => e.walked?.length ?? 0));
  const msPerHex = GARRISON_SHOW.msPerHex[rules.alert.states[alertIndex(after.alert.points, rules)].id];
  const alarmed = new Map();
  for (const e of after.report) {
    if (e.kind === 'spotted') for (const id of e.enemyIds ?? []) alarmed.set(id, 0);
    if ((e.kind === 'bodyFound' || e.kind === 'parachuteFound' || e.kind === 'canisterFound' || e.kind === 'tracksFound') && e.enemyId && !alarmed.has(e.enemyId)) {
      const walked = after.enemies.find((x) => x.id === e.enemyId)?.walked?.length ?? 0;
      alarmed.set(e.enemyId, walked * msPerHex);
    }
  }
  const heard = after.report.filter((e) => e.kind === 'heard').map((e) => ({ q: e.q, r: e.r }));
  // Trails found (M57): each flashes red as its finder gets there, and goes.
  const trailsFound = after.report.filter((e) => e.kind === 'tracksFound')
    .map((e) => ({ hexes: e.hexes, at: (after.enemies.find((x) => x.id === e.enemyId)?.walked?.length ?? 0) * msPerHex }));
  const busy = steps > 0 || alarmed.size > 0 || heard.length > 0 || trailsFound.length > 0;
  return { since: performance.now(), alarmed, heard, trailsFound, msPerHex, length: busy ? steps * msPerHex + GARRISON_SHOW.tailMs : 0 };
}

function endBangHold() {
  clearTimeout(bangTimer);
  bangTimer = null;
  briefing = { kind: 'turn' };
  render();
}

/** Whatever is being shown on the board, and what the interface remembers of the game on it, put away. */
function clearShows() {
  clearTimeout(dropShowTimer);
  stopCanisterThumps();
  dropSound?.stop();
  dropSound = null;
  clearTimeout(flyShowTimer);
  clearTimeout(bangTimer);
  clearTimeout(chargeNoteTimer);
  clearTimeout(shotShowTimer);
  clearTimeout(strikeShowTimer);
  document.querySelectorAll('.alert-pip').forEach((pip) => pip.remove());
  dropShow = null;
  flyShow = null;
  bangTimer = null;
  garrisonShow = null;
  shotShow = null;
  strikeShow = null;
  chargeSetNote = null;
  briefingAfterDrop = false;
  highlightHex = null;
  hoverUnitId = null;
  lastSelectedId = null;
  hidePopup();
}

/**
 * Start a new game on a fresh seed at the same level, without reloading the
 * page (M12): the restart in the margin, and Play again on the back page. The
 * orders open again, as on any new game (SPEC.md §11).
 */
function restartMission() {
  clearShows();
  board.resetBoardMemory(layers);
  if (course) course = { ...course, lesson: null, progress: null, whistle: null };
  // A seed in the address would replay the old drop on a reload: the new one is fresh.
  const query = new URLSearchParams(window.location.search);
  query.delete('seed');
  const search = query.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${search ? `?${search}` : ''}`);
  startMission(level, freshSeed(Date.now()));
  briefing = { kind: 'orders', opening: true };
  render();
}

// The restart in the margin asks once: a first click arms it for a few
// seconds, a second click starts again. A mission is too long to lose to a slip.
let restartArmed = null;
function handleRestartClick() {
  restartButton.blur();
  if (restartArmed) {
    clearTimeout(restartArmed);
    restartArmed = null;
    renderRestart(restartButton, false);
    openSettings(false);
    notePlay('restart', mission.id);
    restartMission();
    return;
  }
  restartArmed = setTimeout(() => {
    restartArmed = null;
    renderRestart(restartButton, false);
  }, 4000);
  renderRestart(restartButton, true);
}

// Back to the contents from inside a mission (M31d, the operator's). Before
// the jump nothing is at stake and it goes at once; after it, it asks once as
// RESTART does, and the game on the board is given up for a fresh one.
let contentsBackArmed = null;
function handleContentsBackClick() {
  contentsBackButton.blur();
  const atStake = state.phase !== 'drop' && !state.outcome;
  if (atStake && !contentsBackArmed) {
    contentsBackArmed = setTimeout(() => {
      contentsBackArmed = null;
      renderContentsBack(contentsBackButton, false);
    }, 4000);
    renderContentsBack(contentsBackButton, true);
    return;
  }
  clearTimeout(contentsBackArmed);
  contentsBackArmed = null;
  renderContentsBack(contentsBackButton, false);
  // Lesson 1 is still in the drop, and left on it would answer the course's green button.
  if (state.phase !== 'drop' || course?.lesson) restartMission();
  openSettings(false);
  openContents();
}

/**
 * How to play, with the counter key beside it, at any time (M16, the
 * operator's). A card of its own since M44: the orders say what tonight asks,
 * and this says how the game is played. Over the orders it goes back to them.
 */
function openHelp() {
  if (state.outcome || briefing?.kind === 'help' || briefing?.kind === 'contents' || !help.pages.length) return;
  // M17, the operator's: the button did nothing while a turn card was up, as
  // it is most of the time a player reaches for it. Anything being shown is
  // cut short, as a key would, and the card it leads to waits under the
  // orders, laid back down when they are put away.
  if (dropShow) endDropShow();
  if (flyShow) endFlyShow();
  if (bangTimer) endBangHold();
  hidePopup();
  notePlay('help');
  briefing = { kind: 'help', under: briefing };
  render();
}

/** To another of how to play's pages (M48i), round from the last to the first. */
function turnHelpPage(i) {
  helpPage = (i + help.pages.length) % help.pages.length;
  render();
}

/**
 * The open page's scene, played over and over (M48i): its frames worked out
 * once for the page and tonight's men and rules, then drawn one after another
 * into the card's SVG, which each render makes anew, so the frame showing is
 * drawn again into the new one. Stopped when the card goes.
 */
function playHelpScene() {
  const art = briefingCard.querySelector('.help-scene');
  if (!art) {
    clearTimeout(helpPlay?.timer);
    helpPlay = null;
    return;
  }
  const key = `${mission.id}:${level.id}:${helpPage}`;
  if (helpPlay?.key !== key) {
    clearTimeout(helpPlay?.timer);
    const page = help.pages[helpPage];
    const sceneBoard = sceneMap(help, page, baseMap.terrain, mission.id);
    // Tonight's own counters: the roster's first man of the role, by his
    // number in it, and the garrison's first of the type.
    const men = createUnits(roster, traits, rules);
    const enemies = createEnemies(baseMap);
    const cast = {
      man: (role) => {
        const index = Math.max(0, men.findIndex((u) => u.role === role && !u.leader), men.findIndex((u) => u.role === role));
        return { unit: men[index], number: index + 1 };
      },
      enemy: (type) => enemies.find((e) => e.type === type) ?? enemies.find((e) => (type === 'patrol') === (e.speed > 0)) ?? enemies[0],
    };
    helpPlay = {
      key, map: sceneBoard, cast, i: 0, timer: null,
      frames: helpFrames(help, page, { terrain: baseMap.terrain, rules, apOf: (role) => rules.roles[role].actionPoints, missionId: mission.id }),
    };
    const tick = () => {
      helpPlay.i = (helpPlay.i + 1) % helpPlay.frames.length;
      const now = briefingCard.querySelector('.help-scene');
      if (!now) return playHelpScene();
      drawHelpScene(now, helpPlay.map, helpPlay.frames[helpPlay.i], helpPlay.cast);
      helpPlay.timer = setTimeout(tick, helpPlay.frames[helpPlay.i].ms);
    };
    helpPlay.timer = setTimeout(tick, helpPlay.frames[0].ms);
  }
  drawHelpScene(art, helpPlay.map, helpPlay.frames[helpPlay.i], helpPlay.cast);
}

/** From how to play to the orders (M44): the same card under both, so putting either away lays it back down. */
function openOrdersFromHelp() {
  const under = briefing?.under?.kind === 'orders' ? briefing.under.under ?? null : briefing?.under ?? null;
  briefing = { kind: 'orders', under };
  render();
}

/**
 * A card that leads somewhere new goes on only by its green button (M48b,
 * the operator's: a stray key or click started the next lesson while the
 * last was still being read; the third note of its kind, so one rule for
 * all of them): PASSED, a course's list, and the orders before the drop;
 * Enter counts as the button. A card that only says something still goes at
 * any key or click.
 */
function wantsItsButton() {
  if (briefing?.kind === 'passed') return true;
  return briefing?.kind === 'orders' && (course ? !course.lesson : state.phase === 'drop');
}

function closeBriefing(byButton = false) {
  // The contents page is put away only by picking a mission (M48): with no
  // map behind it, a stray key no longer turns to one unasked.
  if (briefing?.kind === 'contents') return;
  if (wantsItsButton() && !byButton) return;
  // START GAME on a mission's orders (M55): the men in the back of the Dakota.
  const starting = briefing?.kind === 'orders' && !course && state.phase === 'drop';
  // The course's list is put away by taking a lesson: the next not yet
  // passed. A lesson passed leads on to the one after it, or back to the list.
  if (course && !course.lesson && briefing?.kind === 'orders') return startLesson(nextLesson().id);
  if (briefing?.kind === 'passed') {
    const at = course.lessons.findIndex((l) => l.id === briefing.lessonId);
    const next = course.lessons[at + 1];
    return next ? startLesson(next.id) : openCourse();
  }
  briefing = briefing?.under ?? null;
  if (starting) showComicPanel('dakota');
  render();
}

/**
 * The contents page (M27): every mission in data/missions.json, the coming
 * ones stamped. It opens first unless `?mission=` named one, and the back
 * page's CONTENTS brings it back, on a new game.
 */
function openContents() {
  if (state.outcome) restartMission();
  notePlay('contents');
  briefing = { kind: 'contents', opening: true };
  render();
}

/** A course's list or a mission's orders before the drop, to the contents, as the gear's CONTENTS does; nothing is at stake. */
function contentsFromCourse() {
  if (state.phase !== 'drop') restartMission();
  openContents();
}

/**
 * A mission picked on the contents page. The one loaded opens its orders; any
 * other is its own files, loaded in place (M48, the operator's: the page
 * loaded again, and the whole spread with it). The address names it, so a
 * reload comes back to it.
 */
let missionLoading = false;
async function openMission(id) {
  if (missionLoading) return;
  if (id !== mission.id) {
    missionLoading = true;
    // A try again after a failed fetch: the last failure's box comes down.
    errorBox.hidden = true;
    try {
      const pictures = await loadMission(id, freshSeed(Date.now()));
      // Its pictures, but never for long: whatever is late fills in as it arrives.
      await Promise.race([Promise.all(pictures), new Promise((resolve) => setTimeout(resolve, LOADING.switchWaitMs))]);
    } catch (error) {
      renderError(errorBox, error);
      return;
    } finally {
      missionLoading = false;
    }
    const query = new URLSearchParams(window.location.search);
    query.set('mission', id);
    query.delete('seed');
    window.history.replaceState(null, '', `${window.location.pathname}?${query}`);
  }
  notePlay('mission', id);
  briefing = { kind: 'orders', opening: true };
  render();
}

/**
 * Load a mission's own files and lay its board (M27; in place since M48):
 * its map, roster and patches, the levels with its own part of each, its
 * words and colours, a fresh state on `seed`, its lessons if it is a course,
 * and the board drawn. Everything is fetched before anything is changed, so
 * the page is never drawn half one mission and half another. Returns its
 * supplied pictures, still loading.
 */
async function loadMission(id, seed) {
  const next = missionById(missions, id);
  const nextMap = await loadMap(next.map, undefined, undefined, (types) => missionEnemyTypes(next, types));
  checkPanelNames(next, nextMap);
  const nextRules = missionRules(next, await loadJson('data/rules.json'));
  const nextRoster = missionRoster(next, await loadJson(next.roster));
  // The levels, with the mission's own part of each (M28) carried on them.
  const nextDifficulty = missionLevels(next, validateDifficulty(await loadJson('data/difficulty.json'), nextRules, { types: nextMap.enemyTypes }), nextRules, nextMap.enemyTypes);
  const lessons = next.lessons ? await loadJson(next.lessons) : null;
  const nextBoard = await boardForSkin(skinAsked, next);

  if (layers) {
    clearShows();
    board.resetBoardMemory(layers);
  }
  ({ module: board, skin } = nextBoard);
  mission = next;
  rawMap = nextMap;
  rawRules = nextRules;
  roster = nextRoster;
  difficulty = nextDifficulty;
  useMissionWords(mission.words);
  // Our men's counters in the mission's own colour, if it has one (M31d).
  applyCounterColour(mission.counterColour ?? null);
  // The land printed in the mission's ground colour, if it has one (M58d).
  applyGround(mission.ground ?? null);
  // The drop cue in the mission's own colour, if it names one (M58e).
  applyDropCueColour(mission.dropCueColour ?? null);
  missionLessons = lessons;
  renderSkinToggle();
  fileRows = rawMap.rows;
  return layBoard(seed);
}

/**
 * Set the mission up on `seed` over the map as it stands and draw its board:
 * at loading, and again (M59c) when the terrain painter repaints a hex before
 * the jump. Returns the supplied pictures, still loading.
 */
function layBoard(seed) {
  const lessons = missionLessons;
  // The level being played is kept from one mission to the next; the address's at first.
  const levelId = level && difficulty.levels.some((l) => l.id === level.id) ? level.id : difficultyFromQuery(window.location.search, difficulty);
  startMission(levelById(difficulty, levelId), seed);
  // A course (M47): the mission's lessons, checked against its map and men.
  course = null;
  if (lessons) {
    const known = { map: baseMap, unitIds: state.units.map((u) => u.id), objectiveIds: state.objectives.map((o) => o.id), actionIds: ACTION_IDS };
    course = { lessons: validateLessons(lessons, known, mission.lessons).lessons, passed: coursePassed, lesson: null, progress: null, whistle: null, ack: false };
  }

  // The sprites first: the board and the right page draw with them.
  spriteHolder.replaceChildren(createSpriteDefs());
  buildBoard();
  // Portrait art dropped into assets/portraits replaces the drawn stand-in
  // as each file arrives (ART-ASSETS.md §2). So do a painted title card in
  // assets/title (§7), a painted aircraft in assets/aircraft and a painted
  // blast in assets/markers (§6). The sprites were drawn afresh with the
  // board, so each mission's are loaded over them.
  return [
    loadSuppliedPortraits(state.units.map((u) => u.id), () => render(), mission.portraits ?? null),
    loadSuppliedTitleCard(mission.titleCard, mission.titleCardLettered ?? true),
    loadSuppliedAircraft(),
    loadSuppliedVehicle(baseMap.diversionRun?.art),
    loadSuppliedBlast(),
    loadSuppliedEnemyChips(Object.keys(baseMap.enemyTypes), mission.enemyChips ?? null, mission.enemyKit ?? null),
    // The clipboard is only on a course's pages: nobody else downloads it.
    mission.lessons ? loadSuppliedClipboard() : Promise.resolve(),
  ];
}

/** The board takes all the room the window gives it (SPEC.md §11 layout), and the page is sized round it. */
function fitPage() {
  fitSpread((room) => board.boardAspect(map, room));
}

/**
 * The board drawn afresh in its frame by whichever board is chosen (I1), with
 * the page's handlers. Drawing memory only: the game's state is not touched.
 */
function buildBoard() {
  fitPage();
  layers = board.createBoard(boardFrame, map, {
    onHexClick: handleHexClick,
    onHexHover: handleHexHover,
    onHexLeave: handleHexLeave,
    // A drop run's name on the board has the same rollover as its button.
    onRunHover: (runId, anchor) => showPopup(anchor, describeRun(currentView.dropRuns.find((r) => r.id === runId))),
    onRunLeave: hidePopup,
    onRunChoose: handleChooseRun,
    onMarkerHover: (markerId, unitId, anchor) => showPopup(anchor, titled(...describeMarker(markerId, state.units.find((u) => u.id === unitId)))),
    onMarkerLeave: hidePopup,
    onEnemyMarkerHover: (enemyId, anchor) => {
      const enemy = state.enemies.find((e) => e.id === enemyId);
      if (enemy) showPopup(anchor, describeAlarm(enemy));
    },
    // Right-click cancels (SPEC.md §4); the board listens for it on its own drawing.
    onCancel: () => {
      state = deselect(state);
      render();
    },
  });
}

/**
 * Change the board's view mid-game (I1, ART-ISO.md, The switch): a show in
 * progress is ended, not replayed, and the board is rebuilt from the same
 * state, so the turn, the selection and the undo are kept. Returns the view in
 * force, which is paper if the iso board cannot be had.
 */
async function switchSkin(next) {
  skinAsked = next;
  const asker = mission;
  // Asked for on the contents page over a mission of paper only: loaded all the
  // same, so a browser that cannot draw it says so now and not at France.
  if (next === 'iso') await loadIsoBoard();
  const chosen = await boardForSkin(next, mission);
  // Asked again, or another mission opened (which chose its own board), meanwhile.
  if (skinAsked !== next || mission !== asker) return skin;
  if (chosen.module !== board) {
    clearShows();
    board.resetBoardMemory(layers);
    board = chosen.module;
    skin = chosen.skin;
    buildBoard();
  }
  // Carried in the address, as the tips are, so Play again and a reload keep it.
  const query = new URLSearchParams(window.location.search);
  if (next === 'iso' && !isoFailed) query.set('skin', 'iso');
  else query.delete('skin');
  window.history.replaceState(null, '', `${window.location.pathname}${query.size ? `?${query}` : ''}`);
  // The card open, if there is one, has the choice on it too.
  render();
  return skin;
}

/**
 * The one choice of board, as every switch shows it (the menu's, and the boxes
 * on the contents page and the orders): whether it is the isometric one, and
 * why it can only be paper, or null. The contents page is no mission's, so
 * there it is what the next one that can will be played on.
 */
function skinChoice() {
  const anyMission = briefing?.kind === 'contents';
  return {
    iso: anyMission ? skinAsked === 'iso' && !isoFailed : skin === 'iso',
    why: layoutFromQuery(window.location.search) ? 'The layout tool works on the paper board only'
      : isoFailed ? 'This browser cannot draw the isometric board'
        : mission && !mission.iso && !anyMission ? 'This mission is on paper only, so far' : null,
  };
}

/** The menu's BOARD button, or why it can only be paper. */
function renderSkinToggle() {
  const { iso, why } = skinChoice();
  renderViewToggle(viewToggleButton, iso, why);
}

/** The iso board's module, or null and why in `isoFailed`. */
async function loadIsoBoard() {
  if (isoFailed) return null;
  try {
    return await import('./render-iso/board.js');
  } catch (error) {
    isoFailed = error;
    console.error('The isometric board would not load; staying on paper.', error);
    return null;
  }
}

/** The board module for a view: iso loaded on first asking; paper if it will not load, or the mission is not drawn in it yet. */
async function boardForSkin(name, forMission) {
  const iso = name === 'iso' && forMission.iso ? await loadIsoBoard() : null;
  return iso ? { module: iso, skin: 'iso' } : { module: paperBoard, skin: 'paper' };
}

/**
 * The terrain painter (M59c, ?layout): the mission set up again on the same
 * seed over `rows`, if the map takes them, as loading would check them; or,
 * if it cannot, left as it was. Before the jump only, so nothing is at stake.
 * Returns why a paint was refused, or null.
 */
function repaint(rows) {
  if (state.phase !== 'drop') return 'Paint before the jump: the stick is on the ground. Start the mission again to paint.';
  const was = rawMap;
  // The checks' words, without the file's name, and an enemy by his name, not his place in the list.
  const named = (message) => message.replace(/^(Painted|data\/map\.json): /, '').replace(/^enemies\[(\d+)\]/, (whole, i) => was.enemies[Number(i)]?.label ?? whole)
    .replace(/^objectives\[(\d+)\]/, (whole, i) => `The ${was.objectives[Number(i)]?.label ?? whole}'s`)
    .replace(/chargeHexes\[(\d+)\]/, (whole, i) => `charge point ${Number(i) + 1}`)
    .replace(/route\[(\d+)\]/, (whole, i) => `beat, waypoint ${Number(i) + 1},`);
  try {
    checkMap({ ...was, rows }, 'Painted');
  } catch (error) {
    return named(error.message);
  }
  clearShows();
  board.resetBoardMemory(layers);
  rawMap = { ...was, rows };
  try {
    layBoard(state.seed);
  } catch (error) {
    // The targets' and the lessons' checks are run as the mission is set up.
    rawMap = was;
    layBoard(state.seed);
    render();
    return named(error.message);
  }
  render();
  return null;
}

// A turn card, or the diversion's, lets the board be seen and clicked round
// it (M23, the operator's: the first click of every turn only put the card
// away). A click on one of our men puts it away and selects him; any other
// click off the card only puts it away, as before, so a click meant to clear
// the card never moves the man still selected from last turn.
const CARDS_CLICKED_THROUGH = new Set(['turn', 'diversion']);

function clickThroughCard(event) {
  // A comic panel over the card goes first (M55c, the operator's): the click is its.
  if (comicPanel) return;
  if (!CARDS_CLICKED_THROUGH.has(briefing?.kind) || briefingCard.contains(event.target)) return;
  const at = board.hexAtEvent(layers, event);
  const man = at && unitAt(state.units, at.q, at.r);
  closeBriefing();
  if (!man) event.stopPropagation();
}

/**
 * Set up the mission at a difficulty level (SPEC.md §10): the level's patches
 * over the files as loaded, and a fresh state on that seed. Only before the
 * jump, so a level can never be changed with anything at stake.
 */
function startMission(nextLevel, seed) {
  level = nextLevel;
  ({ rules, map: baseMap } = applyDifficulty(level, rawRules, rawMap));
  map = baseMap;
  state = createInitialState(roster, traits, rules, baseMap, seed);
  undoStack = [];
  // The tin left open would open again for the same man on a charge point in the new game.
  pencilsFor = null;
  pencilLifted = null;
  menPicked = false;
  firstMoveMade = false;
  tracksTip = { shown: false, trail: null, turn: null };
  sightFor = { stamp: null, unitId: null, wash: null, firedStamp: null, firedOn: new Set() };
  cuesFor = { stamp: null, clear: [], out: null, unitStamp: null, unitId: null, strikes: null, ghost: null };
  earlierReports = [];
  forgetComicPanels();
  renderSeed(seedBox, seed, level, level.id === difficulty.default ? null : level.id, mission.id === missions.default ? null : mission.id, handleLevelClick);
}

/** A level picked on the orders: start again at it, keeping the seed and the run chosen. */
function handleChooseLevel(id) {
  if (state.phase !== 'drop' || id === level.id) return;
  notePlay('level', id);
  const runId = state.dropRunId;
  startMission(levelById(difficulty, id), state.seed);
  if (runId) state = chooseDropRun(state, baseMap, runId);
  // Carried in the address, so Play again keeps it.
  const query = new URLSearchParams(window.location.search);
  if (id === difficulty.default) query.delete('difficulty');
  else query.set('difficulty', id);
  const search = query.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${search ? `?${search}` : ''}`);
  render();
}

/** The level in the margin: before the jump it opens the orders, where it is chosen. */
function handleLevelClick() {
  if (state.phase !== 'drop') return;
  briefing = { kind: 'orders' };
  render();
}

/** The card's words: the contents page, the orders before the drop, or this turn's update. */
function describeBriefing(which, view) {
  if (which.kind === 'contents') {
    return {
      banner: { title: GAME_TITLE, tagline: CONTENTS_TAGLINE },
      title: 'CONTENTS',
      kicker: 'IN THIS ANNUAL',
      paragraphs: ['Each mission stands alone: one night behind the lines, out by dawn.'],
      contents: {
        entries: missions.missions.map((m) => ({ id: m.id, page: m.page, title: m.title, place: m.place, blurb: m.blurb, playable: m.status === 'playable', panel: m.panel ?? null })),
        onChoose: openMission,
      },
      sections: [],
      onTable: true,
      go: false,
      // Bottom left, as on the orders (M29b, the operator's).
      toggles: [musicToggle(), tipsToggle(), skinToggle()],
    };
  }
  if (which.kind === 'signal') {
    const man = state.units.find((u) => u.id === which.unitId);
    const check = checkSignalBoat(state, man, rules, baseMap);
    const stays = rules.exfil.openFor;
    const job = winMet(state, rules) ? null : `${capitalise(winWords(state, rules))} must be down by then too, or a charge set that will bring it down.`;
    const elsewhere = state.units.filter((u) => onBoard(u) && !baseMap.exfil.some(([q, r]) => hexDistance(u, { q, r }) <= 3)).map((u) => u.shortName);
    return {
      title: 'SIGNAL THE BOAT?',
      kicker: 'EARLY EXTRACTION',
      tone: 'warn',
      paragraphs: [[
        { bold: `It will land on turn ${check.lands} and be GONE at the end of turn ${check.leaves}.` },
        `That is ${stays} ${stays === 1 ? 'turn' : 'turns'} on the beach for every man who is going: anyone not aboard by then is left behind, and the mission ends.`,
        ...(job ? [job] : []),
        ...(elsewhere.length ? [`Not near the beach yet: ${elsewhere.join(', ')}.`] : []),
        `Unsignalled, it comes on turn ${rules.exfil.opensTurn} and leaves at the end of turn ${lastTurn(state, rules)}. Once sent, the signal cannot be taken back after this turn.`,
      ]],
      sections: [],
      confirm: { label: `${man.shortName} SIGNALS [Enter]`, onConfirm: confirmSignal },
      go: 'NOT YET — any other key or click',
    };
  }
  if (which.kind === 'firstShot') {
    // What the first shot costs (M57): this man's gunfire, through his onFire
    // hook, how far it carries, and the clean run it would lose.
    const man = state.units.find((u) => u.id === which.unitId);
    const loud = which.action === 'kill' ? rules.alert.silenced : rules.alert.gunfire;
    const alert = applyHook(man, 'onFire', 'alert', loud).value;
    const radius = hearingRadius(which.action === 'kill' ? 'silenced' : 'gunfire', state.alert.points, rules);
    let across = 0;
    forEachCell(map, (q, r) => { if (isInPlay(map, q, r)) across = Math.max(across, hexDistance(man, { q, r })); });
    const loses = rules.scoring.cleanNoShot && cleanRun(state, rules).kept;
    return {
      title: 'HOLD YOUR FIRE?',
      kicker: 'THE FIRST SHOT',
      tone: 'warn',
      paragraphs: [[
        { bold: `A shot here is heard ${radius >= across ? 'by the whole garrison' : `${radius} hexes off`}.` },
        `Alert +${alert}${loses ? `, and the bonus for ${mission.words.cleanBonus ?? 'a clean run'} is lost` : ''}.`,
        'Once a shot has been fired, nobody asks again.',
      ]],
      sections: [],
      confirm: { label: `${man.shortName} FIRES [Enter]`, onConfirm: confirmFirstShot },
      go: 'HOLD FIRE — any other key or click',
    };
  }
  if (which.kind === 'idleMen') {
    const idle = untouchedMen();
    const caught = idle.filter((m) => m.inBlast).map((m) => m.unit.shortName);
    const names = idle.map((m) => m.unit.shortName);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    return {
      title: 'ARE YOU SURE?',
      kicker: 'END TURN',
      tone: 'warn',
      paragraphs: [
        [`${list} ${names.length > 1 ? 'have' : 'has'} not moved or acted this turn.`],
        ...(caught.length ? [[{ bold: `${caught.join(' and ')} ${caught.length > 1 ? 'are' : 'is'} where a charge goes off this turn.` }]] : []),
      ],
      sections: [],
      confirm: { label: 'END TURN ANYWAY [Enter]', onConfirm: confirmIdleEnd },
      go: 'STAY — any other key or click',
    };
  }
  if (which.kind === 'boatGoes') {
    const names = boatGoesWithout().map((u) => u.shortName);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    return {
      title: 'ARE YOU SURE?',
      kicker: 'THE BOAT',
      tone: 'warn',
      paragraphs: [[`The boat leaves at the end of this turn. ${list} ${names.length > 1 ? 'are' : 'is'} still on the beach, and would be left behind.`, 'Select each and press B to board.']],
      sections: [],
      confirm: { label: 'END TURN ANYWAY [Enter]', onConfirm: confirmBoatGoes },
      go: 'STAY — any other key or click',
    };
  }
  if (which.kind === 'exfil') {
    const { kind, reason } = which.failure;
    const man = state.units.find((u) => u.id === which.unitId);
    return {
      title: 'ARE YOU SURE?',
      kicker: 'EXFIL',
      tone: 'warn',
      paragraphs: [[`Mission not yet complete. An exfil now will end it: ${kind.toUpperCase()}.`, `${reason[0].toUpperCase()}${reason.slice(1)}.`]],
      sections: [],
      confirm: { label: `${man.shortName} OUT ANYWAY [Enter]`, onConfirm: confirmExfil },
      go: 'STAY — any other key or click',
    };
  }
  // The umpire's word in a free step (M48f): what it would have cost on a real mission.
  if (which.kind === 'umpire') {
    return {
      title: which.whistle ? 'WHISTLE!' : 'THE UMPIRE',
      kicker: 'ON A REAL MISSION',
      tone: 'warn',
      paragraphs: which.notes.map((note) => [{ bold: note.head }, note.text]),
      sections: [],
    };
  }
  if (which.kind === 'passed') {
    const lesson = course.lessons.find((l) => l.id === which.lessonId);
    const left = course.lessons.filter((l) => !course.passed.has(l.id)).length;
    const next = course.lessons[course.lessons.indexOf(lesson) + 1];
    // The operator's words (M48): "LESSON 3 - Action Points - PASSED.", PASSED in green.
    const title = lesson.title.replace(/\b\w/g, (c) => c.toUpperCase());
    return {
      title: 'PASSED',
      kicker: `QUALIFIED: ${lesson.qualification}`,
      paragraphs: [[
        { parts: [`LESSON ${lesson.number} - ${title} - `, { good: 'PASSED' }, '.'] },
        ...(left ? [] : ['That is every lesson of the course.']),
      ]],
      sections: [],
      ...(next ? { link: { label: 'COURSE MENU', onClick: openCourse } } : {}),
      go: `${next ? `LESSON ${next.number} ▶` : 'COURSE MENU'} — click, or Enter`,
      onGo: () => closeBriefing(true),
    };
  }
  // A course's orders are its list of lessons (M47): any of them, at any time.
  if (which.kind === 'orders' && course) {
    const next = nextLesson();
    return {
      banner: { title: GAME_TITLE, tagline: mission.tagline },
      title: mission.title.toUpperCase(),
      kicker: `THE COURSE · ${course.passed.size} OF ${course.lessons.length} PASSED`,
      paragraphs: [[mission.briefing, 'One thing at a time. Take any lesson, as often as you like: nobody is hurt, and nothing is at stake.']],
      // A two-page spread (M48f, the operator's): the lessons down the left
      // page, a line each, and the clipboard on the right, ticked as they are passed.
      contents: {
        entries: course.lessons.map((l) => ({
          id: l.id, page: l.number, title: l.title, passed: course.passed.has(l.id), playable: true, panel: null,
        })),
        onChoose: startLesson,
        clipboardAt: contentsOffset(layout, 'clipboard'),
        record: { rows: qualifications(course.lessons, course.passed), passedOut: course.passed.size === course.lessons.length },
      },
      sections: [],
      toggles: [musicToggle()],
      // Back to the missions (M49b, the operator's: a player done with lessons
      // had to go into a lesson and the gear to find a proper game).
      back: { label: '◀ CONTENTS', onClick: contentsFromCourse },
      go: `START LESSON ${next.number} — Enter, or click a lesson`,
      goBig: true,
      onGo: () => closeBriefing(true),
    };
  }
  if (which.kind === 'orders' || which.kind === 'help') {
    // Either may be opened in play (M16): the level fixed and the drop's own
    // lines gone.
    const before = state.phase === 'drop';
    // Places in capitals, as the operator's orders name them (M12).
    const bonusTargets = state.objectives.filter((o) => !isWinTarget(state, rules, o));
    // Each target's charges against its points, and what the stick carries
    // between them, so a target with three points is not read as three charges.
    // Targets of one name and one need said once (M31: the airfield's eight
    // aircraft were eight clauses): "Stukas- 1ea at its charge target" (M31d).
    const needGroups = new Map();
    for (const o of state.objectives) {
      const needed = kindOf(o, rules).chargesNeeded;
      const points = o.chargeHexes.length;
      const where = needed === points ? (needed === 1 ? 'at its charge target' : ', one per charge target') : `at any ${needed === 1 ? '' : `${needed} `}charge target${needed === 1 ? '' : 's'}`;
      const key = `${o.label}|${needed}|${where}`;
      needGroups.set(key, { label: o.label, needed, where, n: (needGroups.get(key)?.n ?? 0) + 1 });
    }
    // Names that need the same said together (M33: with the bomb store the
    // airfield had four clauses alike): "Stukas, Ju 52s, Bowser, Bomb Store- 1ea…".
    const sameNeed = new Map();
    for (const { label, needed, where, n } of needGroups.values()) {
      const key = `${needed}|${where}`;
      const group = sameNeed.get(key) ?? { names: [], needed, where, n: 0 };
      sameNeed.set(key, { ...group, names: [...group.names, n === 1 ? label : `${label}s`], n: group.n + n });
    }
    const needs = [...sameNeed.values()].map(({ names, needed, where, n }) => (
      `${names.join(', ')}- ${needed}${n === 1 ? '' : 'ea'}${where.startsWith(',') ? '' : ' '}${where}`
    )).join('; ');
    const carried = state.units.reduce((n, u) => n + u.charges, 0);
    const runs = baseMap.dropRuns.map((r) => r.label.split(' ')[0].toUpperCase());
    const runList = runs.length > 1 ? `${runs.slice(0, -1).join(', ')} or ${runs.at(-1)}` : runs.join('');
    // The one target a scout can cut instead of blowing (M12: the orders did not say).
    const cuttable = state.objectives.find((o) => kindOf(o, rules).cutLine);
    const cutter = Object.values(rules.roles).find((role) => role.cutLine);
    // The airfield's two rules (M31), said where a mission has them: the timer
    // when charges take one, and whatever sets off its neighbours.
    // The salvo (M33), with the timers that earn it.
    const salvo = rules.scoring.salvo;
    const salvoWords = salvo ? ` ${salvo.count} ${kindOf(winTargets(state, rules).targets[0], rules).label.toLowerCase()} up in one bang: bonus +${salvo.points}.` : '';
    const choice = rules.charges.fuseChoice;
    const timerLine = choice
      ? `Every charge takes a timer: after C, pick a time pencil from the tin (${choice.min}–${choice.max} turns; ${rules.charges.fuseTurns} is offered first), then SET. A long timer lets charges set over several turns go off together, with the stick already on its way out.${salvoWords}`
      : null;
    // One line however many there are (M33: the bomb store made two, and the
    // airfield's orders had no room for a line each).
    const setters = state.objectives.filter((o) => setsOffList(o).length);
    const takes = setters.map((o, i) => `${i === 0 ? 'The' : 'the'} ${o.label.toUpperCase()}${i === 0 ? ' sets off' : ''} ${namesOf(setsOffList(o))} beside it`);
    const setterLines = setters.length === 0 ? [] : [
      `${takes.length > 1 ? `${takes.slice(0, -1).join(', ')} and ${takes.at(-1)}` : takes[0]}: ${setsOffList(setters[0]).length + 1} targets for one charge${setters.length > 1 ? ' each time' : ''}, and one bang.`,
    ];
    // How to play (M44): everything the orders said about playing, on a card
    // of its own behind ?, with the counter key. The mission's own rules (its
    // boat, canisters, timers, train) are said here in full; the orders name them.
    if (which.kind === 'help') {
      // A page a tab (M48i): a scene and its few lines, or TONIGHT, what this mission asks.
      const page = help.pages[helpPage];
      const tonight = [
        ...(before ? [`Pick the ${runList} run with ${baseMap.dropRuns.length === 1 ? '1' : `1–${baseMap.dropRuns.length}`}. The Dakota flies that line and the men jump along it, drifting a hex or two downwind. SPACE to jump.`] : []),
        // The operator's words (M31d): "charge target", and "Stukas- 1ea".
        `You don’t fill every charge target. Charges needed: ${needs}. ${rules.canisters ? `The canisters hold ${rules.canisters.count * rules.canisters.charges}: stand on one and Pick up [P] an available charge (orange circle). Until a canister is empty, the enemy can find it, just as they can a parachute` : `The squad carries ${carried}`}.`
          + (cuttable && cutter ? ` Or a ${cutter.label.toLowerCase()} can cut the ${cuttable.label}’s lines [X]: a whole turn, and quiet.` : ''),
        ...(timerLine ? [timerLine] : []),
        ...setterLines,
        ...(rules.exfil.call ? [`A man on the beach can signal the boat in early [B]: it lands ${rules.exfil.call.leadTurns} turns later and still stays only ${rules.exfil.openFor}, so signal when the stick is ready to go.`] : []),
        ...(rules.train ? [`The ${rules.train.label.toUpperCase()} ${trainDue().replace(/ \(charges.*\)$/, '').replace(trainObjective(state, rules).label, trainObjective(state, rules).label.toUpperCase())}.`] : []),
        `Every bang alerts the garrison, so plan the order${rules.charges.fuseChoice ? ' and timer duration' : ''} of the charges you set. It’s good to be slow and stealthy, but be sure to finish before dawn!`,
        // The clean run in the mission's own words (M32c, the operator's).
        ...(mission.words.cleanOrders ? [mission.words.cleanOrders] : []),
      ];
      return {
        wide: true,
        title: 'HOW TO PLAY',
        kicker: mission.title.toUpperCase(),
        paragraphs: [],
        sections: [],
        pages: { tabs: help.pages.map((p) => p.tab), page: helpPage, onTab: turnHelpPage, lines: page.scene ? helpLines(page, rules) : tonight, scene: Boolean(page.scene) },
        link: { label: 'THE ORDERS', onClick: openOrdersFromHelp },
        go: 'BACK — ← → turn the pages; any other key or click',
        onClose: () => closeBriefing(),
      };
    }
    // The orders in five lines (M44, from playtesting: there was too much to
    // read before the first move): the place, the job, the clock, and what
    // pays extra. A mission's own rule (canisters) has a line more. How to
    // play is behind ?.
    const boat = rules.exfil.opensTurn;
    const extras = [
      // One that would leave too few for the job is said so (M53, the operator's:
      // Hard's aqueduct takes all six, and the road bridge was still offered).
      ...bonusTargets.map((o) => `${o.label.toUpperCase()} +${kindOf(o, rules).score}${o.destroyed || chargeToSpareFor(state, rules, o) ? '' : ' (no charge to spare)'}`),
      // When it comes, too (M48j, the operator's): it is worth planning for.
      ...(rules.train ? [`${rules.train.label.toUpperCase()} on turn ${rules.train.turn} +${rules.train.score}`] : []),
      ...(salvo ? [`${salvo.count} in one bang +${salvo.points}`] : []),
      ...(rules.scoring.clean ? [`${mission.words.cleanBonus ?? 'a quiet night'} +${rules.scoring.clean}`] : []),
    ];
    // Where the clean run is not a shot fired (M60, the heavy water plant), it is
    // the bonus that matters most tonight, so it comes first, in capitals.
    if (rules.scoring.clean && rules.scoring.cleanNoShot) extras.unshift(extras.pop().toUpperCase());
    return {
      banner: { title: GAME_TITLE, tagline: mission.tagline },
      // The mission's title heads its orders (M31d, the operator's), and
      // ORDERS goes to the kicker, so the card is no taller.
      title: mission.title.toUpperCase(),
      kicker: `ORDERS · ${before ? 'BEFORE THE DROP' : `TURN ${state.turn} OF ${lastTurn(state, rules)}`}`,
      paragraphs: [
        [
          mission.briefing,
          // Split at the comma (M31d, the operator's): EXFIL sat alone on a line.
          // In bold, the job standing out from the words round it (M31d, the operator's).
          { bold: `Blow ${winWords(state, rules, { upper: true })} before dawn,` },
          { bold: `then get at least ${rules.mission.minimumOut} of the men out at the EXFIL.` },
          // The clock: dawn, or the boat where the way out is one (M41).
          boat
            ? { bold: `The BOAT is in on turn ${boat} and stays ${rules.exfil.openFor ?? 'till dawn'}${rules.exfil.openFor ? ' turns' : ''}. There is no way out before it.` }
            : `Dawn comes at the end of turn ${rules.turnLimit}. Every bang stirs the garrison.`,
          ...(rules.canisters ? [{ bold: `The charges are in the ${rules.canisters.count} CANISTERS, ${rules.canisters.charges} in each. Nobody jumps with one.` }] : []),
          // The mission's own line (M60): the one thing tonight asks that no other night does.
          ...(mission.words.ordersLine ? [{ bold: mission.words.ordersLine }] : []),
          ...(extras.length ? [`Bonus: ${extras.join(', ')}.`] : []),
        ],
      ],
      sections: [],
      // SPEC.md §10: the level, chosen here and fixed once the stick jumps.
      // At the top (M13): the level changes numbers in the text under it.
      choice: {
        top: true,
        locked: !before,
        heading: 'DIFFICULTY',
        options: difficulty.levels.map((l) => ({ id: l.id, label: l.label, summary: l.summary, selected: l.id === level.id })),
        onChoose: handleChooseLevel,
      },
      // Bottom left (M21, the operator's): the music plays only before the jump.
      // Play tips beside it (M46, the operator's), in play too: they can be
      // turned on or off at any time.
      toggles: before ? [musicToggle(), tipsToggle(), skinToggle()] : [tipsToggle(), skinToggle()],
      // Before the drop, the way back to the missions (M49b, the operator's); in
      // play it is the gear's, which asks twice.
      ...(before ? { back: { label: '◀ CONTENTS', onClick: contentsFromCourse } } : {}),
      link: { label: 'HOW TO PLAY [?]', onClick: openHelp },
      // The one button that starts the game (M48, the operator's): named, and the biggest.
      ...(before ? { go: 'START GAME — click, or Enter', goBig: true, onGo: () => closeBriefing(true) } : {}),
    };
  }
  if (which.kind === 'diversion') return describeDiversionCard(which.before);
  // What happened, each line with the board's own mark for it, and one hint
  // (M44: six lines and three hints were a page to read every turn).
  const lines = markedReport(state.report, view.place);
  const shown = 4;
  const alert = rules.alert.states[alertIndex(state.alert.points, rules)];
  return {
    title: `TURN ${state.turn} OF ${lastTurn(state, rules)}`,
    kicker: `GARRISON ${alert.label.toUpperCase()}`,
    sections: [
      {
        heading: state.turn === 1 ? 'THE DROP' : 'SINCE LAST TURN',
        lines: lines.length ? lines.slice(0, shown) : ['A quiet night. Nothing seen.'],
        more: lines.length > shown ? `…and ${lines.length - shown} more in the report under the map.` : null,
      },
      // On the first turn, the mission's own line under the hint (M60, the heavy water plant's snow).
      { heading: 'WHAT NEXT', hints: true, lines: [...turnHint(view).map((h) => h.text), ...(state.turn === 1 && mission.words.firstTurn ? [mission.words.firstTurn] : [])] },
    ],
    toggle: { on: briefingsOn },
  };
}

/** The turn card's one hint (M44), with what it points at (M46). */
function turnHint(view) {
  return pointedHints(state, rules, { diversionOk: view.mission.diversion.ok, diversionName: mission.words.diversionName, diversionVerb: mission.words.diversionVerb, waiting: waitingToBoard(state, rules, baseMap), shot: shotOffered() }, 1);
}

/** A gunner who could fire now, where the first shot asks first (M60): { unit, enemy, alert, heard }, or null. */
function shotOffered() {
  if (!rules.confirmShot || state.firstShot) return null;
  for (const unit of state.units.filter((u) => onBoard(u) && rules.roles[u.role].suppress)) {
    const enemy = state.enemies.find((e) => checkSuppress(map, unit, e, rules).ok);
    const cost = enemy && shotCost(unit);
    if (enemy) return { unit, enemy, alert: cost.alert, heard: cost.everywhere ? 'across the board' : `${cost.radius} hexes off` };
  }
  return null;
}

/** The hexes the turn card's hint is about: the board rings each while the card is up. A handful at most. */
function hintRings(view) {
  const at = turnHint(view)[0]?.at ?? [];
  return (at === 'exfil' ? view.exfil : at).slice(0, 6);
}

/**
 * The first move shown (M46): a short path the selected man could take now,
 * two or three steps to a hex where nobody would spot him, toward the nearest
 * target the win needs, and the AP he would have left on each step. Null if
 * he has nowhere to go.
 */
function firstMoveGhost(unit, reachable, wash) {
  if (firstMoveMade || unit.ap <= 0) return null;
  const goals = winTargets(state, rules).targets.filter((o) => !o.destroyed).flatMap((o) => o.chargeHexes);
  const far = (h) => Math.min(...goals.map((g) => hexDistance(h, g)), 99);
  const plans = [...reachable.values()]
    .filter((h) => h.cost > 0 && wash?.get(hexKey(h.q, h.r)) !== 'spotted' && wash?.get(hexKey(h.q, h.r)) !== 'shot')
    .map((h) => planMove(map, state.units, unit, h, rules, state.enemies))
    .filter((plan) => plan?.affordable && plan.steps >= 1 && plan.steps <= 3);
  if (!plans.length) return null;
  // The longest of them first, then the one that ends nearest the job.
  const best = plans.sort((a, b) => Math.min(b.steps, 2) - Math.min(a.steps, 2) || far(a.path.at(-1)) - far(b.path.at(-1)))[0];
  return {
    unit, number: state.units.indexOf(unit) + 1,
    path: best.path.slice(1).map((h) => ({ q: h.q, r: h.r })),
    aps: best.costs.slice(1).map((cost) => Math.max(0, unit.ap - cost)),
  };
}

// --- the playtest record (M49) ---------------------------------------------------

/** A moment for the playtest record (`?playtest`); without it, nothing. */
function notePlay(what, detail = null) {
  if (playtest) playtest = note(playtest, what, detail, Date.now());
}

/** The lesson and step being taken, as the record names them. */
function stepName() {
  return `${course.lesson.title}, step ${course.progress.step + 1}`;
}

// --- the course (M47, SPEC.md §15) -----------------------------------------------

/** The step being taken, or null: no course, no lesson on, or the lesson just passed. */
function lessonStep() {
  const on = course?.lesson;
  return on && !course.progress.done ? on.steps[course.progress.step] : null;
}

/** May the player do this now? If not, the lesson card comes up again and nothing happens. Only for the player's own input: a render asks lessonLive. */
function lessonAllows(input) {
  if (lessonLive(input)) {
    // A step done and held: exactly what the next asks for is its NEXT (M48c).
    if (course.progress.met) lessonGoOn();
    return true;
  }
  notePlay('shake', stepName());
  popLessonCard();
  return false;
}

/** The lesson card's scale-in (M54b): placed first, so it is measured at its full size. */
function popLessonCard() {
  lessonCard.classList.remove('pop');
  void lessonCard.offsetWidth;
  lessonCard.classList.add('pop');
}

/** Would this do anything now (lessons.js `live`)? Asked for the buttons too, so none looks pressable that is not. */
function lessonLive(input) {
  return live(course.lesson, course.progress, input);
}

/** The first lesson not yet passed this session, or the first of all. */
function nextLesson() {
  return course.lessons.find((l) => !course.passed.has(l.id)) ?? course.lessons[0];
}

/** Take a lesson, from its own start: its men and its umpires on the board, in play. */
function startLesson(id) {
  const lesson = course.lessons.find((l) => l.id === id);
  const base = createInitialState(roster, traits, rules, baseMap, state.seed);
  layLessonState(lessonStart(base, lesson, baseMap, rules));
  course = { ...course, lesson, progress: beginLesson(lesson, state), whistle: null, ack: false };
  briefing = null;
  notePlay('lesson', lesson.title);
  // The game's own first-game cues stand aside: the lesson has its own.
  menPicked = true;
  firstMoveMade = true;
  render();
}

/** Put a state on the board whole, as a step's start is: nothing carried over from the one before. */
function layLessonState(next) {
  // The drop or the radio's flyover still playing goes too: STEP BACK or START AGAIN in it left it running over the fresh board.
  clearShows();
  undoStack = [];
  earlierReports = [];
  pencilsFor = null;
  pencilLifted = null;
  board.resetBoardMemory(layers);
  state = { ...next, hoverHex: state.hoverHex };
  lessonSeen = state;
  // A step laid with a man selected is not the player selecting him.
  playSelected = state.selectedUnitId;
}

/**
 * After anything has changed: a man caught out puts the step back as it
 * began, with the umpire's whistle; a step whose condition is met leads to
 * the next, and the last to PASSED. Returns whether the step changed.
 */
function lessonCheck() {
  const step = lessonStep();
  // Not while the stick is still coming down: the next step waits for the ground.
  if (!step || dropShow) return false;
  const { lesson, progress } = course;
  const from = stepStart(progress);
  const why = caughtOut(step, from, state);
  if (why) {
    notePlay('whistle', `${stepName()}: ${why}`);
    layLessonState(from);
    course = { ...course, whistle: why, ack: false };
    playCue('whistle');
    // In a free step the umpire says it on a card of its own (M48f, the operator's).
    if (step.free) briefing = { kind: 'umpire', whistle: true, notes: [{ head: why, text: 'The exercise goes back to its last checkpoint.' }] };
    return true;
  }
  // Short of a whistle: what the last thing done would have cost on a real mission.
  const notes = umpireSays(step, lessonSeen ?? state, state);
  lessonSeen = state;
  if (notes.length) briefing = { kind: 'umpire', whistle: false, notes };
  // Done and held: waiting for NEXT, with the board as the step left it.
  if (progress.met) return false;
  if (!stepMet(step, from, state, { acknowledged: course.ack })) return false;
  // Do it, see it, then NEXT (M48b): the card now says what is to be seen.
  if (step.then) {
    course = { ...course, progress: hold(progress), whistle: null, ack: false };
    return true;
  }
  lessonGoOn();
  return true;
}

/** On from a step: the next, or PASSED after the last. */
function lessonGoOn() {
  const { lesson, progress } = course;
  notePlay('step', stepName());
  course = { ...course, progress: advance(progress, lesson, state), whistle: null, ack: false };
  if (course.progress.done) {
    course.passed.add(lesson.id);
    notePlay('passed', lesson.title);
    briefing = { kind: 'passed', lessonId: lesson.id };
    // A bugle for PASSED (M48k, the operator's: the stamp is the clipboard's).
    playCue('lessonPassed');
  }
}

/** NEXT on the lesson card: on from a step done, or past one that only shows something. */
function lessonNext() {
  if (course.progress.met) lessonGoOn();
  else course = { ...course, ack: true };
  render();
}

/** BACK on the lesson card: the step before, as it began. */
function lessonBack() {
  course = { ...course, progress: back(course.progress), whistle: null, ack: false };
  layLessonState(stepStart(course.progress));
  render();
}

/** The course's list, from a lesson or from PASSED: the lesson on the board is given up. */
function openCourse() {
  // Back from the last lesson with every one passed: PASSED OUT comes down on the clipboard (M48j).
  const passedOut = course.lesson && course.passed.size === course.lessons.length;
  course = { ...course, lesson: null, progress: null, whistle: null };
  restartMission();
  if (passedOut) playCue('stamp');
}

/**
 * The lesson card goes to what its step points at (M48b, the operator's: the
 * card was a long way from the part of the page it spoke of): level with a
 * part on the right page, or just above one under the map, with the pen's
 * arrow from the card to it. With nothing pointed at it lies where it always
 * does, and a card kept top left never leaves its corner: it only points.
 * Layout only: it reads where things are on the page.
 */
function placeLessonCard(pointed) {
  lessonPointed = pointed;
  lessonCard.style.top = '';
  lessonCard.style.bottom = '';
  // A lesson at the bridge keeps its card in the far corner (M48c).
  lessonCard.classList.toggle('northwest', course?.lesson?.card === 'northwest');
  lessonCard.classList.toggle('free', Boolean(lessonStep()?.free));
  if (!pointed || lessonCard.hidden) return renderLessonArrow(lessonArrow, null, null);
  const target = LESSON_POINTS[pointed].getBoundingClientRect();
  const page = lessonCard.offsetParent.getBoundingClientRect();
  let card = lessonCard.getBoundingClientRect();
  const scale = card.width / lessonCard.offsetWidth || 1;
  const beside = target.left >= card.right;
  const gap = 34 * scale;
  // Beside a part taller than the card (the roster), level with its top, so
  // the card stays on the map and off the readout under it.
  const level = target.height > card.height ? target.top : target.top + target.height / 2 - card.height / 2;
  const wanted = beside ? level : target.top - gap - card.height;
  const top = Math.min(Math.max(wanted, page.top + 8 * scale), page.bottom - card.height - 8 * scale);
  // A card kept in the far corner stays there and only points (M48e: moved
  // level with the radio's button, it came down over the men it spoke of).
  if (!course?.lesson?.card) {
    lessonCard.style.bottom = 'auto';
    lessonCard.style.top = `${(top - page.top) / scale}px`;
  }
  card = lessonCard.getBoundingClientRect();
  const within = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  if (beside) {
    const y = within(card.top + card.height / 2, target.top + 12 * scale, target.bottom - 12 * scale);
    renderLessonArrow(lessonArrow, { x: card.right, y: card.top + card.height / 2 }, { x: target.left - 6 * scale, y });
  } else {
    const x = within(card.left + card.width / 2, target.left + 12 * scale, target.right - 12 * scale);
    renderLessonArrow(lessonArrow, { x, y: card.bottom }, { x, y: target.top - 6 * scale });
  }
}

/** What the lesson card says, or null where there is none to show. */
function lessonView() {
  const step = lessonStep();
  if (!step || briefing) return null;
  const { lesson, progress } = course;
  return {
    number: lesson.number, title: lesson.title, step: progress.step + 1, steps: lesson.steps.length,
    // A free step's card is its few words and no more (M48f): the umpire's own card has said the whistle.
    // Done, the card keeps what it asked, faint, and adds what is now to be seen (M49b).
    tell: step.tell ?? '', done: progress.met ? step.then ?? '' : null, say: step.say, whistle: step.free ? null : course.whistle, met: Boolean(progress.met), free: Boolean(step.free),
    canBack: progress.step > 0 || Boolean(progress.met), next: Boolean(progress.met) || step.until.kind === 'acknowledged',
  };
}

/** The menu behind the gear in the margin (M48b, the operator's): open or shut. */
function openSettings(open) {
  settingsPanel.hidden = !open;
  settingsOpenButton.classList.toggle('open', open);
}

/** Music off (M21, the operator's), bottom left of the orders and the contents page. */
function musicToggle() {
  return {
    on: musicOff,
    label: ' Music off',
    onChange: (on) => {
      musicOff = on;
      renderMusicToggle(musicToggleButton, !musicOff);
      syncMusic();
    },
  };
}

/** Play tips (M46, the operator's), beside Music off: on until unticked (M48b). */
function tipsToggle() {
  return {
    on: tipsOn,
    label: ' Play tips',
    help: titled('PLAY TIPS', 'The red pen on the map says what to do next: how to move, where a charge goes, when to break contact, get clear or get out. For a first game.'),
    onChange: setTips,
  };
}

/**
 * The board's view (I5, the operator's: it could only be chosen once a mission
 * was open), beside them: the menu's BOARD button, as a box to tick. Where
 * another mission may be picked it says which can have it.
 */
function skinToggle() {
  const { iso, why } = skinChoice();
  const some = briefing.kind === 'contents' && missions.missions.some((m) => m.map && !m.iso);
  return {
    on: iso,
    // The orders' foot has the room for one word.
    label: briefing.kind !== 'contents' ? ' Isometric' : ` Isometric board${isoFailed ? ' (not in this browser)' : some ? ' (France only)' : ''}`,
    help: titled('ISOMETRIC BOARD', why ? `${why}.` : `The board as a model on a table, in place of the printed map.${some ? ' France has it so far; the other missions are on paper.' : ''}`),
    disabled: Boolean(why),
    onChange: (on) => switchSkin(on ? 'iso' : 'paper'),
  };
}

/** Play tips on or off: the box on the orders, or the words in the margin at any time (M48b, the operator's). */
function setTips(on) {
  tipsOn = on;
  notePlay('tips', on ? 'on' : 'off');
  // Carried in the address, so Play again and a reload keep it.
  const query = new URLSearchParams(window.location.search);
  if (on) query.delete('tips');
  else query.set('tips', 'off');
  const search = query.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${search ? `?${search}` : ''}`);
  renderTipsToggle(tipsToggleButton, tipsOn);
  render();
}

/** The card when the RAF diversion is called: what it did, and what is left. */
function describeDiversionCard(before) {
  const label = (points) => rules.alert.states[alertIndex(points, rules)].label;
  const from = label(before.alert.points);
  const to = label(state.alert.points);
  const searches = before.enemies.filter((e) => e.investigating || e.holding).length + (before.contact ? 1 : 0);
  const freed = before.units.filter((u) => u.inContact).length;
  const left = rules.diversion.uses - state.diversionsCalled;
  const lines = [
    from !== to
      ? `The alert drops: ${from} → ${to}.`
      : `The alert stays ${to}${state.explosions ? ': after an explosion it never drops lower' : ''}.`,
  ];
  if (searches) lines.push(`${searches} ${searches === 1 ? 'search is' : 'searches are'} called off.`);
  if (freed) lines.push(`${freed} ${freed === 1 ? 'man is' : 'men are'} out of contact.`);
  lines.push('The clean-run score bonus is gone.');
  return {
    title: mission.words.diversionName.toUpperCase(),
    kicker: mission.words.diversionKicker,
    // Headed in the diversion's own blue, as its button is (M11).
    tone: 'raf',
    // In the mission's own words where it has them (M60: the heavy water plant's flare).
    paragraphs: [mission.words.diversionWorked ?? 'The radio worked! The garrison looks the other way.'],
    sections: [
      { heading: 'WHAT IT DID', lines },
      { heading: `THE ${(mission.words.diversionDevice ?? 'radio').toUpperCase()}`, lines: [left > 0 ? `${left === 1 ? 'One more call' : `${left} more calls`} left, while the leader lives.` : mission.words.diversionSpent ?? 'No more calls this mission.'] },
    ],
  };
}

/** A marker on a man's counter, in words — [heading, text]: what it means and what to do about it. */
function describeMarker(id, unit) {
  const name = unit.shortName;
  if (id === 'marker-spotted') {
    return ['SPOTTED — IN CONTACT', `${name} has been seen, and the enemy on the dashed line is watching him. `
      + `Seen again at the end of this turn, he is fired on: hit in the open or light cover, only pinned in heavy cover or from more than ${rules.combat.hitRange} hexes off. `
      + 'An enemy fires at one man a turn, the one it is watching first.\n'
      + `Break contact now: get out of its sight (green ground), hide where that leaves him unseen [H], or ${fireBackWords()}.`];
  }
  if (id === 'marker-wounded') {
    const left = rules.combat.hitsToKill - unit.hits;
    return ['WOUNDED', `${name} is down to ${rules.combat.woundedActionPoints} AP and cannot carry a charge. ${left === 1 ? 'One more hit kills him' : `${left} more hits kill him`}. `
      + 'A man beside him can stabilise him [A]: a full turn, and he gets his full AP back.'];
  }
  if (id === 'marker-hidden') {
    return ['HIDDEN', `${name} has gone to ground: +${rules.actions.hide.concealment} concealment on this hex until he next spends AP. Leave him be and he stays down.`];
  }
  if (id === 'marker-swim') {
    const water = map.terrain[rules.actions.swim.across]?.label.toLowerCase() ?? 'water';
    if (!canSwimNow(map, rules, state, unit)) return ['CAN SWIM NEXT TURN', `${name} is at the ${water}'s edge, but a swim takes a full turn and he has spent AP. Start a turn here with all his AP and he can swim it [W].`];
    return ['CAN SWIM', `${name} is at the ${water}'s edge and can swim it [W]: a full turn, to the far bank.`];
  }
  if (id === 'marker-late') {
    const left = lastTurn(state, rules) - state.turn;
    return ['TOO FAR', `${name} cannot reach the exfil before ${rules.exfil?.openFor ? 'the boat goes' : 'dawn'}: ${left === 0 ? 'this is the last turn' : `${left + 1} turns left`}. A man still on the board then is left behind.`];
  }
  if (id === 'marker-orders') {
    const leader = state.units.find((u) => u.leader);
    const where = rules.command.closeRadius != null && unit.commandBonus === rules.command.closeBonusActionPoints
      ? (rules.command.closeRadius === 1 ? 'beside' : `within ${rules.command.closeRadius} hexes of`)
      : `within ${rules.command.radius} hexes of`;
    return ['ORDERS', `${name} started this turn ${where} ${leader?.shortName ?? 'the leader'}: +${unit.commandBonus} AP this turn. `
      + `The orders give ${ordersWords(rules.command)}.`];
  }
  return ['', ''];
}

/** The leader standing on this hex, if he is: his counter has a rollover (M12). */
function leaderAt(hex) {
  if (!hex || state.phase === 'drop') return null;
  return state.units.find((u) => u.leader && onBoard(u) && u.q === hex.q && u.r === hex.r) ?? null;
}

/** "Dutch's orders — at the start of a turn, +2 AP beside him, +1 AP within 2 hexes of him". */
function leaderOrdersWords(leader) {
  return `${leader.shortName}'s orders — at the start of a turn, ${ordersWords(rules.command)}`;
}

/**
 * Where the charge goes (M43c, from playtesting: new players stood on the
 * target itself and could not set a charge there). While the selected man
 * carries a charge within CUE.pointRange hexes of a target that still wants
 * one, its empty charge points are ringed and lettered: [{ hexes, words }].
 */
function chargeCue(unit) {
  if (!unit || !onBoard(unit) || unit.charges <= 0 || state.targeting || state.outcome || pencilsOpen(unit)) return null;
  const cue = [];
  for (const o of state.objectives) {
    if (o.destroyed || chargesWanted(o) === 0) continue;
    if (![...o.hexes, ...o.chargeHexes].some((h) => hexDistance(unit, h) <= CUE.pointRange)) continue;
    const hexes = o.chargeHexes.filter((h) => !state.charges.some((c) => c.q === h.q && c.r === h.r) && !isSpentPoint(o, h));
    if (!hexes.length) continue;
    const here = hexes.some((h) => h.q === unit.q && h.r === unit.r);
    cue.push({
      hexes: here ? hexes.filter((h) => h.q === unit.q && h.r === unit.r) : hexes,
      // On a point: what to press, if he can set it now; the button says why not.
      words: here ? (checkPlaceCharge(state, unit, rules).ok ? 'PRESS C TO SET THE CHARGE' : null) : hexes.length > 1 ? 'STAND ON A RING TO SET A CHARGE' : 'STAND HERE TO SET THE CHARGE',
    });
  }
  if (!cue.length) return null;
  // Lettered once, on the target nearest him (M46, the operator's: on the
  // airfield every pen in reach said STAND HERE, one over another). The
  // others keep their rings.
  const near = (c) => Math.min(...c.hexes.map((h) => hexDistance(unit, h)));
  const lettered = cue.filter((c) => c.words).sort((a, b) => near(a) - near(b))[0];
  return cue.map((c) => (c === lettered ? c : { ...c, words: null }));
}

/** Jump, and show the stick going out and coming down. */
function jumpNow() {
  const run = runById(baseMap, state.dropRunId);
  if (!run) return;
  if (lessonStep() && !lessonAllows({ kind: 'jump' })) return;
  notePlay('jump', run.id);
  const jumps = jumpPoints(run, state.units.length);
  const order = state.units.map((u) => u.id);
  undoStack = [];
  // A lesson's drop lands its men where it says (SPEC.md §15).
  state = jump(state, baseMap, rules, lessonLandings(course?.lesson));
  const landed = state.report.filter((e) => e.kind === 'landed');
  if (landed.length) {
    dropShow = {
      since: performance.now(),
      from: { q: run.from[0], r: run.from[1] },
      to: { q: run.to[0], r: run.to[1] },
      jumps: landed.map((e) => ({ unitId: e.unitId, jump: jumps[order.indexOf(e.unitId)], land: { q: e.q, r: e.r } })),
    };
    // The canisters leave among the men (SPEC.md §9), each on its own canopy.
    const canisters = state.report.filter((e) => e.kind === 'canisterLanded');
    const leaves = canisters.length ? canisterPoints(run, order.length, canisters.length) : [];
    dropShow.canisters = canisters.map((e, k) => ({ id: e.id, jump: leaves[k], land: { q: e.q, r: e.r } }));
    const timeline = board.dropTimeline(baseMap, dropShow);
    clearTimeout(dropShowTimer);
    dropShowTimer = setTimeout(endDropShow, timeline.length);
    // Each is on the ground, ringed, with its thump, as its canopy lands.
    startCanisterCue(dropShow.since, Object.fromEntries([...timeline.byCanister].map(([id, t]) => [id, t.landAt])));
    dropSound = playCue(cueFor('drop'));
    briefingAfterDrop = briefingsOn && !course?.lesson;
  } else if (state.phase !== 'drop' && briefingsOn && !course?.lesson) {
    briefing = { kind: 'turn' };
  }
  render();
}

function endDropShow() {
  clearTimeout(dropShowTimer);
  dropSound?.stop();
  dropSound = null;
  dropShow = null;
  // The drop skipped with canisters still in the air (M43, M43c): those pop
  // on one by one from now, each ringed with its thump; the ones already
  // down stay as they are.
  if (canisterCue) {
    const elapsed = performance.now() - canisterCue.since;
    const at = { ...canisterCue.at };
    Object.keys(at).filter((id) => at[id] > elapsed).sort((a, b) => at[a] - at[b]).forEach((id, k) => { at[id] = elapsed + board.canisterPopAt(k); });
    startCanisterCue(canisterCue.since, at);
  }
  if (briefingAfterDrop) briefing = { kind: 'turn' };
  briefingAfterDrop = false;
  if (!course?.lesson) showComicPanel('landing');
  render();
}

/**
 * The mission's panel for a moment (M52), `delay` ms from now, once a game:
 * shown when its painting has loaded, so a painting not yet supplied shows
 * nothing at all. `art` may be a list (M55), tried in order: the mission's
 * own painting, then the shared one.
 */
function showComicPanel(moment, delay = 0) {
  const panel = mission.comicPanels?.[moment];
  if (!panel || panelsSeen.has(moment)) return;
  panelsSeen.add(moment);
  const shownFor = mission;
  const seen = panelsSeen;
  panelTimers.push(setTimeout(async () => {
    const src = await firstPicture([panel.art].flat());
    // Not if the game moved on meanwhile (a new game, or another mission loaded in place).
    if (!src || mission !== shownFor || panelsSeen !== seen) return;
    // Tipped one way then the other (M61, the operator's), so no two in a row lean alike.
    const next = { src, caption: panel.caption ?? null, tilt: COMIC_TILTS[panelsShown++ % COMIC_TILTS.length] };
    if (comicPanel) panelQueue.push(next);
    else comicPanel = next;
    render();
  }, delay));
}

// The first shot's panel once the burst and its echoes have come back down the gorge.
const PANEL_AFTER_SHOT_MS = 1600;

// The panels' tilts in turn, in degrees: left, right, a little less left, a little less right.
const COMIC_TILTS = [-4, 4, -3, 3];

function dismissComicPanel() {
  comicPanel = panelQueue.shift() ?? null;
  render();
}

/** A new game: no panel up, none waiting, none seen. */
function forgetComicPanels() {
  panelTimers.forEach(clearTimeout);
  panelTimers = [];
  panelQueue = [];
  panelsShown = 0;
  comicPanel = null;
  panelsSeen = new Set();
}

/** Each canister lands `at[id]` ms after `since`: its thump is played then, and the board shows it from then. */
function startCanisterCue(since, at) {
  stopCanisterThumps();
  canisterCue = { since, at };
  const elapsed = performance.now() - since;
  canisterThumps = Object.values(at).filter((ms) => ms > elapsed).map((ms) => setTimeout(() => playCue('canister'), ms - elapsed));
}

function stopCanisterThumps() {
  for (const timer of canisterThumps) clearTimeout(timer);
  canisterThumps = [];
  canisterCue = null;
}

function endFlyShow() {
  clearTimeout(flyShowTimer);
  if (flyShow) briefing = { kind: 'diversion', before: flyShow.before };
  flyShow = null;
  render();
}

// A run clicked a second time jumps (M12: players did not see that Space was next).
function handleChooseRun(runId) {
  if (lessonStep() && !lessonAllows({ kind: 'run', runId })) return;
  if (runId !== null && runId === state.dropRunId && !briefing) {
    hidePopup();
    jumpNow();
    return;
  }
  state = chooseDropRun(state, baseMap, runId);
  render();
}

// Before anyone has landed there are only the runs to pick (1–3), the jump
// (Space), and the route overlay (R).
function handleDropKey(event) {
  const key = event.key;
  const run = key >= '1' && key <= '9' ? baseMap.dropRuns[Number(key) - 1] : null;
  // In a lesson only what the step asks for does anything (SPEC.md §15).
  if (lessonStep() && (run || key === 'Escape') && !lessonAllows({ kind: 'run', runId: run?.id ?? null })) return;
  if (run) {
    state = chooseDropRun(state, baseMap, run.id);
  } else if (key === ' ') {
    event.preventDefault();
    jumpNow();
    return;
  } else if (key === 'f' || key === 'F') {
    board.showWholeBoard(layers);
    return;
  } else if (key === 'r' || key === 'R') {
    state = toggleRoutes(state);
  } else if (key === 'Escape') {
    state = chooseDropRun(state, baseMap, null);
  } else {
    return;
  }
  render();
}

/**
 * ? on any layout, or the slash key with or without shift (M22, the
 * operator's: / is the same key, unshifted). Not in the KEYBOARD list.
 */
function isHelpKey(event) {
  return event.key === '?' || event.key === '/' || event.code === 'Slash';
}

// SPEC.md §4: 1–6 select, Tab cycle, Space end turn, Esc cancel, H hold,
// R toggle the patrol-route overlay, and the action keys. Once the mission is
// over only R still does anything.
function handleKey(event) {
  unlockSound();
  // The loading page (M17): any key opens the game once it is ready, and does nothing else.
  if (!opened) {
    event.preventDefault();
    if (loaded) openGame();
    return;
  }
  // A comic panel up (M52): any key puts it away, and does nothing else.
  if (comicPanel) {
    event.preventDefault();
    dismissComicPanel();
    return;
  }
  // The menu open (M48b): Esc shuts it, and does nothing else.
  if (!settingsPanel.hidden && event.key === 'Escape') {
    event.preventDefault();
    openSettings(false);
    return;
  }
  if ((event.key === 'm' || event.key === 'M') && !event.metaKey && !event.ctrlKey && !event.altKey) {
    toggleSound();
    return;
  }
  // Cmd-Z or Ctrl-Z undoes, as everywhere else; so does Z on its own.
  if ((event.metaKey || event.ctrlKey) && !event.altKey && (event.key === 'z' || event.key === 'Z') && !briefing && !dropShow && !flyShow) {
    event.preventDefault();
    undoLast();
    return;
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  // Any key puts the briefing away, and does nothing else — but Enter on the
  // exfil card, which goes out anyway.
  if (briefing) {
    event.preventDefault();
    if (briefing.kind === 'exfil' && event.key === 'Enter') return confirmExfil();
    if (briefing.kind === 'signal' && event.key === 'Enter') return confirmSignal();
    if (briefing.kind === 'boatGoes' && event.key === 'Enter') return confirmBoatGoes();
    if (briefing.kind === 'idleMen' && event.key === 'Enter') return confirmIdleEnd();
    if (briefing.kind === 'firstShot' && event.key === 'Enter') return confirmFirstShot();
    // Enter is a card's green button (M48b, the operator's): the one key that
    // goes on from a card that otherwise wants its button clicked.
    if (wantsItsButton() && event.key === 'Enter') return closeBriefing(true);
    // The arrows turn how to play's pages (M48i), and do nothing else.
    if (briefing.kind === 'help' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return turnHelpPage(helpPage + (event.key === 'ArrowRight' ? 1 : -1));
    // ? over a turn card swaps it for the orders (M17), as the button does.
    if (isHelpKey(event) && !['help', 'exfil', 'signal', 'boatGoes', 'idleMen', 'firstShot', 'contents'].includes(briefing.kind)) return openHelp();
    const picksMan = CARDS_CLICKED_THROUGH.has(briefing.kind) && (/^[1-9]$/.test(event.key) || event.key === 'Tab');
    closeBriefing();
    // A man's number, or Tab, puts a turn card away and picks him (M23), as a click on him does.
    if (!picksMan) return;
  }
  if (dropShow) {
    event.preventDefault();
    endDropShow();
    return;
  }
  // Enter is the lesson card's green NEXT, as it is a card's green button (M48b).
  if (event.key === 'Enter' && lessonView()?.next) {
    event.preventDefault();
    lessonNext();
    return;
  }
  if (flyShow) {
    event.preventDefault();
    endFlyShow();
    return;
  }
  if (bangTimer) {
    event.preventDefault();
    endBangHold();
    return;
  }
  if (isHelpKey(event)) {
    event.preventDefault();
    openHelp();
    return;
  }
  if (state.phase === 'drop') {
    handleDropKey(event);
    return;
  }
  if (state.outcome && event.key !== 'r' && event.key !== 'R') return;
  const key = event.key;

  // The time pencils open (M30): a number takes that many turns, C or Enter
  // the default, Esc backs out; any other key puts them away and does its own.
  const setter = selectedUnit(state);
  if (pencilsOpen(setter)) {
    // A number lifts that pencil out of the tin; Enter or C sets the one lifted (M31d).
    if (/^[0-9]$/.test(key)) {
      liftPencil(setter, Number(key));
      render();
      return;
    }
    if (key === 'Enter' || key === 'c' || key === 'C') {
      event.preventDefault();
      setCharge(setter, pencilLifted ?? undefined);
      render();
      return;
    }
    pencilsFor = null;
    pencilLifted = null;
    if (key === 'Escape') {
      render();
      return;
    }
  } else {
    pencilsFor = null;
  }

  if (key >= '1' && key <= '9') {
    const unit = state.units[Number(key) - 1];
    if (unit && onBoard(unit) && lessonStep() && !lessonAllows({ kind: 'select', unitId: unit.id })) return;
    if (unit && onBoard(unit)) {
      state = selectUnit(state, unit.id);
      render();
    }
    return;
  }

  switch (key) {
    case 'Tab': {
      event.preventDefault();
      const next = nextUnitId(state);
      if (next && lessonStep() && !lessonAllows({ kind: 'select', unitId: next })) return;
      if (next) state = selectUnit(state, next);
      break;
    }
    case ' ':
      event.preventDefault();
      endTurnNow();
      return;
    // Back to the whole board, where it can be zoomed.
    case 'f':
    case 'F':
      board.showWholeBoard(layers);
      return;
    case 'r':
    case 'R':
      state = toggleRoutes(state);
      break;
    case 'Escape':
      state = deselect(state);
      break;
    // M13: Hide is H, and Hold is gone — Tab moves on, and End turn ends it.
    case 'h':
    case 'H':
      handleAction('hide');
      return;
    case 's':
    case 'S':
      handleAction('suppress');
      return;
    case 'k':
    case 'K':
      handleAction('kill');
      return;
    case 'n':
    case 'N':
      handleAction('knife');
      return;
    case 't':
    case 'T':
      handleAction('stone');
      return;
    case 'z':
    case 'Z':
      undoLast();
      return;
    case 'a':
    case 'A':
      handleAction('stabilise');
      return;
    case 'p':
    case 'P':
      handleAction('pickUp');
      return;
    case 'u':
    case 'U':
      handleAction('pack');
      return;
    case 'b':
    case 'B':
      // One key for the boat (M49d): signal it before it is in, board it after.
      handleAction(rules.exfil.opensTurn && exfilOpen(state, rules) ? 'board' : 'signal');
      return;
    case 'c':
    case 'C':
      handleAction('charge');
      return;
    case 'x':
    case 'X':
      handleAction('cut');
      return;
    case 'w':
    case 'W':
      handleAction('swim');
      return;
    case 'e':
    case 'E':
      handleAction('pass');
      return;
    case 'd':
    case 'D':
      handleAction('diversion');
      return;
    default:
      return;
  }
  render();
}

// --- the loading page (M17) ------------------------------------------------------
// The spread stays hidden until its first draw is done and the supplied
// pictures are in, so nothing is seen being laid out (the operator: over the
// web the boxes under the map were drawn first, in the middle of the page,
// then jumped). Meanwhile a fuse burns down on the table as the files arrive.
// Ready, it asks for a key or a click, which opens the spread on the orders —
// and, being the player's first touch, lets the browser start the title music
// with them.
const LOADING = { maxWaitMs: 8000, switchWaitMs: 1500 };
const loadingPage = document.getElementById('loading');
let loadingDone = 0;
let loadingTotal = 0;
let loaded = false;
let opened = false;

function loadingProgress(promises) {
  loadingTotal += promises.length;
  showLoadingProgress();
  for (const promise of promises) {
    promise.finally(() => {
      loadingDone++;
      showLoadingProgress();
    });
  }
}

function showLoadingProgress() {
  const share = loaded ? 1 : loadingTotal ? loadingDone / loadingTotal : 0;
  loadingPage.style.setProperty('--loaded', share.toFixed(3));
}

function gameLoaded() {
  loaded = true;
  showLoadingProgress();
  document.documentElement.classList.add('loaded');
  loadingPage.addEventListener('click', openGame);
}

function openGame() {
  if (opened) return;
  opened = true;
  document.documentElement.classList.add('opened');
  // The playtest record's clock starts here, when the player clicks past the title, not at the page's loading.
  if (playtest) {
    playtest = newRecord(Date.now());
    if (briefing?.kind === 'contents') notePlay('contents');
    else notePlay('mission', mission.id);
  }
  loadingPage.setAttribute('aria-hidden', 'true');
  render();
}

// --- start ------------------------------------------------------------------

// Tells the failure reporter in index.html that the module did run, so it can
// tell "the browser would not run this" apart from "this threw".
window.dispatchEvent(new Event('night-drop-started'));

try {
  applyDocumentTheme();
  // The title painting first (M55): it is the opening page's, seen while the rest loads.
  const paintingLoaded = loadSuppliedTitlePainting();
  const paperLoaded = loadSuppliedPaper();
  const fontsLoaded = loadSuppliedFonts().then(() => document.documentElement.classList.add('fonts-ready'));
  loadingProgress([paintingLoaded, paperLoaded, fontsLoaded]);
  // The mission (M27): `?mission=` picks one, as `?seed=` picks a seed; its
  // files and patches are loaded here, before the level's go over them.
  missions = validateMissions(await loadJson('data/missions.json'));
  traits = validateTraits(await loadJson('data/traits.json'));
  // How to play's pages, the hand-placed labels and the build line: nice to
  // have, so none of them may stop the game. Everything else is its rules.
  help = await loadOptionalJson('data/help.json', { pages: [] }, (json) => (Array.isArray(json.pages) ? json : { pages: [] }));
  layout = await loadOptionalJson('data/layout.json', null, (json) => validateLayout(json, { missions: missions.missions.map((m) => m.id) }));
  version = await loadOptionalJson('data/version.json', null, (json) => json.version);
  renderVersion(document.getElementById('version'), version);

  // SPEC.md §1: a seed reproduces a playthrough. `?seed=N` replays one; with
  // none, the clock picks a fresh one. It is shown on the page either way,
  // with the difficulty, which `?difficulty=` picks the same way (§10).
  const seed = seedFromQuery(window.location.search) ?? freshSeed(Date.now());
  // The board's view (I1): `?skin=iso` or `?skin=paper`, paper by default and
  // always for `?layout`, which drags and paints on the paper board's drawing.
  if (!layoutFromQuery(window.location.search) && new URLSearchParams(window.location.search).get('skin') === 'iso') skinAsked = 'iso';
  const missionPictures = await loadMission(missionFromQuery(window.location.search, missions), seed);

  window.addEventListener('resize', () => {
    fitPage();
    // What is placed over the board by where a hex is (the tin) goes with it.
    if (currentView) render();
  });

  syncReportScroll = attachReportScroll(reportList, reportScroll, document.getElementById('report-up'), document.getElementById('report-down'));
  endTurnButton.addEventListener('click', handleEndTurn);
  undoButton.addEventListener('click', () => {
    undoButton.blur();
    undoLast();
  });
  comicPanelBox.addEventListener('click', dismissComicPanel);
  // The page beside a panel is covered by nothing, so a click there is the panel's
  // too, and does nothing else (ART-PLAY.md): End turn went through behind it.
  // But for the back page, whose two buttons stand beside the mission's last panel.
  window.addEventListener('click', (event) => {
    if (!comicPanel || comicPanelBox.contains(event.target) || resultsBox.contains(event.target)) return;
    event.stopPropagation();
    dismissComicPanel();
  }, true);
  attachPopup(undoButton, () => describeUndo(rules.undo.steps));
  diversionButton.addEventListener('click', () => {
    diversionButton.blur();
    handleAction('diversion');
  });
  // Before anything else hears them, so the click or key that sets a charge
  // puts the last note away and then lays its own.
  window.addEventListener('pointerdown', dropChargeNote, true);
  window.addEventListener('keydown', dropChargeNote, true);
  window.addEventListener('keydown', handleKey);
  // Browsers keep sound off until the page has been pressed or clicked.
  window.addEventListener('pointerdown', unlockSound);
  // `?sound=off` starts the game muted (M22, the operator's: a test run in
  // the browser played the music over their work). M still turns it on.
  if (new URLSearchParams(window.location.search).get('sound') === 'off') setMuted(true);
  soundToggle.addEventListener('click', () => {
    soundToggle.blur();
    toggleSound();
  });
  renderSoundToggle(soundToggle, isMuted());
  tipsToggleButton.addEventListener('click', () => {
    tipsToggleButton.blur();
    setTips(!tipsOn);
  });
  renderTipsToggle(tipsToggleButton, tipsOn);
  viewToggleButton.addEventListener('click', () => {
    viewToggleButton.blur();
    switchSkin(skinChoice().iso ? 'paper' : 'iso');
  });
  renderSkinToggle();
  musicToggleButton.addEventListener('click', () => {
    musicToggleButton.blur();
    musicOff = !musicOff;
    renderMusicToggle(musicToggleButton, !musicOff);
    // The orders' own Music off box is laid again to match.
    render();
  });
  renderMusicToggle(musicToggleButton, !musicOff);
  // The menu (M48b): the gear opens and shuts it; Esc, CLOSE or a click
  // anywhere else shuts it.
  settingsOpenButton.addEventListener('click', () => {
    settingsOpenButton.blur();
    openSettings(settingsPanel.hidden);
  });
  settingsCloseButton.addEventListener('click', () => openSettings(false));
  window.addEventListener('pointerdown', (event) => {
    if (!settingsPanel.hidden && !settingsPanel.contains(event.target) && !settingsOpenButton.contains(event.target)) openSettings(false);
  }, true);
  restartButton.addEventListener('click', handleRestartClick);
  renderRestart(restartButton, false);
  contentsBackButton.addEventListener('click', handleContentsBackClick);
  renderContentsBack(contentsBackButton, false);
  // The page waits for the mission's pictures (M17), so it opens whole
  // rather than filling in bit by bit; never for long, as a slow file is not
  // worth a page that will not open. Whatever is late fills in as it arrives.
  const pictures = [paperLoaded, ...missionPictures];
  const picturesWaited = Promise.race([Promise.all(pictures), new Promise((resolve) => setTimeout(resolve, LOADING.maxWaitMs))]);
  // Sound files dropped into assets/audio replace the placeholders
  // (ART-ASSETS.md §9). After the pictures: nothing can sound before the first
  // click, and on a slow line the music must not hold up the page.
  loadSuppliedSounds(picturesWaited);
  renderGutter(gutterNote);
  renderKeys(keysTab);
  attachPopup(helpTab, () => titled('HOW TO PLAY [?]', 'The orders, how to play and how to read a counter, at any time.'));
  helpTab.addEventListener('click', () => {
    helpTab.blur();
    openHelp();
  });
  attachPopup(alertBox, () => describeAlertStates(currentView.alert));
  attachPopup(diversionButton, () => describeDiversion(rules.diversion.uses));
  // The contents page opens before anything else (M27), on the bare table
  // (M48), then the orders (SPEC.md §11), with the title music over both. A mission named
  // in the address goes straight to its orders.
  briefing = { kind: missionFromQuery(window.location.search, missions) ? 'orders' : 'contents', opening: true };
  briefingBackdrop.addEventListener('click', () => closeBriefing());
  briefingBackdrop.parentElement.addEventListener('click', clickThroughCard, true);
  loadingProgress(pictures);
  // Speech bubbles are measured in the face they are set in: wait for it,
  // but not for ever on a line that has stalled.
  await Promise.race([fontsLoaded, new Promise((resolve) => setTimeout(resolve, LOADING.maxWaitMs))]);
  render();
  // The layout tool (M48k): `?layout` lets the operator drag what they place by hand.
  if (layoutFromQuery(window.location.search)) {
    const loaded = layout;
    startLayoutTool({
      layout: () => layout, original: loaded, onChange: (next) => { layout = next; render(); }, hexSize: map.hexSize, missionId: () => mission.id,
      // The terrain painter (M59c): the map as painted, its rows as the file has them, and a paint.
      ground: () => ({ map: rawMap, fileRows, file: mission.map }), onPaint: repaint,
    });
  }
  // The playtest record (M49): COPY RECORD in the corner gives it as plain lines.
  if (playtest) startPlaytestPanel(() => recordText(playtest, { build: version, now: Date.now() }));
  await picturesWaited;
  gameLoaded();

  // The board is up. The failure reporter in index.html stops attributing
  // stray page errors — extensions throw plenty — to the game's startup.
  window.dispatchEvent(new Event('night-drop-ready'));
} catch (error) {
  readout.textContent = '';
  renderError(errorBox, error);
  // Nothing to wait for: show what did draw, under the error.
  document.documentElement.classList.add('opened');
}
