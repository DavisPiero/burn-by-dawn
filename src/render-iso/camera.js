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
 * @param {{width:number, height:number}} sheet the sheet's size, in its own units
 * @param {(q:number, r:number) => number} heightAt a hex's ground, in metres
 */
export function createView(map, setting, sheet, heightAt) {
  const cells = [];
  forEachCell(map, (q, r) => { if (isInPlay(map, q, r)) cells.push({ q, r, ...flat(q, r) }); });
  const mid = (key) => (Math.min(...cells.map((c) => c[key])) + Math.max(...cells.map((c) => c[key]))) / 2;
  const centre = { x: mid('x'), z: mid('z') };
  for (const c of cells) {
    c.x -= centre.x;
    c.z -= centre.z;
    c.y = heightAt(c.q, c.r);
  }

  const aspect = sheet.width / sheet.height;
  const ortho = setting.projection === 'orthographic';
  const camera = ortho
    ? new THREE.OrthographicCamera(-1, 1, 1 / aspect, -1 / aspect, 1, 900)
    : new THREE.PerspectiveCamera((2 * Math.atan(18 / setting.lens / aspect) * 180) / Math.PI, aspect, 1, 900);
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
  let distance = 100, aimZ = 0;
  for (let i = 0; i < 60; i++) {
    place(distance, aimZ);
    const box = extent();
    distance *= Math.max(box.side / setting.fill, (box.top - box.bottom) / tall);
    const up = (box.top + box.bottom) / 2 - middle;
    aimZ -= up * distance * (ortho ? 1 / aspect : 18 / setting.lens / aspect) / Math.sin(tilt);
  }
  place(distance, aimZ);

  const toSheet = (x, y, z) => {
    point.set(x, y, z).project(camera);
    return { x: ((point.x + 1) / 2) * sheet.width, y: ((1 - point.y) / 2) * sheet.height };
  };
  const byKey = new Map(cells.map((c) => [`${c.q},${c.r}`, c]));
  const ray = new THREE.Raycaster();

  return {
    camera,
    cells,
    /** Hex (q, r)'s centre on the ground, in metres, for any hex, on the board or past it. */
    ground(q, r) {
      const p = flat(q, r);
      return { x: p.x - centre.x, y: byKey.get(`${q},${r}`)?.y ?? heightAt(Math.round(q), Math.round(r)), z: p.z - centre.z };
    },
    toSheet,
    /** A point of the ground in hex (q, r), (dx, dz) metres from its middle, on the sheet. */
    onSheet(q, r, dx = 0, dz = 0) {
      const g = this.ground(q, r);
      return toSheet(g.x + dx, g.y, g.z + dz);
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
