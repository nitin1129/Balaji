# Bus Radio Booking, Step 2 (bus types, guided Add-a-bus, real seat map) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins add any type of bus (AC/non-AC; seater, sleeper or seater + sleeper; 2+2, 2+1, 1+1) through a guided form that generates its layout, see and edit it on a redBus-convention seat map, and manage the fleet from a proper Buses section.

**Architecture:** A migration moves decks to `lower`/`upper` and adds bus type fields; pure layout rules (footprints, generator, summary) live in `lib/domain/`; one `SeatMap` component renders decks in view and edit modes for admin now and customers later; bus server code is ported from commit `dd49c99` (`bustickets/lib/server/buses.ts`, `bus-actions.ts`) and adapted.

**Tech Stack:** Next.js 16.4, React 19.3, TypeScript, Drizzle + MySQL, Vitest 5 (unchanged from step 1).

**Spec:** `busradio/docs/superpowers/specs/2026-11-21-booking-step2-bus-types-design.md` (read it whole; it fixes the generator rules, labels, seat-map conventions and editor behaviour). Step 1 plan's Global Constraints still apply.

## Global Constraints

- Decks are exactly `lower` and `upper`. Seaters only on `lower`. A sleeper occupies 1 column × 2 rows (`row` is its top row); a seater 1 × 1. `seat_class`: seater → `seater`, sleeper on lower → `sleeper_lower`, on upper → `sleeper_upper`.
- `buses`: `is_ac` bool, `bus_type` enum(`seater`,`sleeper`,`seater_sleeper`), `seat_pattern` varchar(8) (`2+2`,`2+1`,`1+1`), `registration` varchar(20) null, `make_model` varchar(80) null. `seats.is_double` bool default false.
- Front of the bus is row 0 (top); driver front right, door front left; the aisle is an empty column.
- Never redBus's logo, colours, icons or artwork; Bus Radio staff design system (step 1) for admin pages.
- Every admin Server Action: `requireRole('admin')` first, validate on the server, act atomically, `logActivity` (no secrets in logs via `lib/server/log.ts`), readable errors returned, client calls guarded so failures keep edits.
- Phone-first: 360–430 px, decks scroll inside their card, never the page; keyboard usable; reduced motion; touch targets ≥ 40 px; no em dashes in UI copy.
- Before UI: invoke `impeccable:impeccable` (product register), `frontend-design:frontend-design`, `interfaces:better-ui`.
- Git: branch `tickets`, stage only this task's paths, never push, no Claude/AI attribution.
- Commands from `busradio/`: `npm test`, `npm run db:generate`, `npm run db:migrate`, `npx tsc --noEmit`, `npm run build`, `npm run seed:demo`.

## Review Focus

- A mixed bus generated with the defaults shows exactly the owner's arrangement (lower: single berths left, two seats per berth-row pair right; upper: single left, double right) → Task 1 test.
- Two seats or berths overlapping through a berth's 2-row footprint are refused with a plain message → Task 1 test.
- Existing data (any `main` seats) survives the migration as `lower` and the dev buses still load → Task 1 migration check.
- A seat that has bookings cannot be removed or moved to the other deck, even after the model change → Task 3 test.
- Phone width: the two decks never push the page sideways → Tasks 2 and 3 manual checks.

---

### Task 1: The bus model, layout rules and generator

