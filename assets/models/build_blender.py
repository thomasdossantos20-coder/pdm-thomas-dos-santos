import bpy, re, sys, mathutils
MUSC = "/tmp/za/Assets/Models/1.0 Models/MuscularSystem30.fbx"
SKEL = "/tmp/za/Assets/Models/1.0 Models/SkeletalSystem30.fbx"
OUT = sys.argv[-1] if sys.argv[-1].endswith(".glb") else "/tmp/bl/body.glb"
TARGET_MUSCLE = 170000
TARGET_BONE = 45000

bpy.ops.wm.read_factory_settings(use_empty=True)

DROP = re.compile(r"line$|fascia|aponeuros|retinacul|bursa|septum|sheath|arytenoid|cricothyroid|thyroaryt|vocal|tongue|lingu|glossus|pharyn|palat|uvula|diaphragm|intercostal|subcostal|levator(es)? costarum|levator ani|coccygeus|perine|sphincter|transversus abdominis|internal abdominal oblique|psoas|iliacus|multifidus|rotatores|interspinal|intertransvers|longus colli|longus capitis|rectus (anterior|lateralis|posterior)|obliquus capitis|pectoralis minor|gluteus minimus|vastus intermedius|adductor brevis|adductor minimus|tibialis posterior|profundus|quadratus femoris|obturator|gemell|popliteus|supinator|(superior|inferior|medial|lateral) rectus muscle|oblique muscle$|trochlea|levator palpebrae|tendinous ring|stapedius|tensor tympani|auricular|scalen|semispinalis|spinalis (capitis|colli)|longissimus (capitis|colli)|iliocostalis colli|splenius colli|serratus posterior|piriformis|cremaster|diaphragma|lumbrical|interosse|flexor digitorum brevis|quadratus plantae|opponens|abductor digiti minimi|flexor digiti minimi|adductor hallucis|flexor hallucis brevis|abductor hallucis")

GROUPS = [
  ("pecs",       r"pectoralis major"),
  ("epaules",    r"deltoid"),
  ("triceps",    r"triceps brachii|anconeus"),
  ("biceps",     r"biceps brachii|brachialis muscle|coracobrachialis"),
  ("avantbras",  r"brachioradialis|carpi|palmaris|pronator|^extensor digitorum$|extensor digiti minimi|extensor indicis|pollicis longus|abductor pollicis longus|extensor pollicis brevis|flexor digitorum superficialis"),
  ("abdos",      r"rectus abdominis|pyramidalis"),
  ("obliques",   r"external abdominal oblique|serratus anterior"),
  ("dorsaux",    r"latissimus|teres major"),
  ("trapezes",   r"trapezius|rhomboid|infraspinatus|teres minor|levator scapulae|supraspinatus"),
  ("lombaires",  r"iliocostalis|longissimus|spinalis|quadratus lumborum"),
  ("fessiers",   r"gluteus|tensor fasciae latae"),
  ("quadriceps", r"rectus femoris|vastus|sartorius"),
  ("ischios",    r"biceps femoris|semitendinosus|semimembranosus"),
  ("adducteurs", r"^adductor (longus|magnus)|gracilis|pectineus"),
  ("mollets",    r"gastrocnemius|soleus|plantaris"),
]
GRE = [(g, re.compile(p)) for g, p in GROUPS]

def base(name):
    n = re.sub(r"\.\d{3}$", "", name)
    n = re.sub(r"\.[lr]$", "", n).strip("() ").lower()
    return n

def import_fbx(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for o in meshes:
        if o.data.users > 1: o.data = o.data.copy()
    mw = {o: o.matrix_world.copy() for o in meshes}
    for o in meshes:
        o.parent = None; o.matrix_world = mw[o]
    for o in new:
        if o.type != "MESH": bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in meshes if not o.name.endswith(".g") and len(o.data.polygons) > 0]
    for o in list(bpy.data.objects):
        if o.name.endswith(".g"): bpy.data.objects.remove(o, do_unlink=True)
    return meshes

def decimate_to(objs, target):
    total = sum(len(o.data.polygons) for o in objs)
    ratio = min(1.0, target / max(1, total))
    print("decimate", total, "->", target, "ratio", round(ratio, 3))
    for o in objs:
        if ratio < 1 and len(o.data.polygons) > 60:
            m = o.modifiers.new("dec", "DECIMATE"); m.ratio = max(ratio, 0.04)
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier=m.name)

def join(objs, name):
    if not objs: return None
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name; o.data.name = name
    return o

def clean(objs):
    keep = []
    for o in objs:
        if o.type != "MESH": continue
        if o.data.users > 1: o.data = o.data.copy()
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        keep.append(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in keep: o.select_set(True)
    bpy.context.view_layer.objects.active = keep[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return keep

# ---------- muscles ----------
mus = import_fbx(MUSC)
for o in list(mus):
    if o.type != "MESH" or DROP.search(base(o.name)) or len(o.data.polygons) == 0:
        bpy.data.objects.remove(o, do_unlink=True); mus.remove(o)
mus = clean(mus)
for o in list(mus):
    xs = [ (o.matrix_world @ mathutils.Vector(c)).x for c in o.bound_box ]
    if min(xs) < -0.45 or max(xs) > 0.45:
        print("drop stray", o.name); bpy.data.objects.remove(o, do_unlink=True); mus.remove(o)
print("muscles kept", len(mus))
decimate_to(mus, TARGET_MUSCLE)
buckets = {}
for o in mus:
    b = base(o.name); g = next((g for g, r in GRE if r.search(b)), "autres")
    buckets.setdefault(g, []).append(o)
for g, l in buckets.items(): print(g, len(l), sum(len(o.data.polygons) for o in l))

# ---------- squelette ----------
sk = import_fbx(SKEL)
for o in list(sk):
    n = base(o.name) if o.type == "MESH" else ""
    if o.type != "MESH" or re.search(r"line$|cartilage|ossicle|malleus|incus|stapes|hyoid|tooth|teeth|disc|ligament|membrane|meniscus|labrum", n) or len(o.data.polygons) == 0:
        bpy.data.objects.remove(o, do_unlink=True); sk.remove(o)
sk = clean(sk)
print("bones kept", len(sk))
decimate_to(sk, TARGET_BONE)

joined = [join(l, g) for g, l in buckets.items()]
bones = join(sk, "squelette")
for o in list(bpy.data.objects):
    if o.type != "MESH": bpy.data.objects.remove(o, do_unlink=True)
for o in bpy.data.objects:
    o.data.materials.clear()
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True)
    bpy.ops.object.shade_smooth()

mn = mathutils.Vector((1e9,)*3); mx = mathutils.Vector((-1e9,)*3)
for o in bpy.data.objects:
    for c in o.bound_box:
        w = o.matrix_world @ mathutils.Vector(c)
        mn = mathutils.Vector(map(min, mn, w)); mx = mathutils.Vector(map(max, mx, w))
print("bbox", tuple(mn), tuple(mx))
print("faces", sum(len(o.data.polygons) for o in bpy.data.objects))

bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=7, export_draco_position_quantization=13, export_draco_normal_quantization=9,
    export_materials="NONE", export_texcoords=False, export_normals=True, export_apply=True, export_yup=True)
print("ok", OUT)
