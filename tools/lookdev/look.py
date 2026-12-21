"""
Burn by Dawn - the look (ART-ISO.md): materials, the night's light, and the film grade.

Everything here is something a browser can do with Three.js in real time: physical materials
with made textures, one shadow-casting key, a little bloom, and a grade over the picture.
"""

import math

import bpy
import numpy as np
from mathutils import Quaternion, Vector

from build_board import lamp, lerp, math_node, nodes_of
from land import linear

_mats = {}
EDGE = {"centre": (0, 0), "half": (45, 28)}      # the board's own box, set for each map
MOON_FAR = 600.0                                  # metres to the moon's spot: far enough that its shadows fall parallel
MOON_POOL = (1.45, 2.3)                           # the moon's pool, in board ellipses (1 meets each edge's middle): full light to here, dark here
DUSK = (0.45, 14.0)                               # past the board's edge the night takes this much of the light, over these metres
MOON_WATTS = 4 * math.pi                          # a spot's watts per (W/m^2 at the centre) per metre squared
MIST = 38.0                                       # metres from the board's edge to nothing but night


def reset():
    _mats.clear()


def attribute(t, name):
    n = t.nodes.new("ShaderNodeAttribute")
    n.attribute_name = name
    return n


def noise(t, scale, detail=3.0, vector=None, stretch=None):
    geo = vector or t.nodes.new("ShaderNodeNewGeometry").outputs["Position"]
    if stretch:
        s = t.nodes.new("ShaderNodeVectorMath")
        s.operation = "MULTIPLY"
        s.inputs[1].default_value = stretch
        t.links.new(geo, s.inputs[0])
        geo = s.outputs[0]
    n = t.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = scale, detail
    t.links.new(geo, n.inputs["Vector"])
    return n.outputs[0]


def mixed(t, a, b, k):
    """Two colours (a socket or a triple each), mixed by k."""
    n = t.nodes.new("ShaderNodeMix")
    n.data_type = "RGBA"
    for i, v in ((6, a), (7, b)):
        if hasattr(v, "node"):
            t.links.new(v, n.inputs[i])
        else:
            n.inputs[i].default_value = (*v, 1)
    if hasattr(k, "node"):
        t.links.new(k, n.inputs[0])
    else:
        n.inputs[0].default_value = k
    return n.outputs[2]


def scaled(t, colour, k):
    n = t.nodes.new("ShaderNodeVectorMath")
    n.operation = "SCALE"
    t.links.new(colour, n.inputs[0])
    if hasattr(k, "node"):
        t.links.new(k, n.inputs["Scale"])
    else:
        n.inputs["Scale"].default_value = k
    return n.outputs[0]


def ramp(t, a, b, x):
    """0 below a, 1 above b."""
    return math_node(t, "DIVIDE", math_node(t, "SUBTRACT", x, a), b - a, clamp=True)


def past_edge(t):
    """Metres past the board's edge: 0 on the board."""
    geo = t.nodes.new("ShaderNodeNewGeometry")
    sep = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(geo.outputs["Position"], sep.inputs[0])
    out = []
    for i in (0, 1):
        d = math_node(t, "SUBTRACT", math_node(t, "ABSOLUTE", math_node(t, "SUBTRACT", sep.outputs[i], EDGE["centre"][i])), EDGE["half"][i])
        out.append(math_node(t, "MAXIMUM", d, 0.0))
    return math_node(t, "SQRT", math_node(t, "ADD", math_node(t, "MULTIPLY", out[0], out[0]), math_node(t, "MULTIPLY", out[1], out[1])))


def smooth(t, x):
    return math_node(t, "MULTIPLY", math_node(t, "MULTIPLY", x, x), math_node(t, "SUBTRACT", 3.0, math_node(t, "MULTIPLY", x, 2.0)))


