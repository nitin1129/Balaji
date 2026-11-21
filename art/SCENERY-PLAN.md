# Bus Radio: rendered scenery plan

The drawn scenery (hills, houses, cows, trees made in `lib/engine/scene.js`) and the drawn bus are to be
replaced by a stylised South Indian village built in **Blender** and rendered side-on with an orthographic
camera into **flat, toon-shaded strips that loop seamlessly**, one set per time of day. The browser scrolls
them as layers exactly as it scrolls the drawn ones now. The bus body is rendered in the same style; its
live parts stay as overlays.

This supersedes the painted-strip brief in `ART-BRIEF.md` (that route still works: painted strips listed
under `scene.layers` in `lib/config.js` win over renders).

**Status.** The pipeline runs end to end on Blender 5.3: it builds the scene from simple shapes, lights it
for four times of day, renders every strip and the bus, checks every join, and the site switches over when
the files are in place (checked in a headless browser with the files served from a test folder, desktop and
phone, day / evening / dusk / night, and with missing files falling back to the drawing). What it renders
today is **stand-in geometry**: the look and the plumbing are real, the models are placeholders until CC0
models are approved. The renders are live: `renders.json` lists every layer in all four lit sets and the bus.
2026-11-21: the far and hills layers are lit the same way at every hour (see "Distant ranges" below), the
village was pushed back from the road and its houses and cows rebuilt, and city lights were added after dark.
Test renders and contact sheets are in `art/renders-test/` (not served, git-ignored).

---

## 1. The look

**A stylised Tamil Nadu village on a highway, seen from the bus window.** Flat shapes, three tones per
surface (shade, base, light), no textures, no gradients, no outlines, no reflections. Calm and readable at
phone size: a few clear silhouettes per layer rather than many small props.

- **Far:** the Western Ghats as five thin ridgelines one behind the other, each farther one a little lighter
  and bluer (aerial perspective, never whitish or grey), with ragged natural crests (many whole-cycle sine
  waves, some folded into peaks), gully shading on the slopes, a broken treeline and forest patches on the
  nearer ridges, and a row of wind turbines (as on the Tamil Nadu passes). Kept low: the highest ridges sit
  only a little above the bus roof, with open sky between them and the hero.
- **Hills:** nearer green hills with a ragged, tree-covered back range: clumps of woods, palm groves and haystacks at the foot, terraced
  fields stepping up a slope, three small hamlets and an overhead water tank, a temple on the highest
  point, a phone tower, two windmills, and a high-voltage line marching across on lattice pylons.
- **Fields:** paddy and fallow in bands along the road, earth bunds between them, a pond and a river behind
  the fields that glint, palm groves along the river, neem and mango trees, haystacks, two hamlets, a water tank.
- **Village:** houses with **Mangalore-tile hip roofs** and **limewashed walls** (pink, blue, yellow, green,
  ochre, cream) on a plinth, painted band under the eaves, tiled verandah on two pillars, a door and
  shuttered windows; some flat-roofed with a parapet and a **black water tank**. A small **gopuram temple**
  (stepped tiers, barrel top with gold kalasams, striped compound wall, gilded flag mast with a saffron
  flag). A **tea stall** by the road. Trees with real silhouettes: crowns built from many overlapping lobes
  (each takes its own light and shade), a **banyan** with pillar roots, level boughs and hanging aerial roots,
  a dense round **mango**, an airy forked **neem**, **coconut palms** with arching feathery fronds and coconuts,
  banana plants with paddle leaves; a few white zebu **cows**. Arranged as little scenes (village, tea stall,
  grove, temple, farm, big tree), as the drawn version is.
- **Roadside:** concrete **electricity poles** with crossarms, white insulators and sagging wires, one with
  a street lamp; big shade trees with **white and red painted trunk bands**; a white **milestone** with a
  yellow top; bushes.
- **Verge:** the red laterite edge of the road, tufts of grass, small stones, a few wild flowers.

