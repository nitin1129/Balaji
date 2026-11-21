# Bus Radio: painted scenery brief

> Superseded by the Blender pipeline in `art/SCENERY-PLAN.md`. Painted strips listed under `scene.layers`
> still work and win over renders, so this brief stays for that route.

Four painted strips make the scenery behind the bus. Each one scrolls past at its own speed, so the
far hills drift slowly and the roadside rushes by. The sky (clouds, sun, moon, stars, weather) stays
as it is; these strips sit in front of it.

## What every strip needs

- **Format:** PNG or WebP with a **transparent background** above the skyline, so the sky shows through.
- **Seamless left and right:** the right edge must continue exactly into the left edge. The strip
  repeats endlessly as the bus drives. (Most image tools have a "tileable" or "seamless" option; or
  offset the image by half its width and paint over the join.)
- **Flat side view**, the camera level with the road, no perspective vanishing into the distance.
- **The bottom edge is the ground line.** Paint right down to the bottom edge, with nothing below it.
- **No people in focus, no text, no logos, no vehicles** (the bus is ours).
- **Two versions of each:** day, and night (the same picture at night: moonlit blue, warm lit windows,
  street lamps on). Sunrise, sunset and dusk are made from these automatically by tinting.

## Shared style (add to every prompt)

> 2D hand-painted anime background art, side-on panoramic strip, South Indian countryside, soft painterly
> shading, gentle light from the upper left, clean shapes, Studio Ghibli and Makoto Shinkai inspired
> colours, transparent background above the skyline, seamless tileable left to right, no text, no people,
> no vehicles

## The four strips

| File (day / night) | Size | What it shows |
|---|---|---|
| `far.webp` / `far-night.webp` | 4000 × 800 | Distant hills |
| `plain.webp` / `plain-night.webp` | 4500 × 500 | Open fields between the hills and the village |
| `mid.webp` / `mid-night.webp` | 3600 × 600 | The village and trees |
| `poles.webp` / `poles-night.webp` | 2700 × 600 | The roadside right next to the road |

### 1. Far hills (`far`)
> Layered rolling hills of the Western Ghats far in the distance, three ranges each paler and bluer than
> the one in front, a few flat-topped Deccan table mountains, soft haze at their feet, forested near
> range with a scalloped tree-top skyline, nothing in front of the hills. (+ shared style)

Night: the same hills in deep moonlit blue, a few tiny warm village lights on the near range.

### 2. Fields (`plain`)
> Flat green paddy fields and yellow mustard patches, thin rows of crops, scattered coconut palms and
> small haystacks, a distant brick-kiln chimney with a little smoke, a water tank on stilts, low and wide,
> most of the height transparent sky above a low horizon. (+ shared style)

Night: dark blue-green fields, small clusters of warm town lights, a mobile tower with a red light.

### 3. Village and trees (`mid`)
> A South Indian village along the road: small houses in pink, blue, yellow and white limewash with tiled
> roofs, a temple gopuram with a gold top and a saffron flag inside a low compound wall, a big banyan tree
> with hanging roots, coconut palms, banana plants, bamboo, a humped white cow grazing, a resting bullock
> cart, marigold bushes, a small chai stall with a tin roof. Everything stands on the bottom edge.
> (+ shared style)

Night: the same village after dark, warm light in the windows and doorways, a string of coloured bulbs on
the chai stall, the temple softly lit.

### 4. Roadside (`poles`)
> The edge of an Indian highway: wooden electric poles with crossbars and sagging wires, a big shade tree
> with its trunk painted in white and red bands, a white milestone with a yellow top, low bushes and tufts
> of grass, red earth at the bottom edge. Sparse, with plenty of transparent space between things.
> (+ shared style)

Night: the same roadside, street lamps on the poles glowing warm, trees dark against the sky.

## Putting them in

1. Save the files into `public/media/scene/`.
2. In `lib/config.js`, under `scene.layers`, add:

```js
layers: {
  far:   { src: '/media/scene/far.webp',   night: '/media/scene/far-night.webp',   ratio: 5 },
  plain: { src: '/media/scene/plain.webp', night: '/media/scene/plain-night.webp', ratio: 9 },
  mid:   { src: '/media/scene/mid.webp',   night: '/media/scene/mid-night.webp',   ratio: 6 },
  poles: { src: '/media/scene/poles.webp', night: '/media/scene/poles-night.webp', ratio: 4.5 },
},
```

`ratio` is width ÷ height (4000 × 800 → 5). If an image comes out a different size, set its ratio to
match. Any layer you leave out keeps the drawn scenery, so you can add them one at a time.
