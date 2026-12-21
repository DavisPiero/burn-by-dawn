// The counters, ours and the garrison's, and the few helpers they are drawn
// with: moved out of board.js in I2, unchanged, so the paper board and the
// isometric board (src/render-iso/) wear the same faces and neither can drift.
// Reads state, decides nothing (CLAUDE.md rule 7); art by sprite id (rule 8).

import { NEIGHBOR_DIRS, axialToPixel } from '../hex.js';
import { COUNTER, ENEMY, MARKER, SUPPRESSED, TARGET, TYPE, counterFrameId, enemySymbolId, portraitId, roleSymbolId } from './theme.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function el(name, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  for (const child of children) node.appendChild(child);
  return node;
}

export function text(content, attrs) {
  const node = el('text', {
    'text-anchor': 'middle',
    'dominant-baseline': 'middle',
    'font-family': TYPE.typewriter,
    'pointer-events': 'none',
    ...attrs,
  });
  node.textContent = content;
  return node;
}

export function marker(id, x, y, size = MARKER.size) {
  return el('use', { href: `#${id}`, x, y, width: size, height: size });
}

/**
 * Counters are drawn in their 56-unit sprite space (ART-ASSETS.md §3) and
 * printed at COUNTER.drawn on the board, centred on the hex.
 */
export function counterPlace(center) {
  const half = COUNTER.drawn / 2;
  return `translate(${center.x - half}, ${center.y - half}) scale(${COUNTER.drawn / COUNTER.size})`;
}

/** One of our counters, on its hex, or centred on `center` where the board places it itself (the iso board). */
export function drawCounter(unit, number, map, isSelected, center = axialToPixel(unit.q, unit.r, map.hexSize)) {
  const size = COUNTER.size;
  const group = el('g', { transform: counterPlace(center) });
  // A man with no AP left is done for the turn: his die-cut edge goes grey.
  if (unit.ap === 0) group.style.setProperty('--counter-edge', COUNTER.spentEdge);
  // A hidden man is printed faint, the counter and its shadow as one; the
  // marks added to `group` after it stay at full strength (M21: the hidden
  // mark faded with him and was hard to see).
  const print = el('g', { opacity: unit.hidden ? MARKER.hiddenOpacity : 1 });
  group.appendChild(print);
  const body = el('g', {});
  print.appendChild(body);

  print.insertBefore(el('use', { href: '#counter-shadow', width: size, height: size }), body);
  body.appendChild(el('use', { href: `#${counterFrameId(unit)}`, width: size, height: size }));
  body.appendChild(el('use', {
    href: `#${portraitId(unit.id, 'chip')}`, x: COUNTER.chip.x, y: COUNTER.chip.y, width: COUNTER.chip.size, height: COUNTER.chip.size,
  }));
  body.appendChild(el('use', {
    href: `#${roleSymbolId(unit.role)}`, x: COUNTER.role.x, y: COUNTER.role.y, width: COUNTER.role.size, height: COUNTER.role.size,
  }));

  // Roster number, boxed off at the left of the name strip.
  body.appendChild(el('rect', {
    x: 1, y: 38, width: COUNTER.nameBoxLeft - 1, height: 15,
    fill: COUNTER.numberFill, 'fill-opacity': 0.85,
  }));
  body.appendChild(text(String(number), {
    x: COUNTER.nameBoxLeft / 2, y: 46.5,
    'font-size': COUNTER.nameSize, 'font-weight': 'bold', fill: COUNTER.numberText,
  }));

  // Scaled as whole type, never stretched: a long name comes out smaller, not
  // condensed, so lettering keeps the same proportions on every counter.
  const room = COUNTER.nameBoxRight - COUNTER.nameBoxLeft;
  const fitted = room / Math.max(1, unit.shortName.length * COUNTER.nameAspect);
  body.appendChild(text(unit.shortName, {
    x: (COUNTER.nameBoxLeft + COUNTER.nameBoxRight) / 2, y: 46.5,
    'font-size': Math.min(COUNTER.nameSize, fitted).toFixed(2),
    'font-weight': 'bold', fill: COUNTER.nameFill,
  }));

  // A charge he carries (M15): an orange dot each, down the left under his
  // role, in the colour of what it does, ringed in paper to stand off the
  // green. The leader's sit on his rank flash, in the same place as every
  // other man's (M16, the operator's: beside it they read as something else).
  const dots = COUNTER.chargeDots;
  for (let i = 0; i < unit.charges; i++) {
    const at = { cx: dots.x, cy: dots.y + i * dots.pitch };
    body.appendChild(el('circle', { ...at, r: dots.radius + 1.1, fill: COUNTER.apFill }));
    body.appendChild(el('circle', { ...at, r: dots.radius, fill: dots.fill, stroke: COUNTER.apDots.stroke, 'stroke-width': 0.8 }));
  }

  // AP as dots top right (M13): one per point of this turn's pool, filled for
  // what he has left, hollow for what he has spent — the number by his name is
  // his roster number, and two numbers on one counter confused players.
  // The leader's orders are the last dots, in leader blue (M14), so they are
  // the first spent.
  const pool = Math.max(unit.apMax, unit.ap);
  const orders = pool - (unit.commandBonus ?? 0);
  for (let i = 0; i < pool; i++) {
    const col = i % COUNTER.apDots.columns, row = Math.floor(i / COUNTER.apDots.columns);
    const left = i < unit.ap;
    const fill = i >= orders ? COUNTER.apOrdersFill : COUNTER.apFill;
    body.appendChild(el('circle', {
      cx: COUNTER.apDots.x + col * COUNTER.apDots.pitch, cy: COUNTER.apDots.y + row * COUNTER.apDots.pitch, r: COUNTER.apDots.radius,
      fill: left ? fill : 'none', stroke: left ? COUNTER.apDots.stroke : fill,
      'stroke-width': left ? 0.8 : 1, opacity: left ? 1 : COUNTER.apSpentOpacity,
    }));
  }

  if (isSelected) {
    body.appendChild(el('rect', {
      x: -2, y: -2, width: size, height: size, rx: 7,
      fill: 'none',
      stroke: COUNTER.selectedStroke,
      'stroke-width': COUNTER.selectedStrokeWidth,
    }));
  }

  return group;
}

