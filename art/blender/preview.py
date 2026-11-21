"""Bus Radio scenery: a contact sheet, to judge renders without running the site.

    blender -b --factory-startup -P art/blender/preview.py -- [--test] [--sets day,night] [--width 1200]

For each lit set, stacks the rendered strips over the sky's own gradient (from the stylesheet tokens),
the way the site stacks them, with a grey road and the bus body on it. Every strip is shifted by half a
tile so its seam sits in the middle of the picture, where a join would show.
Writes art/renders-test/preview-<set>.png. Needs only numpy, which Blender ships with.
"""
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import palette                                                      # noqa: E402
from settings import APP, BUS, LAYERS, MASTERS, SETS               # noqa: E402

# bottom offsets (px above the ground line) and heights as fractions of the 1x height, roughly the desktop CSS
STACK = [('far', -2, 0.9), ('hills', 2, 0.9), ('plain', 2, 0.9), ('mid', -4, 0.9), ('poles', -2, 0.9), ('verge', -6, 0.9)]


def load(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(h, w, 4)[::-1]                                 # Blender stores bottom row first


def resize(a, w, h):
    ys = np.clip((np.arange(h) + 0.5) * a.shape[0] / h - 0.5, 0, a.shape[0] - 1)
    xs = np.clip((np.arange(w) + 0.5) * a.shape[1] / w - 0.5, 0, a.shape[1] - 1)
    y0, x0 = ys.astype(int), xs.astype(int)
    y1, x1 = np.minimum(y0 + 1, a.shape[0] - 1), np.minimum(x0 + 1, a.shape[1] - 1)
    fy, fx = (ys - y0)[:, None, None], (xs - x0)[None, :, None]
    top = a[y0][:, x0] * (1 - fx) + a[y0][:, x1] * fx
    bot = a[y1][:, x0] * (1 - fx) + a[y1][:, x1] * fx
    return top * (1 - fy) + bot * fy


def over(canvas, img, left, top):
    h, w = img.shape[:2]
    H, W = canvas.shape[:2]
    x0, y0, x1, y1 = max(0, left), max(0, top), min(W, left + w), min(H, top + h)
    if x0 >= x1 or y0 >= y1:
        return
    src = img[y0 - top:y1 - top, x0 - left:x1 - left]
    a = src[:, :, 3:4]
    canvas[y0:y1, x0:x1, :3] = src[:, :, :3] * a + canvas[y0:y1, x0:x1, :3] * (1 - a)


def enc(lin):
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(np.clip(lin, 0, 1), 1 / 2.4) - 0.055)


def sheet(lit, root, W=1200, H=640):
    tok = palette.read_tokens()[lit]
    ground = int(H * 0.78)
    sky = [np.array(enc(np.array(palette.oklch_to_linear(tok[k])))) for k in ('sky-1', 'sky-2', 'sky-3')]
    canvas = np.zeros((H, W, 4), dtype=np.float32)
    for y in range(H):                                              # the sky's gradient, as .sky draws it
        t = y / ground
        c = sky[0] + (sky[1] - sky[0]) * min(1, t / 0.52) if t < 0.52 else sky[1] + (sky[2] - sky[1]) * min(1, (t - 0.52) / 0.48)
        canvas[y, :, :3] = c
    canvas[ground:, :, :3] = enc(np.array(palette.oklch_to_linear(tok['road'])))
    canvas[ground:ground + 6, :, :3] = enc(np.array(palette.oklch_to_linear(tok['verge'])))
    for key, lift, k in STACK:
        L = LAYERS[key]
        path = os.path.join(root, lit, f'{key}@{L["px"][0]}.png')
        if not os.path.exists(path):
            continue
        h = int(L['px'][0] * k * W / 1440)                          # as on a 1440-wide laptop
        w = round(h * L['ratio'])
        strip = resize(load(path), w, h)
        top = ground - lift - h
        x = -w // 2                                                 # the seam lands mid-picture
        while x < W:
            over(canvas, strip, x, top)
            x += w
    bus_path = os.path.join(root, 'bus', f'body@{BUS["w"][0]}.png')
    if os.path.exists(bus_path):
        bw = int(W * 0.34)                                          # smaller than on the site, so the scenery shows
        bh = round(bw * BUS['view'][1] / BUS['view'][0])
        over(canvas, resize(load(bus_path), bw, bh), int(W * 0.62), ground + int((H - ground) * 0.84) - bh)
        wheel_path = os.path.join(root, 'bus', f'wheel@{BUS["w"][0]}.png')
        if os.path.exists(wheel_path):
            s = bw / BUS['view'][0]
            ww = round(BUS['wheel_box'] * s)
            wheel = resize(load(wheel_path), ww, ww)
            for cx in (236, 822):
                over(canvas, wheel, int(W * 0.62 + cx * s - ww / 2), ground + int((H - ground) * 0.84) - bh + int(266 * s - ww / 2))
    canvas[:, :, 3] = 1
    out = os.path.join(APP, 'art', 'renders-test', f'preview-{lit}.png')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    img = bpy.data.images.new(f'preview-{lit}', W, H, alpha=True)
    img.pixels.foreach_set(canvas[::-1].astype(np.float32).ravel())
    img.filepath_raw = out
    img.file_format = 'PNG'
    img.save()
    print('wrote', out)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    test = '--test' in argv
    sets = argv[argv.index('--sets') + 1].split(',') if '--sets' in argv else SETS
    width = int(argv[argv.index('--width') + 1]) if '--width' in argv else 1200
    root = os.path.join(APP, 'art', 'renders-test', 'png') if test else MASTERS
    for lit in sets:
        sheet(lit, root, W=width, H=int(width * 0.53))


if __name__ == '__main__':
    main()
