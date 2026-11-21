# Bus Radio: handoff (2026-11-21)

Read this first. It says what exists, what is done, what was in progress, and what comes next.

## The project

**Bus Radio** is a free, no-login music website themed on an old Indian line bus. A red-and-cream bus
drives through the visitor's own sky, time of day and weather, with old songs in their language.

- **Radio app:** `work/busradio/`, built in Next.js 16.4 / React 19.3 / TypeScript. Read `README.md` and
  `AGENTS.md` there first. AGENTS.md says this Next.js has breaking changes, so check
  `node_modules/next/dist/docs/` before writing Next code.
- **Old static version:** `work/bus/`. Kept only as the target the bus SVG generator writes into.
- **Run it:** `cd busradio && npm run dev`, then open http://localhost:3000. Check types with
  `npx tsc --noEmit`.
- **Repo:** git root is `work/` (it holds many unrelated projects). Branch is `master`. The last commit is
  `4440e47 busradio: Bus Radio as a Next.js app`.

### Owner's standing rules (follow them)

- Never `git push` without the owner's explicit OK for that push. Commit only when asked. Stage only
  this project's paths, never the unrelated work in the repo.
- Never add Claude/AI attribution (no `Co-Authored-By`) to commits, PRs or code.
- **Locked:** the sky, sun, moon, stars, clouds and clock are signed off. Don't change them without asking.
- Every change must hold up on a phone. Check at about 390x844 and 375x667.
- Delete verification screenshots right after viewing them.
- **Design work:**
  - Run the `impeccable` and `frontend-design` skills before building any UI.
  - When the owner says "use skills", list all skills and let them pick.
- Don't download or install anything without asking.
- Write in plain language. The owner gives short, typo-heavy instructions, often with screenshots and
  red circles.

## Done

- **Bus:**
  - It's the old red-and-cream bus drawn as a straight box, with the driver in the tall front window and a
    garland. The door and conductor are further back, with the roof rack, luggage and ladder kept.
  - The wiper was removed.
  - **Generator:** a Node script writes the SVG into `bus/index.html`, and a port script refreshes
    `busradio/components/scene/Bus.tsx`. Both scripts lived in the session scratchpad, which may be
    cleared. The SVG is already in `Bus.tsx`, so edit that directly if the scripts are gone.
- **Bus position:**
  - Desktop: the body spans about 20–75% of the screen, a little behind centre, so there's open road
    ahead.
  - Phone: nearly edge to edge.
  - The bus is centred in JS (`lib/engine/scene.js`, `gsap.set('#bus',{xPercent:-51.5})`), plus
    `styles/03-bus.css`.
- **Horns:**
  - `public/media/horns/tn-bus.mp3`, `private-bus.mp3` and `airhorn.mp3` are the owner's own downloads.
    They're listed in `lib/config.js` under `horns`.
  - Each tap plays the next one, skipping its silent start and fading out after 2.6 s.
- **Radio:**
  - Shuffle is in the music bar and the song list.
  - Full screen works on desktop only (`components/header/FullscreenButton.tsx`).
  - The Book / Know more / Spotify / YouTube Music buttons sit in one row.
  - English live radio is now 18 English music stations, in `lib/data.json` under `radio.en`.
- **Phones** (`styles/10-responsive.css`, `styles/23-phone-sky.css`):
  - no sideways scroll (`overflow-x: clip` on html and body)
  - the top bar fits, and the passenger count shows the number only
  - WhatsApp sits under the language button
  - the reference panel and info line are hidden
  - the sun and moon move in the open sky above the headline
