// The night on the isometric board (ART-ISO.md, The light): the moon going down
// and the sun coming up, the garrison's torches on exactly the hexes the rules
// say they see, lit windows, the train's lamp, and the light of shots, blasts
// and fires. The numbers are data/iso/light.json's, asked of kit.js. Reads what
// the board gives it and decides nothing.
//
// The lamps are made once and turned up and down, never added or taken away:
// Three.js rebuilds every surface's shader when their number changes.

import * as THREE from '../../vendor/three.module.min.js';
import { HEX } from './camera.js';
import { blastAt, fireAt, flashAt } from './blaze.js';
import { LIGHT, lampStrength } from './kit.js';
import { world } from './shade.js';

const rad = (d) => (d * Math.PI) / 180;
const colour = (rgb) => new THREE.Color(rgb[0], rgb[1], rgb[2]);
const FIRES = 4, WINDOWS = 3;

/** The light at a share of the night, 0 to 1: between the two hours either side of it. */
export function hourAt(night) {
  const { hours } = LIGHT;
  const t = Math.min(1, Math.max(0, night));
  const i = Math.max(1, hours.findIndex((h) => h.at >= t)), a = hours[i - 1], b = hours[i];
  const k = (t - a.at) / (b.at - a.at);
  const mix = (x, y) => (Array.isArray(x) ? x.map((v, n) => v + (y[n] - v) * k) : x + (y - x) * k);
  const hour = Object.fromEntries(Object.keys(a).map((key) => [key, mix(a[key], b[key])]));
  // The moon sets and the sun rises: neither slides round the sky to be the other. One is faint as they change over.
  if (Math.abs(a.from - b.from) > 90) {
    const near = k < 0.5 ? a : b;
    Object.assign(hour, { from: near.from, up: near.up, key: near.key, strength: near.strength * (0.45 + 0.55 * Math.abs(2 * k - 1)) });
  }
  return hour;
}

function aim(light, from, up) {
  light.position.set(Math.sin(rad(from)) * Math.cos(rad(up)) * 90, Math.sin(rad(up)) * 90, -Math.cos(rad(from)) * Math.cos(rad(up)) * 90);
}

