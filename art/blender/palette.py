"""Bus Radio scenery: colours, taken from the locked sky.

The sky's colours per time of day live in styles/02-sky-and-scene.css as OKLCH tokens (--sky-3, --far,
--mid, --dim ...). The drawn scenery is coloured from the same tokens, so the renders are too: this file
reads them straight from the stylesheet (one source of truth; change the sky and the next render follows)
and turns each material role into three flat toon bands (shade, base, light) in Blender's linear RGB.

No bpy here: `python palette.py` prints the palette as hex for checking.
"""
import math
import re

from settings import SKY_CSS, SETS

# ---------- OKLCH maths (the same conversions CSS uses) ----------

def oklch_to_linear(c):
    L, C, H = c
    h = math.radians(H)
    a, b = C * math.cos(h), C * math.sin(h)
    l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s_ = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    rgb = (4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
           -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
           -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_)
    return tuple(min(1.0, max(0.0, v)) for v in rgb)          # clipped into sRGB, as a browser would


def linear_to_hex(rgb):
    enc = lambda v: 12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055
    return '#' + ''.join(f'{round(255 * min(1, max(0, enc(v)))):02x}' for v in rgb)


def mix(a, b, t):
    """color-mix(in oklch, a, b t): t of b, hue turning the short way round (grey takes the other's hue)."""
    ha, hb = a[2], b[2]
    if a[1] < 0.002: ha = hb
    if b[1] < 0.002: hb = ha
    dh = (hb - ha + 180) % 360 - 180
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (ha + dh * t) % 360)


def mix_lab(a, b, t):
    """The same blend in OKLab: no hue path, so two near-opposite hues (gold and night blue) meet through
    grey instead of swinging round through green, as color-mix(in oklch) would."""
    lab = lambda c: (c[0], c[1] * math.cos(math.radians(c[2])), c[1] * math.sin(math.radians(c[2])))
    A, B = lab(a), lab(b)
    L, x, y = (A[i] + (B[i] - A[i]) * t for i in range(3))
    return (L, math.hypot(x, y), math.degrees(math.atan2(y, x)) % 360)


def shift(c, L=1.0, C=1.0, toward=None, by=0.0):
    """Scale lightness and chroma, and turn the hue part of the way towards another colour's hue."""
    out = (min(0.99, c[0] * L), c[1] * C, c[2])
    if toward is not None and by:
        out = (out[0], out[1], mix(out, (out[0], max(out[1], 0.01), toward[2]), by)[2])
    return out

# ---------- the sky's tokens, read from the stylesheet ----------

TOKEN = re.compile(r'--([\w-]+)\s*:\s*(oklch\(([^)]*)\)|[\d.]+%?)\s*;')


def read_tokens(path=SKY_CSS):
    """{time: {token: (L, C, H) or a fraction}} for the six times. Times inherit the day block, as in CSS."""
    css = re.sub(r'/\*.*?\*/', '', open(path, encoding='utf-8').read(), flags=re.S)
    base, per = {}, {}
    for sel, body in re.findall(r'([^{}]+)\{([^{}]*)\}', css):
        sel = sel.strip()
        if not sel.startswith(':root') or ' ' in sel.replace(',\n', ',').replace(', ', ','):
            continue                                               # only the bare :root blocks hold tokens
        vals = {}
        for name, raw, inner in TOKEN.findall(body):
            if inner:
                parts = inner.split('/')[0].split()
                vals[name] = tuple(float(p) for p in parts[:3])
            else:
                vals[name] = float(raw.rstrip('%')) / (100 if raw.endswith('%') else 1)
        times = re.findall(r'data-time="(\w+)"', sel)
        if 'day' in times or not times:
            base.update(vals)
        for t in times:
            per.setdefault(t, {}).update(vals)
    if not base:
        raise SystemExit(f'No sky tokens found in {path}')
    return {t: {**base, **per.get(t, {})} for t in ('early', 'morning', 'day', 'evening', 'dusk', 'night')}