def beyond(t):
    """0 on the board, rising to 1 where the land past it is lost in the night. Broken, so it drifts like mist."""
    d = past_edge(t)
    wisp = math_node(t, "MULTIPLY", math_node(t, "SUBTRACT", noise(t, 0.07, 4), 0.5), 15.0)
    d = math_node(t, "DIVIDE", math_node(t, "SUBTRACT", math_node(t, "ADD", d, math_node(t, "MULTIPLY", wisp, ramp(t, 1.0, 9.0, d))), 1.0), MIST, clamp=True)
    return math_node(t, "MULTIPLY", math_node(t, "MULTIPLY", d, d), math_node(t, "SUBTRACT", 3.0, math_node(t, "MULTIPLY", d, 2.0)))


def finish(t, shader, out):
    """Every material ends here: past the board's edge it gives way to the night."""
    # The penumbra: the board lit evenly, the land past its edge falling softly into the dark (the operator's).
    dark = t.nodes.new("ShaderNodeEmission")
    dark.inputs["Strength"].default_value = 0.0
    dusk = t.nodes.new("ShaderNodeMixShader")
    dusk.name = "dusk"
    depth = math_node(t, "MULTIPLY", smooth(t, math_node(t, "DIVIDE", past_edge(t), DUSK[1], clamp=True)), DUSK[0])
    depth.node.name = "duskdepth"  # set_night eases it off by first light
    t.links.new(depth, dusk.inputs[0])
    t.links.new(shader, dusk.inputs[1])
    t.links.new(dark.outputs[0], dusk.inputs[2])
    haze = t.nodes.new("ShaderNodeEmission")
    haze.name = "haze"
    mix = t.nodes.new("ShaderNodeMixShader")
    t.links.new(beyond(t), mix.inputs[0])
    t.links.new(dusk.outputs[0], mix.inputs[1])
    t.links.new(haze.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], out.inputs["Surface"])


def principled(t, colour=None, rough=0.9, metal=0.0, height=None, strength=0.5, distance=0.1):
    p = t.nodes.new("ShaderNodeBsdfPrincipled")
    for key, v in (("Base Color", colour), ("Roughness", rough), ("Metallic", metal)):
        if v is None:
            continue
        if hasattr(v, "node"):
            t.links.new(v, p.inputs[key])
        else:
            p.inputs[key].default_value = v
    if height is not None:
        b = t.nodes.new("ShaderNodeBump")
        b.inputs["Distance"].default_value = distance
        if hasattr(strength, "node"):
            t.links.new(strength, b.inputs["Strength"])
        else:
            b.inputs["Strength"].default_value = strength
        t.links.new(height, b.inputs["Height"])
        t.links.new(b.outputs[0], p.inputs["Normal"])
    return p