- **Scenery (Blender):**
  - Blender 5.3 is installed at `C:\Program Files\Blender Foundation\Blender 5.3\` (about 960 MB; the
    owner may want it uninstalled later).
  - **Blender MCP add-on:** installed and enabled. `work/.mcp.json` registers `uvx blender-mcp`; it is
    not committed.
  - **Pipeline:** documented in `busradio/art/SCENERY-PLAN.md`. The scripts are in `busradio/art/blender/`
    (`settings.py`, `palette.py`, `build_scene.py`, `look.py`, `render.py`, `preview.py`). They build a
    flat, toon-shaded South Indian village, render seamless parallax strips for four lit sets (early,
    day, evening, night), and render the bus body.
  - **Render commands:**
    - Test: `blender -b --factory-startup -P art/blender/render.py -- --test`, which writes to
      `art/renders-test/`.
    - Live: the same command without `--test`, which writes `public/media/scene/{day,early,evening,night,bus}`
      plus `renders.json`, and the site switches over automatically.
    - Add `--save-blend` to write `art/blender/scene.blend`, which you can open in Blender.
  - **Site code:** `lib/engine/scene.js` reads `renders.json` and falls back to the drawn scenery if a
    file is missing. Styles are in `styles/24-rendered-scenery.css`.
  - **Live now:** version `202611202026` in `public/media/scene/renders.json`.
  - **Owner's verdict:** fields, village, trees, palms, temple, poles, road and the bright night with lit
    houses, street lamps and hill lights all "look very good".
  - **Models:** only the Kenney CC0 palms are used (`art/assets/CREDITS.md`). The Quaternius cow failed to
    download, so the hand-built zebu stays. Poly Haven was rejected because it's photoreal.

## 2026-11-21 update

- **Back ranges fixed:** `far` and `hills` are lit the same way at every hour (`soft` in `art/blender/settings.py`,
  `look.set_sun`), with no cast shadows, so their shape never changes through the day; at night the ridges keep
  day-like steps against the sky. Live render `v 202611211113`+.
- **Village:** houses rebuilt (tile courses, ridge, maroon dado, thinnai and steps, barred windows, compound
  walls), the cow is a humped zebu (one grazing), cows 1.2x; the village layer is smaller and lifted off the
  ground so fields show in front (`styles/24-rendered-scenery.css`, `.l-mid.is-render`).
- **Night city lights:** towns, ghat roads and villages on the visible slopes of the far and hills layers.
- **Not checked yet:** the phone view in a real browser (the browser pane was hidden; headless Edge never
  finished loading the page). The rendered bus still lacks the drawn bus's curtains and gold trim and goes
  flat grey at night.

## Earlier: in progress when the previous session ended

**The back hill ranges** (`far` and `hills` layers). The owner circled them twice:
- First as "whitish mountains look bad".
- Then: the big smooth grey-green band rising from the bus roof almost up to the hero buttons "still
  looks very off and weird".

The requested fix:
1. **Lower them:** the highest peaks only a little above the bus roof on desktop, with lots of open sky
   below the buttons, and on phone too.
2. **Look like distant Western Ghats:** several thin overlapping ridges with natural silhouettes. Each
   farther ridge is a little lighter and bluer but still coloured (never whitish or grey). Add
   forest-speckle texture and soft shadow bands so they aren't flat blobs.
3. **Leave every nearer layer exactly as it is.**

A background agent was working on this. It's unknown whether its last render (`v 202611202026`)
includes the fix, so check the live site at `?h=12&weather=clear` on desktop.

Edits go in `art/blender/build_scene.py` / `palette.py` (shape and colour) and
`styles/24-rendered-scenery.css` (on-screen height and offset). Then run a test render, a full render,
and check day/early/evening/night on desktop 1920x947 and phone 390x844.

**Uncommitted:** everything since `4440e47`, namely the scenery pipeline and renders, the phone fixes,
the English radio stations, the docs, and `art/`. Commit only when the owner says so.

## Ticket booking: step 1 done (2026-11-21)

- **One app:** booking lives inside `busradio/` (route groups `(radio)`, `(booking)`, `(staff)`); the separate
  `bustickets/` app was removed at the owner's request. Design: `docs/superpowers/specs/2026-11-21-booking-one-app-design.md`;
  plan: `docs/superpowers/plans/2026-11-21-booking-step1.md`. Branch `tickets`, not pushed.
- **Built and reviewed:** one login for every role (`/login`), customer sign-up (`/signup`), staff shell with the
  admin overview (`/admin`), staff accounts (`/admin/staff`), the booking front page (`/book`) and `/account`.
- **Databases:** local MySQL `bustickets_dev` / `bustickets_test`, user `bustickets`; connection and the dev admin
  login only in `busradio/.env.local` (git-ignored). Run `npm run db:migrate` after pulling.
- **Before going live** and other follow-ups: `docs/booking-followups.md`.
- **Step 2 done:** bus types (AC/non-AC; seater / sleeper / seater + sleeper; 2+2, 2+1, 1+1), guided Add-a-bus
  (`/admin/buses/new`), the redBus-convention seat map (lower and upper decks side by side, berths 2 rows long,
  doubles), the Buses list and the bus page (layout editor, details, photos). Plan
  `docs/superpowers/plans/2026-11-21-booking-step2.md`. Sample data: `npm run seed:demo` (add `-- --reset-layouts`
  to rebuild the sample buses' layouts).
- **Next:** routes and stops, fares and surcharges, schedules and trips, then search and the customer seat map.

## The ticket booking system (design)

- **Design (approved):** `busradio/docs/superpowers/specs/2026-11-20-booking-design.md`.
  - A separate Next.js app for the subdomain `tickets.<domain>`; the domain is decided later and every
    URL comes from config.
  - It's a private-fleet bus booking system in the Bus Radio look.
  - **Roles:** customer (Google login), agent (sign-up plus admin approval; phone OTP once Fast2SMS is
    on), conductor (one per bus), ticket team and admin.
  - **Seats:** part-of-route bookings. Reselling a partly free seat needs the conductor's approval. Seat
    holds are locked in the database so nothing can be double booked.
  - **Enquiries:** they go to all agents in the boarding and drop cities, first to claim. Unclaimed ones
    fall back to the ticket team after 15 minutes, or 5 for travel today or tomorrow.
  - **Payments:** the ticket team works an urgency-sorted queue with a polling chat (no WebSockets). It
    sends a UPI QR plus a short `upi://` link, rotated evenly across the admin's locked UPI IDs. Staff
    check the screenshot and enter the transaction ID.
  - **Commission:** a ledger the owner pays out.
  - **Admin:**
    - builds buses with exact seat layouts, e.g. bus_101 = 8 sleepers (4 lower, 4 upper) plus 20 seats
    - sets routes and stops, fares with a % surcharge, and schedules
    - manages staff and UPI IDs
    - sets the cancellation refund tiers, redBus-style
    - sees dashboards, reports and the activity log
  - **Hosting:** Hostinger Business plan (Node apps) plus MySQL.