// Enemy counters: frame, type, a strip naming the type, and a wedge outside
// the counter pointing the way it faces. The iso board gives its own `center`.
export function drawEnemy(enemy, map, isHovered, hears, nextFacing = null, { center = axialToPixel(enemy.q, enemy.r, map.hexSize) } = {}) {
  const size = COUNTER.size;
  const group = el('g', { transform: counterPlace(center) });

  const wedge = (facing, attrs) => {
    const d = NEIGHBOR_DIRS[facing];
    const toward = axialToPixel(d.q, d.r, 1);
    const len = Math.hypot(toward.x, toward.y);
    const ux = toward.x / len, uy = toward.y / len;
    const tip = { x: size / 2 + ux * (ENEMY.facingDistance + ENEMY.facingSize), y: size / 2 + uy * (ENEMY.facingDistance + ENEMY.facingSize) };
    const base = { x: size / 2 + ux * ENEMY.facingDistance, y: size / 2 + uy * ENEMY.facingDistance };
    const w = ENEMY.facingSize;
    return el('polygon', { points: `${tip.x},${tip.y} ${base.x - uy * w},${base.y + ux * w} ${base.x + uy * w},${base.y - ux * w}`, ...attrs });
  };
  // Which way it will face next turn, if that is not the way it faces now
  // (M13b): a hollow dashed wedge beside the solid one.
  if (nextFacing != null && nextFacing !== enemy.facing) {
    group.appendChild(wedge(nextFacing, { fill: ENEMY.nextFill, stroke: ENEMY.facingFill, 'stroke-width': 1.5, 'stroke-dasharray': '2.5 1.5' }));
  }
  group.appendChild(wedge(enemy.facing, { fill: ENEMY.facingFill, stroke: ENEMY.facingStroke, 'stroke-width': 1.5 }));

  const body = el('g', {});
  group.appendChild(body);
  group.insertBefore(el('use', { href: '#counter-shadow', width: size, height: size }), body);
  body.appendChild(el('use', { href: '#counter-frame-enemy', width: size, height: size }));
  body.appendChild(el('use', { href: `#${enemySymbolId(enemy.type)}`, width: size, height: size }));

  const label = (enemy.counterLabel ?? enemy.typeLabel).toUpperCase();
  const room = ENEMY.labelBoxRight - ENEMY.labelBoxLeft;
  const fitted = room / Math.max(1, label.length * COUNTER.nameAspect);
  body.appendChild(text(label, {
    x: (ENEMY.labelBoxLeft + ENEMY.labelBoxRight) / 2, y: 45.5,
    'font-size': Math.min(ENEMY.labelSize, fitted).toFixed(2), 'font-weight': 'bold', fill: ENEMY.labelFill,
  }));

  // Suppressed (M13: players could not tell): the counter printed faint, as
  // if pressed flat, with a red band across it saying so.
  if (enemy.suppressed) {
    body.appendChild(el('rect', { x: 0, y: 0, width: size - 4, height: size - 4, rx: 7, fill: SUPPRESSED.fade, 'fill-opacity': SUPPRESSED.fadeOpacity }));
    const band = el('g', { transform: `rotate(${SUPPRESSED.bandRotate} ${size / 2} ${size / 2})` });
    band.appendChild(el('rect', {
      x: -6, y: size / 2 - SUPPRESSED.bandHeight / 2, width: size + 8, height: SUPPRESSED.bandHeight,
      fill: SUPPRESSED.band, stroke: SUPPRESSED.bandStroke, 'stroke-width': 1.5,
    }));
    band.appendChild(text('SUPPRESSED', {
      x: size / 2 + 1, y: size / 2 + 0.5, 'font-size': SUPPRESSED.textSize, 'font-weight': 'bold', 'letter-spacing': 0.5, fill: SUPPRESSED.text,
    }));
    body.appendChild(band);
  }

  if (isHovered) hoverRing(group);
  if (hears) {
    group.appendChild(el('circle', {
      cx: size / 2, cy: size / 2, r: size / 2 + 6,
      fill: 'none', stroke: TARGET.hearsStroke, 'stroke-width': TARGET.hearsWidth, 'stroke-dasharray': '4 3',
    }));
  }
  return group;
}