def surface(art, name):
    """A material from terrain-art.json: two colours worn into each other, a grain, and grime toward the ground."""
    if name in _mats:
        return _mats[name]
    spec = art["materials"][name]
    m, t, out = nodes_of(name)
    c, d = tuple(linear(spec["c"])), tuple(linear(spec["d"]))
    if spec.get("glow", 0) >= 1:
        em = t.nodes.new("ShaderNodeEmission")
        em.name = "lamplight" if name == "window" else "bulb"
        em.inputs["Color"].default_value = (*c, 1)
        em.inputs["Strength"].default_value = spec["glow"]
        em["full"] = spec["glow"]
        finish(t, em.outputs[0], out)
        _mats[name] = m
        return m
    where = t.nodes.new("ShaderNodeTexCoord").outputs["Object"]
    grain = spec.get("grain", 2.0)
    fine = noise(t, grain, 5, where)
    colour = mixed(t, c, d, ramp(t, 0.36, 0.66, noise(t, 0.9, 4, where)))
    height = fine
    if spec.get("blocks"):
        b = t.nodes.new("ShaderNodeTexVoronoi")
        b.inputs["Scale"].default_value = 2.6
        b.feature = "DISTANCE_TO_EDGE"
        s = t.nodes.new("ShaderNodeVectorMath")
        s.operation = "MULTIPLY"
        s.inputs[1].default_value = (1, 1, 1.7)
        t.links.new(where, s.inputs[0])
        t.links.new(s.outputs[0], b.inputs["Vector"])
        joint = ramp(t, 0.0, 0.10, b.outputs[0])
        colour = scaled(t, colour, math_node(t, "ADD", 0.62, math_node(t, "MULTIPLY", joint, 0.38)))
        height = math_node(t, "ADD", math_node(t, "MULTIPLY", fine, 0.4), joint)
    if spec.get("rows"):
        w = t.nodes.new("ShaderNodeSeparateXYZ")
        t.links.new(where, w.inputs[0])
        row = math_node(t, "FRACT", math_node(t, "MULTIPLY", w.outputs[2], 5.5))
        colour = scaled(t, colour, math_node(t, "ADD", 0.70, math_node(t, "MULTIPLY", row, 0.40)))
        height = math_node(t, "ADD", math_node(t, "MULTIPLY", fine, 0.5), row)
    colour = scaled(t, colour, math_node(t, "ADD", 0.72, math_node(t, "MULTIPLY", fine, 0.56)))
    if spec.get("snow"):      # snow lies on whatever faces up
        up = t.nodes.new("ShaderNodeSeparateXYZ")
        t.links.new(t.nodes.new("ShaderNodeNewGeometry").outputs["Normal"], up.inputs[0])
        lies = ramp(t, 0.55, 0.75, math_node(t, "ADD", up.outputs[2], math_node(t, "MULTIPLY", math_node(t, "SUBTRACT", fine, 0.5), 0.7)))
        colour = mixed(t, colour, tuple(linear("#D6DDE5")), lies)
    p = principled(t, colour, spec.get("rough", 0.8), spec.get("metal", 0.0), height, spec.get("bump", 0.1), 0.12)
    if spec.get("glow"):
        p.inputs["Emission Color"].default_value = (*c, 1)
        p.inputs["Emission Strength"].default_value = spec["glow"]
    finish(t, p.outputs[0], out)
    _mats[name] = m
    return m


