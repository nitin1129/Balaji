# Models used in the scenery renders

Only what the Blender scripts load is kept here (slot names in `art/blender/settings.py`, `ASSET_SLOTS`).
Downloads are unpacked under `art/assets/_downloads/` (git-ignored) and nothing in them is run; only the
mesh files are imported into Blender.

| file | what | source | licence |
|---|---|---|---|
| `kenney/tree_palmDetailedTall.glb` | coconut palm | Kenney, Nature Kit 2.1, https://kenney.nl/assets/nature-kit | CC0 1.0 (pack page and `kenney/License.txt`) |
| `kenney/tree_palmTall.glb` | tall coconut palm | same | CC0 1.0 |

Credit is not required by CC0; "Palms: Kenney (kenney.nl), CC0" is a courtesy line for the About page.

Looked at and not used:
- Kenney palms at hill distance (their fronds vanish at that size; a chunkier hand-built palm is used
  there), Kenney Nature Kit `tree_palmBend` (its kinked trunk read badly) and the broadleaf trees and bushes: tried in the toon look; generic European shapes, so the
  hand-built mango, neem, banyan and rain tree stay.
- Quaternius, Ultimate Animated Animals (CC0, https://quaternius.com/packs/ultimateanimatedanimals.html):
  the cow could not be downloaded (Google Drive returned "quota exceeded" for every format); the
  hand-built humped zebu stays, and the `cow` slot is ready for `quaternius/Cow.glb` if it is fetched later.
- Poly Haven models (CC0): the trees are photoreal leaf cards that need alpha textures, which the flat toon
  materials do not use, and the poles and street lamps are Western designs.
