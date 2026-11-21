# Booking step 2: bus types, a guided "Add a bus", and a real seat map (design, 2026-11-21)

Extends `2026-11-21-booking-one-app-design.md`. Owner's words: "it doesn't look like a bus; use redBus as a
reference; we must be able to add any type of bus. Before creating, ask the necessary details: AC or non-AC,
seater, sleeper or mixed. If mixed, the top deck is mostly sleeper, the left side is also sleeper, and on the
right side the upper deck has two beds." Reference = the layout CONVENTIONS of Indian bus seat maps (redBus);
never redBus's logo, colours, icons or artwork. Staff pages use the step 1 staff design system and shell.

Defaults the builder set and the owner can change in the editor afterwards: a mixed (seater + sleeper) bus has,
on the LOWER deck, single sleeper berths on the left of the aisle and two seats per row on the right (two seat
rows beside each berth); on the UPPER deck, single berths on the left and double berths on the right.

## 1. Data model change (migration)

- `buses`: add `is_ac` (bool, not null), `bus_type` enum(`seater`,`sleeper`,`seater_sleeper`) not null,
  `seat_pattern` varchar(8) (e.g. `2+2`, `2+1`, `1+1`, `1+2`), `registration` varchar(20) null,
  `make_model` varchar(80) null. Keep `amenities` (json string[]).
- `seats.deck`: decks are now exactly `lower` and `upper`. A seater can sit on the lower deck (and only the lower
  deck); sleepers on lower or upper. Migrate: drop `main` from the enum after moving any `main` rows to `lower`
  (dev data only; bus_101 will be rebuilt anyway — the migration must still be correct for any data).
- Seat footprint: a seater occupies 1 cell; a sleeper occupies 1 column × 2 rows (`row` = its top row). Overlap
  checks use the footprint.
- `seat_class` stays `seater` | `sleeper_lower` | `sleeper_upper` (`seatClassOf` = seater → seater; sleeper on
  lower → sleeper_lower; on upper → sleeper_upper).
- Optional `is_double` (bool) on seats: true for a berth that is one half of a double berth (two beds side by
  side, sold separately, drawn joined). Default false.
- Update `lib/domain/layout.ts` `validateLayout` (duplicate label; footprint overlap; seater on upper deck;
  sleeper footprint running off the deck; problems in plain words) and `describeLayout`
  (e.g. "AC Seater + Sleeper · 2+1 · 12 sleepers (6 lower, 6 upper) + 15 seats"). Update tests. Update the plan's
  global constraint in the ledger, not the plan file.

## 2. Guided "Add a bus" (replaces the bare code+name form)

A short stepped form (one page, sections reveal as answered; no modal):
1. **Basics:** bus number (code, unique), display name, registration number, make/model (optional).
2. **Type:** AC / Non-AC (segmented). Seater / Sleeper / Seater + Sleeper (cards with a tiny deck sketch each).
3. **Pattern and size:** pattern options depend on type — Seater: 2+2 (default), 2+1; Sleeper: 2+1 (default),
   1+1; Seater + Sleeper: 2+1 (default). Length: number of rows (sensible defaults: seater 2+2 → 10 rows ≈ 40
   seats; sleeper 2+1 → 6 berth rows per deck ≈ 36 berths; seater+sleeper → 6 berth rows).
4. **Amenities:** chips (Charging point, Water bottle, Blanket, Reading light, CCTV, GPS tracking, Emergency
   exit, Fire extinguisher, Track my bus, Toilet), multi-select.
5. **Preview:** the generated layout drawn with the real seat map (both decks), the summary line, and
   **Create bus** → opens the bus page where everything stays editable.

Generator (`lib/domain/generateLayout.ts`, pure, unit-tested) — front of the bus is row 0 (top), the driver sits
front RIGHT (India), the door is front LEFT; the aisle is a gap column:
- **Seater 2+2:** lower deck only; cols [A,B | aisle | C,D], N rows of seats; last row may be 5 across
  (fill the aisle) — make that an option "Full back row" default on.
- **Seater 2+1:** lower only; [A | aisle | B,C].
- **Sleeper 2+1:** lower and upper identical shape: left single berths (1 col), aisle, right double berths
  (2 cols, `is_double`), N berth rows (each berth spans 2 grid rows).
