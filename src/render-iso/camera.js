// The isometric board's camera, and the only place that knows how a hex lands
// on the screen (ART-ISO.md, The camera). Everything is placed through
// `toSheet` and read back through `hexAt`, so perspective or orthographic,
// steep or shallow, is a setting in data/iso/camera.json and nothing else.
//
// The world is in metres: x east, y up, z south, a hex 3 m from centre to
// corner, with the board's middle at the origin. The sheet is the transparent
// SVG over the 3D picture, in the paper board's own units, so what is drawn on
// it comes out the size it is on paper.

import * as THREE from '../../vendor/three.module.min.js';
import { axialToPixel } from '../hex.js';
import { forEachCell, isInPlay } from '../map.js';

export const HEX = 3; // metres, centre to corner

/** Where hex (q, r)'s centre is on the ground, in metres, before the board is centred. */
function flat(q, r) {
  const p = axialToPixel(q, r, HEX);
  return { x: p.x, z: p.y };
}

/** Whether (dx, dz) from its centre is inside a pointy-top hex of radius `size`. */
export function insideHex(dx, dz, size = HEX) {
  const x = Math.abs(dx), z = Math.abs(dz);
  return x <= (size * Math.sqrt(3)) / 2 + 1e-9 && z <= size - x / Math.sqrt(3) + 1e-9;
}

/**
 * The camera for a map, framed so every in-play hex shows.
 *
 * @param {object} map
 * @param {object} setting data/iso/camera.json
 * @param {{width:number, height:number}} sheet the sheet's size, in its own units; `reframe` changes it in place
 * @param {(q:number, r:number) => number} heightAt a hex's ground, in metres
 * @param {(x:number, z:number) => number} surface the ground anywhere, where it rolls; left out, each hex is level
 */