# ---------- material roles ----------
# Each role is how the drawn scenery colours that thing (lib/engine/scene.js and its CSS), so the renders
# sit in the same light. ('own', colour) is a thing's own paint, dimmed towards --mid by --dim the way
# the engine's wall() does it (but blended in OKLab, see mix_lab); TOK roles take a sky token as it is.
OWN = {
    'wall_cream':  (0.86, 0.05, 80),   'wall_pink':  (0.78, 0.08, 350), 'wall_blue':  (0.80, 0.06, 220),
    'wall_yellow': (0.86, 0.10, 95),   'wall_green': (0.74, 0.07, 160), 'wall_ochre': (0.80, 0.08, 40),
    'roof_tile':   (0.52, 0.13, 35),   'plinth':     (0.55, 0.03, 60),  'door':       (0.42, 0.08, 40),
    'shutter':     (0.55, 0.12, 150),  'temple':     (0.84, 0.08, 66),  'temple_band': (0.62, 0.12, 40),
    'gold':        (0.80, 0.14, 85),   'saffron':    (0.70, 0.18, 50),  'cow':        (0.93, 0.012, 80),
    'cow_grey':    (0.74, 0.012, 70),  'cow_dark':   (0.34, 0.015, 50), 'horn':       (0.64, 0.035, 75),
    'roof_dark':   (0.40, 0.11, 33),   'dado':       (0.42, 0.10, 24),
    'hay':         (0.75, 0.10, 85),   'stone_white': (0.95, 0.01, 90), 'stone_yellow': (0.83, 0.15, 92),
    'band_red':    (0.55, 0.18, 28),   'earth':      (0.55, 0.11, 42),  'stone':      (0.62, 0.02, 60),
    'tank_black':  (0.25, 0.01, 250),  'concrete':   (0.84, 0.012, 80), 'turbine':    (0.94, 0.006, 240),
    'tin':         (0.70, 0.02, 240),  'board_yellow': (0.86, 0.15, 95), 'shrine_white': (0.95, 0.012, 90),
    # the bus keeps its own paint: the site tints it per hour (the masked .bus__tint)
    'bus_cream':   (0.93, 0.045, 88),  'bus_red':    (0.52, 0.19, 27),  'bus_maroon': (0.36, 0.11, 27),
    'bus_gold':    (0.85, 0.13, 88),   'bus_dark':   (0.20, 0.02, 45),  'chrome':     (0.86, 0.01, 85),
    'bus_grey':    (0.45, 0.01, 60),   'tyre':       (0.18, 0.01, 40),   'rim_red':    (0.52, 0.19, 27),  'hubcap':     (0.88, 0.01, 85),
    'luggage_green': (0.42, 0.08, 165), 'luggage_blue': (0.50, 0.12, 248), 'luggage_sack': (0.74, 0.07, 80),
    'luggage_red': (0.48, 0.13, 30),   'luggage_yellow': (0.72, 0.14, 70), 'curtain_red': (0.42, 0.13, 18),
    'curtain_blue': (0.55, 0.12, 250), 'curtain_gold': (0.70, 0.14, 80),
}
TOK = {
    'hill': 'plain-2', 'hill_near': 'mid-2', 'field1': 'f1', 'field2': 'f2', 'field3': 'f3',
    'leaf': 'mid', 'leaf_lit': 'lit', 'palm_leaf': 'mid-2', 'trunk': 'trunk', 'pole': 'pole', 'verge': 'verge',
    'grass': 'mid-2', 'win': 'win',
}
# The far ranges: the sky's own far tokens, but with some of the land's colour showing through the haze
# (the hills' green and a little laterite red), so they read as hazy South Indian hills rather than
# pale blue snowy mountains. The nearer the range, the more land shows.
# They are also deepened (lightness down, colour up) so the farthest range never reads whitish or washed
# out against the sky at the horizon: a soft blue-green, still lighter and bluer than the hills in front.
# (token, how much land shows, lightness factor; after dark the tokens are already dark, so no deepening)
# Five ridges, far1 the nearest to far5 the farthest: each farther one a little lighter and bluer (aerial
# perspective), but all clearly coloured. (depth 0 near .. 1 far)
FAR = {f'far{k}': (k - 1) / 4 for k in range(1, 6)}
SOFT = set(FAR) | {'hill', 'hill_near'}                           # distant land: a gentler light band

# Things that light up after dark: (their daytime look: a role or a colour, the light, how strongly).
# Strength follows the sky's --lamp: 0 by day, 0.5 at first light, 1 at dusk and night.
GLOW = {
    'doorway':     ('door',          (0.80, 0.13, 68), 0.85),
    'hamlet':      ('wall_cream',    (0.86, 0.12, 80), 0.95),    # a distant house: a speck of light at night
    'stall_glow':  ('wall_ochre',    (0.86, 0.12, 78), 1.0),
    'lamp':        ('pole',          (0.86, 0.15, 68), 1.0),     # sodium street lamps
    'bulb_warm':   ((0.86, 0.03, 90), (0.94, 0.11, 88), 1.0),
    'bulb_red':    ((0.55, 0.12, 25), (0.70, 0.21, 28), 1.0),
    'bulb_green':  ((0.55, 0.10, 150), (0.82, 0.18, 150), 1.0),
    'bulb_blue':   ((0.55, 0.10, 250), (0.74, 0.15, 245), 1.0),
    'bulb_yellow': ((0.72, 0.12, 90), (0.91, 0.17, 95), 1.0),
    'beacon':      ((0.50, 0.15, 27), (0.66, 0.24, 27), 1.0),    # the red light on a tower or a windmill
}
# See-through light, only after dark: (colour, opacity at full dark, falloff: round, down, flat)
SHEER = {
    'pool':       ((0.86, 0.14, 70), 0.26, 'down'),               # the light under a street lamp
    'halo':       ((0.90, 0.13, 75), 0.55, 'round'),              # the glow round a lamp or a lit door
    'halo_red':   ((0.66, 0.22, 27), 0.60, 'round'),
    'spark':      ((0.90, 0.12, 80), 1.00, 'round'),              # far-off village and town lights
    'spark_cool': ((0.93, 0.03, 240), 0.90, 'round'),
    'city':       ((0.88, 0.13, 78), 1.00, 'flat'),               # town lights, many to a mesh (no per-light fade)
    'city_cool':  ((0.94, 0.03, 230), 0.90, 'flat'),
}
MOON = (0.52, 0.06, 255)                                         # the cool fill moonlight adds to everything
BUS_ROLES = {k for k in OWN if k.startswith(('bus_', 'luggage_', 'curtain_')) or k in ('chrome', 'tyre', 'rim_red', 'hubcap')}


