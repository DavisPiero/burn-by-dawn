// What the night does to every surface of the isometric board (ART-ISO.md, The
// light): the pool of light the shape of the board, the land beyond it sinking
// into dusk and haze, and the wet foot of the banks. Shader text and the values
// it reads, shared by every material so the whole board changes hour together.
// The numbers are data/iso/light.json's, put in by light.js.

import * as THREE from '../../vendor/three.module.min.js';

export const world = {
  uTime: { value: 0 }, // seconds
  uHalf: { value: new THREE.Vector2(1, 1) }, // half the board's width and depth, metres
  uPool: { value: new THREE.Vector3(1.45, 2.3, 1) }, // full to, dark by, how much
  uDusk: { value: new THREE.Vector2(0.45, 14) },
  uHaze: { value: new THREE.Color() },
  uHazeOver: { value: 38 },
  uWet: { value: new THREE.Vector2(-0.5, 0.55) },
};

/** Needs `vWorld`. `beyond` is metres past the board; `inNight` is a colour as it is seen from the table. */
export const NIGHT_GLSL = /* glsl */`
  uniform vec2 uHalf; uniform vec3 uPool; uniform vec2 uDusk; uniform vec3 uHaze; uniform float uHazeOver;
  float beyond(vec3 at) { return length(max(abs(at.xz) - uHalf, 0.0)); }
  vec3 inNight(vec3 colour, vec3 at) {
    float r2 = dot(at.xz / uHalf, at.xz / uHalf), full = uPool.x * uPool.x, dark = uPool.y * uPool.y;
    float lit = mix(1.0, smoothstep(0.0, 1.0, (dark - r2) / (dark - full)), uPool.z * 0.85);
    float out_ = beyond(at);
    colour *= lit * (1.0 - uDusk.x * uPool.z * smoothstep(0.0, uDusk.y, out_));
    return mix(colour, uHaze, smoothstep(0.0, 1.0, (out_ - 1.0) / uHazeOver));
  }`;

/** A Three.js material that stands in the night: the same material back, patched. */
export function nightly(material) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, world);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld; uniform vec2 uWet;\n${NIGHT_GLSL}`)
      .replace('#include <opaque_fragment>', 'outgoingLight *= 1.0 - uWet.y * (1.0 - smoothstep(uWet.x - 0.12, uWet.x + 0.12, vWorld.y));\noutgoingLight = inNight(outgoingLight, vWorld);\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => 'nightly';
  return material;
}