def ground():
    """One shader for all the land: its colours and surfaces come painted on the mesh, the fine grain is made here."""
    if "ground" in _mats:
        return _mats["ground"]
    m, t, out = nodes_of("ground")
    colour, masks, torch = attribute(t, "land_colour"), attribute(t, "land_masks"), attribute(t, "land_torch")
    k = t.nodes.new("ShaderNodeSeparateColor")
    t.links.new(masks.outputs["Color"], k.inputs[0])
    grass, rock, snow, gloss = k.outputs[0], k.outputs[1], k.outputs[2], masks.outputs["Alpha"]
    blades = noise(t, 7.5, 4, stretch=(1.0, 0.45, 1.0))
    clods = noise(t, 2.1, 6)
    grit = noise(t, 11.0, 3)
    tone = math_node(t, "ADD", math_node(t, "MULTIPLY", clods, 0.55), math_node(t, "MULTIPLY", math_node(t, "ADD", math_node(t, "MULTIPLY", blades, grass), math_node(t, "MULTIPLY", grit, math_node(t, "SUBTRACT", 1.0, grass))), 0.75))
    flat = math_node(t, "MULTIPLY", snow, 0.75)
    tone = math_node(t, "ADD", math_node(t, "MULTIPLY", math_node(t, "ADD", tone, 0.36), math_node(t, "SUBTRACT", 1.0, flat)), flat)
    c = scaled(t, colour.outputs["Color"], tone)
    lit = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(torch.outputs["Vector"], lit.inputs[0])
    # Past the edge the land drops at once into shade, so the board reads as the lit ground.
    c = scaled(t, c, math_node(t, "SUBTRACT", 1.0, math_node(t, "MULTIPLY", lit.outputs[2], 0.52)))
    height = math_node(t, "ADD", math_node(t, "MULTIPLY", clods, math_node(t, "ADD", 0.35, math_node(t, "MULTIPLY", rock, 2.2))), math_node(t, "MULTIPLY", math_node(t, "ADD", math_node(t, "MULTIPLY", blades, grass), math_node(t, "MULTIPLY", grit, 0.30)), 0.55))
    strength = math_node(t, "SUBTRACT", 0.62, math_node(t, "MULTIPLY", math_node(t, "MAXIMUM", gloss, snow), 0.42))
    rough = math_node(t, "SUBTRACT", 0.96, math_node(t, "MULTIPLY", gloss, 0.74))
    p = principled(t, c, rough, 0.0, height, strength, 0.16)
    p.inputs["Specular IOR Level"].default_value = 0.35
    # Torchlight falls on the ground's own colour and grain, as light does.
    light = t.nodes.new("ShaderNodeVectorMath")
    light.operation = "MULTIPLY"
    warm = t.nodes.new("ShaderNodeRGB")
    warm.outputs[0].default_value = (1.0, 0.46, 0.12, 1)  # lamplight, never pale sand
    lifted = t.nodes.new("ShaderNodeVectorMath")
    lifted.operation = "ADD"
    lifted.inputs[1].default_value = (0.035, 0.035, 0.035)
    # By the ground's brightness, not its colour: green grass under amber light came out olive, then the
    # film curve paled it to sand however strong it burned.
    grey = t.nodes.new("ShaderNodeRGBToBW")
    t.links.new(c, grey.inputs[0])
    t.links.new(grey.outputs[0], lifted.inputs[0])
    t.links.new(lifted.outputs[0], light.inputs[0])
    t.links.new(warm.outputs[0], light.inputs[1])
    power = t.nodes.new("ShaderNodeValue")
    power.name = "torchpower"
    em = t.nodes.new("ShaderNodeEmission")
    t.links.new(light.outputs[0], em.inputs["Color"])
    t.links.new(math_node(t, "ADD", math_node(t, "MULTIPLY", lit.outputs[0], power.outputs[0]), math_node(t, "MULTIPLY", math_node(t, "MULTIPLY", lit.outputs[1], power.outputs[0]), 0.62)), em.inputs["Strength"])
    add = t.nodes.new("ShaderNodeAddShader")
    t.links.new(p.outputs[0], add.inputs[0])
    t.links.new(em.outputs[0], add.inputs[1])
    finish(t, add.outputs[0], out)
    _mats["ground"] = m
    return m


def water():
    """Dark water: clear at the bank, deep in the middle, ripples that break the moon into a path."""
    if "water" in _mats:
        return _mats["water"]
    m, t, out = nodes_of("water")
    masks, torch = attribute(t, "land_masks"), attribute(t, "land_torch")
    k = t.nodes.new("ShaderNodeSeparateColor")
    t.links.new(masks.outputs["Color"], k.inputs[0])
    depth = k.outputs[0]
    shade = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(torch.outputs["Vector"], shade.inputs[0])
    colour = mixed(t, (0.060, 0.070, 0.050), (0.010, 0.021, 0.026), ramp(t, 0.05, 0.75, depth))
    foam = math_node(t, "MULTIPLY", math_node(t, "SUBTRACT", 1.0, ramp(t, 0.0, 0.24, math_node(t, "ADD", depth, math_node(t, "MULTIPLY", math_node(t, "SUBTRACT", noise(t, 1.8, 4), 0.5), 0.30)))), 0.46)  # a soft lapping line, broken, so the shore is not cut out
    colour = mixed(t, colour, (0.40, 0.47, 0.48), foam)
    ripple = math_node(t, "ADD", noise(t, 1.25, 3, stretch=(0.55, 1.7, 1)), math_node(t, "MULTIPLY", noise(t, 4.2, 2, stretch=(0.6, 1.6, 1)), 0.32))
    p = principled(t, colour, 0.09, 0.0, ripple, 0.55, 0.11)  # glassier: the banks and trees show in it
    p.inputs["IOR"].default_value = 1.33
    em = t.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (0.50, 0.38, 0.18, 1)
    t.links.new(math_node(t, "ADD", math_node(t, "MULTIPLY", shade.outputs[0], 0.16), math_node(t, "MULTIPLY", shade.outputs[1], 0.5)), em.inputs["Strength"])
    add = t.nodes.new("ShaderNodeAddShader")
    t.links.new(p.outputs[0], add.inputs[0])
    t.links.new(em.outputs[0], add.inputs[1])
    finish(t, add.outputs[0], out)
    _mats["water"] = m
    return m


