# Bus Radio Booking, Step 3 (setup pages: bus photos on create, crew, routes, fares, surcharges, schedules, trips) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The admin can set up everything needed to sell seats: buses with photos from the start, routes with stops, fares and surcharges, crew (drivers, cleaners, conductors) and schedules that create trips with their crew.

**Architecture:** Same app and patterns as steps 1–2: pure rules in `lib/domain/`, DB-injectable server functions in `lib/server/` with Server Actions in `*-actions.ts`, pages in `app/(staff)/admin/**` on the staff design system; one migration for crew and schedule/trip crew columns.

**Tech Stack:** unchanged.

**Spec:** `busradio/docs/superpowers/specs/2026-11-23-booking-step3-setup-design.md` (read whole), plus `2026-11-20-booking-design.md` §3, §14 for fares/surcharges/schedules.

## Global Constraints

- Every admin Server Action: `requireRole('admin')` first, server-side validation, transaction, `logActivity`, readable errors returned (never thrown to the client), client calls guarded so failures keep input, `logError` for unexpected errors.
- Domain functions already exist and are reused, never re-implemented: `fareFor`, `applySurcharge`, `expandSchedule`, `weekdayBitOf` (`lib/domain/fares.ts`, `schedule.ts`), `normalizePhone` (`lib/server/users.ts`), `createStaff` (`lib/server/staff.ts`), `addBusPhoto` (`lib/server/buses.ts`).
- Money integer paise; IST for every shown/picked date and time; trips stored in UTC.
- Staff design system and shell; phone-first 360–430 px, no sideways scroll; keyboard usable; reduced motion; no em dashes in copy.
- Before UI: `impeccable:impeccable` (product), `frontend-design:frontend-design`, `interfaces:better-ui`, `interaction-design:design-form`.
- Git: branch `tickets`, stage only the task's paths, never push, no Claude/AI attribution. Commands from `busradio/`: `npm test`, `npm run db:generate`, `npm run db:migrate`, `npx tsc --noEmit`, `npm run build`, `npm run seed:demo`.

## Review Focus

- A schedule that would put one bus on two trips at the same time is refused with the clashing date → Task 4 test.
- A stop or route used by booked seats cannot be removed or reordered → Task 2 test.
- "Fill the rest" never produces ₹0 and never overwrites a cell the admin typed → Task 3 test.
- Creating a bus with photos where one photo fails still creates the bus and says which photo failed → Task 1 test.
- Changing a schedule's crew changes future trips only, never departed ones → Task 4 test.

---

### Task 1: Crew, and photos on Add-a-bus

**Files:** migration `drizzle/0003_*` (`crew` table; `schedules.driver_id`, `conductor_id`, `cleaner_id`; `trips.driver_id`, `conductor_id`, `cleaner_id`, all nullable FKs, restrict), `lib/db/schema.ts`, `lib/server/crew.ts`, `lib/server/crew-actions.ts`, `app/(staff)/admin/crew/{page,new/page,[id]/page}.tsx`, `components/staff/crew/*`, `components/staff/buses/NewBusForm.tsx` + `lib/server/bus-actions.ts` (photos on create), `components/staff/nav.ts` (People → Crew live), `scripts/seed-demo.ts` (sample drivers/cleaners), tests `tests/db/crew.test.ts`, `tests/db/buses.test.ts`.

**Interfaces — Produces:** `type CrewRole = 'driver' | 'cleaner'`; `listCrew(filter: { role?: CrewRole; q?: string; status?: 'active'|'disabled' }, database?)`; `createCrew(input: { role: CrewRole; name: string; phone: string; licenceNo?: string }, actorId, database?): Promise<number>` (throws `CrewError`: "That phone number already belongs to Ravi (Driver)", "Enter a 10-digit mobile number", name required); `updateCrew(id, input, actorId, database?)`; `setCrewStatus(id, status, actorId, database?)`; `createBusWithPhotos` path: the create action accepts up to 12 image files after the bus fields, creates the bus first, then saves each photo with `addBusPhoto`, returning `{ busId, photoErrors: { name: string; message: string }[] }`.

- [ ] Step 1: failing tests: create driver and cleaner, duplicate phone (another format) per role refused with that message, same phone allowed as a driver and as a cleaner only if the spec's "unique per role" holds; disable; list filters; bus create with 2 good photos + 1 text file named .jpg → bus exists, 2 photos, one photoError with the upload message.
- [ ] Step 2: run, FAIL. Step 3: implement (migration, server, pages, form photos section with previews/reorder/remove before save). Step 4: tests, tsc, build, migrate dev DB, seed, manual 1440/390. Step 5: commit `busradio: crew pages and photos when adding a bus`.

### Task 1b: Crew files and documents (owner request, 2026-11-23)

