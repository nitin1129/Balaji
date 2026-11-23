# Bus Radio Booking, Step 4 (customer search, bus list, seat map, enquiries) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A traveller searches From / To / Date on `/book`, sees a filterable list of our buses for that part of the route, opens a trip's seat map with prices, picks seats and sends an enquiry (after logging in), then follows it on My trips.

**Architecture:** Same app and patterns. Pure rules exist (`seatState`, `fareFor`, `applySurcharge`, `seatClassOf`); new `lib/server/search.ts`, `seatmap.ts`, `enquiries.ts`; pages in `app/(booking)/`; the step 2 `SeatMap` in view mode with booking-side styles.

**Spec:** `busradio/docs/superpowers/specs/2026-11-20-booking-design.md` §3 (seat states), §5 (customer flow), §6 (enquiries, agent part comes in step 6), §15; the one-app design; the owner's redBus-level bar (Bus Radio brand only).

## Global Constraints

- Everything from steps 1–3 (security, IST, paise, phone-first, a11y, no em dashes, design skills first: `impeccable` (brand register for booking pages), `frontend-design`, `tastemaker`, `interfaces:better-ui`, `interaction-design:search-ux`, `interaction-design:form-design`).
- Customers never book or pay here: they send an enquiry (login required). Seat states for the customer's own part of the route: free / booked / partly free ("Free from Trichy, conductor decides") / held / quota (quota seats are never selectable by customers).
- City matching is case- and space-insensitive; a trip appears under the BOARDING stop's IST date.
- Git: branch `tickets`, stage only the task's paths, never push, no attribution.

## Review Focus

- A trip leaving Chennai 21:30 reaches Trichy after midnight: it appears for Trichy → Madurai on the next IST date only → Task 1 test.
- From after To on a route, or the same city, gives no result and never errors → Task 1 test.
- A quota seat is never selectable by a customer; a partly-free seat shows "Free from <city>" and is marked "conductor decides" → Task 2 test.
- An enquiry can't be sent signed out, for a departed/cancelled trip, for seats that aren't free/partly for that part, or twice for the same seats in a minute → Task 3 test.
- `/book` and results hold up at 360 px; filters never cause sideways scroll → manual.

---

### Task 1: Search and the bus list

**Files:** `lib/server/search.ts` (`listCities`, `searchTrips`), `app/(booking)/book/page.tsx` (real search card with city suggestions, swap, Today/Tomorrow), `app/(booking)/search/page.tsx` (results), `components/booking/{ResultCard,Filters,SortBar}.tsx`, `styles/booking/results.css`, tests `tests/db/search.test.ts`.

**Interfaces — Produces:** `listCities(database?)`; `searchTrips(q: { from: string; to: string; istDate: string }, now?, database?): Promise<TripResult[]>` with `TripResult = { tripId; bus: { code; name; typeLine; amenities: string[]; coverPath: string | null; isAc: boolean }; fromSeq; toSeq; fromPoint; toPoint; departAt: Date; arriveAt: Date; durationMin: number; free: { seater: number; sleeper_lower: number; sleeper_upper: number; singles: number }; fareFrom: number | null; surchargePercent: number }` sorted by departure; excludes cancelled/departed trips and trips already gone.

- [ ] Steps: failing tests (case/space-insensitive cities, wrong direction → [], same city → [], next-day boarding-stop date, booked leg reduces free, quota excluded from free, cancelled hidden, surcharge percent applied to fareFrom) → implement → results page: cards (bus photo or illustration, name, type line, times with duration, boarding → drop points, seats left with singles, fare "from ₹…", amenities icons), client filters with counts (AC / Non-AC, Sleeper / Seater, departure time bands, price slider, boarding and drop points, singles only) and sort (Earliest, Cheapest, Most seats, Fastest), sticky filter bar on phones (bottom sheet), skeleton while loading, empty state with "Try tomorrow" → tests/tsc/build/manual 1440+390 → commit `busradio: search and the bus list`.

### Task 2: The trip page with the seat map

**Files:** `lib/server/seatmap.ts` (`getTripSeatMap`), `app/(booking)/trip/[id]/page.tsx`, `components/booking/{TripHeader,SeatPicker,PriceSummary,BoardingDropPicker}.tsx`, booking-side seat-map styles (`styles/booking/seatmap.css`, copying the step 2 seat-map look with booking tokens), tests `tests/db/seatmap.test.ts`.

**Interfaces — Produces:** `getTripSeatMap(tripId, fromSeq, toSeq, now?, database?)` → `{ trip; bus; stops; seats: { id; label; kind; deck; row; col; isDouble; seatClass; state: 'free'|'booked'|'held'|'partly'|'quota'; freeFromCity?; freeToCity?; farePaise: number | null }[] }` (throws a readable error for from ≥ to or a gone trip).

- [ ] Steps: failing tests (states incl. partly with city names, quota, expired holds free, fares with surcharge) → implement → page like the familiar three steps: **Select seats → Boarding & drop → Your details** (step 3 is the enquiry in Task 3): decks side by side with price on each free seat, legend, max 6 seats, selected list with total, boarding/drop point pickers with times, bus photos strip and amenities, policies → tests/tsc/build/manual → commit `busradio: trip page with the seat map`.

### Task 3: Enquiries and My trips

**Files:** migration (`enquiries`: customer_id, trip_id, from_seq, to_seq, seats json (labels), seater/sleeper counts, passengers json (name, age, gender), contact phone, email, status enum(sent, claimed, seats_held, payment_check, ticketed, cancelled, expired), claimed_by (user), created_at; `enquiry_events`: enquiry_id, kind, text, by_user, created_at), `lib/server/enquiries.ts`, `enquiry-actions.ts`, `app/(booking)/trip/[id]` step 3 form, `app/(booking)/account/page.tsx` (My trips list), `app/(booking)/account/enquiries/[id]/page.tsx` (tracking timeline), tests `tests/db/enquiries.test.ts`.

**Interfaces — Produces:** `createEnquiry(input, customerId, now?, database?)` (validates trip active and in future, seats exist and are free or partly for that part, max 6, passengers 1..6 with names and ages, phone normalised; refuses a duplicate within 60 s); `listMyEnquiries(customerId, database?)`; `getMyEnquiry(id, customerId, database?)` (own only); `cancelMyEnquiry(id, customerId, database?)` (before ticketed).

- [ ] Steps: failing tests (signed-out refused, other customer's enquiry hidden, seats not free refused, duplicate refused, cancel) → implement (login required: signed-out "Send enquiry" → `/login?next=/trip/<id>?…` keeping the selection) → My trips: cards with status chips and a tracking timeline (Sent → Claimed by an agent or our team → Seats held → Payment check → Ticket issued) → tests/tsc/build/manual → commit `busradio: enquiries and My trips`.