**Palette: taken from the locked sky, not invented.** `art/blender/palette.py` reads the OKLCH tokens
straight out of `styles/02-sky-and-scene.css` (`--far-3`, `--far-2`, `--far`, `--plain-2`, `--mid-2`,
`--mid`, `--lit`, `--f1..3`, `--trunk`, `--pole`, `--verge`, `--win`, `--sky-1`, `--sky-3`, `--sun`, `--dim`,
`--lamp`), the same tokens the drawn scenery uses, so the renders sit in the same light as the sky the
user signed off. If the sky's tokens ever change, the next render follows. Rules:

- Landscape roles take a sky token as it is (hills, fields, foliage, trunks, poles, verge).
- The far ranges take the sky's far tokens with some of the land showing through the haze (the hills'
  green and a little laterite red, more for nearer ranges), deepened by day (lightness down, colour up)
  into a soft blue-green, so they never read whitish against the horizon sky; their light band is gentler
  than nearer things', so their tops do not bleach either.
- A thing's own paint (walls, roof tiles, temple, gold, saffron, cow, milestone) is dimmed towards `--mid`
  by `--dim`, as the engine's `wall()` does, but blended in OKLab so gold does not swing through green at
  dawn the way `color-mix(in oklch)` does.
- Each layer melts into the horizon colour (`--sky-3`) by its own haze amount (`haze` in `settings.py`).
- Three bands per surface: **shade** (80% lightness, turned a little towards `--sky-1`), **base**,
  **light** (107% lightness, turned towards `--sun` by day, towards the moonlit horizon after dark).
- Windows are flat `--win`: dark by day, warm and lit at early, dusk and night, as now.
- **After dark, moonlight:** every layer gets a cool moonlight fill (`moon` per layer in `settings.py`, more
  for nearer layers, so depth still reads far-light to near-dark) and the moonlit side of each shape is much
  brighter than the rest, so trees, hills and houses keep their form instead of going to black blobs.
- **After dark, lights** (strength follows the sky's `--lamp`: off by day, half at first light, full at dusk
  and night): every house has lit windows, a glowing doorway and a bulb over the door; sodium street lamps
  on the roadside poles with a soft pool of light under each; the gopuram outlined in bulbs, its doorway
  lit, lamp posts at its wall; serial lights on festive houses and the tea stall; a lit tea stall by the
  road; distant hamlets turning into warm specks; after dark the background fills with city lights: towns
  over the middle Ghats ridge with lit ghat roads zig-zagging up it, village lights on the ridges behind,
  valley towns at the foot (seen in the gaps), and on the hills two towns up the back range, a ghat road,
  a lit road at the foot and farmhouses everywhere (`lights()`, `city()`, `ghat_road()` in build_scene.py,
  drawn as one mesh per colour with the flat `city` roles); red lights on the phone tower and the windmills; the hilltop temple lit.
  Glows are see-through discs and cones that fade at their edges, invisible by day.
- **Distant ranges keep one shape all day** (`soft` in `settings.py`): `far` and `hills` cast no shadows and
  are lit from the day sun's direction at every hour, so their light and shade never moves; only their
  colours follow the sky. A low side light at early, evening and night split every peak into light and
  shade faces that read as stripes. After dark the ridges keep the same steps of lightness against the sky
  as by day (`palette.role_colour`), so the back ridges never vanish.

Base colours this gives (run `python art/blender/palette.py` for all three bands):

