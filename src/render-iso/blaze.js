// Fire on the isometric board (ART-ISO.md, The light): a blast's flame, sparks
// and smoke, a gun's flash, and the wrecks that burn for the rest of the night.
// Each is one mesh of small cards facing the player, moved by the graphics chip
// from how each was thrown, so a fire costs the page nothing. Display only: the
// scatter is by its own fixed dice, never the game's.

import * as THREE from '../../vendor/three.module.min.js';
import { createRng } from '../rng.js';
import { LIGHT } from './kit.js';

const FLAME = 0, SMOKE = 1, SPARK = 2;

const VERTEX = /* glsl */`
  attribute vec3 iAt, iVel; attribute vec4 iLook, iTime; // drag, fall, size from, size to; born, life, loops, kind
  uniform float uAge; varying vec2 vCard; varying float vGone, vKind, vSeed;
  vec3 where(float age) { float d = iLook.x; return iAt + iVel * (d > 0.0 ? (1.0 - exp(-d * age)) / d : age) - vec3(0.0, 0.5 * iLook.y * age * age, 0.0); }
  void main() {
    float age = uAge - iTime.x;
    if (iTime.z > 0.5) age = mod(age, iTime.y);
    vGone = age / iTime.y; vKind = iTime.w; vSeed = fract(iTime.x * 7.31 + iAt.x * 3.7); vCard = position.xy * 2.0;
    if (age < 0.0 || vGone >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec4 at = viewMatrix * vec4(where(age), 1.0);
    float size = mix(iLook.z, iLook.w, sqrt(vGone));
    vec2 card = position.xy;
    if (vKind > 1.5) { // a spark is drawn along the way it flies
      vec3 was = (viewMatrix * vec4(where(max(0.0, age - 0.05)), 1.0)).xyz;
      vec2 way = at.xy - was.xy; float far = length(way); way = far > 0.001 ? way / far : vec2(0.0, 1.0);
      at.xy += way * card.y * (far + size) + vec2(-way.y, way.x) * card.x * size;
    } else {
      float turn = vSeed * 6.283 + age * (vSeed - 0.5) * 1.5;
      at.xy += mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * card * size;
    }
    gl_Position = projectionMatrix * at;
  }`;

const FRAGMENT = /* glsl */`
  uniform float uBright; uniform vec3 uSmoke, uSpark; varying vec2 vCard; varying float vGone, vKind, vSeed;
  void main() {
    float d = length(vCard);
    float ragged = 0.16 * sin(vCard.x * 7.0 + vSeed * 40.0) * sin(vCard.y * 6.0 + vSeed * 23.0);
    float body = 1.0 - smoothstep(0.25, 1.0, d + ragged);
    if (vKind > 1.5) { gl_FragColor = vec4(uSpark * 9.0 * (1.0 - vGone) * (1.0 - smoothstep(0.3, 1.0, abs(vCard.x))) * uBright, 0.0); return; }
    if (vKind > 0.5) {
      float a = body * 0.42 * smoothstep(0.0, 0.12, vGone) * (1.0 - vGone);
      vec3 under = vec3(1.0, 0.36, 0.09) * 0.9 * pow(1.0 - vGone, 5.0) * uBright; // lit from beneath while it is young
      gl_FragColor = vec4((uSmoke + under) * a, a); return;
    }
    vec3 hot = mix(vec3(1.0, 0.44, 0.09) * 2.6, vec3(1.0, 0.13, 0.015) * 1.1, smoothstep(0.0, 0.55, vGone + d * 0.35));
    float a = body * (1.0 - smoothstep(0.45, 1.0, vGone));
    gl_FragColor = vec4(hot * a * uBright, a * 0.35);
  }`;

const CARD = new THREE.PlaneGeometry(1, 1);

const EMBER = [0.42, 0.15, 0.028]; // a spark off a fire: fine and orange, never a white stick

