// The water of the isometric board (ART-ISO.md, The light): ripples drifting
// under the moon, thickest where it stands, the banks mirrored at low
// resolution, and a faint line where it laps the shore. One mirror, for the
// level most of the map's water lies at; the rest has the ripples alone.
// The lit look only: the plain one keeps its flat colour.

import * as THREE from '../../vendor/three.module.min.js';
import { Reflector } from '../../vendor/three-addons/Reflector.js';
import { LIGHT } from './kit.js';
import { NIGHT_GLSL, world } from './shade.js';

const W = LIGHT.water;
const own = {
  uGlint: { value: new THREE.Color(...W.glint) },
  uGlintAt: { value: new THREE.Vector3() },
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
    uniform sampler2D tDiffuse; uniform float uTime, uMirror, uGlintPower, uDrift; uniform vec3 uGlint, uGlintAt, uDeep, uShallow;
    varying float vShore; varying vec4 vMirror; varying vec3 vWorld;
    ${NIGHT_GLSL}
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    // Value noise, and its slope.
    vec3 noise(vec2 p) {
      vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
      float a = hash(i), b = hash(i + vec2(1, 0)), c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
      return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y, du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
    }
    void main() {
      vec2 p = vWorld.xz; float t = uTime * uDrift;
      vec2 big = vec2(0.9, 3.0), small = vec2(2.4, 8.0);
      vec3 n1 = noise(p * big + vec2(t * 0.5, t)), n2 = noise(p * small + vec2(-t * 1.3, t * 0.9)), n3 = noise(p * big * 1.7 + vec2(t, -t * 0.6));
      vec2 slope = n1.yz * vec2(0.07, 0.15) + n3.yz * vec2(0.05, 0.10) + n2.yz * vec2(0.04, 0.09);
      vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
      vec3 eye = normalize(cameraPosition - vWorld);
      float patchy = 0.55 + 0.9 * noise(p * 0.16 + t * 0.12).x; // it comes and goes
      float glint = pow(max(dot(n, normalize(eye + uGlintAt)), 0.0), 420.0) * uGlintPower * patchy;
      vec3 colour = mix(uDeep, uShallow, smoothstep(0.35, 1.0, vShore) * 0.7) + uGlint * (0.004 + 0.016 * n1.x) * uGlintPower;
      vec3 mirrored = texture2D(tDiffuse, vMirror.xy / vMirror.w + slope * 0.06).rgb;
      colour += min(mirrored, vec3(3.0)) * uMirror;
      colour += uGlint * glint;
      float lap = smoothstep(0.90, 0.97, vShore + 0.05 * sin(uTime * 0.7 + p.x * 0.8) + 0.10 * (n1.x - 0.5));
      colour = mix(colour, vec3(0.40, 0.47, 0.48) * (0.25 + 0.4 * uGlintPower), lap * 0.4);
      gl_FragColor = vec4(inNight(colour, vWorld), 1.0);
    }`,
};

/** A flat sheet over these hexes, in the plane's own x and y; `shore` runs to 1 at a side that is land. */
function sheet(tiles) {
  const at = [], shore = [];
  const R = 3.01;
  for (const { x, z, dry } of tiles) {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 6, b = a + Math.PI / 3;
      at.push(x, -z, 0, x + R * Math.cos(b), -(z + R * Math.sin(b)), 0, x + R * Math.cos(a), -(z + R * Math.sin(a)), 0);
      shore.push(0, dry[i] ? 1 : 0, dry[i] ? 1 : 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('shore', new THREE.Float32BufferAttribute(shore, 1));
  return g;
}

/**
 * The water's surfaces. `levels` is Map(height -> [{ x, z, dry }]), `dry` its six
 * sides that meet land. Returns { group, hour(h), mirror(on), discard() }.
 */
export function buildWater(levels) {
  const group = new THREE.Group();
  const most = [...levels].sort((a, b) => b[1].length - a[1].length)[0]?.[0];
  let mirror = null;
  const ups = (W.glintFrom.up * Math.PI) / 180, from = (W.glintFrom.from * Math.PI) / 180;
  own.uGlintAt.value.set(Math.sin(from) * Math.cos(ups), Math.sin(ups), -Math.cos(from) * Math.cos(ups));
  for (const [level, tiles] of levels) {
    const geometry = sheet(tiles);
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