/**
 * A counter under the mouse: dashed, not the selected man's solid frame,
 * looked at, not picked (M22 for an enemy, M23 for our men too).
 */
export function hoverRing(group) {
  const size = COUNTER.size;
  const g = ENEMY.hoverGap;
  const ring = { x: -2 - g, y: -2 - g, width: size + 2 * g, height: size + 2 * g, rx: 9 + g, fill: 'none', 'pointer-events': 'none' };
  group.appendChild(el('rect', { ...ring, stroke: ENEMY.hoverCasing, 'stroke-width': ENEMY.hoverCasingWidth, opacity: 0.85 }));
  group.appendChild(el('rect', { ...ring, stroke: ENEMY.hoverStroke, 'stroke-width': ENEMY.hoverWidth, 'stroke-dasharray': ENEMY.hoverDash, 'stroke-linecap': 'round' }));
}

// A man the action being aimed can go to (M26d): a ring in the targets' blue.
export function targetRing(group) {
  const size = COUNTER.size;
  const ring = { cx: size / 2 - 2, cy: size / 2 - 2, r: size / 2 + TARGET.manGap, fill: 'none', 'pointer-events': 'none' };
  group.appendChild(el('circle', { ...ring, stroke: TARGET.casing, 'stroke-width': TARGET.casingWidth }));
  group.appendChild(el('circle', { ...ring, stroke: TARGET.stroke, 'stroke-width': TARGET.width }));
}