function cards(list, spark = EMBER) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = CARD.index;
  g.setAttribute('position', CARD.attributes.position);
  const put = (name, size) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((c) => c[name])), size));
  put('iAt', 3); put('iVel', 3); put('iLook', 4); put('iTime', 4);
  g.instanceCount = list.length;
  const material = new THREE.ShaderMaterial({
    uniforms: { uAge: { value: 0 }, uBright: { value: 1 }, uSmoke: { value: new THREE.Color(0.05, 0.055, 0.07) }, uSpark: { value: new THREE.Color(...spark) } }, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    side: THREE.DoubleSide, // a spark's card, drawn along its flight, turns its back to the player
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3000;
  return Object.assign(mesh, {
    age(seconds) { material.uniforms.uAge.value = seconds; },
    bright(k) { material.uniforms.uBright.value = k; },
    discard() { g.dispose(); material.dispose(); },
  });
}

const dice = (seed) => {
  const rng = createRng(seed);
  return (lo, hi) => lo + (hi - lo) * rng.next();
};

/** A charge going off at { x, y, z }; `big` when it brought its target down. Over in `seconds`. */
export function blastAt(p, n, big) {
  const some = dice(4100 + n), k = big ? 1.35 : 1, list = [];
  const thrown = (up) => { const a = some(0, 6.283), r = some(0.2, 1); return [Math.cos(a) * r, some(...up), Math.sin(a) * r]; };
  for (let i = 0; i < 30; i++) {
    const v = thrown([0.6, 2.0]);
    list.push({ iAt: [p.x + v[0], p.y + 0.8, p.z + v[2]], iVel: [v[0] * 2.6 * k, v[1] * 2.7 * k, v[2] * 2.6 * k], iLook: [0.9, 0, 1.8 * k, 5.2 * k], iTime: [some(0.02, 0.5), some(2.6, 4.4), 0, SMOKE] });
  }
  for (let i = 0; i < 40; i++) {
    const v = thrown([0.1, 1.5]);
    list.push({ iAt: [p.x + v[0] * 0.5, p.y + 0.6, p.z + v[2] * 0.5], iVel: [v[0] * 9 * k, v[1] * 8 * k, v[2] * 9 * k], iLook: [3.2, 0, 1.0 * k, 3.6 * k], iTime: [some(0, 0.16), some(0.5, 1.15), 0, FLAME] });
  }
  for (let i = 0; i < 130; i++) {
    const v = thrown([0.5, 2.1]);
    list.push({ iAt: [p.x, p.y + 0.8, p.z], iVel: [v[0] * some(5, 13) * k, v[1] * 7 * k, v[2] * some(5, 13) * k], iLook: [0.5, 9.8, 0.13, 0.06], iTime: [some(0, 0.1), some(0.6, 1.9), 0, SPARK] });
  }
  return Object.assign(cards(list), { seconds: 5 });
}

/** A gun's flash at { x, y, z }, toward (dx, dz), a unit long: `rounds` of them, `gap` seconds apart. */
export function flashAt(p, dx, dz, rounds, gap) {
  const some = dice(77), list = [];
  for (let i = 0; i < rounds; i++) {
    for (let k = 0; k < 5; k++) list.push({ iAt: [p.x + dx * (1 + k * 0.35), p.y, p.z + dz * (1 + k * 0.35)], iVel: [dx * 6, 0.4, dz * 6], iLook: [4, 0, 1.5 - k * 0.2, 0.7], iTime: [i * gap, 0.085, 0, FLAME] });
    for (let k = 0; k < 7; k++) list.push({ iAt: [p.x + dx * 1.4, p.y, p.z + dz * 1.4], iVel: [dx * some(8, 20) + some(-4, 4), some(0, 5), dz * some(8, 20) + some(-4, 4)], iLook: [1, 9.8, 0.12, 0.06], iTime: [i * gap, some(0.15, 0.4), 0, SPARK] });
    list.push({ iAt: [p.x + dx * 1.6, p.y, p.z + dz * 1.6], iVel: [dx * 1.5, 0.9, dz * 1.5], iLook: [1, 0, 0.5, 2.2], iTime: [i * gap, 1.0, 0, SMOKE] });
  }
  return Object.assign(cards(list), { seconds: rounds * gap + 1.1 });
}

/** Sparks off a cut line, blue-white, at each of `places` at each of `times`, in seconds. */
export function arcAt(places, times) {
  const list = [];
  places.forEach((p, n) => {
    const some = dice(1300 + n);
    for (const at of times) {
      for (let i = 0; i < 9; i++) list.push({ iAt: [p.x, p.y, p.z], iVel: [some(-6, 6), some(-1, 6), some(-6, 6)], iLook: [1.2, 9.8, 0.16, 0.08], iTime: [at + some(0, 0.05), some(0.12, 0.5), 0, SPARK] });
      for (let i = 0; i < 12; i++) list.push({ iAt: [p.x, p.y, p.z], iVel: [some(-9, 9), some(-9, 9), some(-9, 9)], iLook: [0, 0, 0.3, 0.12], iTime: [at, 0.085, 0, SPARK] }); // the arc itself, a star
    }
  });
  return cards(list, LIGHT.arc.colour);
}

/** What burns on where a target went down, at each of `places`, until dawn. */
export function fireAt(places) {
  const list = [];
  places.forEach((p, n) => {
    const some = dice(900 + n);
    for (let i = 0; i < 9; i++) list.push({ iAt: [p.x + some(-0.6, 0.6), p.y + 1.6, p.z + some(-0.4, 0.4)], iVel: [some(0.15, 0.5), some(1.1, 1.7), some(-0.3, 0.1)], iLook: [0.05, 0, 1.0, 5.0], iTime: [some(-6, 0), some(4.5, 6), 1, SMOKE] });
    for (let i = 0; i < 30; i++) list.push({ iAt: [p.x + some(-1.3, 1.3), p.y + 0.4, p.z + some(-0.7, 0.9)], iVel: [some(-0.1, 0.4), some(2.0, 4.2), some(-0.2, 0.1)], iLook: [0.4, 0, 2.3, 0.7], iTime: [some(-2, 0), some(0.6, 1.2), 1, FLAME] });
    for (let i = 0; i < 7; i++) list.push({ iAt: [p.x + some(-0.8, 0.8), p.y + 0.6, p.z + some(-0.5, 0.5)], iVel: [some(-0.4, 0.9), some(2, 4), some(-0.5, 0.4)], iLook: [0.6, 0, 0.11, 0.06], iTime: [some(-4, 0), some(1.2, 2.4), 1, SPARK] });
  });
  return cards(list);
}