def leaf():
    """Leaves and grass: the colour and the way each faces are painted on; light comes through them a little."""
    if "leaf" in _mats:
        return _mats["leaf"]
    m, t, out = nodes_of("leaf")
    colour, face = attribute(t, "leaf_colour"), attribute(t, "leaf_normal")
    p = t.nodes.new("ShaderNodeBsdfPrincipled")
    p.inputs["Roughness"].default_value = 0.62
    p.inputs["Specular IOR Level"].default_value = 0.3
    t.links.new(colour.outputs["Vector"], p.inputs["Base Color"])
    t.links.new(face.outputs["Vector"], p.inputs["Normal"])
    thin = t.nodes.new("ShaderNodeBsdfTranslucent")
    t.links.new(scaled(t, colour.outputs["Vector"], 1.25), thin.inputs["Color"])
    t.links.new(face.outputs["Vector"], thin.inputs["Normal"])
    mix = t.nodes.new("ShaderNodeMixShader")
    mix.inputs[0].default_value = 0.22
    t.links.new(p.outputs[0], mix.inputs[1])
    t.links.new(thin.outputs[0], mix.inputs[2])
    finish(t, mix.outputs[0], out)
    _mats["leaf"] = m
    return m


# ---------------------------------------------------------------- the night

# night (0 is turn 1, 1 the last turn): the key (colour, power, compass bearing, height), the sky's fill
# (colour, power), the haze the land is lost in, how bright lamps burn, the moon's path on the water, exposure.
HOURS = [
    (0.0, (0.60, 0.77, 1.00), 3.85, 318, 43, (0.30, 0.42, 0.66), 0.50, (0.0200, 0.0320, 0.0550), 1.00, 0.42, 0.66),
    (0.6, (0.66, 0.80, 1.00), 2.8, 304, 35, (0.33, 0.42, 0.62), 0.56, (0.0290, 0.0370, 0.0560), 0.95, 0.36, 0.66),
    (0.7, (1.00, 0.62, 0.50), 2.4, 72, 9, (0.42, 0.42, 0.58), 0.66, (0.0600, 0.0570, 0.0820), 0.80, 0.30, 0.65),
    (0.93, (1.00, 0.70, 0.43), 6.4, 70, 16, (0.44, 0.50, 0.68), 0.72, (0.2300, 0.1700, 0.1500), 0.50, 0.16, 0.32),
    (1.0, (1.00, 0.80, 0.58), 6.6, 76, 24, (0.50, 0.56, 0.70), 0.78, (0.3200, 0.2600, 0.2250), 0.25, 0.12, 0.20),
]


def light_rig(coll, people=None, shine=(0.0, 200.0), waters=None):
    """shine: how far east of the camera the water lies, and how far off, so the moon's path falls on it."""
    # The moon as a far spot on the board: full on the play area, dying softly into the land past it.
    key = lamp(coll, "key", "SPOT", (0, 0, 60), (1, 1, 1), 1.0, radius=MOON_FAR * math.tan(math.radians(0.45)), cone=1.0, blend=1.0)
    # From the player's side, casting nothing: what faces him is dim, never a black shape.
    lamp(coll, "bounce", "SUN", (0, 0, 60), (1, 1, 1), 1.0, aim=Vector((-0.2, 0.72, -0.66)), shadow=False)
    # And one that falls on the men alone, so each side is told apart wherever he stands.
    face = lamp(coll, "pieces", "SUN", (0, 0, 60), (1.0, 0.95, 0.88), 1.0, aim=Vector((0.35, 0.80, -0.55)), shadow=False)
    if people:
        face.light_linking.receiver_collection = people
    # The moon's path: a light that does nothing but glint, standing where the camera would catch it.
    path = lamp(coll, "glint", "SUN", (0, 0, 60), (0.80, 0.90, 1.0), 1.0, aim=Vector((-shine[0] / shine[1], -0.788, -0.616)), shadow=False)
    path.data.diffuse_factor = 0.0
    path.data.angle = math.radians(5)
    if waters:
        path.light_linking.receiver_collection = waters


