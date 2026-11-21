"""Bus Radio scenery: renders the strips and the bus into the folders the site reads.

    blender -b --factory-startup -P art/blender/render.py -- [options]

    --sets day,night          lit sets to render (default: all four: day, early, evening, night)
    --layers far,mid          scenery layers to render (default: all six)
    --no-bus / --bus-only     skip the bus, or render only the bus
    --test                    1x sizes only, into art/renders-test/ (the site is not touched)
    --flat                    one flat colour per surface, no light and shade bands
    --save-blend              also save the built scene as art/blender/scene.blend to look at or edit
    --manifest-only           just rewrite public/media/scene/renders.json from the files already there

Output, per lit set and size:   public/media/scene/<set>/<layer>@<height>.webp
                                public/media/scene/bus/<part>@<width>.webp
Lossless masters (not served):  art/renders/...png
Then renders.json lists what is complete, which is what switches the site from drawn to rendered.
"""
import json
import os
import sys
import time

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_scene                                                  # noqa: E402
import look                                                         # noqa: E402
import palette                                                      # noqa: E402
from settings import APP, BUS, LAYERS, LIT, MASTERS, OUT, SETS, URL_BASE   # noqa: E402

WEBP_QUALITY = 82


def args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opt = {'sets': list(SETS), 'layers': list(LAYERS), 'bus': True, 'scenery': True, 'test': False,
           'flat': False, 'blend': False, 'manifest': False}
    it = iter(argv)
    for a in it:
        if a == '--sets': opt['sets'] = next(it).split(',')
        elif a == '--layers': opt['layers'] = next(it).split(',')
        elif a == '--no-bus': opt['bus'] = False
        elif a == '--bus-only': opt['scenery'] = False
        elif a == '--test': opt['test'] = True
        elif a == '--flat': opt['flat'] = True
        elif a == '--save-blend': opt['blend'] = True
        elif a == '--manifest-only': opt['manifest'] = True
        else: raise SystemExit(f'unknown option {a}')
    bad = [s for s in opt['sets'] if s not in SETS] + [k for k in opt['layers'] if k not in LAYERS]
    if bad:
        raise SystemExit(f'unknown set or layer: {bad}')
    return opt

# ---------- camera and visibility ----------

def camera(scene):
    cam = bpy.data.objects.get('Cam')
    if not cam:
        cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
        scene.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.sensor_fit = 'HORIZONTAL'                              # ortho_scale is the width: exactly one period
    scene.camera = cam
    return cam


def aim(cam, centre_x, centre_v, width, tilt_deg, depth, height):
    """An orthographic camera looking along +y, tilted down by tilt, whose frame is `width` wide and whose
    vertical centre is at height centre_v measured across the tilted view (v = z cos t + y sin t).
    It stands just in front of the content: an ortho view does not change with distance, but EEVEE's
    shadow maps are sharper close to the camera (far back, shadow edges come out stepped)."""
    from mathutils import Vector
    import math
    t = math.radians(tilt_deg)
    forward, up = Vector((0, math.cos(t), -math.sin(t))), Vector((0, math.sin(t), math.cos(t)))
    back = height * 1.2 + 1
    cam.location = Vector((centre_x, 0, 0)) + up * centre_v - forward * back
    cam.rotation_euler = (math.pi / 2 - t, 0, 0)
    cam.data.ortho_scale = width
    cam.data.clip_start = 0.001 * height
    cam.data.clip_end = back + depth * 1.5 + height * 2


def show_only(scene, names):
    """Render just these top-level collections (the Prototypes stay excluded; their instances still render)."""
    for lc in scene.view_layers[0].layer_collection.children:
        lc.exclude = lc.name not in names

# ---------- rendering and checking ----------

def render_to(scene, w, h, webp_path, png_path, margin=0):
    """Render w x h. With a margin, the frame is rendered wider by that many pixels each side (so shadows
    and edge smoothing see the neighbouring tiles) and cropped back to exactly w x h."""
    r = scene.render
    full = w + 2 * margin
    r.resolution_x, r.resolution_y = full, h
    r.use_border = r.use_crop_to_border = margin > 0
    if margin:                                                      # a quarter pixel in, so rounding lands on the pixel
        r.border_min_x, r.border_max_x = (margin + 0.25) / full, (margin + w + 0.25) / full
        r.border_min_y, r.border_max_y = 0.0, 1.0
    bpy.ops.render.render()
    result = bpy.data.images['Render Result']
    for path, fmt in ((png_path, 'PNG'), (webp_path, 'WEBP')):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        s = scene.render.image_settings
        s.file_format, s.color_mode = fmt, 'RGBA'
        if fmt == 'WEBP':
            s.quality = WEBP_QUALITY
        else:
            s.color_depth, s.compression = '8', 90
        result.save_render(path, scene=scene)
    return os.path.getsize(webp_path) // 1024