**Files:** migration `drizzle/0004_*` (crew profile columns: `photo_path`, `dob`, `blood_group`, `joined_on`, `address`, `emergency_name`, `emergency_phone`, `licence_class`, `notes`; tables `crew_documents`, `crew_document_files`), `lib/server/uploads.ts` (PDF support by signature `%PDF-`; a private save target `private/crew/…`; the public `/uploads` route refuses `private/`), `app/(staff)/admin/files/[...path]/route.ts` (admin-only, private no-store), `lib/server/crew.ts` + `crew-actions.ts` (profile, documents), `lib/domain/documents.ts` (pure: `documentStatus(expiresOn, today)` → `'ok' | 'soon' | 'expired' | 'none'` with days, `maskAadhaar`, `worstStatus`), crew pages (`/admin/crew/[id]` becomes a full profile: photo, details, documents with upload/replace/delete, expiry badges), crew list (status column), overview card "Documents need renewal", tests `tests/domain/documents.test.ts`, `tests/db/crew-documents.test.ts`, `tests/uploads.test.ts`.

**Interfaces — Produces:** `addCrewDocument(crewId, input: { type; number?; issuedOn?; expiresOn?; notes?; label? }, actorId, database?)`; `addCrewDocumentFile(documentId, file: File, actorId, database?)`; `updateCrewDocument`, `deleteCrewDocument`, `removeCrewDocumentFile`; `setCrewPhoto(crewId, file, actorId, database?)`; `updateCrewProfile(crewId, input, actorId, database?)`; `documentsNeedingRenewal(today, database?)` → `{ crewId; name; role; type; expiresOn; status }[]`; `driverCanDrive(crewId, onDate, database?)` → `{ ok: boolean; problems: string[] }` (for Task 4: refuses an expired licence, warns badge expired / no licence on file).

