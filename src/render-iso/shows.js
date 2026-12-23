// What flies over the isometric board (ART-ISO.md, Shows): the Dakota on its
// drop run, the men coming down under their canopies, the RAF's pass over the
// garrison, and the faint aircraft on each run before one is picked. When and
// where is the paper board's own timeline (render/board.js), so both boards
// show the same thing at the same moment; only the height is this board's.
//
// Each show is given to the board as a `moving` entry, { since, ms, put }: put
// is called each frame with the milliseconds gone by. Display only.

import { dropTimeline } from '../render/board.js';
import { DROP_GHOST, DROP_SHOW } from '../render/theme.js';
import { HEX } from './camera.js';
import { aircraft, canopy } from './kit.js';

const HIGH = 9; // metres up it flies: high enough to clear the trees, low enough to read as over its line
const EMERGE = 0.05; // of its flight, coming up out of the dark

/** A point of the paper board, in its pixels, on the ground here. */
function onGround(layers, p) {
  const middle = layers.board.ground(0, 0), scale = HEX / layers.map.hexSize;
  return { x: middle.x + p.x * scale, z: middle.z + p.y * scale };
}

/** Sets `plane` the share `k` along a flight; past 1 it flies on, out of the picture. */
function flight(layers, plane, { start, end }) {
  const a = onGround(layers, start), b = onGround(layers, end);
  plane.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
  return (k) => plane.position.set(a.x + (b.x - a.x) * k, HIGH, a.z + (b.z - a.z) * k);
}

/** The aircraft's pass, for the drop or the RAF's call. */
export function flyPast(layers, timeline, since) {
  const plane = aircraft();
  const along = flight(layers, plane, timeline);
  layers.sky.add(plane);
  layers.moving.push({
    since, ms: timeline.length,
    put: (elapsed) => {
      const k = elapsed / DROP_SHOW.flightMs;
      along(k);
      plane.strength(elapsed >= timeline.length ? 0 : Math.min(1, k / EMERGE));
    },
  });
}

/** The stick coming down, each man from under the aircraft to the hex the rules have already put him on. */
export function flyDrop(layers, show, timeline) {
  flyPast(layers, timeline, show.since);
  const lands = new Map(show.jumps.map((j) => [j.unitId, layers.board.ground(j.land.q, j.land.r)]));
  for (const [id, t] of timeline.byUnit) {
    const chute = canopy();
    const from = onGround(layers, t.from), to = lands.get(id);
    layers.sky.add(chute);
    layers.moving.push({
      since: show.since, ms: t.landAt + DROP_SHOW.collapseMs,
      put: (elapsed) => {
        const open = Math.min(1, (elapsed - t.jumpAt) / DROP_SHOW.openMs);
        const fall = Math.min(1, Math.max(0, (elapsed - t.jumpAt - DROP_SHOW.openMs) / DROP_SHOW.driftMs));
        const down = Math.max(0, (elapsed - t.landAt) / DROP_SHOW.collapseMs);
        chute.visible = open > 0 && down < 1;
        chute.position.set(from.x + (to.x - from.x) * fall, HIGH - 1 + (to.y - HIGH + 1) * fall, from.z + (to.z - from.z) * fall);
        const wide = chute.size * (0.3 + 0.7 * open);
        chute.dome.scale.set(wide, Math.max(0.05, wide * (1 - down)), wide);
        chute.dome.position.y = chute.high * (1 - down) + 0.1;
        chute.man.visible = down === 0;
      },
    });
  }
}

/** Until a run is picked: a faint aircraft flying each run's line again and again, one after another (ART-PLAY.md, Before the drop). */
export function flyGhosts(layers, runs) {
  const period = DROP_GHOST.flightMs + DROP_GHOST.gapMs;
  runs.forEach((run, i) => {
    const plane = aircraft({ ghost: true });
    const along = flight(layers, plane, dropTimeline(layers.map, { from: run.from, to: run.to, jumps: [] }));
    layers.sky.add(plane);
    layers.moving.push({
      since: 0, ms: Infinity,
      put: (elapsed) => {
        const k = ((elapsed + (i * period) / runs.length) % period) / DROP_GHOST.flightMs;
        along(k);
        plane.strength(k >= 1 ? 0 : Math.min(1, k / 0.08, (1 - k) / 0.08));
      },
    });
  });
}
