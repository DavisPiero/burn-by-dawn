// The isometric board's sprite registry (CLAUDE.md rule 8): every model,
// material and colour is asked for here by id, and only this file knows the
// tables in data/iso/. In I2 every model is the plain one the look-dev stills
// were made of, built from the parts listed in terrain-art.json; since I5 there
// are also the painted ones, from Blender (data/iso/kit.json, surface.js). A
// piece with no painted model, or whose file will not load, is the plain one.
//
// Loaded only with the iso board, so the paper view never fetches any of it.

import * as THREE from '../../vendor/three.module.min.js';
import { loadJson } from '../map.js';
import { nightly } from './shade.js';
import { dress, surface } from './surface.js';

const [ART, CAMERA, LIGHT] = await Promise.all(['terrain-art', 'camera', 'light'].map((name) => loadJson(`data/iso/${name}.json`)));

/** The night's light, its numbers (light.js, water.js, finish.js). */
export { LIGHT };

/**
 * The plain look I2 made (`?light=plain`): blocks in one still, even light,
 * with none of I4's. Kept beside the lit one, never overwritten (ROADMAP.md,
 * the "Euro game" view). For the page's life.
 */
export const PLAIN = typeof location !== 'undefined' && new URLSearchParams(location.search).get('light') === 'plain';

// --- the painted models (data/iso/kit.json) ----------------------------------------

/** Every painted model by its id, or empty for the plain look, which fetches none. */
const PAINTED = PLAIN || typeof document === 'undefined' ? new Map() : await loadPainted();

async function loadPainted() {
  const [{ theatres }, { GLTFLoader }] = await Promise.all([loadJson('data/iso/kit.json'), import('../../vendor/three-addons/GLTFLoader.js')]);
  const loader = new GLTFLoader();
  // France's alone until the other maps have theirs (I7).
  const got = await Promise.all(Object.entries({ ...theatres.france, ...theatres.men }).map(async ([id, { file }]) => {
    try {
      return [id, dress((await loader.loadAsync(file)).scene, ART.materials)];
    } catch (error) {
      console.warn(`${file} did not load: the plain ${id} stands in for it.`, error);
      return null;
    }
  }));
  return new Map(got.filter(Boolean));
}

/** A painted model at (x, y, z), turned `turn` radians anticlockwise from facing east, or null where there is none. */
export function painted(id, { x, y, z }, turn = 0, skin = SURFACE) {
  if (!PAINTED.has(id)) return null;
  const { body, lamps } = PAINTED.get(id), group = new THREE.Group();
  const solid = new THREE.Mesh(body, skin);
  solid.castShadow = solid.receiveShadow = true;
  group.add(solid);
  if (lamps) group.add(new THREE.Mesh(lamps, GLOW));
  // Each part is set down by itself, so that several pieces can be put in one group.
  for (const mesh of group.children) {
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
  }
  return group;
}

/** Something small lying on the ground, `size` times its own, or null where it has no painted model: then its printed marker does alone. */
export function lying(id, at, turn, size = 1) {
  const model = painted(id, at, turn);
  if (model) for (const mesh of model.children) mesh.scale.setScalar(size);
  return model;
}

/** Stand a piece there: the painted model in `group`, or the plain one in `baker` where there is none. */
export function stand(id, at, turn, group, baker) {
  const model = painted(id, at, turn);
  if (model) group.add(...model.children);
  else baker.model(id, at, turn);
}

/** The camera's setting (camera.js). */
export const cameraSetting = CAMERA;

export const NIGHT = {
  sky: '#141C26', // past the edge, where the land sinks into the dark
  moon: '#D6E2F5', moonStrength: 3.1, moonHeight: 43, moonFrom: 318, // degrees up, and round from north
  skyLight: '#B9CBE4', groundLight: '#6B6250', fill: 2.1,
};

/** What the garrison sees (ART-ISO.md, Mood and palette: the one new colour that carries meaning). */
export const TORCH = { colour: PLAIN ? '#FFD98A' : LIGHT.torch.edge, opacity: 0.28, edgeWidth: 2, edgeOpacity: 0.7, hoverOpacity: 0.34, hoverEdgeWidth: 4 };

