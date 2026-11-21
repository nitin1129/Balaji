# Bus Radio Tickets — Stage 1 (foundation, admin setup, public search and seat map) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new tickets app where the admin can set up buses (exact seat layouts), routes with stops, fares with % surcharges and scheduled trips, and the public can search from/to/date, filter the bus list and open a live seat map, all in Bus Radio's look.

**Architecture:** A separate Next.js 16 app in `work/bustickets/` (App Router, React Server Components, Server Actions) on MySQL through Drizzle ORM. Business rules that decide money and seats live as pure functions in `lib/domain/` (unit-tested without a database); database access lives in `lib/server/` (integration-tested against a local test database); pages and components only call those. Later stages (booking, locking writes, enquiries, chat, payments, dashboards) each get their own plan and build on the tables and functions defined here.

**Tech Stack:** Next.js 16.4.x, React 19.3.x, TypeScript 5.9, MySQL 8 (local) / Hostinger MySQL, Drizzle ORM + drizzle-kit + mysql2, Auth.js v5 (`next-auth`) credentials provider, bcryptjs, zod, Vitest.

**Spec:** `busradio/docs/superpowers/specs/2026-11-20-booking-design.md` (read it before starting; this plan implements its §2–3, §5 (search, list, seat map viewing), §14 (admin setup parts), §15, §16).

## Global Constraints