def set_night(t, exposure=0.0, torch=1.0):
    t = max(0.0, min(1.0, t))
    a = max((h for h in HOURS if h[0] <= t), key=lambda h: h[0])
    b = min((h for h in HOURS if h[0] >= t), key=lambda h: h[0])
    night_side = t < 0.8
    u = 0 if a is b else (t - a[0]) / (b[0] - a[0])
    _, colour, power, az, el, fill, fill_power, haze, lamps, glint, expose = [lerp(x, y, u) for x, y in zip(a, b)]
    key = bpy.data.objects["BBD_key"]
    az, el = math.radians(az), math.radians(el)
    stands = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
    key.rotation_euler = (-stands).to_track_quat("-Z", "Y").to_euler()
    key.location = Vector((*EDGE["centre"], 0)) + stands * MOON_FAR
    # The pool is the board's own oblong: full light on every hex, falling softly to dark on the land past
    # it (rule 3: no hex darker than another). A spot's pool is an ellipse in its own frame; find the roll
    # and squash that land it on the ground as the board's ellipse, however the moon stands.
    turn = key.rotation_euler.to_quaternion()
    ground = np.array([[(w - stands * (w.z / stands.z))[i] for w in (turn @ Vector((1, 0, 0)), turn @ Vector((0, 1, 0)))] for i in (0, 1)])
    m = ground.T @ np.diag([1 / EDGE["half"][0] ** 2, 1 / EDGE["half"][1] ** 2]) @ ground
    size, axes = np.linalg.eigh(m)
    if np.linalg.det(axes) < 0:
        axes[:, 1] = -axes[:, 1]
    key.rotation_euler = (turn @ Quaternion((0, 0, 1), math.atan2(axes[1, 0], axes[0, 0]))).to_euler()
    stretch = 1 / np.sqrt(size)
    key.scale = (*(stretch / stretch.max()), 1.0)
    full, reach = MOON_POOL[0] * stretch.max(), MOON_POOL[1] * stretch.max()
    if not night_side:  # by dawn the pool has opened so wide the sun lights the land evenly
        full, reach = full * 4, reach * 4
    key.data.spot_size = 2 * math.atan(reach / MOON_FAR)
    key.data.spot_blend = 1.0 - (full / reach) ** 2  # Blender blends by the square of the distance out
    key.data.color, key.data.energy = colour, power * MOON_WATTS * MOON_FAR ** 2
    bounce = bpy.data.objects["BBD_bounce"].data
    bounce.color, bounce.energy = fill, fill_power * 2.6
    bpy.data.objects["BBD_pieces"].data.energy = 1.05 if night_side else 0.6
    bpy.data.objects["BBD_glint"].data.energy = glint
    world = bpy.context.scene.world or bpy.data.worlds.new("BBD_world")
    bpy.context.scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value, bg.inputs[1].default_value = (*fill, 1), fill_power
    for m in bpy.data.materials:
        if not m.name.startswith("BBD_") or not m.node_tree:
            continue
        for n in m.node_tree.nodes:
            if n.name.startswith("haze"):
                n.inputs["Color"].default_value = (*haze, 1)
            elif n.name.startswith("duskdepth"):
                n.inputs[1].default_value = DUSK[0] * (1.0 if night_side else 0.25)
            elif n.name.startswith("torchpower"):
                n.outputs[0].default_value = (1.1 + 1.7 * lamps) * torch  # kept low: brighter, the film curve bleaches them to sand
            elif n.name.startswith(("lamplight", "bulb")) and "full" in n:
                n.inputs["Strength"].default_value = n["full"] * (0.35 + 0.65 * lamps)
    for ob in bpy.data.objects:
        if ob.type == "LIGHT" and ob.name.startswith(("BBD_window", "BBD_torch", "BBD_headlamp")):
            ob.data["full"] = ob.data.get("full", ob.data.energy)
            ob.data.energy = ob.data["full"] * lamps
    bpy.context.scene.view_settings.exposure = expose + exposure