/** What a map changes of the look, by the map's own name. An unlisted map changes nothing. */
export function mapLook(map) {
  return Object.values(ART.maps).find((m) => m.name === map.name) ?? {};
}

/** How the men stand (men.js). */
export const FIGURES = ART.figures;

/** The figure a man or an enemy is: by his role and rank, unless the table gives him a build of his own. */
export function figureOf(piece) {
  return piece.role ? FIGURES.of[piece.id] ?? (piece.leader ? 'leader' : piece.role) : piece.type;
}

/** The wires, burnt ground and cards of marks.js. */
export const MARKS = ART.marks;

/** Where a target's note before the drop is moved to on this map, by its id or `exfil`, in hexes; or null. */
export function noteAt(map, id) {
  return mapLook(map).notes?.[id] ?? null;
}

/** Where a target's DESTROYED stamp is moved to on this map, by its id, in hexes; or undefined, for the map's own. */
export function stampAt(map, id) {
  return mapLook(map).stamps?.[id];
}

/** How a terrain lies and is coloured on this map; one with no iso art is open ground (never broken, only plainer). */
export function terrainLook(id, look) {
  const change = look.terrain?.[id] ?? {};
  const base = ART.terrain[change.as ?? id] ?? ART.terrain[look.open] ?? { h: 0, a: '#7B7B62', b: '#7B7B62' };
  return { ...base, ...change };
}

/** The level that floods a terrain, in metres, or null. */
export function waterLevel(terrain) {
  return terrain.water ? ART.unit[`${terrain.water}Level`] : null;
}

export const WATER = '#3E5A6C';

export function growth(kind) {
  return ART.growth[kind] ?? null;
}

export function hasModel(id) {
  return id in ART.models;
}

export function materialColour(id) {
  return ART.materials[id]?.c ?? '#888888';
}

/** Whether a material lights itself: a window, a lamp. */
export function glows(id) {
  return (ART.materials[id]?.glow ?? 0) > 1;
}

// --- baking -------------------------------------------------------------------

// The models' tables are z up and north along y; the board's world is y up and south along z.
const Z_UP = new THREE.Matrix4().makeRotationX(-Math.PI / 2);

/**
 * Many small solids baked into one mesh, each vertex carrying its colour, so a
 * whole board of ground, trees and houses is drawn in a call or two.
 */
export class Baker {
  constructor() {
    this.lit = { position: [], normal: [], color: [] };
    this.glow = { position: [], normal: [], color: [] };
  }

  /** `shade` (0 to 1) sinks it that far into the night. */
  add(geometry, matrix, colour, { glow = false, shade = 0 } = {}) {
    const into = glow ? this.glow : this.lit;
    const solid = geometry.index ? geometry.toNonIndexed() : geometry;
    const at = solid.attributes.position, up = solid.attributes.normal;
    const c = new THREE.Color(colour);
    // In the lit look the haze is the hour's (shade.js), so all that is baked is that past the edge is dimmer.
    if (PLAIN) c.lerp(new THREE.Color(NIGHT.sky).multiplyScalar(0.4), shade);
    else if (shade) c.multiplyScalar(LIGHT.past.dim);
    const turn = new THREE.Matrix3().getNormalMatrix(matrix);
    // A mirrored part's faces are wound backwards: put them right.
    const order = matrix.determinant() < 0 ? [0, 2, 1] : [0, 1, 2];
    const v = new THREE.Vector3();
    for (let i = 0; i < at.count; i += 3) {
      for (const k of order) {
        v.fromBufferAttribute(at, i + k).applyMatrix4(matrix);
        into.position.push(v.x, v.y, v.z);
        v.fromBufferAttribute(up, i + k).applyMatrix3(turn).normalize();
        into.normal.push(v.x, v.y, v.z);
        into.color.push(c.r, c.g, c.b);
      }
    }
  }

