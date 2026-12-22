// The painted models' surface (ART-ISO.md, The France kit): Blender gives a
// piece its shape and says what each part is made of, and here it is made to
// look it: two colours worn into each other, grit, and edges rubbed bright.
// One material for every piece, so each is drawn in a single call. What a
// material looks like is terrain-art.json's; its name in Blender with `.edge`
// after it is the same one where it is worn.

import * as THREE from '../../vendor/three.module.min.js';
import { GRAIN, nightly } from './shade.js';

/** A loaded model as { body, lamps }: one geometry each, its points carrying what they are made of. `lamps`, what lights itself (windows, a headlamp), is null where there is none. */
export function dress(scene, materials) {
  scene.updateMatrixWorld(true);
  const parts = [];
  scene.traverse((node) => { if (node.isMesh) parts.push(node); });
  const burns = ({ material }) => (materials[material.name.split('.')[0]]?.glow ?? 0) > 1;
  const lamps = parts.filter(burns);
  return { body: whole(parts.filter((part) => !burns(part)), materials), lamps: lamps.length ? whole(lamps, materials) : null };
}

/** Parts of a model joined into one. A material nobody knows is grey. */
function whole(parts, materials) {
  const count = parts.reduce((n, { geometry }) => n + (geometry.index ?? geometry.attributes.position).count, 0);
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3);
  const colour = new Float32Array(count * 3), worn = new Float32Array(count * 3), skin = new Float32Array(count * 3);
  const v = new THREE.Vector3();
  let k = 0;
  for (const { geometry, material, matrixWorld } of parts) {
    const [name, edge] = material.name.split('.');
    const is = materials[name] ?? { c: '#888888' };
    const c = new THREE.Color(is.c), d = new THREE.Color(is.d ?? is.c);
    const { position: at, normal: up } = geometry.attributes;
    const turn = new THREE.Matrix3().getNormalMatrix(matrixWorld);
    const many = (geometry.index ?? at).count;
    for (let i = 0; i < many; i++, k++) {
      const from = geometry.index ? geometry.index.getX(i) : i;
      v.fromBufferAttribute(at, from).applyMatrix4(matrixWorld).toArray(position, 3 * k);
      v.fromBufferAttribute(up, from).applyMatrix3(turn).normalize().toArray(normal, 3 * k);
      c.toArray(colour, 3 * k);
      d.toArray(worn, 3 * k);
      skin.set([is.grain ?? 1, is.bump ?? 0.1, edge ? 1 : 0], 3 * k);
    }
  }
  const joined = new THREE.BufferGeometry();
  for (const [name, array] of Object.entries({ position, normal, color: colour, aWorn: worn, aSkin: skin })) joined.setAttribute(name, new THREE.BufferAttribute(array, 3));
  return joined;
}

/** The material all of them wear. `warm` is the paint's answer to blue moonlight, `edge` how bright a worn edge is; `more` is for one that thins out. */
export function surface({ warm, edge }, more = {}) {
  return nightly(new THREE.MeshLambertMaterial({ vertexColors: true, ...more }), {
    key: 'surface',
    uniforms: { uGrain: { value: GRAIN }, uWarm: { value: new THREE.Vector3(...warm) }, uEdge: { value: edge } },
    vertexHead: 'attribute vec3 aWorn, aSkin; varying vec3 vWorn, vSkin, vSpot, vFace;',
    vertex: 'vWorn = aWorn; vSkin = aSkin; vSpot = position; vFace = normal;',
    head: /* glsl */`
      uniform sampler2D uGrain; uniform vec3 uWarm; uniform float uEdge;
      varying vec3 vWorn, vSkin, vSpot, vFace;
      vec4 grain(vec2 p) { return texture2D(uGrain, p / 128.0); }`,
    colour: /* glsl */`
      // Laid on from whichever side the face looks to.
      vec3 side = abs(vFace);
      vec2 flat_ = side.x > side.y && side.x > side.z ? vSpot.zy : side.y > side.z ? vSpot.xz : vSpot.xy;
      vec4 broad = grain(flat_ * 1.7 + 11.0), grit = grain(flat_ * vSkin.x * 3.0);
      float rust = smoothstep(0.38, 0.66, 0.65 * broad.r + 0.35 * grit.r);
      diffuseColor.rgb = mix(diffuseColor.rgb, vWorn, rust * 0.85) * (0.72 + 0.56 * grit.g) * uWarm;
      diffuseColor.rgb *= 1.0 + uEdge * vSkin.z * (1.0 - 0.6 * rust);`,
    normal: /* glsl */`
      normal = normalize(normal + vSkin.y * vec3(grit.b - 0.5, grit.a - 0.5, 0.0));`,
  });
}