- **Stage 1 plan (written, awaiting the owner's "go"):**
  `busradio/docs/superpowers/plans/2026-11-20-tickets-stage1.md`.
  - 12 tasks: scaffold `work/bustickets/`, schema, seat-state and fare rules, staff auth, uploads, admin
    buses with a layout editor, routes/fares/surcharges, schedules/trips, public search, the seat-map
    page, and linking the radio's Book button.
  - The owner chose subagent-driven execution (superpowers `subagent-driven-development`).
- **Blocked on the owner for the DB tasks:** Task 0, running the 5 SQL lines in MySQL Workbench. The
  local MySQL 8 service `MySQL80` is running. Then they share the password for `bustickets/.env.local`.
  Task 1 doesn't need the database.
- **Later stages, each needing its own plan:**
  - Stage 2: conductor booking, holds and locking, tickets.
  - Stage 3: customer Google login, enquiries, agents, chat.
  - Stage 4: ticket team, UPI rotation, payments.
  - Stage 5: cancellations, dashboards, reports.

## Owner still to provide

- Agent registration fields
- Fast2SMS key and sender ID, plus an email sender
- Bus photos
- Real routes, stops, fares, UPI IDs and refund tiers
- The domain
- Radio TODOs in `busradio/lib/config.js`: contact details, Spotify links

## Smaller leftovers

- Remove the radio's reference tools (the `#refline` info strip and the Preview panel) once the looks are
  signed off. See the README "Still to do".
- `tools/make-data.mjs` has no `en` radio entry. `radio.en` in `data.json` was refreshed by hand from the
  Radio Browser API (English, music only, https).