  /** A model from the table, its foot at (x, y, z), turned `turn` radians anticlockwise from facing east. */
  model(id, { x, y, z }, turn = 0, size = 1, shade = 0) {
    for (const [shape, material, ...rest] of ART.models[id]?.parts ?? []) {
      this.part(shape, material, rest, { x, y, z }, turn, size, shade);
    }
  }

  /** One part as the table lists it: [shape, material, ...numbers, {options}], z up. */
  part(shape, material, rest, { x, y, z }, turn = 0, size = 1, shade = 0) {
    const root = new THREE.Matrix4().makeTranslation(x, y, z)
      .multiply(new THREE.Matrix4().makeRotationY(turn)).multiply(Z_UP).multiply(new THREE.Matrix4().makeScale(size, size, size));
    const options = rest.at(-1)?.constructor === Object ? rest.at(-1) : {};
    const args = options === rest.at(-1) ? rest.slice(0, -1) : rest;
    const colour = materialColour(material);
    for (const { geometry, matrix } of solids(shape, args, options)) {
      const sides = options.mirror ? [new THREE.Matrix4(), new THREE.Matrix4().makeScale(1, -1, 1)] : [new THREE.Matrix4()];
      for (const side of sides) this.add(geometry, root.clone().multiply(side).multiply(matrix), colour, { glow: glows(material), shade });
    }
  }

  /** What was baked, as a group to put in the scene. */
  mesh({ shadows = true } = {}) {
    const group = new THREE.Group();
    for (const [name, data] of [['lit', this.lit], ['glow', this.glow]]) {
      if (!data.position.length) continue;
      const geometry = new THREE.BufferGeometry();
      for (const key of ['position', 'normal', 'color']) geometry.setAttribute(key, new THREE.Float32BufferAttribute(data[key], 3));
      const mesh = new THREE.Mesh(geometry, name === 'lit' ? LIT : GLOW);
      mesh.castShadow = shadows && name === 'lit';
      mesh.receiveShadow = name === 'lit';
      group.add(mesh);
    }
    return group;
  }
}

const inHour = (material) => (PLAIN ? material : nightly(material));
const LIT = inHour(new THREE.MeshLambertMaterial({ vertexColors: true }));
const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });
const SURFACE = surface(LIGHT.kit);
/** The men's: the same, with more light in it, as dark men on dark grass are lost (ART-ISO.md, the pieces' own soft light). */
export const UNIFORM = PLAIN ? SURFACE : surface(LIGHT.men);
/** A figure that is only an idea of one, the first move shown to a new player: a pale shape, flat as the sheet's own marks. */
export const FAINT = new THREE.MeshBasicMaterial({ color: materialColour('chitpaper'), transparent: true, opacity: 0.72 });

/** What shows of a man through what hides him: flat, and drawn only where something already stands before him. */
const shapes = new Map();
export function silhouette(rim) {
  if (!shapes.has(rim)) shapes.set(rim, new THREE.MeshBasicMaterial({ color: materialColour(rim), depthFunc: THREE.GreaterDepth, depthWrite: false }));
  return shapes.get(rim);
}

/** How brightly windows and lamps burn, over the page's own white: past 1 they glow (finish.js). */
export function lampStrength(k) {
  for (const material of [GLOW, THIN.get(GLOW)]) material.color.setScalar(Math.max(1, k));
}

// --- tall things that thin out (ART-ISO.md, When tall things are in the way) -----

const FADED = 0.22;
// Drawn after the colour on the ground, so that shows through it.
// In the lit look that colour is laid on last of all, so what is thin must not hide it.
const thin = (material) => {
  const copy = Object.assign(material.clone(), { transparent: true, opacity: FADED, depthWrite: PLAIN });
  return material === LIT ? inHour(copy) : copy;
};
const UNLIT = inHour(new THREE.MeshLambertMaterial({ color: '#1B2128' }));
const THIN = new Map([[LIT, thin(LIT)], [GLOW, thin(GLOW)], [SURFACE, surface(LIGHT.kit, { transparent: true, opacity: FADED, depthWrite: false })]]);