# ---------------------------------------------------------------- the camera's film

def setup_render(width=1600, height=1000, samples=64):
    sc = bpy.context.scene
    for engine in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        try:
            sc.render.engine = engine
            break
        except TypeError:
            continue
    sc.render.resolution_x, sc.render.resolution_y = width, height
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "AgX"
    for look in ("AgX - Medium High Contrast", "AgX - Punchy", "None"):
        try:
            sc.view_settings.look = look
            break
        except TypeError:
            continue
    e = sc.eevee
    for key, v in (("taa_render_samples", samples), ("use_raytracing", True), ("use_shadows", True), ("shadow_ray_count", 2), ("shadow_step_count", 6), ("use_fast_gi", True), ("fast_gi_distance", 6.0)):
        if hasattr(e, key):
            setattr(e, key, v)
    bloom(sc)


def bloom(sc):
    if not hasattr(sc, "compositing_node_group"):
        return
    t = bpy.data.node_groups.get("BBD_grade") or bpy.data.node_groups.new("BBD_grade", "CompositorNodeTree")
    t.nodes.clear()
    if not t.interface.items_tree:
        t.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    src, g, out = t.nodes.new("CompositorNodeRLayers"), t.nodes.new("CompositorNodeGlare"), t.nodes.new("NodeGroupOutput")
    for key, value in (("Type", "Bloom"), ("Threshold", 2.0), ("Strength", 0.40), ("Size", 0.35), ("Saturation", 0.9)):
        if key in g.inputs:
            g.inputs[key].default_value = value
    t.links.new(src.outputs["Image"], g.inputs["Image"])
    t.links.new(g.outputs["Image"], out.inputs[0])
    sc.compositing_node_group = t


def grade(path, night, seed=1):
    """The last pass over the finished frame, as a colourist would: cool shadows and warm lights, a soft
    S-curve, a little more colour, the corners held down, and a breath of film grain. Saved as a JPEG beside it."""
    im = bpy.data.images.load(path)
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    c = px.reshape(h, w, 4)[..., :3]
    luma = (c @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    cool, warm = np.array([-0.012, 0.000, 0.022]), np.array([0.020, 0.006, -0.022])
    c = c + cool * (1 - luma) ** 2 * (1 - 0.5 * night) + warm * luma ** 1.5
    c = np.clip(c, 0, 1)
    c = c * (1 - 0.38) + 0.38 * (c * c * (3 - 2 * c))
    luma = (c @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    c = luma + (c - luma) * 1.14
    y, x = np.mgrid[-1:1:h * 1j, -1:1:w * 1j]
    d = np.sqrt((x * 0.92) ** 2 + (y * 0.95) ** 2)
    v = np.clip((d - 0.62) / 0.8, 0, 1)
    c = c * (1 - 0.26 * (v * v * (3 - 2 * v)))[..., None]
    c = c + np.random.default_rng(seed).normal(0, 0.0055, (h, w, 1))
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = np.clip(c, 0, 1)
    im.pixels.foreach_set(px.reshape(-1))
    im.file_format = "JPEG"
    out = path.rsplit(".", 1)[0] + ".jpg"
    im.save(filepath=out, quality=93)
    bpy.data.images.remove(im)
    return out
