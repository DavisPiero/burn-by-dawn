"""Writes the game's models from a theatre's master .blend, which it only reads.

    "/Applications/Blender 5.2.app/Contents/MacOS/Blender" -b --factory-startup -noaudio \
        --python-exit-code 1 --python tools/iso/export.py -- france

Every collection at the top of the scene is a model, named by its id: it becomes
assets/iso/<theatre>/<id>.glb and a line in data/iso/kit.json, with its size as
the game measures it (x along, y up, z towards the player). Modifiers are applied
in what is written, not in the master.
"""

import json
import os
import sys

import bpy

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
THEATRE = sys.argv[sys.argv.index("--") + 1]
KIT = os.path.join(REPO, "data", "iso", "kit.json")
OUT = os.path.join(REPO, "assets", "iso", THEATRE)

bpy.ops.wm.open_mainfile(filepath=os.path.join(REPO, "assets", "Source", "iso", f"{THEATRE}.blend"))
os.makedirs(OUT, exist_ok=True)
pieces = list(bpy.context.scene.collection.children)
for c in pieces:
    c.hide_viewport = False
for layer in bpy.context.view_layer.layer_collection.children:
    layer.exclude = layer.hide_viewport = False

models = {}
for c in sorted(pieces, key=lambda c: c.name):
    bpy.ops.object.select_all(action="DESELECT")
    # One mesh a piece: the game draws it in one go, so its parts are only worth having in Blender.
    graph = bpy.context.evaluated_depsgraph_get()
    copies = []
    for ob in [o for o in c.all_objects if o.type == "MESH" and not o.hide_render]:
        mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(graph), preserve_all_data_layers=False, depsgraph=graph)
        mesh.transform(ob.matrix_world)
        copy = bpy.data.objects.new(ob.name, mesh)
        bpy.context.scene.collection.objects.link(copy)
        copies.append(copy)
    for o in copies:
        o.select_set(True)
    bpy.context.view_layer.objects.active = copies[0]
    bpy.ops.object.join()
    one = bpy.context.view_layer.objects.active
    one.name = c.name
    path = os.path.join(OUT, f"{c.name}.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_texcoords=False,
                              export_materials="EXPORT", export_animations=False, export_skins=False, export_morph=False)
    corners = [v.co for v in one.data.vertices]
    low, high = [[pick(v[i] for v in corners) for i in range(3)] for pick in (min, max)]
    one.data.calc_loop_triangles()
    models[c.name] = {
        "file": f"assets/iso/{THEATRE}/{c.name}.glb",
        "from": [round(v, 2) for v in (low[0], low[2], -high[1])], "to": [round(v, 2) for v in (high[0], high[2], -low[1])],
        "triangles": len(one.data.loop_triangles),
    }
    bpy.data.objects.remove(one)

kit = {"_comment": "The isometric board's models, written by tools/iso/export.py from each theatre's master .blend: never by hand. from, to: the model's box in metres, x along it, y up, z towards the player.", "theatres": {}}
if os.path.exists(KIT):
    with open(KIT) as f:
        kit = json.load(f)
kit["theatres"][THEATRE] = models
with open(KIT, "w") as f:
    json.dump(kit, f, indent=2)
    f.write("\n")
for name, m in models.items():
    print(name, m["triangles"], "triangles,", round(os.path.getsize(os.path.join(REPO, m["file"])) / 1024), "KB", m["from"], m["to"])