/** Give what was baked a `lamps(on)`: its windows and lamps lit, or dark. */
export function lampsOf(group) {
  const lit = group.children.filter((mesh) => mesh.material === GLOW);
  group.lamps = (on) => { for (const mesh of lit) mesh.material = on ? GLOW : UNLIT; };
  return group;
}

/** Give what was baked a `fade(on)`: thinned out so the ground behind it can be read, or solid. */
export function fades(group) {
  const solid = group.children.map((mesh) => mesh.material);
  group.fade = (on) => group.children.forEach((mesh, i) => {
    mesh.material = on ? THIN.get(solid[i]) : solid[i];
    mesh.renderOrder = on ? 1000 : 0;
  });
  return group;
}

// --- what flies (shows.js) --------------------------------------------------------

const PLANE = { size: 1.35, ghost: 0.34 };

/** The Dakota, facing east, with a `strength(0 to 1)` for coming out of the dark; `ghost` for the faint grey one. */
export function aircraft({ ghost = false } = {}) {
  let plane = painted('dakota', { x: 0, y: 0, z: 0 });
  const own = !plane; // its geometry is its own, or the kit's
  if (plane) for (const mesh of plane.children) {
    mesh.scale.setScalar(PLANE.size);
    mesh.castShadow = !ghost;
  } else {
    const baker = new Baker();
    baker.model('dakota', { x: 0, y: 0, z: 0 }, 0, PLANE.size);
    plane = baker.mesh({ shadows: !ghost });
  }
  const materials = plane.children.map((mesh) => (mesh.material = ghost
    ? new THREE.MeshLambertMaterial({ color: '#AEB6BE', transparent: true })
    : mesh.material === SURFACE ? surface(LIGHT.kit, { transparent: true }) : Object.assign(mesh.material.clone(), { transparent: true })));
  plane.children.forEach((mesh) => { mesh.renderOrder = 2000; });
  plane.strength = (share) => {
    for (const m of materials) m.opacity = share * (ghost ? PLANE.ghost : 1);
    plane.visible = share > 0;
  };
  plane.discard = () => {
    if (own) for (const mesh of plane.children) mesh.geometry.dispose();
    for (const m of materials) m.dispose();
  };
  return plane;
}

const CANOPY = { radius: 1.7, lines: 2.4 };
const SILK_DOME = new THREE.SphereGeometry(CANOPY.radius, 12, 5, 0, 2 * Math.PI, 0, Math.PI / 2);
let silk = null;
let hanging = null;

/** An open canopy with a man under it, his feet at the origin. `dome` is the silk alone. */
export function canopy() {
  silk ??= new THREE.MeshLambertMaterial({ color: materialColour('silk'), side: THREE.DoubleSide });
  const jumper = painted('jumper', { x: 0, y: 0, z: 0 }, 0, UNIFORM);
  jumper?.scale.setScalar(FIGURES.size);
  if (!jumper && !hanging) {
    const baker = new Baker();
    baker.model('paratrooper', { x: 0, y: 0, z: 0 });
    hanging = baker.mesh();
  }
  const group = new THREE.Group();
  const man = jumper ?? hanging.clone();
  // The silk is as much larger as he is, and hangs as much higher.
  const size = jumper ? 1.35 : 1, high = jumper ? 6 : 1.8 + CANOPY.lines;
  const dome = painted('canopy', { x: 0, y: 0, z: 0 }) ?? new THREE.Mesh(SILK_DOME, silk);
  dome.castShadow = true;
  dome.position.y = high;
  group.add(man, dome);
  return Object.assign(group, { man, dome, size, high });
}

const degrees = (d) => ((d ?? 0) * Math.PI) / 180;
const move = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const scale = (x, y, z) => new THREE.Matrix4().makeScale(x, y, z);

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_BALL = new THREE.IcosahedronGeometry(0.5, 1);
// A gabled roof one metre each way, its ridge along x, standing on z = 0.
const UNIT_ROOF = (() => {
  const s = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  // Drawn in x and y and pushed along z: turn that to y, z and x.
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, -0.5, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1));
  return g;
})();

