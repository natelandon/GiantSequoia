"""Sculpt, paint and rig the Douglas squirrel's body and legs in Blender.

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        -P scripts/build-squirrel.py [-- --preview /some/folder]

Writes src/models/squirrel-body.glb, which src/squirrel.js furs and animates
(the head and tail are built there). The skin is one continuous surface: solid
muscle shapes are fused, smoothed and thinned out, then bound to a skeleton.

Coordinates below are the site's: +x the squirrel's left, +y up, +z forward
(nose), metres, standing on y = 0. Proportions: hind foot ~46 mm, body and head
~19 cm (Animal Diversity Web), joints placed from side-on footage by Mount
Rainier National Park.
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "src", "models", "squirrel-body.glb")
SKIN_VERTICES = 5200  # the skin is drawn once per fur layer, so keep it light
PAW_FACES = {"fore": 900, "hind": 1250}

# Coat colours (sRGB): keep in step with src/squirrel.js.
OLIVE, ORANGE, BUFF = (0.52, 0.43, 0.31), (0.88, 0.54, 0.22), (0.9, 0.66, 0.36)
FOOT, CLAW, BLACK = (0.74, 0.46, 0.22), (0.09, 0.07, 0.06), (0.05, 0.045, 0.045)

# Torso rings: z, y of the centre, half-width, half-height.
TORSO = [
    (-0.087, 0.0455, 0.0085, 0.0095),
    (-0.074, 0.0485, 0.0180, 0.0200),
    (-0.052, 0.0510, 0.0225, 0.0262),
    (-0.024, 0.0535, 0.0222, 0.0262),
    (0.006, 0.0530, 0.0205, 0.0240),
    (0.032, 0.0545, 0.0212, 0.0255),
    (0.054, 0.0600, 0.0185, 0.0222),
    (0.072, 0.0680, 0.0150, 0.0175),
    (0.088, 0.0740, 0.0125, 0.0135),
]

# Joints on the left side (mirrored for the right).
JOINTS = {
    "thigh": (0.0125, 0.0520, -0.0540), "shin": (0.0225, 0.0340, -0.0300), "foot": (0.0175, 0.0065, -0.0620),
    "footToes": (0.0190, 0.0030, -0.0350),
    "arm": (0.0125, 0.0520, 0.0520), "forearm": (0.0185, 0.0335, 0.0300), "hand": (0.0165, 0.0055, 0.0480),
    "handToes": (0.0172, 0.0030, 0.0580),
}
# Spine joints from the pelvis forward: y, z.
SPINE = {"pelvis": (0.052, -0.058), "loin": (0.0545, -0.026), "chest": (0.0535, 0.012), "neck": (0.0600, 0.050), "head": (0.0740, 0.084)}

smooth = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(v, float) - a) / (b - a), 0, 1))
to_blender = lambda p: Vector((p[0], -p[2], p[1]))


# --------------------------------------------------------------------------
# Solid shapes
# --------------------------------------------------------------------------
def tube(bm, rings, segments=20, side=1.0):
    """Closed solid through rings of (centre, half-width across x, half-width along the other axis)."""
    centres = [Vector((side * c[0], c[1], c[2])) for c, _, _ in rings]
    loops = []
    for i, (_, a, b) in enumerate(rings):
        t = (centres[min(i + 1, len(rings) - 1)] - centres[max(i - 1, 0)]).normalized()
        across = (Vector((1, 0, 0)) - t * t.x).normalized()
        other = t.cross(across)
        loops.append([bm.verts.new(to_blender(centres[i] + across * a * math.cos(q) + other * b * math.sin(q)))
                      for q in (2 * math.pi * k / segments for k in range(segments))])
    for p, q in zip(loops, loops[1:]):
        for k in range(segments):
            bm.faces.new((p[k], p[(k + 1) % segments], q[(k + 1) % segments], q[k]))
    bm.faces.new(loops[0][::-1])
    bm.faces.new(loops[-1])


def dense(rings, n=6):
    """Curve smoothly through the rings (Catmull-Rom), and round off both ends."""
    v = np.array([[*c, a, b] for c, a, b in rings], float)
    v = np.vstack([2 * v[0] - v[1], v, 2 * v[-1] - v[-2]])
    out = []
    for i in range(1, len(v) - 2):
        p, q, r, t = v[i - 1:i + 3]
        for u in np.arange(n) / n:
            out.append(0.5 * (2 * q + (r - p) * u + (2 * p - 5 * q + 4 * r - t) * u ** 2 + (3 * q - p - 3 * r + t) * u ** 3))
    out = [(w[:3], w[3], w[4]) for w in [*out, v[-2]]]
    first, last = out[0], out[-1]
    d0, d1 = first[0] - out[1][0], last[0] - out[-2][0]
    cap = [(0.95, 0.31), (0.8, 0.6), (0.5, 0.866), (0.25, 0.97)]
    head = [(first[0] + d0 / np.linalg.norm(d0) * first[2] * h, first[1] * w, first[2] * w) for h, w in cap]
    tail = [(last[0] + d1 / np.linalg.norm(d1) * last[2] * h, last[1] * w, last[2] * w) for h, w in cap[::-1]]
    return head + out + tail


def ellipsoid(bm, centre, radii, tilt=0.0):
    """Ellipsoid turned by `tilt` about x (radians, top toward +z)."""
    rot = Matrix.Rotation(tilt, 4, "X")
    made = bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=1)
    for v in made["verts"]:
        p = rot @ Vector((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2]))
        v.co = to_blender(Vector(centre) + p)


def mesh_object(name, bm):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def fuse(ob, voxel, smoothing, faces, even=False):
    """Fuse overlapping solids into one skin, soften it and thin it to about `faces` triangles."""
    bpy.context.view_layer.objects.active = ob
    m = ob.modifiers.new("fuse", "REMESH")
    m.mode, m.voxel_size, m.use_smooth_shade = "VOXEL", voxel, True
    m = ob.modifiers.new("soften", "LAPLACIANSMOOTH")
    m.iterations, m.lambda_factor, m.lambda_border, m.use_volume_preserve = 2, smoothing, 0, True
    bpy.ops.object.modifier_apply(modifier="fuse")
    bpy.ops.object.modifier_apply(modifier="soften")
    if even:  # evenly spaced quads: room for the markings, and smooth bends
        ob.data.transform(Matrix.Scale(100, 4))
        bpy.ops.object.quadriflow_remesh(mode="FACES", target_faces=faces // 2, use_mesh_symmetry=True, use_preserve_sharp=False, seed=3)
        ob.data.transform(Matrix.Scale(0.01, 4))
    else:
        m = ob.modifiers.new("thin", "DECIMATE")
        m.ratio = min(1, faces / (2 * len(ob.data.polygons)))
        bpy.ops.object.modifier_apply(modifier="thin")
    ob.data.polygons.foreach_set("use_smooth", [True] * len(ob.data.polygons))
    return ob


def build_skin():
    bm = bmesh.new()
    tube(bm, dense([((0, y, z), a, b) for z, y, a, b in TORSO]), 32)
    J = JOINTS
    for s in (1, -1):
        mid = lambda p, q, u, off=(0, 0, 0): tuple(p[i] + (q[i] - p[i]) * u + off[i] for i in range(3))
        # Haunch and thigh, calf, thin hock.
        ellipsoid(bm, (s * 0.0155, 0.0455, -0.0440), (0.0125, 0.0205, 0.0250), 0.5)
        tube(bm, dense([
            (J["thigh"], 0.0100, 0.0180), (mid(J["thigh"], J["shin"], 0.55, (0.0008, 0, -0.003)), 0.0104, 0.0175),
            (J["shin"], 0.0072, 0.0094)]), side=s)
        tube(bm, dense([
            (J["shin"], 0.0066, 0.0082), (mid(J["shin"], J["foot"], 0.3, (0, 0, -0.0015)), 0.0062, 0.0080),
            (mid(J["shin"], J["foot"], 0.7), 0.0040, 0.0046), (J["foot"], 0.0033, 0.0037)]), side=s)
        # Shoulder blade and upper arm, forearm, wrist.
        ellipsoid(bm, (s * 0.0130, 0.0560, 0.0440), (0.0085, 0.0165, 0.0135), -0.4)
        tube(bm, dense([
            (J["arm"], 0.0072, 0.0100), (mid(J["arm"], J["forearm"], 0.55), 0.0064, 0.0082), (J["forearm"], 0.0052, 0.0060)]), side=s)
        tube(bm, dense([
            (J["forearm"], 0.0050, 0.0058), (mid(J["forearm"], J["hand"], 0.3), 0.0048, 0.0056),
            (mid(J["forearm"], J["hand"], 0.75), 0.0034, 0.0037), (J["hand"], 0.0031, 0.0032)]), side=s)
    return fuse(mesh_object("skin", bm), 0.0009, 0.6, 2 * SKIN_VERTICES, even=True)


def build_paw(kind, side):
    """A paw with separate arched toes, pads underneath and dark curved claws."""
    hind = kind == "hind"
    base = Vector(JOINTS["foot" if hind else "hand"])
    length, half, toes, toe_len = (0.0270, 0.0048, 5, 0.0125) if hind else (0.0100, 0.0040, 4, 0.0088)
    yaw = 0.12
    bm, claws = bmesh.new(), bmesh.new()

    def at(x, y, z):  # paw frame: heel at the origin on the ground, toes toward +z
        c, sn = math.cos(yaw), math.sin(yaw)
        return (base.x + x * c + z * sn, y, base.z + z * c - x * sn)

    tube(bm, dense([(at(0, 0.0052, -0.0010), 0.0031, 0.0035), (at(0, 0.0042, length * 0.4), half * 0.72, 0.0031),
                    (at(0, 0.0040, length * 0.9), half, 0.0030)]), 16, side)
    if hind:
        ellipsoid(bm, [side * c if i == 0 else c for i, c in enumerate(at(0, 0.0034, -0.0022))], (0.0030, 0.0032, 0.0040))
    for i in range(toes):
        u = i / (toes - 1) * 2 - 1
        n = toe_len * (1 - 0.30 * u * u - 0.06 * u)
        z0, x0, fan = length * (0.86 - 0.16 * u * u), u * half * 0.86, u * 0.34
        p = lambda d, y: at(x0 + math.sin(fan) * d, y, z0 + math.cos(fan) * d)
        r = 0.00150 if hind else 0.00138
        tube(bm, dense([(p(0, 0.0036), r * 1.05, r * 1.1), (p(n * 0.42, 0.0045), r * 0.95, r), (p(n * 0.78, 0.0026), r * 0.86, r * 0.86),
                        (p(n * 0.98, 0.0019), r * 1.0, r * 0.98)], 4), 12, side)
        q = [(p(n * 1.02, 0.0026), 0.00066, 0.00095), (p(n * 1.18, 0.0030), 0.00052, 0.00076),
             (p(n * 1.34, 0.0022), 0.00032, 0.00046), (p(n * 1.45, 0.0008), 0.00008, 0.00010)]
        tube(claws, q, 6, side)
        ellipsoid(bm, [side * c if k == 0 else c for k, c in enumerate(p(-0.0008, 0.0020))], (0.0016, 0.0015, 0.0022))
    paw = fuse(mesh_object(f"paw_{kind}_{side}", bm), 0.00034, 0.25, PAW_FACES[kind])
    return paw, mesh_object(f"claw_{kind}_{side}", claws)


# --------------------------------------------------------------------------
# Skeleton
# --------------------------------------------------------------------------
def build_skeleton():
    arm = bpy.data.armatures.new("squirrel")
    ob = bpy.data.objects.new("squirrel", arm)
    bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")

    def bone(name, head, tail, parent=None):
        b = arm.edit_bones.new(name)
        b.head, b.tail = to_blender(head), to_blender(tail)
        if parent:
            b.parent = arm.edit_bones[parent]

    names = list(SPINE)
    for i, n in enumerate(names):
        y, z = SPINE[n]
        ty, tz = SPINE[names[i + 1]] if i + 1 < len(names) else (y + 0.006, z + 0.012)
        bone(n, (0, y, z), (0, ty, tz), names[i - 1] if i else None)
    for s, tag in ((1, "L"), (-1, "R")):
        J = {k: (s * x, y, z) for k, (x, y, z) in JOINTS.items()}
        beyond = lambda p, d: (p[0], p[1], p[2] + d)
        for chain, parent, reach in ((("thigh", "shin", "foot", "footToes"), "pelvis", 0.013), (("arm", "forearm", "hand", "handToes"), "chest", 0.009)):
            for i, n in enumerate(chain):
                bone(n + tag, J[n], J[chain[i + 1]] if i < 3 else beyond(J[n], reach), chain[i - 1] + tag if i else parent)
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob


def bind_skin(skin, skeleton):
    """Automatic weights for the skin, softened; its thin lower legs end inside the paws."""
    for n in ("footToes", "handToes"):
        for tag in "LR":
            skeleton.data.bones[n + tag].use_deform = False
    bpy.ops.object.select_all(action="DESELECT")
    skin.select_set(True)
    skeleton.select_set(True)
    bpy.context.view_layer.objects.active = skeleton
    # The weight solver fails at a squirrel's true size, so bind it 100 times larger.
    for scale in (100, 0.01):
        skin.data.transform(Matrix.Scale(scale, 4))
        skeleton.data.transform(Matrix.Scale(scale, 4))
        if scale > 1:
            bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    for b in skeleton.data.bones:
        b.use_deform = True
    bpy.context.view_layer.objects.active = skin
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=4)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    bare = sum(1 for v in skin.data.vertices if sum(g.weight for g in v.groups) < 0.99)
    assert bare == 0, f"{bare} skin vertices have no bone"


def bind_paw(ob, kind, side):
    tag = "L" if side > 0 else "R"
    foot, toes = ("foot", "footToes") if kind == "hind" else ("hand", "handToes")
    a, b = ob.vertex_groups.new(name=foot + tag), ob.vertex_groups.new(name=toes + tag)
    z0 = JOINTS[toes][2]
    for v in ob.data.vertices:
        k = float(smooth(z0 - 0.003, z0 + 0.003, -v.co.y))
        a.add([v.index], 1 - k, "REPLACE")
        b.add([v.index], k, "REPLACE")


# --------------------------------------------------------------------------
# Coat: colour, fur length and the direction hair lies, per vertex
# --------------------------------------------------------------------------
def positions(ob):
    co = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get("co", co)
    no = np.empty_like(co)
    ob.data.vertices.foreach_get("normal", no)
    site = lambda a: (lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1))(a.reshape(-1, 3))
    return site(co), site(no)


def noise(p, scale):
    """Smooth value noise, 0..1."""
    q = p * scale + 100
    i, f = np.floor(q).astype(np.int64), q % 1
    f = f * f * (3 - 2 * f)
    h = lambda d: (np.sin((i[:, 0] + d[0]) * 127.1 + (i[:, 1] + d[1]) * 311.7 + (i[:, 2] + d[2]) * 74.7) * 43758.5453) % 1
    total = 0
    for d in np.ndindex(2, 2, 2):
        w = np.prod([f[:, k] if d[k] else 1 - f[:, k] for k in range(3)], 0)
        total = total + w * h(d)
    return total


def set_coat(ob, colour, fur, comb):
    linear = np.where(colour <= 0.04045, colour / 12.92, ((colour + 0.055) / 1.055) ** 2.4)
    me = ob.data
    c = me.color_attributes.new("Color", "BYTE_COLOR", "POINT")
    c.data.foreach_set("color", np.concatenate([linear, np.ones((len(linear), 1))], 1).ravel())
    me.color_attributes.active_color = c
    # Hair direction and length share one attribute: the direction's length is the hair's.
    lie = (comb / np.maximum(1e-9, np.linalg.norm(comb, axis=1))[:, None]) * fur[:, None]
    me.attributes.new("_hair", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", lie.ravel())


def mix(a, b, k):
    return np.asarray(a) * (1 - k[:, None]) + np.asarray(b) * k[:, None]


def paint_skin(ob):
    p, n = positions(ob)
    x, y, z = p.T
    zs, ys, _, hs = np.array(TORSO).T
    up = np.clip((y - np.interp(z, zs, ys)) / np.interp(z, zs, hs), -1.2, 1.2)
    k = (0.88 + 0.24 * noise(p, 260))[:, None]
    olive = np.asarray(OLIVE) * k
    # Back to belly, with a soft ragged edge and a black stripe along it.
    edge = up + 0.14 * (noise(p, 420) - 0.5)
    body = mix(olive, mix(np.tile(ORANGE, (len(p), 1)), BUFF, smooth(0.02, 0.055, z)), smooth(-0.22, -0.48, edge))
    stripe = smooth(0.24, 0.12, np.abs(edge + 0.14)) * smooth(-0.040, -0.026, z) * smooth(0.038, 0.022, z)
    body = mix(body, BLACK, stripe * 0.92)
    # Legs: the back's colour outside, orange inside and down the front, paler at the paws.
    group = {g.index: g.name for g in ob.vertex_groups}
    limb, low, fore = np.zeros(len(p)), np.zeros(len(p)), np.zeros(len(p))
    comb = np.zeros((len(p), 3))
    along = {}
    for side, tag in ((1, "L"), (-1, "R")):
        J = {q: np.array((side * a, b, c)) for q, (a, b, c) in JOINTS.items()}
        for a, b in (("thigh", "shin"), ("shin", "foot"), ("arm", "forearm"), ("forearm", "hand")):
            along[a + tag] = (J[b] - J[a]) / np.linalg.norm(J[b] - J[a])
    for v in ob.data.vertices:
        for g in v.groups:
            name = group[g.group]
            if name[:-1] in ("thigh", "shin", "foot", "arm", "forearm", "hand"):
                limb[v.index] += g.weight
                fore[v.index] += g.weight * (name[:-1] in ("arm", "forearm", "hand"))
                low[v.index] += g.weight * {"thigh": 0, "arm": 0, "shin": 0.6, "forearm": 0.6}.get(name[:-1], 1)
            # Hair lies back along the body, and down the legs.
            comb[v.index] += g.weight * along.get(name, np.array((0, -0.15, -1.0)))
    drop = np.clip((0.036 - y) / 0.030, 0, 1) * smooth(0.3, 0.7, limb)
    outward = n[:, 0] * np.sign(x) - 0.35 * np.maximum(0, n[:, 2]) * drop
    outside = smooth(-0.05, 0.45, outward) * smooth(0.75, 0.3, drop + 0.15 * fore)
    leg = mix(mix(np.tile(ORANGE, (len(p), 1)), FOOT, smooth(0.6, 0.95, drop)), np.asarray(OLIVE), outside) * k
    flank = smooth(-0.75, -0.1, up)  # high on the haunch the leg and back are one coat
    blend = smooth(0.35, 0.75, limb) * np.maximum(1 - flank, smooth(0.0, 0.5, drop))
    colour = mix(body, leg, blend)
    colour = mix(colour, olive, smooth(0.45, 0.8, limb) * flank * smooth(0.25, 0.7, n[:, 0] * np.sign(x)) * (1 - drop))
    length = np.where(up < -0.3, 0.0055, 0.0050)
    length = length + (0.0032 - length) * smooth(0.058, 0.08, z)
    length = length * (1 - smooth(0.05, 0.85, drop)) + 0.0009 * smooth(0.05, 0.85, drop)
    tangent = comb - n * np.sum(comb * n, 1)[:, None]
    set_coat(ob, np.clip(colour, 0, 1), length, tangent + n * 0.02)


def paint_plain(ob, colour, pads=False):
    p, n = positions(ob)
    c = np.tile(np.asarray(colour), (len(p), 1)) * (0.92 + 0.16 * noise(p, 900))[:, None]
    if pads:
        c = mix(c, (0.42, 0.29, 0.23), smooth(-0.55, -0.85, n[:, 1]))  # bare soles
    set_coat(ob, np.clip(c, 0, 1), np.full(len(p), 0.00001), np.tile((0.0, 0.0, 1.0), (len(p), 1)))


# --------------------------------------------------------------------------
def preview(folder, objects):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light, scene.display.shading.color_type = "STUDIO", "VERTEX"
    scene.display.shading.show_cavity = True
    scene.render.resolution_x, scene.render.resolution_y = 1000, 620
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    cam.data.type, cam.data.ortho_scale, cam.data.clip_start = "ORTHO", 0.21, 0.001
    for name, d in {"side": (1, 0.05, 0), "front": (0.35, 0.2, 1), "top": (0.02, 1, 0), "below": (0.6, -0.8, 0.3), "back": (0.6, 0.4, -1)}.items():
        d = Vector(d).normalized()
        cam.location = to_blender(Vector((0, 0.042, 0)) + d)
        cam.rotation_euler = to_blender(-d).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(folder, f"squirrel-{name}.png")
        bpy.ops.render.render(write_still=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    skin, skeleton = build_skin(), None
    skeleton = build_skeleton()
    bind_skin(skin, skeleton)
    paint_skin(skin)
    paws = []
    for kind in ("hind", "fore"):
        for side in (1, -1):
            paw, claws = build_paw(kind, side)
            paint_plain(paw, FOOT, pads=True)
            paint_plain(claws, CLAW)
            for ob in (paw, claws):
                bind_paw(ob, kind, side)
                paws.append(ob)
    # The paws have no fur layers, so they are a mesh of their own.
    bpy.ops.object.select_all(action="DESELECT")
    for ob in paws:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = paws[0]
    bpy.ops.object.join()
    paws = paws[0]
    paws.name = "paws"
    paws.data.polygons.foreach_set("use_smooth", [True] * len(paws.data.polygons))
    paws.parent = skeleton
    paws.modifiers.new("skeleton", "ARMATURE").object = skeleton
    print(f"skin {len(skin.data.vertices)} vertices, paws {len(paws.data.vertices)} vertices")
    if "--preview" in sys.argv:
        preview(sys.argv[sys.argv.index("--preview") + 1], [skin, paws])
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_attributes=True, export_texcoords=False,
                              export_materials="NONE", export_vertex_color="ACTIVE", export_animations=False, export_cameras=False)
    print(f"wrote {OUT} ({os.path.getsize(OUT) / 1024:.0f} KB)")


main()
