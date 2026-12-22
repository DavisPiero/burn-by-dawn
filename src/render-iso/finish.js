// The film finish (ART-ISO.md, Mood and palette): a soft glow round lamps and
// fire, the exposure, a gentle curve, cool shadows and warm lights, darker
// corners, a little grain, and the land past the edge falling out of focus. On
// the world only: the colour laid on the ground (decals.js) is drawn after it,
// so a red hex is the same red at any hour, and the sheet is above it all.

import * as THREE from '../../vendor/three.module.min.js';
import { FullScreenQuad } from '../../vendor/three-addons/Pass.js';
import { UnrealBloomPass } from '../../vendor/three-addons/UnrealBloomPass.js';
import { LIGHT } from './kit.js';
import { world } from './shade.js';

const F = LIGHT.finish;
const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** One for the page's life, like the renderer: { size(w, h), draw(scene, overlay, camera), exposure }. */
export function createFinish(renderer) {
  const half = { type: THREE.HalfFloatType };
  const taken = new THREE.WebGLRenderTarget(4, 4, { ...half, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) });
  const glowing = new THREE.WebGLRenderTarget(4, 4, { ...half, depthBuffer: false });
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), F.glow, F.glowSize, F.glowFrom);
  // The picture as taken, its far land softened, before the glow is added.
  const lens = new THREE.ShaderMaterial({
    uniforms: { picture: { value: taken.texture }, depth: { value: taken.depthTexture }, back: { value: new THREE.Matrix4() }, texel: { value: new THREE.Vector2() }, uHalf: world.uHalf },
    vertexShader: VERTEX, depthTest: false, depthWrite: false,
    fragmentShader: /* glsl */`
      uniform sampler2D picture, depth; uniform mat4 back; uniform vec2 texel, uHalf; varying vec2 vUv;
      void main() {
        vec4 at = back * vec4(vec3(vUv, texture2D(depth, vUv).r) * 2.0 - 1.0, 1.0); at /= at.w;
        float r = ${F.soft.toFixed(2)} * smoothstep(3.0, 26.0, length(max(abs(at.xz) - uHalf, 0.0)));
        vec3 c = texture2D(picture, vUv).rgb;
        if (r > 0.2) for (int i = 0; i < 12; i++) {
          float a = float(i) * 2.39996, d = sqrt((float(i) + 0.5) / 12.0) * r;
          c += texture2D(picture, vUv + vec2(cos(a), sin(a)) * d * texel).rgb;
          if (i == 11) c /= 13.0;
        }
        gl_FragColor = vec4(min(c, vec3(60.0)), 1.0);
      }`,
  });
  const print = new THREE.ShaderMaterial({
    uniforms: { picture: { value: glowing.texture }, depth: { value: taken.depthTexture }, toneMappingExposure: { value: 1 }, dark: { value: 1 }, uTime: world.uTime },
    vertexShader: VERTEX, depthFunc: THREE.AlwaysDepth,
    fragmentShader: /* glsl */`
      uniform sampler2D picture, depth; uniform float dark, uTime; varying vec2 vUv;
      #include <tonemapping_pars_fragment>
      void main() {
        vec3 c = sRGBTransferOETF(vec4(AgXToneMapping(texture2D(picture, vUv).rgb), 1.0)).rgb;
        float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c += vec3(-0.012, 0.0, 0.022) * (1.0 - y) * (1.0 - y) * (0.5 + 0.5 * dark) + vec3(0.020, 0.006, -0.022) * pow(y, 1.5);
        c = clamp(c, 0.0, 1.0);
        c = mix(c, c * c * (3.0 - 2.0 * c), ${F.curve.toFixed(3)});
        c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, ${F.saturation.toFixed(3)});
        c *= 1.0 - ${F.corners.toFixed(3)} * smoothstep(0.62, 1.42, length((vUv * 2.0 - 1.0) * vec2(0.92, 0.95)));
        vec2 g = gl_FragCoord.xy + fract(uTime * 7.0) * 91.0;
        c += (fract(sin(dot(g, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * ${(F.grain * 3.4).toFixed(4)};
        gl_FragColor = vec4(c, 1.0);
        gl_FragDepth = texture2D(depth, vUv).r; // so what is laid on the ground is hidden by what stands on it
      }`,
  });
  const quad = new FullScreenQuad(null);
  const finish = {
    /** How bright the picture is taken, and how much of it is night (1) or dawn (0). */
    hour(h) {
      print.uniforms.toneMappingExposure.value = 2 ** h.exposure;
      print.uniforms.dark.value = h.pool;
    },
    /** `sharp` is how many of the screen's own dots to a pixel: on a fine screen edges need less smoothing. */
    size(width, height, sharp) {
      taken.samples = sharp > 1.5 ? 2 : 4;
      const w = Math.max(4, Math.round(width)), h = Math.max(4, Math.round(height));
      taken.setSize(w, h);
      glowing.setSize(w, h);
      bloom.setSize(w / 2, h / 2); // a blur: half the detail looks the same and costs a quarter
      lens.uniforms.texel.value.set(1 / w, 1 / h);
    },
    draw(scene, overlay, camera) {
      lens.uniforms.back.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      renderer.setRenderTarget(taken);
      renderer.render(scene, camera);
      quad.material = lens;
      renderer.setRenderTarget(glowing);
      quad.render(renderer);
      bloom.render(renderer, null, glowing);
      renderer.setRenderTarget(null);
      renderer.autoClear = false;
      renderer.clear();
      quad.material = print;
      quad.render(renderer);
      renderer.render(overlay, camera);
      renderer.autoClear = true;
    },
  };
  return finish;
}
