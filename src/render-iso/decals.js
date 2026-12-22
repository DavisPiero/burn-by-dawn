// Colour laid on the isometric board's ground (ART-ISO.md, How the overlays
// read): the move range, the torchlight, a blast's ground. Flat and unlit, so
// a red hex is the same red at any hour, over the terrain and under all that
// stands on it. Outlines, lines and lettering are the sheet's, where nothing
// can hide them.

import * as THREE from '../../vendor/three.module.min.js';
import { HEX } from './camera.js';
import { PLAIN } from './kit.js';

const LIFT = 0.05; // off the ground, so it is not lost in it
const SPLIT = 7; // a hex on rolling ground is laid in pieces, this many to a side

/** A hex's six triangles as corners [x, y, z, ...], or many small ones that follow the ground where it rolls. */
export function drape(view, q, r, lift) {
  const g = view.ground(q, r);
  view.draped ??= new Map();
  const key = `${q},${r}/${lift}`;
  if (view.draped.has(key)) return view.draped.get(key);
  const at = [], n = view.rolls ? SPLIT : 1;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + Math.PI / 6, b = a + Math.PI / 3;
    const [ax, az, bx, bz] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)].map((v) => (v * HEX) / n);
    // Its point u along one side and v along the other, from the middle; what is just at the rim lies as this hex does.
    const put = (u, v) => { const dx = ax * u + bx * v, dz = az * u + bz * v; at.push(g.x + dx, (n > 1 ? view.lie(g, dx * 0.985, dz * 0.985) : g.y) + lift, g.z + dz); };
    for (let u = 0; u < n; u++) {
      for (let v = 0; u + v < n; v++) {
        put(u, v); put(u, v + 1); put(u + 1, v);
        if (u + v < n - 1) { put(u + 1, v); put(u, v + 1); put(u + 1, v + 1); }
      }
    }
  }
  view.draped.set(key, at);
  return at;
}
const materials = new Map();

function materialFor(colour, opacity) {
  const key = `${colour}/${opacity}`;
  if (!materials.has(key)) {
    materials.set(key, new THREE.MeshBasicMaterial({ color: colour, opacity, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: PLAIN ? -2 : -12 }));
  }
  return materials.get(key);
}

export class Decals {
  constructor(view) {
    this.view = view;
    this.group = new THREE.Group();
  }

  clear() {
    for (const mesh of this.group.children) mesh.geometry.dispose();
    this.group.clear();
  }

  /** `colour` over each hex, the later fill over the earlier. */
  fill(hexes, colour, opacity) {
    const at = [];
    for (const { q, r } of hexes) {
      for (const v of drape(this.view, q, r, LIFT)) at.push(v);
    }
    if (!at.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    const mesh = new THREE.Mesh(geometry, materialFor(colour, opacity));
    mesh.renderOrder = 1 + this.group.children.length;
    this.group.add(mesh);
  }
}