/** A cone or drum from a to b (z up), of radius r1 at a and r2 at b. */
function between(a, b, r1, r2, sides) {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
  const along = to.clone().sub(from);
  const geometry = new THREE.CylinderGeometry(r2, r1, along.length(), sides);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize());
  return { geometry, matrix: new THREE.Matrix4().compose(from.add(to).multiplyScalar(0.5), turn, new THREE.Vector3(1, 1, 1)) };
}

/** A flat plate `thick` deep through its corners, which go round it in order. */
function slab(corners, thick) {
  const points = corners.map((c) => new THREE.Vector3(...c));
  const across = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize().multiplyScalar(thick / 2);
  const over = points.map((p) => p.clone().add(across)), under = points.map((p) => p.clone().sub(across));
  const at = [];
  const tri = (...three) => { for (const p of three) at.push(p.x, p.y, p.z); };
  points.forEach((_, i) => {
    const j = (i + 1) % points.length;
    if (i > 0 && j > 0) {
      tri(over[0], over[i], over[j]);
      tri(under[0], under[j], under[i]);
    }
    tri(under[i], under[j], over[j]);
    tri(under[i], over[j], over[i]);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** The solids one part is made of, z up, as terrain-art.json's _models says. What a shape cannot be yet, it leaves out. */
function solids(shape, args, o) {
  const turned = new THREE.Matrix4().makeRotationZ(degrees(o.turn)).multiply(new THREE.Matrix4().makeRotationY(degrees(o.tilt)));
  switch (shape) {
    case 'box': {
      const [at, size] = args;
      return [{ geometry: UNIT_BOX, matrix: move(...at).multiply(turned).multiply(scale(...size)).multiply(move(0, 0, 0.5)) }];
    }
    case 'roof': {
      const [at, size] = args;
      return [{ geometry: UNIT_ROOF, matrix: move(...at).multiply(turned).multiply(scale(...size)) }];
    }
    case 'drum': {
      const [at, r, h, r2 = r] = args;
      const axis = { x: [1, 0, 0], y: [0, 1, 0] }[o.axis];
      const end = axis ?? [0, 0, 1];
      const from = axis ? end.map((v) => (-v * h) / 2) : [0, 0, 0];
      const drum = between(from, from.map((v, i) => v + end[i] * h), r, r2, o.sides ?? 12);
      return [{ geometry: drum.geometry, matrix: move(...at).multiply(scale(1, 1, axis ? o.flat ?? 1 : 1)).multiply(turned).multiply(drum.matrix) }];
    }
    case 'ball': return [{ geometry: UNIT_BALL, matrix: move(...args[0]).multiply(scale(...args[1])) }];
    case 'limb': return [between(args[0], args[1], args[2], args[3], 7)];
    case 'lathe': {
      const [y, z, line] = args;
      const geometry = new THREE.LatheGeometry(line.map(([x, r]) => new THREE.Vector2(r, x)), 12);
      return [{ geometry, matrix: move(0, y, z).multiply(scale(1, 1, o.flat ?? 1)).multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2)) }];
    }
    case 'bags': {
      const [r, courses, gap] = args;
      const n = Math.floor((2 * Math.PI * r) / 0.62), out = [];
      for (let c = 0; c <= courses; c++) {
        for (let i = 0; i < n; i++) {
          const a = ((i + 0.5 * (c % 2)) * 2 * Math.PI) / n;
          // The gap is at the front as the table has it: the south.
          if (Math.abs((((a * 180) / Math.PI + 90 + 180) % 360) - 180) < gap / 2) continue;
          out.push({ geometry: UNIT_BALL, matrix: move(r * Math.cos(a), r * Math.sin(a), 0.13 + c * 0.24).multiply(new THREE.Matrix4().makeRotationZ(a)).multiply(scale(0.36, 0.7, 0.3)) });
        }
      }
      return out;
    }
    case 'plate': return [{ geometry: slab(args[0], args[1]), matrix: new THREE.Matrix4() }];
    default: return []; // hull: the boat's, which comes with its map (I7)
  }
}
