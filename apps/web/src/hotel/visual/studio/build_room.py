"""Run from this directory with Blender 4.5 -b --factory-startup -P build_room.py."""
from pathlib import Path
from math import pi, sin, cos
import bpy
from mathutils import Vector

root = Path(__file__).resolve().parent
public = root.parents[3] / "public" / "hotel"
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.render.engine = "CYCLES"
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_percentage = 100
scene.world = bpy.data.worlds.new("Evening")
scene.world.color = (.04, .06, .11)
bpy.context.preferences.filepaths.save_version = 0


def material(name, rgb, rough=.5, metal=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    shader = m.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Roughness"].default_value = rough
    shader.inputs["Metallic"].default_value = metal
    return m


def finish(obj, name, mat, bevel):
    obj.name = name
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new("Eased edge", "BEVEL")
        mod.width, mod.segments = bevel, 5
        obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")
    return obj


def box(name, xyz, size, mat, bevel=.002):
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz)
    obj = bpy.context.object
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, name, mat, bevel)


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def camera(name, xyz, target, lens):
    bpy.ops.object.camera_add(location=xyz)
    cam = bpy.context.object
    cam.name, cam.data.lens = name, lens
    aim(cam, target)
    return cam


def area(name, xyz, color, power, size):
    bpy.ops.object.light_add(type="AREA", location=xyz)
    light = bpy.context.object
    light.name, light.data.color = name, color
    light.data.energy, light.data.size = power, size
    aim(light, (0, 0, .06))
    return light


opal = material("Satin opal", (.56, .49, .4), .38)
brass = material("Smoked brass", (.26, .126, .055), .31, .84)
rubber = material("Felt foot", (.012, .01, .009), .88)
bpy.ops.object.empty_add(type="PLAIN_AXES", location=(0, 0, 0))
pivot = bpy.context.object
pivot.name = "lamp"
pivot.empty_display_size = .04
foot = box("Lamp.Felt", (0, 0, .0015), (.262, .069, .003), rubber, .001)
base = box("Lamp.Bronze", (0, 0, .012), (.28, .079, .019), brass, .004)
lip = box("Lamp.Retainer", (0, 0, .0215), (.274, .073, .003), brass, .001)
# Closed semicircular extrusion with rounded shoulders and a recessed foot.
n = 97
verts = [(.136*cos(pi*i/(n-1)), y, .022+.136*sin(pi*i/(n-1)))
         for y in (-.033, .033) for i in range(n)]
faces = [tuple(range(n)), tuple(reversed(range(n, 2*n)))]
for i in range(n):
    j = (i+1) % n
    faces.append((i, n+i, n+j, j))
mesh = bpy.data.meshes.new("Opal shell")
mesh.from_pydata(verts, [], faces)
mesh.update()
diffuser = bpy.data.objects.new("Lamp.Diffuser", mesh)
scene.collection.objects.link(diffuser)
finish(diffuser, "Lamp.Diffuser", opal, .009)
for part in (foot, base, lip, diffuser):
    part.parent = pivot

bpy.ops.object.select_all(action="DESELECT")
for obj in (pivot, *pivot.children):
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(root / "half-sun.glb"), use_selection=True,
                          export_apply=True, export_format="GLB")
area("Sky through window", (.36, .32, .48), (.55, .72, 1), 6, .56)
area("Oak bounce", (-.25, -.38, .12), (1, .63, .39), .26, .42)
area("Blue fill", (.5, -.45, .38), (.62, .78, 1), .65, .42)
cam = camera("Lamp detail", (.16, -1, .23), (0, 0, .08), 85)
cam.data.type, cam.data.ortho_scale = "ORTHO", .30
scene.camera = cam
scene.render.resolution_x, scene.render.resolution_y = 600, 360
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.quality = 96
scene.render.filepath = str(public / "opal.webp")
bpy.ops.render.render(write_still=True)

# Metric blocking for the next art pass. Keep the production camera cuts independent.
wood = material("Oiled oak", (.19, .072, .031))
leather = material("Chestnut leather", (.115, .039, .017), .42)
paper = material("Ivory stock", (.76, .63, .47))
ink = material("Keycard", (.026, .049, .055))
glass = material("Water glass", (.79, .88, .95), .08)
glass.node_tree.nodes.get("Principled BSDF").inputs["Transmission Weight"].default_value = 1
box("Alcove.Sill", (1.12, -.09, -.055), (2.8, .72, .11), wood, .009)
box("Alcove.Soffit", (1.12, -.09, 1.27), (2.8, .72, .11), wood)
for x in (-.29, 2.53):
    box("Alcove.Jamb", (x, -.09, .61), (.04, .72, 1.23), wood)
box("Window", (1.12, .25, .61), (2.76, .009, 1.22), glass)
for name, z, thickness, mat in [("Back", .003, .006, leather), ("Pages", .019, .026, paper),
                                ("Cover", .035, .006, leather)]:
    book = box("Notebook." + name, (.565, -.205, z), (.26, .34, thickness), mat)
    book.rotation_euler.z = -.23
box("Ticket", (.4, -.21, .002), (.19, .082, .001), paper, .0003)
box("Keycard", (.917, -.21, .002), (.086, .054, .002), ink, .0008).rotation_euler.z = -.23
bpy.ops.mesh.primitive_cylinder_add(vertices=72, radius=.041, depth=.126, location=(1.23, -.07, .063))
cup = bpy.context.object
import bmesh
bm = bmesh.new()
bm.from_mesh(cup.data)
bm.faces.remove(max(bm.faces, key=lambda f: f.normal.z))
bm.to_mesh(cup.data)
bm.free()
cup.modifiers.new("Glass wall", "SOLIDIFY").thickness = .003
finish(cup, "Tumbler", glass, .001)
bpy.ops.object.light_add(type="POINT", location=(0, -.072, .063))
bulb = bpy.context.object
bulb.name, bulb.data.color = "Lamp.Spill", (1, .39, .087)
bulb.data.shadow_soft_size, bulb.data.energy = .072, 2.5
bulb.parent = pivot
shader = opal.node_tree.nodes.get("Principled BSDF")
shader.inputs["Emission Color"].default_value = (1, .47, .115, 1)
shader.inputs["Emission Strength"].default_value = 3.5
scene.camera = camera("Home", (1.39, -1.96, .54), (1.13, 0, .41), 25)
camera("Room", (1.24, -3.6, .66), (1.1, 0, .31), 27)
camera("Desk", (.88, -1.12, .56), (.56, -.1, .086), 30)
camera("Window view", (1.12, -.8, .64), (1.12, .25, .58), 24)
scene.render.resolution_x, scene.render.resolution_y = 1672, 941
scene.render.filepath = "//proof.webp"
bpy.ops.wm.save_as_mainfile(filepath=str(root / "alcove.blend"), compress=True)