def seam_report(png_path):
    """Does the right edge run on into the left? Ranks the jump across the join among every jump between
    neighbouring columns, and compares it with the steps just beside it: a real break is a lone spike, while
    a trunk or a slope that happens to cross the join also shows in its neighbours. Also reports how much
    of the strip is see-through."""
    import numpy as np
    img = bpy.data.images.load(png_path, check_existing=False)
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    a = a.reshape(h, w, 4)
    rgb = a[:, :, :3] * a[:, :, 3:4]
    jumps = np.abs(rgb[:, 1:] - rgb[:, :-1]).mean(axis=(0, 2))       # one number per column-to-column step
    seam = float(np.abs(rgb[:, 0] - rgb[:, -1]).mean())
    rank = float((jumps < seam).mean())
    beside = float(max(jumps[:3].max(), jumps[-3:].max()))           # an edge crossing the join also crosses its neighbours
    clear = float((a[:, :, 3] < 0.01).mean())
    ok = rank < 0.995 or seam <= beside * 3 + 0.003
    top = float((a[-1, :, 3] > 0.05).mean())                         # Blender's last row is the top of the picture
    cut = f', CUT OFF at the top ({top:.0%} of its width)' if top > 0.002 else ''
    return ok, f'{w}x{h}, join {"ok" if ok else "BREAKS (check it)"} (bigger than {rank:.1%} of steps), {clear:.0%} see-through{cut}'


def render_layers(scene, opt, tokens, out, masters):
    cam = camera(scene)
    for key in opt['layers']:
        L = LAYERS[key]
        U = L['units']
        show_only(scene, {f'L_{key}', f'W_{key}'})
        P = U * L['ratio']
        sizes = L['px'][:1] if opt['test'] else L['px']
        for lit in opt['sets']:
            look.apply_time(lit, tokens, key, flat=opt['flat'])
            look.set_sun(scene, lit, key)
            for i, h in enumerate(sizes):
                w = round(h * L['ratio'])
                margin = max(16, w // 6)
                aim(cam, P / 2, U / 2, P * (w + 2 * margin) / w, L['tilt'], L['depth'], U)
                t0 = time.time()
                kb = render_to(scene, w, h, os.path.join(out, lit, f'{key}@{h}.webp'), os.path.join(masters, lit, f'{key}@{h}.png'), margin)
                ok, seam = seam_report(os.path.join(masters, lit, f'{key}@{h}.png'))
                limit = L['kb'][min(i, 1)]
                size_note = f'{kb} KB' + ('' if opt['test'] or kb <= limit else f' (over the {limit} KB target)')
                print(f'  {lit:8s} {key:6s} {size_note}, {seam}, {time.time() - t0:.1f}s')


def render_bus(scene, opt, tokens, out, masters):
    import math
    cam = camera(scene)
    look.apply_time('day', tokens, None, flat=opt['flat'])
    look.set_sun(scene, 'bus')
    vw, vh = BUS['view']
    widths = BUS['w'][:1] if opt['test'] else BUS['w']
    for part in BUS['parts']:
        show_only(scene, {f'BUS_{part}'})
        for i, w in enumerate(widths):
            if part == 'wheel':                                    # a square around the hub, wheel_box svg units wide
                box = BUS['wheel_box']
                aim(cam, 0, 0, box / 100, 0, 3, box / 100)
                pw = ph = round(w * box / vw)
            else:                                                  # the SVG's whole viewBox, so it lays straight over it
                aim(cam, vw / 200, vh / 200, vw / 100, 0, 3, vh / 100)
                pw, ph = w, round(w * vh / vw)
            kb = render_to(scene, pw, ph, os.path.join(out, 'bus', f'{part}@{w}.webp'), os.path.join(masters, 'bus', f'{part}@{w}.png'))
            limit = BUS['kb'][part][min(i, 1)]
            print(f'  bus {part:8s} {pw}x{ph}  {kb} KB' + ('' if opt['test'] or kb <= limit else f' (over the {limit} KB target)'))

# ---------- the manifest the site reads ----------

def write_manifest(out=OUT):
    """List only what is complete on disk, so a half-finished run never switches the site to missing files."""
    have = lambda *p: os.path.exists(os.path.join(out, *p))
    layers = {}
    for key, L in LAYERS.items():
        sets = [s for s in SETS if all(have(s, f'{key}@{h}.webp') for h in L['px'])]
        if sets:
            layers[key] = {'ratio': L['ratio'], 'h': list(L['px']), 'sets': sets}
    parts = [p for p in BUS['parts'] if all(have('bus', f'{p}@{w}.webp') for w in BUS['w'])]
    bus = {'w': list(BUS['w']), 'parts': parts} if 'body' in parts else None
    manifest = {
        'version': 1,
        'note': 'Written by art/blender/render.py from the files in this folder. See art/SCENERY-PLAN.md.',
        'v': time.strftime('%Y%m%d%H%M'),                         # cache-buster for hosts that cache images
        'base': URL_BASE,
        'lit': LIT,
        'layers': layers,
        'bus': bus,
    }
    with open(os.path.join(out, 'renders.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, indent=2)
        f.write('\n')
    print(f'renders.json: layers {list(layers) or "none"}, bus {"yes" if bus else "no"}')


def main():
    opt = args()
    if opt['manifest']:
        write_manifest()
        return
    print(f'Blender {bpy.app.version_string}')
    out = os.path.join(APP, 'art', 'renders-test') if opt['test'] else OUT
    masters = os.path.join(out, 'png') if opt['test'] else MASTERS
    scene = bpy.context.scene
    tokens = palette.read_tokens()
    build_scene.build(opt['layers'] if opt['scenery'] else [], bus=opt['bus'])
    look.setup_render(scene)
    if opt['blend']:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(APP, 'art', 'blender', 'scene.blend'))
    if opt['scenery']:
        render_layers(scene, opt, tokens, out, masters)
    if opt['bus']:
        render_bus(scene, opt, tokens, out, masters)
    if not opt['test']:
        write_manifest()


if __name__ == '__main__':
    main()