- [ ] Step 1: failing tests: documentStatus (expired yesterday, 30 days → soon, 31 → ok, none); maskAadhaar("123412341234") → "XXXX XXXX 1234"; a PDF saves, a text file named .pdf refused; `/uploads/private/...` → 404 from the public route; the admin files route refuses a signed-out request and a non-admin; adding a licence with expiry, worstStatus on the list; deleting a document removes its files; driverCanDrive with an expired licence → not ok.
- [ ] Steps 2–5 as Task 1 (manual: driver Murugan's file with photo, licence front/back image + Aadhaar PDF, an expiring badge shows amber; check the file URL is refused when signed out); commit `busradio: crew files and documents, kept private`.

### Task 2: Routes and stops

**Files:** `lib/server/routes.ts`, `lib/server/route-actions.ts`, `app/(staff)/admin/routes/{page,new/page,[id]/page}.tsx`, `components/staff/routes/*`, nav (Routes & stops live), tests `tests/db/routes.test.ts`.

**Interfaces — Produces:** `listRoutes(database?)` → `{ id, name, fromCity, toCity, stops, durationMin, buses, isActive }[]`; `getRoute(id, database?)` → route + ordered stops; `createRoute(input: { name: string; stops: StopInput[] }, actorId, database?)`; `saveRoute(id, input: { name; isActive; stops: StopInput[] }, actorId, database?)` where `StopInput = { id?: number; city: string; point: string; minutesFromStart: number }`; `listCities(database?)` (distinct title-cased cities). Rules: ≥ 2 stops; first minutes 0, strictly increasing; city trimmed + title-cased; a stop index used by any seat_legs on a trip of the route cannot be removed or reordered ("Trichy has bookings on 3 trips, so it can't be removed"); renaming/point edits allowed.

- [ ] Step 1: failing tests: create Chennai(0) → Trichy(300) → Madurai(480) with "  chennai " → "Chennai"; minutes [0,300,200] refused; fewer than 2 stops refused; removing a stop with seat legs refused; renaming allowed; listRoutes from/to/duration.
- [ ] Steps 2–5 as Task 1; commit `busradio: routes and stops`.

### Task 3: Fares and surcharges

**Files:** `lib/server/fares.ts`, `lib/server/fare-actions.ts`, `app/(staff)/admin/fares/page.tsx` (route picker → grid), `app/(staff)/admin/surcharges/page.tsx`, `components/staff/fares/*`, nav (Fares & surcharges live), tests `tests/db/fares.test.ts`, `tests/domain/fares.test.ts`.

**Interfaces — Produces:** `getFareGrid(routeId, database?)` → `{ pairs: { fromSeq; toSeq; fromCity; toCity }[]; cells: Record<string, number | null> }` keyed `"from-to-class"`; `saveFares(routeId, rows: FareRow[], actorId, database?)` (replaces the route's rows; amounts whole rupees ≥ ₹10; blank = not sold); `fillRest(stops: StopLite[], typed: FareRow[]): FareRow[]` (pure, in `lib/domain/fares.ts`: proportional by minutes from the full-route row, rounded to ₹10, minimum ₹10, never overwrites typed cells); `listSurcharges`, `saveSurcharge`, `deleteSurcharge`; `describeSurcharge(rule): string` (pure: "+20% on 13 to 16 Jan 2027", "+10% every Saturday and Sunday on Chennai to Madurai").

- [ ] Step 1: failing tests: fillRest values for the Chennai route (800 → Trichy 500, Trichy→Madurai 300), minimum ₹10 on a 2-minute hop, typed cells kept; saveFares round-trip and refusing ₹5; surcharge validation (percent 1–100, dateTo ≥ dateFrom); describeSurcharge strings.
- [ ] Steps 2–5; commit `busradio: fares and surcharges`.

### Task 4: Schedules with crew, and trips

**Files:** `lib/server/schedules.ts`, `lib/server/schedule-actions.ts`, `lib/server/trips.ts`, `app/(staff)/admin/schedules/{page,new/page,[id]/page}.tsx`, `app/(staff)/admin/trips/page.tsx`, `components/staff/schedules/*` (crew pickers with inline add for driver, conductor (creates a staff account via `createStaff`, password shown once), cleaner), nav (Schedules and Trips live), overview upcoming departures with driver, `scripts/seed-demo.ts` (crew on sample schedules/trips), tests `tests/db/schedules.test.ts`.

**Interfaces — Produces:** `createSchedule(input: { busId; routeId; departTime: 'HH:MM'; weekdays: number; dateFrom: string; dateTo: string; driverId: number; conductorId: number; cleanerId?: number | null }, actorId, database?): Promise<{ scheduleId: number; created: number; skipped: number }>` (range ≤ 180 days; refuses a bus clash with any existing scheduled trip whose [depart, depart + route duration] overlaps: "bus_101 is already on Chennai to Madurai at 9:30 PM on Sat, 28 Nov"); `updateSchedule(id, input, actorId, database?)` (future trips only: crew and time; extending dateTo creates trips); `listSchedules(database?)`; `listTrips({ istDate; routeId?; busId? }, database?)` → trips with route, bus, crew names, seats booked/free; `setTripCrew(tripId, crew, actorId, database?)` (not for departed/cancelled trips); `cancelTrip(tripId, actorId, database?)` (refused with booked legs).

- [ ] Step 1: failing tests: daily 21:30 for 7 days creates 7 trips with crew copied; re-run creates 0 skips 7; Mon/Wed/Fri over a week → 3; a clash with another schedule of the same bus refused with that message; driver must be an active crew driver, conductor an active conductor user, cleaner optional and a cleaner; updating crew changes only future trips; setTripCrew; cancelTrip with booked legs refused; range > 180 days refused.
- [ ] Steps 2–5 (manual: allocate bus_105 to a route with a new driver added inline, a picked conductor and no cleaner; trips page by date); commit `busradio: schedules with crew and the trips page`.

### Task 5: Flexible trips: return routes, single trips, the bus day planner (owner, 2026-11-23)

Owner: "we don't usually run the same route every day; a bus can go Chennai to Vellore, then Vellore to Trichy,
or return Vellore to Chennai; we reuse routes and change the destination and drop points."

**Files:** `lib/server/routes.ts` (+ actions, route pages), `lib/server/schedules.ts`/`trips.ts` (+ actions), `app/(staff)/admin/trips/new/page.tsx` (single trip), `app/(staff)/admin/buses/[id]/plan` or a "Plan" tab on the bus page, `lib/domain/plan.ts` (pure continuity rules), tests `tests/domain/plan.test.ts`, `tests/db/routes.test.ts`, `tests/db/schedules.test.ts`.

**Interfaces — Produces:** `createReturnRoute(routeId, actorId, database?)` → new route "<to> to <from>" with stops reversed and minutes mirrored (last minus each), name editable after; `duplicateRoute(routeId, actorId, database?)`; `createSingleTrip({ busId; routeId; istDate; departTime; driverId; conductorId; cleanerId? }, actorId, database?)` (same clash, licence, double-booking and crew rules as schedules; schedule_id null); `busPlan(busId, { fromDate; days }, database?)` → trips in order with route, start/end city and times; `continuityProblems(plan, minTurnaroundMin = 30)` (pure) → warnings when a trip starts in a different city from where the bus's previous trip ended, or the turnaround is shorter than the minimum; `routesStartingAt(city, database?)` for "Next trip from <city>".

- [ ] Step 1: failing tests: return route of Chennai(0) → Vellore(150) → Trichy(400) is Trichy(0) → Vellore(250) → Chennai(400); duplicate keeps stops; a single trip refused on a bus clash and on a crew double-booking; continuityProblems flags "ends in Vellore, next leaves Chennai" and a 10-minute turnaround; routesStartingAt is case-insensitive.
- [ ] Steps 2–5: implement; UI: "Add return route" and "Duplicate" on the route page; "Add one trip" on Trips and on the bus plan; the bus Plan view (day/week timeline per bus, trips as blocks with route, times and crew, warnings inline, "Next trip from <city>" button pre-filling a single trip or schedule); schedule and single-trip forms show continuity warnings (warn, not refuse); tests/tsc/build/manual 1440+390; commit `busradio: return routes, single trips and the bus day planner`.