| role | day | early | evening | night |
|---|---|---|---|---|
| far range (back) | `#76958e` | `#876382` | `#9d5d3b` | `#22263b` |
| far range (front) | `#4c8068` | `#4f496d` | `#783e1c` | `#161828` |
| hills | `#609573` | `#57587b` | `#7c592e` | `#161c2e` |
| paddy | `#6ea44e` | `#2e686b` | `#776a15` | `#192132` |
| foliage | `#1d4e2b` | `#253045` | `#412307` | `#101a2b` |
| pink wall | `#c899ac` | `#7e677f` | `#9f6f76` | `#282b3e` |
| roof tile | `#984b30` | `#664040` | `#7e3a20` | `#242331` |
| temple | `#d5b285` | `#84766e` | `#a9805b` | `#292f3b` |
| windows | `#253541` | `#f1c45e` | `#253541` | `#fbc959` |
| doorways | `#6a402a` | `#8f684b` | `#5e331d` | `#d19657` |

## 2. The layers

Six strips, back to front. Rendered layers stand taller than the drawn ones, so they are the backdrop:
the village, trees and palms show round the bus, while the far ranges stay low (peaks a little above the bus
roof on a laptop, well below the hero's buttons); on a phone (where the bus sits almost wholly below the
ground line) everything stays lower and leaves the sun and moon's band open. Heights are in
`styles/24-rendered-scenery.css` (viewport-based clamps). Each strip is rendered at two heights: **1x** =
the layer's tallest rendered CSS height, **2x** for sharp screens. The engine picks the smallest size that covers `layer height x min(devicePixelRatio, 2)`,
so a phone (layers 40 to 160 px tall) always gets 1x, a laptop at DPR 1 gets 1x, a Retina laptop gets 2x.

| key | DOM layer | content | 1x / 2x px | ratio | speed (px/s) | rendered CSS height |
|---|---|---|---|---|---|---|
| `far` | `.l-far` | five Ghats ridgelines, windmills, town lights | 1500x300 / 3000x600 | 5 | 14 | clamp(56px, min(65vh - 340px, 16vw), 300px) |
| `hills` | `.l-hills` (new) | hills, hamlets, pylons, tower, temple | 1560x260 / 3120x520 | 6 | 19 | clamp(48px, min(60vh - 330px, 14vw), 260px) |
| `plain` | `.l-plain` | paddy, pond, river, palms | 990x110 / 1980x220 | 9 | 24 | clamp(40px, min(11vh, 5vw + 30px), 110px) |
| `mid` | `.l-mid` | village, temple, tea stall | 1680x210 / 3360x420 | 8 | 46 | clamp(64px, min(20vh, 9vw + 40px), 210px), lifted clamp(6px, 2.8vh, 28px) off the ground so fields show in front |
| `poles` | `.l-poles` | lamp poles, rain trees, milestone | 900x200 / 1800x400 | 4.5 | 120 | clamp(70px, min(20vh, 9vw + 45px), 200px) |
| `verge` | `.l-verge` (new) | road edge, grass | 480x48 / 960x96 | 10 | 260 | clamp(16px, min(4.5vh, 4.5vw), 48px) |

A phone loads one set at 1x (about 100 KB) plus the bus at 1x (23 KB). File sizes are printed after every
render and flagged when over target (`kb` in `settings.py`).

Files: `public/media/scene/<set>/<key>@<height>.webp`, e.g. `day/far@300.webp`, `night/mid@372.webp`.
Lossless masters go to `art/renders/` (not served, git-ignored).

**Why two new layers.** The brief lists far hills, mid hills, village/fields, near trees/poles and roadside.
The page already has far, plain (fields), mid (village) and poles; `hills` adds the missing middle distance
and `verge` the road edge. Both are empty `<div>`s until a render fills them, so the page is unchanged today.
`verge` sits in front of the road and behind the bus, over the road's own 10 px earth band (its earth is
the same `--verge` token).

### How seamless looping is guaranteed

1. **Each layer is one tile.** Its content lives in x = 0..P (P = `units x ratio`) in collection `L_<key>`.
2. **Its neighbours are real.** Two linked copies of the tile sit at -P and +P (collection `W_<key>`), so a
   tree that crosses the right edge carries on into the next tile, shadows fall across the join, and edge
   smoothing sees the right neighbours.