const MEN = 24; // as many as one number can say who of them sees a hex
const TORCH_MATERIAL = new THREE.ShaderMaterial({
  uniforms: { uColour: { value: colour(LIGHT.torch.colour) }, uPower: { value: 1 }, uMen: { value: Array.from({ length: MEN }, () => new THREE.Vector3()) } },
  vertexShader: 'attribute float seen; varying vec3 vWorld; flat varying float vSeen; void main() { vWorld = position; vSeen = seen; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    uniform vec3 uColour, uMen[${MEN}]; uniform float uPower; varying vec3 vWorld; flat varying float vSeen;
    void main() {
      // Where several see the ground it is lit by the brightest, not by all: added up they burnt it white.
      uint men = uint(vSeen + 0.5); float best = 0.0;
      for (int i = 0; i < ${MEN}; i++) if ((men >> uint(i) & 1u) == 1u) {
        float near = pow(clamp(1.0 - distance(vWorld.xz, uMen[i].xy) / ${LIGHT.torch.reach.toFixed(2)}, 0.0, 1.0), ${LIGHT.torch.falloff.toFixed(2)});
        best = max(best, uMen[i].z * mix(${LIGHT.torch.least.toFixed(2)}, 1.0, near));
      }
      gl_FragColor = vec4(uColour * uPower * best, 1.0);
    }`,
  // Light, not paint: what is there already, made brighter and warmer by this much.
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
  polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
});

/** The whole rig for a board: { group, show(...), frame(now), discard() }. `spills` are where lit windows throw light: [{ x, y, z, id }]. */
export function createLight(view, scene, { water, spills }) {
  const group = new THREE.Group();
  const reach = Math.max(...view.cells.map((c) => Math.hypot(c.x, c.z))) + 6;
  const half = (key) => Math.max(...view.cells.map((c) => c[key]));
  const { past } = LIGHT;
  world.uHalf.value.set(half('x') + (HEX * Math.sqrt(3)) / 2, half('z') + HEX * 0.75);
  world.uDusk.value.set(past.dusk, past.duskOver);
  world.uHazeOver.value = past.haze;
  world.uWet.value.set(past.wetTo, past.wet);

  const key = new THREE.DirectionalLight();
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  Object.assign(key.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 220 });
  key.shadow.normalBias = 0.08;
  key.shadow.radius = 3;
  const sky = new THREE.AmbientLight(), bounce = new THREE.DirectionalLight();
  aim(bounce, LIGHT.bounceFrom.from, LIGHT.bounceFrom.up);

  // The blast's lamp stands over it, wide, so the shadows run outward.
  const blast = new THREE.SpotLight(colour(LIGHT.blast.colour), 0, LIGHT.blast.reach, rad(LIGHT.blast.angle), 0.5, 1.6);
  blast.castShadow = true;
  blast.shadow.mapSize.set(1024, 1024);
  blast.shadow.camera.near = 0.5;
  blast.shadow.normalBias = 0.1;
  const head = new THREE.SpotLight(colour(LIGHT.headlamp.colour), 0, LIGHT.headlamp.reach, rad(LIGHT.headlamp.angle), LIGHT.headlamp.soft, 1.4);
  const shot = new THREE.PointLight(colour(LIGHT.shot.colour), 0, LIGHT.shot.reach, 1.6);
  const fires = Array.from({ length: FIRES }, () => new THREE.PointLight(colour(LIGHT.fire.colour), 0, LIGHT.fire.reach, 1.6));
  const windows = Array.from({ length: WINDOWS }, (_, i) => {
    const lamp = new THREE.PointLight(colour(LIGHT.lamps.spill), 0, LIGHT.lamps.spillReach, 1.6);
    if (spills[i]) lamp.position.copy(spills[i]);
    return lamp;
  });
  group.add(key, sky, bounce, blast, blast.target, head, head.target, shot, ...fires, ...windows);
  scene.background = new THREE.Color();

  let hour = null, night = null, wanted = null, turning = null;
  let torches = null, burning = '', fire = null, places = [], going = [], flashed = null, banged = null, dark = new Set(), train = null;

  const setHour = (t) => {
    night = t;
    hour = hourAt(t);
    key.color.copy(colour(hour.key));
    key.intensity = hour.strength;
    aim(key, hour.from, hour.up);
    sky.color.copy(colour(hour.fill));
    sky.intensity = hour.sky * Math.PI;
    bounce.color.copy(colour(hour.fill));
    bounce.intensity = hour.bounce;
    world.uHaze.value.copy(colour(hour.haze));
    world.uPool.value.set(past.poolFull, past.poolDark, hour.pool);
    scene.background.copy(world.uHaze.value);
    TORCH_MATERIAL.uniforms.uPower.value = LIGHT.torch.strength * (0.62 + 0.38 * hour.lamps);
    lampStrength(LIGHT.lamps.window * hour.lamps);
    water.hour(hour);
  };

  return {
    group,
    get hour() { return hour; },

    /** The night's share, moved to over a moment when a turn passes; at once on a board just made. */
    night(share, now) {
      if (share === wanted) return;
      wanted = share;
      if (night === null) setHour(share);
      else turning = { from: night, since: now };
    },

    /** Each man's torch on the hexes he sees and no others: [[at { x, y, z }, hexes, strong]]. */
    torches(men) {
      if (torches) { group.remove(torches); torches.geometry.dispose(); }
      const by = new Map(); // hex -> which of the men see it, a bit to a man
      men.slice(0, MEN).forEach(([lamp, hexes, strong], i) => {
        TORCH_MATERIAL.uniforms.uMen.value[i].set(lamp.x, lamp.z, strong ? LIGHT.torch.hover : 1);
        for (const { q, r } of hexes) by.set(`${q},${r}`, { q, r, seen: (by.get(`${q},${r}`)?.seen ?? 0) + 2 ** i });
      });
      const at = [], seen = [];
      for (const hex of by.values()) {
        const g = view.ground(hex.q, hex.r), y = g.y + 0.03;
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3 + Math.PI / 6, b = a + Math.PI / 3;
          at.push(g.x, y, g.z, g.x + HEX * Math.cos(b), y, g.z + HEX * Math.sin(b), g.x + HEX * Math.cos(a), y, g.z + HEX * Math.sin(a));
          seen.push(hex.seen, hex.seen, hex.seen);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
      geometry.setAttribute('seen', new THREE.Float32BufferAttribute(seen, 1));
      torches = new THREE.Mesh(geometry, TORCH_MATERIAL);
      torches.frustumCulled = false;
      group.add(torches);
    },

    /** Which targets' windows are out, and where wrecks burn. */
    targets(out, wrecks) {
      dark = out;
      const id = wrecks.map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).join('/');
      if (id === burning) return;
      burning = id;
      if (fire) { group.remove(fire); fire.discard(); }
      places = wrecks;
      fire = wrecks.length ? fireAt(wrecks) : null;
      if (fire) group.add(fire);
      fires.forEach((lamp, i) => { if (places[i]) lamp.position.set(places[i].x, places[i].y + LIGHT.fire.high, places[i].z + 0.8); });
    },

    /** Charges going off: [{ x, y, z, big }]. Asked for on every redraw, started once. */
    blast(list, since) {
      if (!list.length || banged === since) return;
      banged = since;
      const mid = list.reduce((s, p) => ({ x: s.x + p.x / list.length, z: s.z + p.z / list.length }), { x: 0, z: 0 });
      blast.position.set(mid.x, LIGHT.blast.high, mid.z);
      blast.target.position.set(mid.x, 0, mid.z);
      blast.power_ = LIGHT.blast.strength * (list.some((p) => p.big) ? 1.4 : 1);
      list.forEach((p, n) => { const mesh = blastAt(p, n, p.big); group.add(mesh); going.push({ mesh, since }); });
    },

    /** A burst or a single shot from one place at another. */
    shot(a, b, rounds, gapMs, since) {
      if (flashed?.since === since) return;
      const long = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / long, dz = (b.z - a.z) / long;
      flashed = { since, rounds, gapMs };
      shot.position.set(a.x + dx * 2, a.y + LIGHT.shot.high, a.z + dz * 2);
      const mesh = flashAt({ x: a.x, y: a.y + 1.3, z: a.z }, dx, dz, rounds, gapMs / 1000);
      group.add(mesh);
      going.push({ mesh, since });
    },

    /** The engine, or null: its lamp shines down the line ahead of it. */
    train(engine) { train = engine; },

    /** Everything that flickers, drifts or fades, as it is now. True while the shadows are changing. */
    frame(now) {
      world.uTime.value = (now / 1000) % 3600;
      let shadows = false;
      if (turning) {
        const k = Math.min(1, (now - turning.since) / LIGHT.turnMs);
        setHour(turning.from + (wanted - turning.from) * k);
        if (k === 1) turning = null;
        shadows = true;
      }
      going = going.filter(({ mesh, since }) => {
        const age = Math.max(0, (now - since) / 1000);
        mesh.age(age);
        if (age < mesh.seconds) return true;
        group.remove(mesh);
        mesh.discard();
        return false;
      });
      const gone = banged === null ? 1 : (now - banged) / LIGHT.blast.ms;
      const was = blast.intensity;
      blast.intensity = gone < 1 ? blast.power_ * (1 - gone) ** 2 * (0.85 + 0.15 * Math.sin(now * 0.09)) : 0;
      if (blast.intensity && !was) shadows = true;
      const at = flashed ? now - flashed.since : Infinity;
      shot.intensity = flashed && at >= 0 && at < flashed.rounds * flashed.gapMs && at % flashed.gapMs < 75 ? LIGHT.shot.strength : 0;
      const flicker = (n) => 0.75 + 0.16 * Math.sin(now * 0.011 + n * 2) + 0.09 * Math.sin(now * 0.027 + n * 5);
      if (fire) fire.age(world.uTime.value + 10);
      fires.forEach((lamp, i) => { lamp.intensity = places[i] ? LIGHT.fire.strength * flicker(i) : 0; });
      windows.forEach((lamp, i) => { lamp.intensity = spills[i] && !dark.has(spills[i].id) ? LIGHT.lamps.spillStrength * hour.lamps : 0; });
      head.intensity = 0;
      if (train?.visible) {
        const way = new THREE.Vector3(1, 0, 0).applyQuaternion(train.quaternion);
        head.position.copy(train.position).addScaledVector(way, 2.6).setY(train.position.y + 1.75);
        head.target.position.copy(head.position).addScaledVector(way, 14).setY(0);
        head.intensity = LIGHT.headlamp.strength * hour.lamps;
      }
      return shadows;
    },

    discard() {
      for (const { mesh } of going) mesh.discard();
      fire?.discard();
      torches?.geometry.dispose();
      for (const lamp of [key, blast]) lamp.dispose();
    },
  };
}