**Files:**
- Modify: `lib/db/schema.ts`; generate `drizzle/0002_*.sql` (converts `main` → `lower` before narrowing the enum; MySQL 8 + MariaDB safe).
- Modify: `lib/domain/layout.ts` (`validateLayout`, `describeLayout`), `lib/domain/fares.ts` (`seatClassOf`).
- Create: `lib/domain/generateLayout.ts`.
- Modify: `scripts/seed-demo.ts` (new model; regenerates the four sample buses' layouts when they have no seat legs, otherwise leaves them), `lib/server/overview.ts` if it counts by deck.
- Test: `tests/domain/layout.test.ts`, `tests/domain/generateLayout.test.ts`, `tests/domain/fares.test.ts`, `tests/db/schema.test.ts`.

**Interfaces:**
- Produces: `type Deck = 'lower' | 'upper'`; `type SeatSpec = { label: string; kind: 'seater' | 'sleeper'; deck: Deck; row: number; col: number; isDouble?: boolean; isQuota?: boolean }`; `type BusType = 'seater' | 'sleeper' | 'seater_sleeper'`; `type SeatPattern = '2+2' | '2+1' | '1+1'`; `generateLayout(input: { busType: BusType; pattern: SeatPattern; rows: number; fullBackRow?: boolean }): { seats: SeatSpec[]; decks: Record<Deck, { rows: number; cols: number }> }`; `validateLayout(seats: SeatSpec[]): string[]`; `describeLayout(bus: { isAc: boolean; busType: BusType; pattern: SeatPattern }, seats: SeatSpec[]): string` (e.g. `"AC Seater + Sleeper · 2+1 · 12 sleepers (6 lower, 6 upper) + 12 seats"`); `allowedPatterns(busType): SeatPattern[]` (seater: `2+2`,`2+1`; sleeper: `2+1`,`1+1`; seater_sleeper: `2+1`); `defaultRows(busType, pattern): number` (seater 2+2 → 10, seater 2+1 → 12, sleeper → 6, seater_sleeper → 6).

- [ ] **Step 1: Write the failing tests:** `generateLayout({busType:'seater_sleeper',pattern:'2+1',rows:6})` → lower has 6 sleepers in col 0 (rows 0,2,4,…,10) and 12 seaters in cols 2–3 (rows 0–11), upper has 6 single berths col 0 and 12 double-half berths cols 2–3 with `isDouble`, labels `S1…S12`, `L1…L6`, `U1…U18`, and `validateLayout` returns `[]`; `seater 2+2 rows 10 fullBackRow` → 42 seats with the back row filling the aisle; `sleeper 2+1 rows 6` → 18 lower + 18 upper; `sleeper 1+1 rows 6` → 12 + 12; a sleeper at row 0 and a seater at row 1 in the same column → `["S1 overlaps berth L1"]`-style plain message; a seater on the upper deck → refused; a berth whose footprint runs past the last row → refused; `seatClassOf({kind:'sleeper',deck:'upper'})` → `sleeper_upper`; `describeLayout` strings for each type.
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Implement; generate and apply the migration (`db:generate`, `db:migrate`); update `seed-demo.ts`; run `npm run seed:demo` so bus_101–104 use the new model (bus_101 AC Seater + Sleeper 2+1, bus_102 AC Sleeper 2+1, bus_103 Non-AC Seater 2+2, bus_104 AC Seater + Sleeper 2+1); seat legs on regenerated buses: if a bus has legs, keep its seats and only set the new bus fields.
- [ ] **Step 4:** Run `npm test`, `tsc`, `build` — Expected: PASS; the admin overview still loads with the sample data.
- [ ] **Step 5:** Commit — `busradio: bus types, lower and upper decks, layout generator`.

---

### Task 2: The seat map, the Buses list and the guided Add-a-bus

**Files:**
- Create: `components/seatmap/{SeatMap,Deck,SeatGlyph}.tsx`, `styles/staff/seatmap.css` (imported by the staff layout; a booking copy comes with the public map later), `lib/server/buses.ts` (ported from `dd49c99` and adapted), `lib/server/bus-actions.ts`, `app/(staff)/admin/buses/page.tsx`, `app/(staff)/admin/buses/new/page.tsx`, `components/staff/buses/NewBusForm.tsx`.
- Modify: `components/staff/nav.ts` (Setup → Buses live: `/admin/buses`).
- Test: `tests/db/buses.test.ts`.

**Interfaces:**
- Consumes: Task 1 types and functions.
- Produces: `SeatMap` props `{ seats: (SeatSpec & { id?: number; state?: 'free'|'booked'|'held'|'partly'|'quota'; price?: string })[]; decks: Record<Deck, { rows: number; cols: number }>; mode: 'view' | 'edit'; selected?: string[]; onSeatClick?: (label: string) => void; onCellClick?: (deck: Deck, row: number, col: number) => void }`; `createBusWithLayout(input: { code: string; name: string; registration?: string; makeModel?: string; isAc: boolean; busType: BusType; pattern: SeatPattern; rows: number; fullBackRow?: boolean; amenities: string[] }, actorId: number, database?): Promise<number>` throwing `BusError` (duplicate code "That bus number is already used by Kaveri Express", bad code format, rows out of 2–20); `listBuses(database?)` → rows with `typeLine`, `summary`, `photos`, `coverPath`, `conductor`, `isActive`; `getBus(id, database?)` → bus + seats + decks + photos.

- [ ] **Step 1: Write the failing tests:** `createBusWithLayout` for each type creates the generated seats and logs `create_bus`; duplicate code refused with that message; `listBuses` gives `typeLine` "AC Seater + Sleeper 2+1" and the conductor's name; `getBus` derives `decks` from the seats.
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Implement. SeatMap per the spec §3: per deck a long bus body (rounded front, steering wheel front right on the lower deck, door gap front left; "Upper deck" titled), seats with a backrest bar, berths 2 cells tall with a pillow line, doubles joined, aisle as plain floor; decks side by side on desktop, tabs on phone; states not by colour alone; screen-reader names like "Berth L3, lower deck, row 2, left". Buses list: page header with "Add a bus", a table (thumbnail via `next/image` with the local `/uploads/**` pattern allowed, code, name, type line, seats summary, photos, conductor, status). Add-a-bus: the spec's five sections (basics, type cards with a tiny deck sketch, pattern and rows with live preview using `SeatMap` view mode, amenity chips, Create) → on success go to `/admin/buses/<id>`.
- [ ] **Step 4:** Run tests, `tsc`, `build`; manual at 1440 and 390 px: create one bus of each type; the preview matches the generator; no sideways scroll.
- [ ] **Step 5:** Commit — `busradio: seat map, buses list and guided add-a-bus`.

---

### Task 3: The bus page: layout editor, details, photos

**Files:**
- Create: `app/(staff)/admin/buses/[id]/page.tsx`, `components/staff/buses/{LayoutEditor,BusDetailsForm,PhotoManager,DeleteBus}.tsx`.
- Modify: `lib/server/buses.ts`, `lib/server/bus-actions.ts` (ported `saveLayout`, `updateBus`, `addBusPhoto`, `removeBusPhoto`, `reorderBusPhotos`, `deleteBus`, adapted), `next.config.mjs` (Server Action body limit for 10 MB photos per the Next 16 docs, and images `localPatterns` for `/uploads/**` if not done in Task 2).
- Test: `tests/db/buses.test.ts`.

**Interfaces:**
- Consumes: `SeatMap` (edit mode), Task 1 rules, Task 2 server functions.
- Produces: `saveLayout(busId, seats: SeatSpec[], actorId, database?)` (validates, atomic, refuses removing or moving to the other deck any seat with seat legs: "S4 has bookings, so it can't be removed"); `updateBus(busId, input: { name; registration?; makeModel?; isAc; amenities: string[]; isActive }, actorId, database?)`; photo functions as in `dd49c99`; `deleteBus` refused when trips, schedules, conductors or surcharges reference it.

- [ ] **Step 1: Write the failing tests:** removing a seat with a seat leg → that message; moving it from lower to upper → refused; renaming it → allowed; a layout with an overlap → the Task 1 message; `updateBus` round-trips type fields and amenities; `deleteBus` with trips → refused.
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Implement. Page in the staff shell: header (code, name, type line, status badge, actions), two columns on desktop (left: the seat map in edit mode with an "Add: Seat / Berth / Double berth" toggle, rows +/- per deck, select a seat to rename, toggle quota or remove, Save with pending state and the step 1 failure handling; right: seat inspector, bus details form incl. AC, registration, make/model, amenities, in service; photos with `next/image` thumbnails, upload, reorder, remove, cover = first). One column on phones.
- [ ] **Step 4:** Run tests, `tsc`, `build`; manual at 1440 and 390 px: edit bus_101's layout (add a berth, make a double, rename, quota, remove, save), add a photo, toggle AC; keyboard add keeps focus.
- [ ] **Step 5:** Commit — `busradio: bus page with layout editor, details and photos`.
