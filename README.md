# Bus Radio (Next.js)

An old Indian line bus driving through the visitor's own sky and weather, with old songs on board in
their language. Free, no sign-up. The booking system is next.

```
npm install
npm run dev          # http://localhost:3000
npm run build        # production build
npm run songs        # refresh every language's songs from the YouTube playlists (or: npm run songs -- en)
```

## Folders

```
app/                      pages (App Router)
  layout.tsx              <html>, fonts, metadata, the 127.0.0.1 → localhost hop
  page.tsx                the radio
  book/page.tsx           book a ticket (form ready; backend to come)
  about/page.tsx          know more
  icon.svg                the browser-tab icon
components/
  BusRadio.tsx            the radio page; starts the engines once it is on screen
  scene/                  Scene (sky, scenery layers, road) and Bus (the drawing)
  header/TopBar.tsx       route-board clock, passenger count, language
  hero/Hero.tsx           headline, playlists, Book ticket / Know more
  player/                 PlayerBar (music bar) and MusicSheet (songs, radio, paste a link)
  ticket/TicketDialog.tsx the share ticket
  support/Support.tsx     email/phone line, WhatsApp button, toast
  booking/BookingForm.tsx the booking form
  pages/PageShell.tsx     frame for the inner pages
lib/
  config.js               every text, link, contact detail and language (TODOs inside)
  data.json               songs and live stations per language
  engine/                 the parts that move: weather, scene, sky, player (app)
styles/                   the stylesheet in ordered sections (index.css imports them in order)
public/media/sky/         cloud strips from Poly Haven panoramas (CC0)
public/media/scene/       rendered scenery strips and bus, listed in renders.json (art/SCENERY-PLAN.md)
public/media/horns/       four horns, one per tap (listed under horns in lib/config.js)
tools/                    song lists, live stations, cloud strips
art/                      the Blender scenery pipeline: SCENERY-PLAN.md and blender/ scripts
```

## How it fits together

React lays out every part of the page. The engines in `lib/engine/` then bring them to life after the
page is on screen: `weather` (local weather, rain, lightning, the Preview panel), `scene` (time of day,
sun and moon, scenery strips, the bus, birds, shooting stars, horn), `sky` (painted cloud strips per
weather) and `app` (clock, language, passengers, player, music sheet, ticket). They find their elements
by id and class, so keep those when editing a component.

## Still to do

- Contact details, Spotify playlists (`lib/config.js`, marked TODO).
- Rendered scenery and bus from Blender (`art/SCENERY-PLAN.md`): pipeline ready, stand-in models, awaiting
  sign-off of the look and approval of CC0 models.
- Remove the reference tools once the looks are signed off: the line across the top (`#refline`) and the
  Preview panel (REFERENCE ONLY block in `lib/engine/weather.js`, `styles/15-reference-tools.css`).
- The booking backend (API routes, seats, payments).

## Credits

- Clouds: [Poly Haven](https://polyhaven.com) sky panoramas, CC0.
- Horns: from Freesound, all CC0 (shortened): "Klakson Telolet" by redafs, "G37-09-Aah-Oo-Gah" by craigsmith, "Honk! (Vintage Bicycle Horn)" by Breviceps, "Kèn Xe Xưa Ngắn" by SieuAmThanh.