export function createView(map, setting, sheet, heightAt, surface = null) {
  const cells = [];
  forEachCell(map, (q, r) => { if (isInPlay(map, q, r)) cells.push({ q, r, ...flat(q, r) }); });
  const mid = (key) => (Math.min(...cells.map((c) => c[key])) + Math.max(...cells.map((c) => c[key]))) / 2;
  const centre = { x: mid('x'), z: mid('z') };
  for (const c of cells) {
    c.x -= centre.x;
    c.z -= centre.z;
    c.y = surface ? surface(c.x, c.z) : heightAt(c.q, c.r);
  }

  const ortho = setting.projection === 'orthographic';
  const camera = ortho
    ? new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 900)
    : new THREE.PerspectiveCamera(20, 1, 1, 900);
  const tilt = (setting.elevation * Math.PI) / 180;
  const place = (distance, aimZ) => {
    if (ortho) camera.zoom = 1 / distance;
    const back = ortho ? 300 : distance;
    camera.position.set(0, back * Math.sin(tilt), aimZ + back * Math.cos(tilt));
    camera.lookAt(0, 0, aimZ);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  };
  const corners = cells.flatMap((c) => [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dz]) => new THREE.Vector3(c.x + (dx * HEX * Math.sqrt(3)) / 2, c.y, c.z + dz * HEX)));
  const point = new THREE.Vector3();
  const extent = () => {
    const box = { side: 0, top: -Infinity, bottom: Infinity };
    for (const corner of corners) {
      point.copy(corner).project(camera);
      box.side = Math.max(box.side, Math.abs(point.x));
      box.top = Math.max(box.top, point.y);
      box.bottom = Math.min(box.bottom, point.y);
    }
    return box;
  };
  // As near as it can come with the whole board in frame, its middle between
  // the room kept at the head and at the foot.
  const middle = setting.foot - setting.head; // in -1 to 1, up
  const tall = 2 - 2 * (setting.head + setting.foot);
  const frame = () => {
    const aspect = sheet.width / sheet.height;
    if (ortho) Object.assign(camera, { top: 1 / aspect, bottom: -1 / aspect });
    else Object.assign(camera, { aspect, fov: (2 * Math.atan(18 / setting.lens / aspect) * 180) / Math.PI });
    let distance = 100, aimZ = 0;
    for (let i = 0; i < 60; i++) {
      place(distance, aimZ);
      const box = extent();
      distance *= Math.max(box.side / setting.fill, (box.top - box.bottom) / tall);
      const up = (box.top + box.bottom) / 2 - middle;
      aimZ -= up * distance * (ortho ? 1 / aspect : 18 / setting.lens / aspect) / Math.sin(tilt);
    }
    place(distance, aimZ);
  };
  frame();

  const toSheet = (x, y, z) => {
    point.set(x, y, z).project(camera);
    return { x: ((point.x + 1) / 2) * sheet.width, y: ((1 - point.y) / 2) * sheet.height };
  };
  const byKey = new Map(cells.map((c) => [`${c.q},${c.r}`, c]));
  const ray = new THREE.Raycaster();

  // What is shown of the sheet: all of it, or a window on it when zoomed in
  // (ART-ISO.md, The camera). Only the picture taken changes: `camera`, and all
  // that is placed or read back by it, stays the whole board's.
  const shown = camera.clone();
  let window = { x: 0, y: 0, width: sheet.width, height: sheet.height };

  return {
    camera,
    shown,
    cells,
    rolls: Boolean(surface),
    get window() { return window; },
    get zoom() { return sheet.width / window.width; },
    /** Show the sheet `zoom` times as big, with its point (x, y) at the share (ax, ay) of the frame; never past the sheet's edges. */
    look(zoom, x, y, ax = 0.5, ay = 0.5) {
      const z = Math.min(setting.zoom, Math.max(1, zoom));
      const width = sheet.width / z, height = sheet.height / z;
      window = {
        x: Math.min(sheet.width - width, Math.max(0, x - ax * width)),
        y: Math.min(sheet.height - height, Math.max(0, y - ay * height)),
        width, height,
      };
      if (z === 1) shown.clearViewOffset();
      else shown.setViewOffset(sheet.width, sheet.height, window.x, window.y, width, height);
      shown.updateProjectionMatrix();
    },
    /** The sheet has another shape: the map framed again in it, as near as it was looked at, about the same part. */
    reframe({ width, height }) {
      const { zoom } = this, x = (window.x + window.width / 2) / sheet.width, y = (window.y + window.height / 2) / sheet.height;
      Object.assign(sheet, { width, height });
      frame();
      const layers = shown.layers.mask; // what it is let see is not the camera's to copy
      shown.copy(camera);
      shown.layers.mask = layers;
      this.look(zoom, x * width, y * height);
    },
    /** Which hexes something `high` metres tall in hex (q, r) stands before, itself among them: what is seen past it, from the camera. */
    hiddenBy(q, r, high) {
      const own = this.ground(q, r);
      return cells.filter((c) => {
        if (Math.abs(c.x - own.x) > 2 * HEX) return false;
        for (const [dx, dz] of [[0, 0], [0, -HEX / 2], [0, HEX / 2], [-HEX / 2, 0], [HEX / 2, 0]]) {
          for (let up = 0; up < high; up += 0.5) {
            // From the ground there toward the eye, `up` metres higher.
            const away = up / Math.tan(tilt);
            if (insideHex(c.x + dx - own.x, c.z + dz + away - own.z, HEX * 0.9)) return true;
          }
        }
        return false;
      }).map((c) => `${c.q},${c.r}`);
    },
    /** Hex (q, r)'s centre on the ground, in metres, for any hex, on the board or past it. */
    ground(q, r) {
      const p = flat(q, r);
      return { x: p.x - centre.x, y: byKey.get(`${q},${r}`)?.y ?? heightAt(Math.round(q), Math.round(r)), z: p.z - centre.z };
    },
    toSheet,
    /** How high the ground is `dx`, `dz` metres from a hex's middle `g`. */
    lie: (g, dx, dz) => (surface ? surface(g.x + dx, g.z + dz) : g.y),
    /** A point of the ground in hex (q, r), (dx, dz) metres from its middle, on the sheet. */
    onSheet(q, r, dx = 0, dz = 0) {
      const g = this.ground(q, r);
      // A hair inside its own side, so a corner by a deck or a bank is this hex's.
      return toSheet(g.x + dx, dx || dz ? this.lie(g, dx * 0.97, dz * 0.97) : g.y, g.z + dz);
    },
    /** Hex (q, r)'s centre on the sheet, with how wide a hex is drawn there. */
    hexOnSheet(q, r) {
      const g = this.ground(q, r);
      const half = (HEX * Math.sqrt(3)) / 2;
      const at = toSheet(g.x, g.y, g.z);
      return { ...at, width: toSheet(g.x + half, g.y, g.z).x - toSheet(g.x - half, g.y, g.z).x };
    },
    /**
     * The in-play hex whose ground is under a point of the sheet, or null. By
     * the ground alone, never by a model standing on it (ART-ISO.md): of the
     * hexes the line of sight crosses, the nearest to the eye. A bank between
     * a low hex and a high one belongs to the high one.
     */
    hexAt(x, y) {
      ray.setFromCamera({ x: (x / sheet.width) * 2 - 1, y: 1 - (y / sheet.height) * 2 }, camera);
      const { origin: o, direction: d } = ray.ray;
      let best = null, nearest = Infinity;
      if (surface) {
        // Down the line of sight until it meets the ground, then back to where it did.
        const at = (t) => o.y + d.y * t - surface(o.x + d.x * t, o.z + d.z * t);
        let t = (4 - o.y) / d.y;
        const end = (-3 - o.y) / d.y, on = 0.25 / -d.y;
        while (t < end && at(t) > 0) t += on;
        for (let lo = t - on, k = 0; k < 8; k++) { const half = (lo + t) / 2; if (at(half) > 0) lo = half; else t = half; }
        const x_ = o.x + d.x * t, z_ = o.z + d.z * t, hit = cells.find((c) => insideHex(x_ - c.x, z_ - c.z));
        return hit ? { q: hit.q, r: hit.r } : null;
      }
      for (const c of cells) {
        const t = (c.y - o.y) / d.y;
        if (t >= nearest || t <= 0) continue;
        if (insideHex(o.x + d.x * t - c.x, o.z + d.z * t - c.z)) { best = c; nearest = t; }
      }
      if (best) return { q: best.q, r: best.r };
      // Down a bank's face: the high hex whose foot it is.
      for (const c of cells) {
        for (let drop = 0.25; drop <= 4; drop += 0.25) {
          const t = (c.y - drop - o.y) / d.y;
          if (t < nearest && insideHex(o.x + d.x * t - c.x, o.z + d.z * t - c.z)) { best = c; nearest = t; }
        }
      }
      return best && { q: best.q, r: best.r };
    },
  };
}