3. **Skylines repeat exactly.** Hill crests are sums of sines with whole numbers of cycles over P. Their
   normals are computed from the height function, not the mesh, because at the tile ends a mesh only knows
   the faces on one side and the toon band would jump at the join (this happened; it is fixed).
4. **One sun, no point lights.** Directional light lights every tile alike. Lamps after dark are emissive
   materials and see-through glows, not lights. A power line's last span runs to the next tile's first pylon.
5. **The camera spans exactly one period.** Orthographic, `sensor_fit = HORIZONTAL`, rendered with a margin
   of 1/6 of the width each side and cropped back to exactly W x H, so nothing at the edge is guessed.
6. **Field edges never sit on the tile edge**, and the last field continues into the first.
7. **Every render is checked.** `render.py` compares the jump across the join with every other column step
   and with the steps just beside it, and prints `join ok` or `join BREAKS`; it also warns if anything is
   cut off at the top edge. All 24 test strips pass both checks.

The camera looks slightly down (2 to 18 degrees by layer) so fields and the verge show their tops; it is
still orthographic, so nothing vanishes into perspective. The bottom row of every strip is the layer's
front edge, which the CSS sits on the ground line, as now.

## 3. Times of day and weather

The page has six times (`<html data-time>`). Four get their own lighting; two borrow and are tinted in CSS:

| data-time | set shown | light | why |
|---|---|---|---|
| `early` | `early` | low sun from the left (az -70, el 14), windows lit, lamps half on | first light needs its own direction and colours |
| `morning` | `day` + CSS warm nudge | | morning tokens are within a few percent of day |
| `day` | `day` | high sun from the upper left (az -35, el 55) | |
| `evening` | `evening` | low sun from the right (az 70, el 16), long shadows | a filter cannot relight golden hour |
| `dusk` | `night` + CSS lift (brighter, more violet) | | the blue hour is the night set, a little lighter |
| `night` | `night` | moonlight from the upper right, windows lit, lamps on | |

The engine writes `data-lit="<set>"` on each rendered layer, so `styles/24-rendered-scenery.css` tints only
a borrowed set (and has stand-in tints for when only a day set exists, e.g. after a quick test). When the
hour moves on to a differently lit set, the engine swaps the pictures in place after they load, with no
jump in the scroll. The sun's direction matches the site: it rises on the left and sets on the right.

**Weather stays in CSS**, as now: the overcast veil, rain and snow canvases, lightning flash, wet-road
sheen, fog opacity per layer and the weather filters on `.l-far/.l-plain/.l-mid/.l-poles` apply to the
rendered layers unchanged; the two new layers get matching rules, and snow gently pales rendered layers.
No weather renders: eight weathers x four lights would be 32 sets for little gain. If snow ever needs real
white roofs, add a `snow` set later (the manifest and engine already handle any set name).

## 4. The bus

**Built in the SVG's own coordinates.** `components/scene/Bus.tsx` draws the bus in a 1000 x 330 viewBox.
Blender builds it with X = x / 100, Z = (330 - y) / 100, side face at Y = 0, and the camera frames exactly
that viewBox. The render then drops into the SVG at `x=0 y=0 width=1000 height=330` and every overlay lines
up with no fiddling: same coordinates, same numbers.

| part | file (1x / 2x) | in the SVG | target KB 1x / 2x | stand-in KB 1x |
|---|---|---|---|---|
| body | `bus/body@1200.webp` / `@2400` (1200x396 / 2400x792) | `<image>` inside `.body` (bobs with it) | 50 / 140 | 15 |
| luggage | `bus/luggage@1200.webp` / `@2400` | `<image>` inside `.luggage` (bounces) | 8 / 20 | 5 |
| wheel | `bus/wheel@1200.webp` / `@2400` (120 / 240 px square) | `<image>` in each `.wheel` (spins) | 4 / 10 | 3 |