- App lives in `work/bustickets/` (sibling of `work/busradio/`). Next.js `^16.4.6`, React `^19.3.1`, TypeScript `^5.9.3`, Node 22, same as busradio.
- This Next.js has breaking changes: before writing Next-specific code (routing, Server Actions, middleware/"proxy", config), read the relevant guide in `bustickets/node_modules/next/dist/docs/` and follow it over memory.
- Database: develop on the local MySQL 8 service (`MySQL80`); production is Hostinger MySQL. Use only SQL that both MySQL 8 and MariaDB 10.6+ support (no `JSON_TABLE`, no reliance on `CHECK` constraints; enforce rules in code and with unique keys).
- Configuration only from environment (`.env.local`, never committed): `DATABASE_URL`, `TEST_DATABASE_URL`, `AUTH_SECRET`, `APP_URL`, `RADIO_URL`, `UPLOAD_DIR`. No domain is hard-coded anywhere.
- Money is integer **paise** everywhere; shown as `₹1,250` with Indian digit grouping (`en-IN`).
- Times are stored as UTC `DATETIME`; everything shown and every date the user picks is **Asia/Kolkata**.
- Seat classes are exactly `seater`, `sleeper_lower`, `sleeper_upper`; decks are exactly `main` (seaters), `lower`, `upper` (sleepers).
- Uploads: images only (JPEG, PNG, WebP, checked by file signature, not extension), **under 10 MB**, stored in `UPLOAD_DIR` (outside the app folder so deploys don't wipe it).
- Look: Bus Radio's theme — copy the tokens `--cream: oklch(0.93 0.04 88)`, `--board: oklch(0.97 0.018 92)`, `--red: oklch(0.52 0.19 27)`, `--red-deep: oklch(0.42 0.16 26)`, `--ink: oklch(0.24 0.03 35)`, `--night: oklch(0.16 0.02 40)`, `--ease: cubic-bezier(0.22, 1, 0.36, 1)` and the Anek fonts (`--f-ui: "Anek Latin"`, `--f-head: "Anek Devanagari"`, loaded from Google Fonts as in `busradio/app/layout.tsx`). Phone-first; every page holds up at 360–430 px wide with no sideways scroll.
- **Before building any UI, invoke the `impeccable:impeccable` and `frontend-design:frontend-design` skills** (owner's standing rule). The result must look hand-made and lively, not like a generic admin template.
- Git: work on branch `tickets` (create it from the current branch if missing); `git add` only paths this plan names (`bustickets/…`, and the two busradio files in Task 12). Never push. Never add any Claude/AI attribution (no `Co-Authored-By` lines) to commits or code.
- Commands (from `bustickets/`): `npm test` (Vitest), `npm run db:migrate` (drizzle-kit migrate), `npx tsc --noEmit`, `npm run build`.

## Review Focus

- City names typed or stored with different case or spaces ("chennai ", "Chennai") must still match in search and suggestions. → test in Task 10.
- A trip that leaves the origin late at night reaches a later boarding stop after midnight: it must appear under the **boarding stop's** IST date, not the origin's. → test in Task 10.
- A search where the "to" city comes before the "from" city on a route (or they are the same) returns no result for that route and never errors; its fare is `null`. → tests in Tasks 4 and 10.
- Deleting a seat, stop, route or bus that trips or seat legs already use must be refused with a clear message, never orphaning rows. → tests in Tasks 7–9.
- A non-image file renamed `.jpg`, or a 12 MB photo, is rejected with a clear message. → test in Task 6.

---

### Task 0 (owner, before Task 2): local databases

The owner runs this once in MySQL Workbench (or `mysql -u root -p`) and puts the chosen password in `bustickets/.env.local`:

```sql
CREATE DATABASE bustickets_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE bustickets_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'bustickets'@'localhost' IDENTIFIED BY '<choose a password>';
GRANT ALL PRIVILEGES ON bustickets_dev.* TO 'bustickets'@'localhost';
GRANT ALL PRIVILEGES ON bustickets_test.* TO 'bustickets'@'localhost';
```

`DATABASE_URL=mysql://bustickets:<pw>@localhost:3306/bustickets_dev`, `TEST_DATABASE_URL=mysql://bustickets:<pw>@localhost:3306/bustickets_test`.

---

### Task 1: Scaffold the app, theme and test runner

**Files:**
- Create: `bustickets/package.json`, `tsconfig.json`, `next.config.mjs`, `.gitignore` (node_modules, .next, .env*.local, uploads), `.env.example`, `vitest.config.ts`, `app/layout.tsx`, `app/page.tsx` (placeholder heading), `styles/tokens.css`, `styles/base.css`, `lib/env.ts`, `lib/format.ts`, `README.md`
- Test: `tests/format.test.ts`

**Interfaces:**
- Produces: `env` (typed, validated with zod; throws on missing vars at first use) from `lib/env.ts`; `formatRupees(paise: number): string`, `formatIstTime(d: Date): string` ("9:30 PM"), `formatIstDate(d: Date): string` ("Fri, 20 Nov"), `istDateKey(d: Date): string` ("2026-11-20") from `lib/format.ts`.

- [ ] **Step 1: Create the app** with the versions in Global Constraints (no create-next-app templates that add Tailwind or ESLint presets the radio doesn't use); scripts `dev`, `build`, `start`, `test` (`vitest run`), `db:generate`, `db:migrate`.
- [ ] **Step 2: Write the failing test** `tests/format.test.ts`:

```ts
expect(formatRupees(125000)).toBe('₹1,250');
expect(formatRupees(12345600)).toBe('₹1,23,456');
expect(formatIstTime(new Date('2026-11-20T16:00:00Z'))).toBe('9:30 PM');
expect(istDateKey(new Date('2026-11-20T19:00:00Z'))).toBe('2026-11-21'); // 00:30 IST next day
```
- [ ] **Step 3: Run** `npm test` — Expected: FAIL (module not found).
- [ ] **Step 4: Implement** `lib/format.ts` with `Intl.NumberFormat('en-IN')` / `Intl.DateTimeFormat` and `timeZone: 'Asia/Kolkata'`; `lib/env.ts`; theme files (tokens above, Anek fonts, cream/red base styles); layout with a header that carries the Bus Radio name and links back to `RADIO_URL`.
- [ ] **Step 5: Run** `npm test`, `npx tsc --noEmit`, `npm run build` — Expected: all pass.
- [ ] **Step 6: Commit** `bustickets/` — `tickets: scaffold app, theme and formatting`.

---

### Task 2: Database schema, client and test helper

**Files:**
- Create: `lib/db/schema.ts`, `lib/db/client.ts`, `drizzle.config.ts`, `drizzle/` (generated migration), `tests/db/helpers.ts`
- Test: `tests/db/schema.test.ts`

**Interfaces:**
- Produces: `db` (Drizzle client for `DATABASE_URL`) from `lib/db/client.ts`; `getTestDb(): Promise<Db>` and `resetTestDb(db): Promise<void>` (migrates once, truncates all tables) from `tests/db/helpers.ts`; tables below exported from `lib/db/schema.ts` with these names and columns (ids are `bigint unsigned auto_increment` unless noted; every table has `created_at`):
  - `users`: `role` enum(`admin`,`team`,`conductor`,`agent`,`customer`), `name`, `phone` (unique, nullable), `email` (unique, nullable), `password_hash` (nullable), `bus_id` (nullable, conductors), `can_edit_upi` bool default false, `status` enum(`active`,`pending`,`disabled`) default `active`.
  - `buses`: `code` (unique, e.g. `bus_101`), `name`, `amenities` (json string[]), `is_active` bool.
  - `bus_photos`: `bus_id`, `path`, `sort`.
  - `seats`: `bus_id`, `label`, `kind` enum(`seater`,`sleeper`), `deck` enum(`main`,`lower`,`upper`), `row`, `col`, `is_quota` bool; unique (`bus_id`,`label`) and (`bus_id`,`deck`,`row`,`col`).
  - `routes`: `name`, `is_active`.
  - `stops`: `route_id`, `seq` (0-based), `city`, `point`, `minutes_from_start`; unique (`route_id`,`seq`).
  - `fares`: `route_id`, `from_seq`, `to_seq`, `seat_class` enum(`seater`,`sleeper_lower`,`sleeper_upper`), `amount_paise`; unique (`route_id`,`from_seq`,`to_seq`,`seat_class`).
  - `surcharges`: `name`, `percent` (int), `date_from` (date, nullable), `date_to` (date, nullable), `weekdays` (int bitmask Sun=1…Sat=64, nullable), `route_id` (nullable), `bus_id` (nullable), `is_active`.
  - `schedules`: `bus_id`, `route_id`, `depart_time` (`HH:MM` IST), `weekdays` (bitmask), `date_from`, `date_to`.
  - `trips`: `schedule_id` (nullable), `bus_id`, `route_id`, `depart_at` (UTC datetime of leaving stop 0), `status` enum(`scheduled`,`cancelled`,`departed`); unique (`bus_id`,`depart_at`).
  - `seat_legs`: `trip_id`, `seat_id`, `from_seq`, `to_seq`, `kind` enum(`booked`,`hold`,`request`), `expires_at` (nullable), `booking_id` (nullable; Stage 2), `created_by`; index (`trip_id`,`seat_id`). (Stage 1 only reads it.)
  - `activity_log`: `user_id`, `action`, `entity`, `entity_id`, `data` (json).
  - `settings`: `key` (primary), `value` (json).

- [ ] **Step 1: Write the failing test** `tests/db/schema.test.ts`: after `resetTestDb`, insert a bus, two seats with the same label on that bus → second insert rejects (duplicate key); insert two stops with the same `seq` on one route → rejects.
- [ ] **Step 2: Run** `npm test -- tests/db` — Expected: FAIL.
- [ ] **Step 3: Implement** schema, client, `drizzle.config.ts`; run `npm run db:generate` and commit the generated SQL; helper migrates `TEST_DATABASE_URL`.
- [ ] **Step 4: Run** `npm run db:migrate` (dev DB) and `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `tickets: database schema and migrations`.

---

### Task 3: Seat state for a part of the route (pure)

**Files:**
- Create: `lib/domain/segments.ts`
- Test: `tests/domain/segments.test.ts`

**Interfaces:**
- Produces: `type Leg = { fromSeq: number; toSeq: number; kind: 'booked' | 'hold' | 'request'; expiresAt?: Date | null }`; `type SeatState = { state: 'free' | 'booked' | 'held' | 'partly'; freeFrom?: number; freeTo?: number }`; `seatState(legs: Leg[], ask: { from: number; to: number }, now: Date): SeatState`; `overlaps(a: {from:number,to:number}, b: {from:number,to:number}): boolean`. Ranges are half-open stop indexes `[from, to)`.

Rules: holds/requests with `expiresAt <= now` are ignored. No active leg overlapping `ask` → `free`. Active legs cover all of `ask` → `booked` if any covering leg is `booked`, else `held`. Otherwise → `partly`, with `freeFrom`/`freeTo` = the longest free gap inside `ask` (earliest on ties).

- [ ] **Step 1: Write the failing tests:**

```ts
const now = new Date('2026-11-20T10:00:00Z');
// stops: 0 Chennai, 1 Trichy, 2 Madurai
expect(seatState([], { from: 0, to: 2 }, now)).toEqual({ state: 'free' });
expect(seatState([{ fromSeq: 0, toSeq: 1, kind: 'booked' }], { from: 1, to: 2 }, now)).toEqual({ state: 'free' });
expect(seatState([{ fromSeq: 0, toSeq: 1, kind: 'booked' }], { from: 0, to: 2 }, now)).toEqual({ state: 'partly', freeFrom: 1, freeTo: 2 });
expect(seatState([{ fromSeq: 0, toSeq: 2, kind: 'booked' }], { from: 1, to: 2 }, now)).toEqual({ state: 'booked' });
expect(seatState([{ fromSeq: 0, toSeq: 2, kind: 'hold', expiresAt: new Date('2026-11-20T10:05:00Z') }], { from: 0, to: 2 }, now)).toEqual({ state: 'held' });
expect(seatState([{ fromSeq: 0, toSeq: 2, kind: 'hold', expiresAt: new Date('2026-11-20T09:59:00Z') }], { from: 0, to: 2 }, now)).toEqual({ state: 'free' });
expect(seatState([{ fromSeq: 0, toSeq: 1, kind: 'hold', expiresAt: null }, { fromSeq: 1, toSeq: 2, kind: 'booked' }], { from: 0, to: 2 }, now)).toEqual({ state: 'booked' });
// 0..4, legs at [1,2) and [3,4): gaps [0,1) and [2,3) are equal → earliest
expect(seatState([{ fromSeq: 1, toSeq: 2, kind: 'booked' }, { fromSeq: 3, toSeq: 4, kind: 'booked' }], { from: 0, to: 4 }, now)).toEqual({ state: 'partly', freeFrom: 0, freeTo: 1 });
expect(overlaps({ from: 0, to: 1 }, { from: 1, to: 2 })).toBe(false);
```
- [ ] **Step 2: Run** `npm test -- segments` — Expected: FAIL.
- [ ] **Step 3: Implement** `seatState` and `overlaps` in `lib/domain/segments.ts`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `tickets: seat state per part of the route`.

---

### Task 4: Fares, surcharges and schedule dates (pure)

**Files:**
- Create: `lib/domain/fares.ts`, `lib/domain/schedule.ts`, `lib/domain/layout.ts`
- Test: `tests/domain/fares.test.ts`, `tests/domain/schedule.test.ts`, `tests/domain/layout.test.ts`

**Interfaces:**
- Produces:
  - `type SeatClass = 'seater' | 'sleeper_lower' | 'sleeper_upper'`; `seatClassOf(seat: { kind: 'seater'|'sleeper'; deck: 'main'|'lower'|'upper' }): SeatClass`.
  - `type FareRow = { fromSeq: number; toSeq: number; seatClass: SeatClass; amountPaise: number }`; `type StopLite = { seq: number; minutesFromStart: number }`.
  - `fareFor(rows: FareRow[], stops: StopLite[], from: number, to: number, cls: SeatClass): number | null` — an exact row wins; otherwise the full-route row (first seq → last seq) scaled by `(min[to]-min[from]) / (min[last]-min[first])`, rounded to the nearest ₹10 (1000 paise); `null` if `from >= to`, a seq is missing, or there is no full-route row.
  - `type Surcharge = { id: number; percent: number; dateFrom: string|null; dateTo: string|null; weekdays: number|null; routeId: number|null; busId: number|null; isActive: boolean }`.
  - `applySurcharge(basePaise: number, rules: Surcharge[], ctx: { istDate: string; routeId: number; busId: number }): { amountPaise: number; percent: number; ruleId: number | null }` — the **highest** applicable percent only (not compounded); rounded to the nearest ₹1 (100 paise). A rule applies when active, its date range (inclusive) and weekday mask (if set) match `istDate`, and its route/bus (if set) match.
  - `expandSchedule(s: { departTime: string; weekdays: number; dateFrom: string; dateTo: string }): Date[]` — UTC instants for every IST date in range whose weekday bit is set.
  - `validateLayout(seats: { label: string; kind: 'seater'|'sleeper'; deck: 'main'|'lower'|'upper'; row: number; col: number }[]): string[]` — returns readable problems: duplicate label, two seats in one cell, a sleeper on `main`, a seater on `lower`/`upper`.

- [ ] **Step 1: Write the failing tests:**

```ts
const stops = [{ seq: 0, minutesFromStart: 0 }, { seq: 1, minutesFromStart: 300 }, { seq: 2, minutesFromStart: 480 }];
const rows = [{ fromSeq: 0, toSeq: 2, seatClass: 'seater', amountPaise: 80000 }];
expect(fareFor(rows, stops, 0, 2, 'seater')).toBe(80000);
expect(fareFor(rows, stops, 0, 1, 'seater')).toBe(50000); // 800 × 300/480 = 500
expect(fareFor(rows, stops, 1, 2, 'seater')).toBe(30000);
expect(fareFor([...rows, { fromSeq: 0, toSeq: 1, seatClass: 'seater', amountPaise: 45000 }], stops, 0, 1, 'seater')).toBe(45000);
expect(fareFor(rows, stops, 2, 1, 'seater')).toBeNull();
expect(fareFor(rows, stops, 0, 2, 'sleeper_upper')).toBeNull();
const fest = { id: 1, percent: 20, dateFrom: '2026-11-01', dateTo: '2026-11-03', weekdays: null, routeId: null, busId: null, isActive: true };
const wkend = { id: 2, percent: 10, dateFrom: null, dateTo: null, weekdays: 1 | 64, routeId: null, busId: null, isActive: true };
expect(applySurcharge(80000, [fest, wkend], { istDate: '2026-11-01', routeId: 1, busId: 1 })).toEqual({ amountPaise: 96000, percent: 20, ruleId: 1 }); // Sunday: 20 wins over 10
expect(applySurcharge(80000, [fest, wkend], { istDate: '2026-11-07', routeId: 1, busId: 1 })).toEqual({ amountPaise: 88000, percent: 10, ruleId: 2 }); // Saturday
expect(applySurcharge(80000, [fest, wkend], { istDate: '2026-11-04', routeId: 1, busId: 1 })).toEqual({ amountPaise: 80000, percent: 0, ruleId: null });
expect(applySurcharge(80000, [{ ...fest, busId: 9 }], { istDate: '2026-11-02', routeId: 1, busId: 1 }).percent).toBe(0);
expect(expandSchedule({ departTime: '21:30', weekdays: 127, dateFrom: '2026-11-20', dateTo: '2026-11-21' }).map(d => d.toISOString()))
  .toEqual(['2026-11-20T16:00:00.000Z', '2026-11-21T16:00:00.000Z']);
expect(validateLayout([{ label: 'L1', kind: 'sleeper', deck: 'main', row: 0, col: 0 }])).toHaveLength(1);
```
- [ ] **Step 2: Run** `npm test -- domain` — Expected: FAIL.
- [ ] **Step 3: Implement** the three modules.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `tickets: fares, surcharges, schedules and layout rules`.

---

### Task 5: Staff sign-in, roles and activity log

**Files:**
- Create: `lib/auth.ts` (Auth.js v5 config: credentials provider; JWT session carrying `id`, `role`, `busId`), `app/api/auth/[...nextauth]/route.ts`, the request guard file Next 16 uses for path protection (check docs: `proxy.ts` vs `middleware.ts`), `lib/server/guard.ts`, `lib/server/activity.ts`, `lib/server/users.ts`, `app/login/page.tsx`, `scripts/seed-admin.ts` (`npm run seed:admin -- --email <e> --password <p> --name <n>`)
- Test: `tests/db/users.test.ts`

**Interfaces:**
- Produces: `verifyStaffLogin(idOrPhone: string, password: string): Promise<SessionUser | null>` (matches email or phone; only `admin`/`team`/`conductor` with `status='active'`); `type SessionUser = { id: number; role: Role; name: string; busId: number | null }`; `requireRole(...roles: Role[]): Promise<SessionUser>` (redirects to `/login` when signed out, 403 page when the role is wrong); `logActivity(userId: number, action: string, entity: string, entityId: number | null, data?: unknown): Promise<void>`.

- [ ] **Step 1: Write the failing tests:** seeded admin signs in by email and by phone; wrong password → `null`; a `disabled` admin → `null`; a `customer` row with a password → `null`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** with bcryptjs (cost 10); `/admin/**` requires `admin`; login page in the theme (invoke the design skills first).
- [ ] **Step 4: Run** tests, `tsc`, `build`; sign in at `/login` with a seeded admin in the dev server — Expected: lands on `/admin`.
- [ ] **Step 5: Commit** — `tickets: staff sign-in, roles and activity log`.

---

### Task 6: Image uploads

**Files:**
- Create: `lib/server/uploads.ts`, `app/media/[...path]/route.ts`
- Test: `tests/uploads.test.ts`

**Interfaces:**
- Produces: `saveImage(file: File, folder: 'bus-photos' | 'payments'): Promise<{ path: string }>` (random file name, returns a path relative to `UPLOAD_DIR`; throws `UploadError` with a readable message); `/media/<path>` serves stored files with the right content type and long cache headers, refusing `..` paths.

- [ ] **Step 1: Write the failing tests:** a real tiny PNG saves; a text file named `x.jpg` throws "Only JPEG, PNG or WebP images"; a 12 MB buffer throws "Images must be under 10 MB"; `../etc` path is refused by the route.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** (signature check on the first bytes; size check before writing).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `tickets: image uploads`.

---

### Task 7: Admin — buses, seat layout editor, photos

**Files:**
- Create: `lib/server/buses.ts`, `app/admin/layout.tsx` (admin shell + nav), `app/admin/page.tsx` (overview placeholder: counts of buses/routes/trips), `app/admin/buses/page.tsx`, `app/admin/buses/[id]/page.tsx`, `components/admin/LayoutEditor.tsx`, `components/seatmap/SeatGrid.tsx` (shared deck renderer, also used in Task 11)
- Test: `tests/db/buses.test.ts`

**Interfaces:**
- Produces: `createBus(input: { code: string; name: string; amenities: string[] }): Promise<number>`; `saveLayout(busId: number, seats: SeatInput[]): Promise<void>` (runs `validateLayout`; rejects with its problems; refuses to remove a seat that has any `seat_legs`); `getBus(id: number)` → bus + seats + photos; `listBuses()`; `addBusPhoto(busId, file)`, `removeBusPhoto(photoId)`; `deleteBus(id)` (refused when trips exist). `SeatGrid` props: `{ seats: { id?: number; label: string; kind; deck; row; col; isQuota?: boolean; state?: SeatState['state'] }[]; deck: 'main'|'lower'|'upper'; onSeatClick?: (label: string) => void; selected?: string[] }`.

Editor behaviour: choose rows × columns per deck; clicking an empty cell adds a seater on `main` or a sleeper on `lower`/`upper` with the next free label (`S1…`, `L1…`, `U1…`); clicking a seat selects it to rename, toggle quota or remove; a live count reads like "8 sleepers (4 lower, 4 upper) + 20 seats". Example to build in the manual check: `bus_101` exactly like that.

- [ ] **Step 1: Write the failing tests:** create `bus_101` with 4 lower + 4 upper sleepers and 20 seaters → `getBus` returns 28 seats; a layout with a duplicate label rejects with that problem; removing a seat with a `seat_legs` row rejects; `deleteBus` with a trip rejects.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** server functions as Server Actions behind `requireRole('admin')`, log each change with `logActivity`; build the pages (design skills first): grid editor with deck tabs, drag-free click editing, photo upload with previews.
- [ ] **Step 4: Run** tests, `tsc`, `build`; in the dev server build `bus_101`, add two photos, check at 390 px wide.
- [ ] **Step 5: Commit** — `tickets: admin buses and seat layout editor`.

---

### Task 8: Admin — routes and stops, fares, surcharges

**Files:**
- Create: `lib/server/routes.ts`, `lib/server/fares.ts`, `app/admin/routes/page.tsx`, `app/admin/routes/[id]/page.tsx` (stops editor + fares grid), `app/admin/surcharges/page.tsx`
- Test: `tests/db/routes.test.ts`

**Interfaces:**
- Consumes: `fareFor`, `SeatClass`, `Surcharge` (Task 4).
- Produces: `createRoute(name: string): Promise<number>`; `saveStops(routeId: number, stops: { city: string; point: string; minutesFromStart: number }[]): Promise<void>` (re-numbers `seq` from 0 in order; city trimmed and stored in title case; `minutesFromStart` must start at 0 and strictly increase; refuses to remove a stop index that any trip's `seat_legs` reference); `getRoute(id)` → route + stops + fare rows; `saveFares(routeId: number, rows: FareRow[]): Promise<void>` (replaces the route's rows); `listSurcharges()`, `saveSurcharge(input: Omit<Surcharge,'id'> & { id?: number; name: string })`, `deleteSurcharge(id)`.

Fares grid: rows are stop pairs (from < to), columns are the three classes; the admin types the full-route fares and presses "Fill the rest" to prefill other pairs with `fareFor`'s proportional default (still editable). Surcharges page: name, %, date range, weekday chips, optional route/bus.

- [ ] **Step 1: Write the failing tests:** Chennai(0) → Trichy(300) → Madurai(480) saves with seqs 0..2 and city `"  chennai "` stored as `"Chennai"`; minutes `[0, 300, 200]` rejects; removing Trichy when a `seat_legs` row uses seq 1 on a trip of this route rejects; `saveFares` then `getRoute` round-trips rows.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** (design skills first for the pages), log changes with `logActivity`.
- [ ] **Step 4: Run** tests, `tsc`, `build`; create the Chennai → Trichy → Madurai route with fares and a "Pongal +20 %" surcharge in the dev server.
- [ ] **Step 5: Commit** — `tickets: admin routes, fares and surcharges`.

---

### Task 9: Admin — schedules and trips

**Files:**
- Create: `lib/server/trips.ts`, `app/admin/trips/page.tsx` (list by date with bus/route/status, cancel button), `app/admin/schedules/page.tsx` (create one-off trip or repeating schedule)
- Test: `tests/db/trips.test.ts`

**Interfaces:**
- Consumes: `expandSchedule` (Task 4).
- Produces: `createSchedule(input: { busId: number; routeId: number; departTime: string; weekdays: number; dateFrom: string; dateTo: string }): Promise<{ scheduleId: number; created: number; skipped: number }>` (creates trips, skipping instants that already exist for that bus by the unique key); `createTrip(busId, routeId, departAt: Date)`; `listTrips(istDate: string)`; `cancelTrip(id)` (sets `cancelled`; refused when `seat_legs` of kind `booked` exist — Stage 2 handles cancelling with passengers).

- [ ] **Step 1: Write the failing tests:** a daily 21:30 schedule for 2026-11-20..2026-11-26 creates 7 trips; running it again creates 0 and skips 7; a Mon/Wed/Fri schedule over the same week creates 3; `cancelTrip` with a booked leg rejects.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** (design skills first for the pages); log changes.
- [ ] **Step 4: Run** tests, `tsc`, `build`; schedule `bus_101` daily 21:30 on the Chennai route for 30 days in the dev server.
- [ ] **Step 5: Commit** — `tickets: admin schedules and trips`.

---

### Task 10: Public search and bus list

**Files:**
- Create: `lib/server/search.ts`, `app/page.tsx` (search hero: from, to, date, swap button, Today/Tomorrow chips, city suggestions), `app/search/page.tsx` (results), `components/search/SearchForm.tsx`, `components/search/ResultCard.tsx`, `components/search/Filters.tsx`
- Test: `tests/db/search.test.ts`

**Interfaces:**
- Consumes: `seatState`, `fareFor`, `applySurcharge`, `seatClassOf` (Tasks 3–4).
- Produces: `listCities(): Promise<string[]>` (distinct, title-cased cities of active routes); `searchTrips(q: { from: string; to: string; istDate: string }, now?: Date): Promise<TripResult[]>` where `TripResult = { tripId: number; bus: { code: string; name: string; amenities: string[]; photos: string[] }; fromSeq: number; toSeq: number; fromPoint: string; toPoint: string; departAt: Date; arriveAt: Date; durationMin: number; free: Record<SeatClass, number>; fareFrom: number | null; surchargePercent: number }`.

Matching is case- and space-insensitive on city; a trip matches when its route has the from-city at a lower seq than the to-city, it is `scheduled`, and `departAt + minutesFromStart(fromSeq)` falls on `istDate` in IST. `free` counts seats whose `seatState` is `free` for `[fromSeq, toSeq)` (quota seats excluded). `fareFrom` is the lowest surcharged fare among classes that have free seats. Results sorted by departure.

Filters and sort on the results page (client-side, instant, with a count): departure band (Early 00–06, Morning 06–12, Afternoon 12–18, Night 18–24), seat type (Sleeper / Seater), max price slider, boarding point, drop point, "only with free seats"; sort Earliest / Cheapest / Most seats. Each card: bus photo (or a themed placeholder), name, times, duration, free seats per class, fare from, amenities; tapping opens the seat map.

- [ ] **Step 1: Write the failing tests:** `searchTrips({ from: ' chennai', to: 'MADURAI', istDate: '2026-11-20' })` finds the 21:30 trip with `free.seater === 20`, `free.sleeper_lower === 4`; `{ from: 'Madurai', to: 'Chennai' }` → `[]`; `{ from: 'Chennai', to: 'Chennai' }` → `[]`; a trip leaving Chennai 2026-11-20 21:30 with Trichy at +300 min appears for `{ from: 'Trichy', to: 'Madurai', istDate: '2026-11-21' }` and not for `2026-11-20`; a `booked` leg [0,2) on one seater makes `free.seater === 19`; a cancelled trip never appears; with the Pongal rule active on that date `surchargePercent === 20`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** (design skills first): the home search should feel like Bus Radio (cream ticket shapes, red accents, the hand-painted headline face), with smooth filter transitions and skeleton loading.
- [ ] **Step 4: Run** tests, `tsc`, `build`; check `/` and `/search` at 1440 px and 390 px.
- [ ] **Step 5: Commit** — `tickets: public search and bus list`.

---

### Task 11: Public trip page with the live seat map

**Files:**
- Create: `lib/server/seatmap.ts`, `app/trip/[id]/page.tsx`, `components/seatmap/SeatMap.tsx` (uses `SeatGrid` from Task 7), `components/seatmap/Legend.tsx`
- Test: `tests/db/seatmap.test.ts`

**Interfaces:**
- Consumes: `seatState`, `fareFor`, `applySurcharge`, `seatClassOf`, `SeatGrid`.
- Produces: `getSeatMap(tripId: number, fromSeq: number, toSeq: number, now?: Date): Promise<{ trip; bus; stops; seats: { id: number; label: string; kind; deck; row; col; seatClass: SeatClass; state: SeatState['state'] | 'quota'; freeFromCity?: string; freeToCity?: string; farePaise: number | null }[] }>` (`quota` for quota seats; city names resolved from `freeFrom`/`freeTo`).

Page (`/trip/<id>?from=<seq>&to=<seq>`): bus photos strip, route timeline with the chosen boarding/drop stops highlighted, decks (Lower / Upper / Seats; side by side on desktop, tabs on phone), legend Free / Booked / Partly free ("Free from Trichy — conductor decides") / Held / Quota, fare on each free seat, a selection summary. The two actions **Send enquiry** and **Chat with our team** are shown as clear buttons marked "Coming in the next update" (they arrive in Stage 3). Seats animate in; selecting a seat pops it; deck switch slides.

- [ ] **Step 1: Write the failing tests:** for `bus_101`, `getSeatMap(trip, 0, 2)` returns 28 seats with the right classes and fares; a `booked` leg [0,1) on `L1` gives `L1` state `partly` with `freeFromCity === 'Trichy'`; an unexpired `hold` on `S1` gives `held`; a quota seat gives `quota`; `fromSeq >= toSeq` throws a readable error.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** (design skills first).
- [ ] **Step 4: Run** tests, `tsc`, `build`; open a trip at 1440 px and 390 px, check the legend and a partly-free seat's label.
- [ ] **Step 5: Commit** — `tickets: trip page with the live seat map`.

---

### Task 12: Link the radio's "Book ticket" to the tickets site

**Files:**
- Modify: `busradio/lib/config.js` (add `ticketsUrl: ''` with a comment: the tickets site address, e.g. `https://tickets.example.com`; empty keeps the radio's own `/book` page), `busradio/components/hero/Hero.tsx` (the Book ticket link uses `ticketsUrl` when set)

- [ ] **Step 1: Implement** the config entry and the link (read the radio's config through `window.BUS_CONFIG` the way the hero already does, or pass it from the server component; keep `/book` as the fallback).
- [ ] **Step 2: Run** `npx tsc --noEmit` in `busradio/`; with `ticketsUrl` set to `http://localhost:3001` the radio's button opens the tickets app (run tickets on port 3001).
- [ ] **Step 3: Commit** `busradio/lib/config.js busradio/components/hero/Hero.tsx` — `busradio: Book ticket opens the tickets site`.
