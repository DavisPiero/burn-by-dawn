// The water of the isometric board (ART-ISO.md, The light): slow ripples
// on dark water, the moon caught in a few patches that drift and come and go,
// the banks mirrored at low resolution, and a faint line where it laps the shore. One mirror, for the
// level most of the map's water lies at; the rest has the ripples alone.
// The lit look only: the plain one keeps its flat colour.

import * as THREE from '../../vendor/three.module.min.js';
import { Reflector } from '../../vendor/three-addons/Reflector.js';
import { LIGHT } from './kit.js';
import { NIGHT_GLSL, world } from './shade.js';

const W = LIGHT.water;
const own = {
  uGlint: { value: new THREE.Color(...W.glint) },
  uGlintPower: { value: 1 },
  uDeep: { value: new THREE.Color(...W.deep) },
  uShallow: { value: new THREE.Color(...W.shallow) },
};

const SHADER = {
  name: 'NightWater',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
  vertexShader: /* glsl */`
    uniform mat4 textureMatrix; attribute float shore; varying float vShore; varying vec4 vMirror; varying vec3 vWorld;
    void main() {
      vShore = shore; vMirror = textureMatrix * vec4(position, 1.0);
      vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uMirror, uGlintPower, uDrift; uniform vec3 uGlint, uDeep, uShallow;
    varying float vShore; varying vec4 vMirror; varying vec3 vWorld;
    ${NIGHT_GLSL}
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    // Value noise, and its slope: smooth to its second turn, or the light bends along the seams.
    vec3 noise(vec2 p) {
      vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
      float a = hash(i), b = hash(i + vec2(1, 0)), c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
      return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y, du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
    }
    vec2 turned(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
    void main() {
      vec2 p = vWorld.xz; float t = uTime * uDrift;
      // Where the moon is caught: a few places at a time, on the move.
      float lit = noise(p / ${W.patch.size.toFixed(2)} + uTime * ${W.patch.drift.toFixed(4)} * vec2(1.0, 0.4)).x * 0.7 + noise(p / ${(W.patch.size / 2.7).toFixed(2)} - uTime * ${W.patch.drift.toFixed(4)} * vec2(0.6, 1.1)).x * 0.3;
      lit = smoothstep(${W.patch.from.toFixed(3)}, ${W.patch.to.toFixed(3)}, lit);
      // A slow swell and a chop over it, each lying a little across the other so that no grid shows.
      vec3 swell = noise(turned(p, 0.21) * vec2(0.30, 0.85) + vec2(t * 0.2, t * 0.45)), chop = noise(turned(p, -0.17) * vec2(0.9, 2.9) + vec2(-t * 0.5, t * 0.8));
      // The moon on it is short level dashes, where two drifting sets of them agree. Not worked out from the ripples'
      // slopes: that drew bright curved seams, like a lens (the operator's, 23 Dec 2026).
      float dash = noise(turned(p, 0.09) * vec2(${W.dash.one.map((v) => v.toFixed(3))}) + vec2(t * 0.9, t * 0.7)).x * noise(turned(p, -0.13) * vec2(${W.dash.two.map((v) => v.toFixed(3))}) + vec2(-t * 0.7, t * 1.1)).x;
      float glint = smoothstep(${W.dash.from.toFixed(3)}, ${W.dash.to.toFixed(3)}, dash + 0.10 * (swell.x - 0.5) + 0.10 * lit) * (${W.patch.least.toFixed(3)} + lit) * ${W.dash.strength.toFixed(3)} * uGlintPower;
      vec3 colour = mix(uDeep, uShallow, smoothstep(0.35, 1.0, vShore) * 0.7) + uGlint * (0.003 + 0.007 * swell.x + 0.005 * chop.x) * uGlintPower;
      // What is mirrored is drawn out up and down, as rough water does it, and hardly pushed about: pushed by
      // the ripples, a fire's light broke into rings.
      vec2 at = vMirror.xy / vMirror.w + vec2(0.0012, 0.003) * swell.yz;
      vec3 mirrored = vec3(0.0);
      for (int i = -5; i <= 5; i++) mirrored += min(texture2D(tDiffuse, at + vec2(0.0, float(i) * 0.0035)).rgb, vec3(3.0)) * (6.0 - abs(float(i))); // a step is about one of its pixels: any wider shows as a comb
      colour += mirrored / 36.0 * (0.8 + 0.4 * chop.x) * uMirror;
      colour += uGlint * glint;
      float lap = smoothstep(0.93, 0.98, vShore + 0.05 * sin(uTime * 0.7 + p.x * 0.8) + 0.10 * (swell.x - 0.5));
      colour = mix(colour, vec3(0.40, 0.47, 0.48) * (0.25 + 0.4 * uGlintPower), lap * 0.3);
      gl_FragColor = vec4(inNight(colour, vWorld), 1.0);
    }`,
};

/**
 * The water's surfaces. `levels` is Map(height -> the sheet that lies there, as
 * land.js makes it in the plane's own x and y). Returns { group, hour(h), mirror(on), discard() }.
 */
export function buildWater(levels) {
  const group = new THREE.Group();
  const most = [...levels].sort((a, b) => b[1].index.count - a[1].index.count)[0]?.[0];
  let mirror = null;
  for (const [level, geometry] of levels) {
    let mesh;
    if (level === most) {
      mesh = mirror = new Reflector(geometry, { textureWidth: W.size, textureHeight: Math.round(W.size * 0.63), multisample: 0, shader: SHADER });
      mirror.reflect = mirror.onBeforeRender;
    } else {
      mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() } }, vertexShader: SHADER.vertexShader, fragmentShader: SHADER.fragmentShader,
      }));
    }
    Object.assign(mesh.material.uniforms, world, own, { uDrift: { value: W.drift }, uMirror: { value: level === most ? W.mirror : 0 } });
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = level + 0.02;
    group.add(mesh);
  }
  return {
    group,
    /** How strongly the moon is on it. */
    hour: (h) => { own.uGlintPower.value = h.glint * W.glintStrength; },
    /** The mirror is the first thing to go on a slow machine. */
    mirror(on) {
      if (!mirror) return;
      mirror.onBeforeRender = on ? mirror.reflect : () => {};
      mirror.material.uniforms.uMirror.value = on ? W.mirror : 0;
    },
    discard() { for (const m of group.children) { m.geometry.dispose(); m.dispose ? m.dispose() : m.material.dispose(); } },
  };
}