1x covers the widest CSS bus (1200 px) on a normal screen and every phone (a 430 px-wide phone at DPR 3 needs
860 px); 2x is for Retina laptops.

**What the render is:** the cream body, red livery bands, gold pinstripes, maroon skirt, chrome rails, window
frames with sliding-window rails, red valances with gold edges, curtains, door frame and step, roof rack and
posts, rear ladder, wheel arches with chrome lips, mudflaps and reflectors, chassis and fuel tank, mirror,
headlamp bezel, bumper, tail-lamp bezel, door handle. **Window glass is a holdout:** those areas come out
transparent, so the site's own glass, passengers and the driver show through. The doorway is a hole where
the conductor stands.

**What stays live (SVG/HTML, untouched):** passengers `.rider` and their nodding heads, the glass (lit warm
after dark), the steering wheel, headlamp lens, indicators, tail lamp, roof marker lights, corner and fog
lamps (all glow after dark), the headlight beam, the garland (swings), the horn waves and the horn bounce
of `.bus__art`, the exhaust puffs, the shadow, and the song board `.bus__board` (HTML, positioned in % of
the same box). **The name** `#bus-name` (changes with the language) is drawn again on top of the render and
kept in sync; the registration likewise. **The hour's tint** (`.bus__tint`, `--bus-tint`) is masked to the
body render's own alpha, so it tints the paint but not the lit windows. The engine hides the drawn parts the
render replaces only after every bus file has loaded; if any is missing the drawn bus stays.

The bus is rendered once, in neutral light. Its time-of-day look comes from the masked tint and the live
lamps, exactly as the drawn bus does now.

## 5. Asset sourcing (download only after the user approves)

**In use:** Kenney Nature Kit coconut palms (CC0), see `art/assets/CREDITS.md`, which also records what was
tried and left out and why. Everything else is still built from shapes in `build_scene.py`, by choice:
the hand-built trees, houses, temple and zebu read better in this look than the generic models. The list
below is the wider pool of free sources. Save a chosen model under `art/assets/` with the name in `ASSET_SLOTS` (`settings.py`) and the
next run uses it in place of its stand-in, scaled to the same height and recoloured with the same palette.

| need | source | licence | notes |
|---|---|---|---|
| coconut palm, broadleaf trees, bushes, rocks | **Quaternius**, Ultimate Nature / Stylized Nature packs (quaternius.com) | **CC0**, no credit needed | low-poly, flat-shaded already: closest fit |
| cow | **Quaternius**, farm animal pack | **CC0** | a Western cow: the zebu hump may need adding (the stand-in has one) |
| trees, bushes, fences, rocks | **Kenney**, Nature Kit (kenney.nl) | **CC0** | very simple shapes, good at small sizes |
| poles, street lamps, road props | **Kenney**, City / Road kits | **CC0** | check each kit's contents before choosing |
| individual models (rocks, a few trees, props) | **Poly Haven** models (polyhaven.com) | **CC0** | photoreal, so the toon materials replace their textures; heavier meshes |
| anything else | Sketchfab, etc. | **varies per model**: CC-BY needs a credit on the About page; avoid NC/ND | only with the user's say-so per model |

**Keep hand-built:** the Mangalore-tile houses, the gopuram, the milestone, the painted-trunk trees, the
verge and the bus. Nothing CC0 is reliably South Indian, and these are what make it read as Tamil Nadu.
(Textures and HDRIs are not needed: the flat look uses none.) The Blender MCP add-on has its own "Poly Haven"
download switch; leave it off until a download is approved.

## 6. Running it

Blender 5.3 is installed at `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`. From `busradio/`:

```
# quick look: 1x only, into art/renders-test/ (the site is not touched), then the contact sheets
blender -b --factory-startup -P art/blender/render.py -- --test
blender -b --factory-startup -P art/blender/preview.py -- --test        # art/renders-test/preview-<set>.png

# the real thing: every set, both sizes, the bus, then renders.json (this switches the live site over)
blender -b --factory-startup -P art/blender/render.py

# options
--sets day,night   --layers far,mid   --no-bus   --bus-only   --flat   --save-blend   --manifest-only
```

