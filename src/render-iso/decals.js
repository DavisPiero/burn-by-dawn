// Colour laid on the isometric board's ground (ART-ISO.md, How the overlays
// read): the move range, the torchlight, a blast's ground. Flat and unlit, so
// a red hex is the same red at any hour, over the terrain and under all that
// stands on it. Outlines, lines and lettering are the sheet's, where nothing
// can hide them.

import * as THREE from '../../vendor/three.module.min.js';
import { HEX } from './camera.js';

const LIFT = 0.05; // off the ground, so it is not lost in it
const materials = new Map();

function materialFor(colour, opacity) {
  const key = `${colour}/${opacity}`;
  if (!materials.has(key)) {
    materials.set(key, new THREE.MeshBasicMaterial({ color: colour, opacity, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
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
      const g = this.view.ground(q, r);
      const corner = (i) => {
        const a = (i * Math.PI) / 3 + Math.PI / 6;
        return [g.x + HEX * Math.cos(a), g.y + LIFT, g.z + HEX * Math.sin(a)];
      };
      for (let i = 0; i < 6; i++) at.push(g.x, g.y + LIFT, g.z, ...corner(i + 1), ...corner(i));
    }
    if (!at.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    const mesh = new THREE.Mesh(geometry, materialFor(colour, opacity));
    mesh.renderOrder = 1 + this.group.children.length;
    this.group.add(mesh);
  }
}
