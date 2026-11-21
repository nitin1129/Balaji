"""Bus Radio scenery: every number the Blender scripts share.

The site reads what these produce (see art/SCENERY-PLAN.md), so the layer keys, pixel sizes and
folder names here must match lib/engine/scene.js and styles/24-rendered-scenery.css.
No bpy in this file: it can be imported and checked with plain Python.
"""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.normpath(os.path.join(HERE, '..', '..'))          # the busradio/ folder
SKY_CSS = os.path.join(APP, 'styles', '02-sky-and-scene.css')    # the locked sky's colour tokens
OUT = os.path.join(APP, 'public', 'media', 'scene')              # what the site serves
MASTERS = os.path.join(APP, 'art', 'renders')                    # lossless PNG masters (not served)
ASSETS = os.path.join(APP, 'art', 'assets')                      # downloaded CC0 models, once approved
URL_BASE = '/media/scene'

# Times of day on <html data-time>. Four of them get their own lighting; the other two borrow the
# nearest set and a CSS tint (styles/24-rendered-scenery.css).
LIT = {'early': 'early', 'morning': 'day', 'day': 'day', 'evening': 'evening', 'dusk': 'night', 'night': 'night'}
SETS = ['day', 'early', 'evening', 'night']

# The scenery strips, back to front.
#   px       heights rendered: 1x is the layer's tallest CSS height when rendered (24-rendered-scenery.css),
#            2x for sharp screens
#   ratio    width / height; width = height * ratio must be a whole number of pixels
#   speed    CSS px per second at cruise (mirrors LAYERS in scene.js; for reference only)
#   units    how tall the strip is in Blender units (metres at that distance); the loop length is
#            units * ratio, so the camera spans exactly one period
#   tilt     degrees the camera looks down: a little, so fields and the verge show their top
#   depth    how far back the layer's content reaches (Blender units)
#   haze     how far its colours melt into the horizon (--sky-3): the air between us and it
#   kb       target file sizes for 1x / 2x WebP, so a phone stays light
#   moon     cool moonlight fill after dark (0..1), so night shapes keep their form; more for nearer layers
#   soft     distant ranges: no cast shadows, and lit at every hour exactly as by day (look.set_sun), so
#            their shape never changes through the day and only their colours follow the sky. A low sun's
#            hard light and shadows ran down the slopes as dark stripes at early, evening and night
LAYERS = {
    'far':   dict(px=(300, 600), ratio=5,   speed=14,  units=900, tilt=2,  depth=2600, haze=0.0,  kb=(40, 110),  seed=23, moon=0.08, soft=True),
    'hills': dict(px=(260, 520), ratio=6,   speed=19,  units=160, tilt=4,  depth=420,  haze=0.08, kb=(35, 100),  seed=19, moon=0.14, soft=True),
    'plain': dict(px=(110, 220),  ratio=9,   speed=24,  units=22,  tilt=12, depth=60,   haze=0.24, kb=(20, 50),  seed=29, moon=0.2),
    'mid':   dict(px=(210, 420), ratio=8,   speed=46,  units=16,  tilt=6,  depth=14,   haze=0.14, kb=(55, 140), seed=37, moon=0.24),
    'poles': dict(px=(200, 400), ratio=4.5, speed=120, units=12,  tilt=3,  depth=6,    haze=0.04, kb=(25, 70),  seed=51, moon=0.22),
    'verge': dict(px=(48, 96),   ratio=10,  speed=260, units=1.2, tilt=10, depth=1.6,  haze=0.0,  kb=(8, 20),   seed=61, moon=0.18),
}

# The bus, drawn in the coordinates of the SVG in components/scene/Bus.tsx (viewBox 0 0 1000 330):
# Blender X = svg x / 100, Z = (330 - svg y) / 100, the visible side at Y = 0, the camera dead side-on.
# Rendered at the same framing, the overlays (windows, passengers, wheels, lamps, the song board) line up.
BUS = dict(
    view=(1000, 330),
    w=(1200, 2400),                 # 1x: the bus's widest CSS width; 2x for sharp screens
    parts=('body', 'luggage', 'wheel'),
    kb=dict(body=(50, 140), luggage=(8, 20), wheel=(4, 10)),
    wheel_box=100,                  # the wheel image covers -50..50 svg units around the hub
)

# Downloaded models, once the user approves them (art/SCENERY-PLAN.md, "Asset sourcing").
# Each slot names the file to save the chosen model as, under art/assets/ (these are our names, not the
# packs' own file names). Missing file: the primitive stand-in (PH_<slot>) is used. .glb, .gltf, .fbx,
# .obj and .blend load. height = the stand-in's height in metres, so a model is scaled to the same space;
# roles = material-name keyword -> palette role ('' is the fallback), so it takes the same flat colours;
# slim = squeeze across (x and y), for models drawn chunkier than the scene wants.
ASSET_SLOTS = {
    # in use (art/assets/CREDITS.md): Kenney Nature Kit palms, CC0. A list gives one file per variant
    # (the stand-in's seed picks it), so a grove is not all one palm.
    'palm':    dict(file=['kenney/tree_palmDetailedTall.glb', 'kenney/tree_palmTall.glb'], height=11.0, slim=0.62,
                    roles={'leaf': 'palm_leaf', 'bark': 'trunk', 'wood': 'trunk', '': 'palm_leaf'}),
    # tried and left as stand-ins, which read better here: the Kenney palm at hill distance (its fronds vanish;
    # the chunky stand-in PH_farpalm reads),  Kenney's broadleaf trees (generic European
    # shapes next to the hand-built mango, neem and banyan) and bushes. Slots stay open for later models.
    'cow':     dict(file='quaternius/Cow.glb', height=1.5, roles={'': 'cow'}),
}