- **Sleeper 1+1:** single berths each side of the aisle, both decks.
- **Seater + Sleeper 2+1 (the owner's description):** LOWER deck: left = single sleeper berths, aisle, right = 2
  seats per row (seat rows = 2 × berth rows); UPPER deck: left = single sleeper berths, aisle, right = double
  sleeper berths.
- Labels: seats `1, 2, 3…` front to back, left to right on the lower deck as `S1…`; lower berths `L1…`, upper
  berths `U1…`; doubles labelled individually (e.g. `U2`, `U3`) and drawn joined.

## 3. The seat map look (shared `SeatGrid` + editor)

- A long bus body drawn vertically per deck: rounded front with the **steering wheel at the front right** on the
  lower deck and an entry/door gap at the front left; the upper deck shows "Upper deck" with no wheel. Thin
  outline, subtle floor; the aisle is plain floor (no dashed "+" placeholders in the public map).
- **Seat:** a small square with a backrest bar at the front edge (towards the driver) and rounded corners.
- **Sleeper berth:** a tall rounded rectangle (1 × 2 cells) with a pillow line at the head end. Double berths
  share an edge and read as one bed for two.
- Lower and Upper decks **side by side** on desktop (Upper to the right of Lower, each titled), tabs on phone.
- States (public map later): available (outline), selected (filled brand), booked (filled grey, not selectable),
  held/partly/quota distinct and not by colour alone (keep Task 7's pattern/icon approach), ladies-reserved left
  for later. Price shown under or on free seats in the public map (Task 11).
- Editor mode adds: empty cells shown as faint dashed drop spots (only in edit mode), click to add a seat or a
  berth (a toggle "Add: Seat / Berth / Double berth" chooses the kind), select to rename / toggle quota /
  remove, Rows +/- per deck. Keyboard support and the Task 7 fixes (focus kept, failed saves keep edits) stay.
- `SeatGrid` keeps working for Task 11: update its props to drop `main`, accept decks `lower|upper`, and render
  both decks side by side via a small `SeatMap`-ready API (document the new props in the report).

## 4. Data (dev)

Rebuild `bus_101` in the DEV database through the new flow as: AC, Seater + Sleeper, 2+1, 6 berth rows (lower:
6 single sleepers + 12 seats; upper: 6 single + 12 double-half berths). Keep its photos.

## 5. Where it lives (one app)

- Pages: `/admin/buses` (fleet table: cover thumbnail, code, name, type line e.g. "AC Sleeper 2+1", seats summary,
  photos count, conductor, status) and `/admin/buses/new` (the guided form), `/admin/buses/[id]` (details,
  layout editor, photos). Setup → Buses becomes a live link in the staff nav (the overview checklist and fleet
  Edit links pick it up).
- Engine: port the reviewed bus server code from commit `dd49c99` (`bustickets/lib/server/buses.ts`,
  `bus-actions.ts`) and adapt it to the new model; keep its reviewed properties (atomic layout save, server-side
  validation, refuse to remove/move seats that have seat legs, requireRole('admin') + logActivity on every
  action, readable errors, photo files cleaned up).
- Photos: upload stays under `/uploads/bus-photos/…` (UPLOAD_DIR); show them through `next/image` (allow the
  local `/uploads/**` pattern) so thumbnails are resized instead of loading 4500 px originals; Server Action body
  limit raised for photos up to 10 MB (per the Next 16 docs).
- The public seat map (later step) reuses the same `SeatMap` component in view mode.
- Sample data: `npm run seed:demo` buses are converted by the migration and then regenerated to the new model
  (bus_101 AC Seater + Sleeper 2+1, bus_102 AC Sleeper 2+1, bus_103 Non-AC Seater 2+2, bus_104 AC Seater +
  Sleeper 2+1); the script is updated to create the new model.

## Must stay true

Server-side validation, requireRole('admin') in every action, logActivity per change, atomic saves, readable
errors, phone-first (360–430 px, the deck scrolls inside its card, never the page), keyboard usable, reduced
motion, no em dashes in UI copy, the step 1 staff design system.