`--save-blend` writes `art/blender/scene.blend` to open and adjust by hand. `--manifest-only` rewrites
`renders.json` from whatever complete files are in `public/media/scene/` (use it after copying files in by
hand). A layer is listed only when both its sizes exist for a set; the bus only when its body exists.
A full run is about 50 renders and takes a couple of minutes.

**The scripts** (`art/blender/`, Blender 5.3 API, plain bpy, no add-ons):

| file | what it does |
|---|---|
| `settings.py` | every shared number: layers, sizes, ratios, haze, the bus, asset slots (no bpy) |
| `palette.py` | reads the sky tokens from the stylesheet, OKLCH maths, three bands per role (no bpy) |
| `build_scene.py` | builds each layer as a wrapping tile, the stand-ins `PH_*`, the bus in SVG coordinates |
| `look.py` | EEVEE settings, the toon material per colour role, the sun per lit set |
| `render.py` | the command line: builds, lights, renders, checks joins and sizes, writes `renders.json` |
| `preview.py` | contact sheet per set over the sky's own gradient, seams in the middle |

The toon material: Diffuse -> Shader to RGB -> constant 3-stop ramp -> Emission, with no ambient light and
the Standard view transform, so the PNG holds the palette's exact colours. Sun strength is pi, which makes a
white surface facing the sun read 1.0 (measured in 5.3); the band thresholds are 0.28 and 0.86.

### Working through Claude Code with the Blender MCP (optional)

Not needed for any of the above: the scripts run headless. The MCP is for live, interactive editing of the
scene in an open Blender window.

1. The add-on (`blender-mcp`, by ahujasid) is installed and enabled. In Blender's 3D view press N, open the
   **BlenderMCP** tab and click **Connect to Claude** (it listens on port 9876). Leave "Use Poly Haven" off.
2. The project's `.mcp.json` registers the server as `uvx blender-mcp` (the equivalent command is
   `claude mcp add blender -- uvx blender-mcp`). Restart Claude Code so it connects.
3. Open `art/blender/scene.blend` (from `--save-blend`) so the session starts from the built scene.

Whichever route is used, `render.py` stays the one way renders reach the site, so sizes, joins and the
manifest are always checked.

## 7. On the site (already wired, inactive until renders exist)

- `lib/config.js`: `scene.renders: '/media/scene/renders.json'` (null turns renders off).
- `public/media/scene/renders.json`: written by `render.py`; today it lists nothing.
- `lib/engine/scene.js`: reads the manifest before the scene first draws (waiting at most 2.5 s, rebuilding
  if it arrives later), preloads this hour's strips, picks 1x or 2x, sets `is-render` and `data-lit` on each
  rendered layer, swaps sets in place when the hour changes, drops any layer whose file fails back to the
  drawing, and puts in the bus render once all its parts have loaded.
- `components/scene/Scene.tsx`: the empty `.l-hills` and `.l-verge` layers.
- `styles/24-rendered-scenery.css`: positions of the new layers, the borrowed-set tints, weather for the
  new layers, and hiding the drawn bus parts the render replaces.

## 8. What to do next

1. Look at `art/renders-test/preview-*.png` (stand-ins, all four lights) and say what to change in the look.
2. Approve (or not) downloading the CC0 models in section 5; save them under `art/assets/`.
3. Refine the hand-built pieces in `build_scene.py` (house variety, gopuram detail, the bus's front).
4. Run the full render, check the site on a phone, then delete the drawn-scenery code in `scene.js` and
   `styles/19`, `22` once the renders are signed off.
5. If deploying to a host that caches images, `renders.json` carries a `v` stamp that the engine appends
   to every file, so a new render is picked up at once.