def night(tok):
    return tok.get('dim', 0) > 0.6


def role_colour(role, tok, layer_haze=0.0, moon=0.0):
    """The base colour of a role at one time of day, before the toon bands. moon: how much cool moonlight
    fill to add after dark (per layer, settings.LAYERS night_lift), so shapes keep their form at night."""
    if role in BUS_ROLES:
        return OWN[role]                                           # lit neutral; the site tints the bus
    if role in GLOW:
        day = GLOW[role][0]
        return role_colour(day, tok, layer_haze, moon) if isinstance(day, str) else day
    if role in OWN:
        c = mix_lab(OWN[role], tok['mid'], tok.get('dim', 0.12))
    elif role in TOK:
        c = tok[TOK[role]]
    elif role in FAR:
        d = FAR[role]
        sky_tok = mix_lab(tok['far'], tok['far-3'], d)              # the sky's own far colours, near to far
        c = mix_lab(mix_lab(sky_tok, tok['plain-2'], 0.55 - 0.3 * d), tok['verge'], 0.06)
        if not night(tok):
            c = (c[0] * (0.86 + 0.04 * d), min(0.12, max(0.05, c[1] * 1.35)), c[2])   # never grey
        else:                                                      # after dark: the same steps between ridges
            c = (tok['sky-3'][0] - 0.05 - 0.11 * (1 - d), c[1], c[2])                  # as by day, so none vanish
    elif role == 'leaf2':                                          # a lighter, airier green: neem, banana
        c = mix_lab(tok['mid'], tok['lit'], 0.4)
    elif role == 'water':                                          # still water shows the sky
        c = mix_lab(tok['sky-2'], tok['mid'], 0.25)
    elif role == 'glint':                                          # sun or moon on the water
        c = mix_lab(tok['sky-3'], (0.95, 0.02, 250), 0.55)
    else:
        raise KeyError(f'unknown colour role: {role}')
    if layer_haze:
        c = mix(c, tok['sky-3'], layer_haze)                       # haze keeps the hue path: violet at dawn, not grey
    if moon and night(tok) and role != 'win':
        c = mix_lab(c, MOON, moon)
    return c


def bands(base, tok, soft=False):
    """Three flat bands: shade (darker, cooler, towards the sky's top colour), base, light. After dark the
    moonlit side is much brighter than the rest, so trees and houses show their form, not black blobs."""
    shade = shift(base, L=0.88 if soft else 0.80, C=0.9 if soft else 0.85, toward=tok['sky-1'], by=0.1 if soft else 0.15)
    if night(tok):                                                 # distant land: a gentle moonlit side, no blotches
        light = shift(base, L=1.06, C=1.04, toward=MOON, by=0.15) if soft else shift(base, L=1.6, C=1.1, toward=MOON, by=0.35)
    else:
        light = shift(base, L=1.035 if soft else 1.07, C=1.04, toward=tok.get('sun', base), by=0.08 if soft else 0.15)
    return shade, base, light


def lit(role, tok, layer_haze=0.0, moon=0.0):
    """(shade, base, light) for any toon role, with lights switched on as far as the hour allows."""
    shade, base, light = bands(role_colour(role, tok, layer_haze, moon), tok, soft=role in SOFT)
    if role == 'win':
        return base, base, base                                    # windows are flat panes (lit warm after dark)
    if role in GLOW:
        _, glow, k = GLOW[role]
        k *= tok.get('lamp', 0.0)
        if k:
            g = mix_lab(base, glow, min(1.0, k))
            return g, g, g                                         # a light is one flat colour
    return shade, base, light


def sheer(role, tok):
    """(colour, opacity) of a see-through light at this hour."""
    colour, alpha, _ = SHEER[role]
    return colour, alpha * tok.get('lamp', 0.0)


if __name__ == '__main__':
    T = read_tokens()
    for t in SETS:
        print(f'\n{t}: dim {T[t]["dim"]:.2f}, lamp {T[t].get("lamp", 0):.2f}')
        for role in ('far3', 'far2', 'far1', 'hill', 'field1', 'leaf', 'trunk', 'wall_pink', 'roof_tile', 'temple', 'win', 'doorway'):
            s, b, l = lit(role, T[t], moon=0.12)
            print(f'  {role:10s} ' + '  '.join(linear_to_hex(oklch_to_linear(c)) for c in (s, b, l)))
