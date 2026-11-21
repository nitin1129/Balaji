# Bus Radio Booking, Step 1 (one app: sign-in, staff shell, staff accounts, booking front page) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Inside `busradio/`, one Next.js app serves the radio, a booking section (`/book`), one login for every role, customer sign-up, a professional staff shell with an admin overview, and admin-managed staff accounts.

**Architecture:** Route groups with their own root layouts — `(radio)` keeps today's radio untouched, `(booking)` and `(staff)` get their own `<html>` and styles. The reviewed engine from the removed `bustickets/` app (commit `dd49c99`, branch `tickets`) is ported with `git show dd49c99:bustickets/<path>`: pure rules in `lib/domain/`, Drizzle MySQL in `lib/db/`, DB access and Server Actions in `lib/server/`. Screens are designed new.

**Tech Stack:** Next.js 16.4, React 19.3, TypeScript 5.9, MySQL 8 (dev) / Hostinger MySQL-MariaDB (prod), Drizzle ORM + drizzle-kit + mysql2, Auth.js v5 (`next-auth@5.0.0-beta.32`, credentials), bcryptjs, zod, Vitest 5, tsx.

**Spec:** `busradio/docs/superpowers/specs/2026-11-21-booking-one-app-design.md` (changes §2 and §16–§17 of `2026-11-20-booking-design.md`; read both).

## Global Constraints

- Everything lives in `busradio/`; one `npm run build`, one `npm start` (port 3000), one MySQL database. No second app, no `RADIO_URL`.
- The radio (`/`, `/about`) must look and behave exactly as before: locked sky, sun, moon, stars, clouds, clock, bus, scenery, player. Its CSS (`styles/index.css`) is imported only by the `(radio)` layout; booking/staff CSS only by their layouts.
- `reactStrictMode: false` stays (the radio engines must start once).
- Env (`busradio/.env.local`, git-ignored, already filled): `DATABASE_URL`, `TEST_DATABASE_URL` (optional in the app, required by tests), `AUTH_SECRET`, `APP_URL` (`http://localhost:3000`), `UPLOAD_DIR`. Never print or commit values. The dev admin login is in commented lines `# DEV_ADMIN_EMAIL=` / `# DEV_ADMIN_PASSWORD=`.
- The dev database `bustickets_dev` already has the schema (migration `0000_unusual_kingpin`), users and `bus_101`; keep the same migration so `db:migrate` is a no-op.
- Money in integer paise (`₹1,250`, en-IN); times stored UTC, shown and picked in Asia/Kolkata.
- Roles exactly `admin`, `team`, `conductor`, `agent`, `customer`; phones stored through `normalizePhone`; emails lower-cased and trimmed.
- Staff screens are a product surface: Stripe/Linear/Shopify-admin grade, restrained Bus Radio red (primary actions, current nav item, focus, important state), warm neutrals, Anek Latin UI font with tabular figures, one component vocabulary with every state. Booking pages keep the radio's warm cream/red look but at redBus-level polish. Never redBus's logo, colours or artwork.
- Before building any UI, invoke `impeccable:impeccable` (product register for staff, brand register for `/book`) and `frontend-design:frontend-design`; also `interfaces:better-layout` and `interfaces:better-ui`.
- Every page holds up at 360–430 px with no sideways scroll, keyboard usable, visible focus, reduced motion respected, touch targets ≥ 40 px. UI copy is plain and short with no em dashes.
- Git: branch `tickets`; stage only paths your task names; never push; no Claude/AI attribution anywhere.
- Commands from `busradio/`: `npm test`, `npm run db:migrate`, `npx tsc --noEmit`, `npm run build`, `npm run dev`.

## Review Focus

- The radio home after the restructure: same look, sky/scenery/bus/player engines start, Book ticket still reaches `/book` → Task 1 manual before/after check.
- A customer account signing in and opening `/admin`, `/team` or `/conductor` gets the 403 page, never staff data → Task 2 test.
- Sign-up with a phone or email that already exists in another format ("98400 12345" vs "9840012345", "A@X.com" vs "a@x.com") is refused with a readable message → Task 2 test.
- `?next=` from the booking flow cannot redirect off-site (`//evil.com`, `/\evil.com`, `https://evil.com`) → Task 2 test.
- The admin cannot disable themselves or the last active admin; a disabled conductor is locked out at once → Task 4 test.

---

### Task 1: Route groups, radio untouched, engine ported

**Files:**
- Move: `app/layout.tsx` → `app/(radio)/layout.tsx`; `app/page.tsx` → `app/(radio)/page.tsx`; `app/about/` → `app/(radio)/about/`. Delete `app/book/page.tsx` and `components/booking/BookingForm.tsx` (replaced in Task 6).
- Create: `app/(booking)/layout.tsx`, `app/(booking)/book/page.tsx` (placeholder heading), `app/(staff)/layout.tsx`, `app/(staff)/admin/page.tsx` (placeholder), not-found handling per the Next 16 docs for multiple root layouts.
- Port unchanged from `dd49c99:bustickets/`: `lib/domain/{segments,fares,schedule,layout}.ts`, `lib/format.ts`, `lib/env.ts` (drop `RADIO_URL`), `lib/db/{schema,client}.ts`, `drizzle.config.ts`, `drizzle/` (sql + meta), `lib/server/uploads.ts`, `app/media/[...path]/route.ts`, `tests/` for these (`domain/*`, `format`, `env`, `uploads`, `db/helpers*`, `db/schema`), `tests/setup.ts`, `vitest.config.mts`.
- Modify: `package.json` (deps `drizzle-orm`, `mysql2`, `zod`; dev `drizzle-kit`, `vitest`, `tsx`; scripts `test`, `db:generate`, `db:migrate`), `tsconfig.json` include, `.gitignore`, `next.config.mjs` (keep `reactStrictMode: false`).

**Interfaces:**
- Produces: route groups `(radio)`, `(booking)`, `(staff)` each with its own root layout (`<html lang>`: radio keeps `hi` + its attributes; booking/staff `en`); everything the ported modules exported in `dd49c99` (same names and signatures).

- [ ] **Step 1:** Before any change, screenshot `/` (day and night via `?h=12` / `?h=22`) at 1440 and 390 px for comparison; delete them after Step 6.
- [ ] **Step 2:** Port the tests and run `npm test` — Expected: FAIL (modules missing).
- [ ] **Step 3:** Port the modules, install the deps, add the route groups and layouts (read the Next 16 docs on route groups / multiple root layouts and not-found first).
- [ ] **Step 4:** Run `npm test`, `npm run db:migrate` (expected: nothing to apply), `npx tsc --noEmit`, `npm run build` — Expected: all pass.
- [ ] **Step 5:** `npm run dev`: `/` matches the Step 1 screenshots (sky, scenery, bus, player, clock), Book ticket opens `/book`, `/about` works, `/media/<missing>` is 404.
- [ ] **Step 6:** Commit — `busradio: one app: route groups and the booking engine`.

---

### Task 2: Sign-in for every role and customer sign-up

**Files:**
- Port and adapt from `dd49c99`: `lib/auth.config.ts`, `lib/auth.ts`, `app/api/auth/[...nextauth]/route.ts`, `proxy.ts`, `lib/roles.ts`, `lib/server/{guard,activity,users,auth-actions}.ts`, `scripts/seed-admin.ts` (`npm run seed:admin`), `tests/db/users.test.ts`, `tests/roles.test.ts`.
- Create: `app/(booking)/login/page.tsx` + `LoginForm.tsx`, `app/(booking)/signup/page.tsx` + `SignupForm.tsx`, `app/(staff)/forbidden.tsx` (or per-docs location), `components/auth/*`.
- Test: `tests/db/users.test.ts`, `tests/db/signup.test.ts`, `tests/roles.test.ts`.

**Interfaces:**
- Consumes: `normalizePhone` (ported in `lib/server/users.ts`), `safeNext` (`lib/roles.ts`).
- Produces: `verifyLogin(idOrPhone: string, password: string, database?): Promise<SessionUser | null>` (any role with `status='active'`; replaces `verifyStaffLogin`); `signUpCustomer(input: { name: string; phone: string; email: string; password: string }, database?): Promise<number>` throwing `SignupError` with readable messages; `homeFor(role: Role): string` (`admin`→`/admin`, `team`→`/team`, `conductor`→`/conductor`, `agent`→`/agent`, `customer`→`/book`); `requireRole(...roles)`, `currentUser()`; `logActivity(...)` unchanged.

- [ ] **Step 1: Write the failing tests:** customer signs up → can `verifyLogin` and gets role `customer`; duplicate phone "98400 12345" after "9840012345" → `SignupError` "That phone number already has an account"; duplicate email "A@X.com" after "a@x.com" → "That email already has an account"; password under 10 characters → "Use at least 10 characters"; a disabled user → `verifyLogin` null; `homeFor` for each role; `safeNext('//evil.com')`, `safeNext('/\\evil.com')`, `safeNext('https://evil.com')` → `null`; `requireRole('admin')` with a customer session → forbidden (test the role check function the guard uses).
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Implement. `/login` is the one login page: professional split layout (left brand panel in the night/deep-red family with the Bus Radio wordmark, "Book seats on Bus Radio buses" for customers, a CSS/SVG route-and-bus illustration; right the form: Email or phone, Password with Show, errors that never say which part was wrong, links "New here? Create an account" and "Staff: ask the admin for an account"); after sign-in redirect to `safeNext(next)` or `homeFor(role)`. `/signup`: name, phone, email, password, then signed in and sent back to `next` or `/book`. `proxy.ts` sends signed-out visitors of `/admin`, `/team`, `/conductor`, `/agent`, `/account` to `/login?next=`; pages and actions still call `requireRole`. Placeholders for `/team`, `/conductor`, `/agent`, `/account` behind their roles.
- [ ] **Step 4:** Run tests, `tsc`, `build`; manual: dev admin signs in → `/admin`; a new customer signs up → back on `/book`; that customer opening `/admin` → 403; check `/login` and `/signup` at 1440 and 390 px.
- [ ] **Step 5:** Commit — `busradio: one login for every role and customer sign-up`.

---

### Task 3: Staff design system and shell with the admin overview

**Files:**
- Create: `styles/staff/{tokens,base,components}.css` (imported only by the `(staff)` layout), `components/icons.tsx`, `components/staff/{StaffShell,Sidebar,TopBar,PageHeader,Button,Badge,DataTable,EmptyState,Toast}.tsx`, `lib/server/overview.ts`, `app/(staff)/admin/layout.tsx`, `app/(staff)/admin/page.tsx`.
- Test: `tests/db/overview.test.ts`.

**Interfaces:**
- Consumes: `requireRole`, `currentUser`, `logActivity` rows.
- Produces: `StaffShell` (props `{ user: SessionUser; section: 'admin'|'team'|'conductor'|'agent'; children }`) used by every staff page; `getOverview(now: Date, database?)` → `{ busesInService: number; seats: { total: number; sleepers: number; seaters: number }; routes: number; tripsNext7Days: number; setup: { bus: boolean; layout: boolean; route: boolean; fares: boolean; trips: boolean }; staff: { conductors: number; team: number } }`; `recentActivity(limit: number, database?)` → `{ at: Date; who: string; text: string }[]` with plain-words text (e.g. "saved the seat layout of bus_101"), `data` parsed defensively.

- [ ] **Step 1: Write the failing tests:** with an empty DB, `getOverview` → zeros and all setup flags false; after inserting a bus with 28 seats (8 sleepers, 20 seaters) → `busesInService 1`, `seats {28, 8, 20}`, `setup.bus` and `setup.layout` true; `recentActivity` turns a `save_layout` row for entity bus 1 into "saved the seat layout of bus_101" with the user's name; a `data` column holding a JSON string (MariaDB) still parses.
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Implement. Shell: fixed dark sidebar (~248 px) with groups Operations (Overview; Trips, Bookings — "Soon"), Setup (Buses, Routes & stops, Fares & surcharges, Schedules — "Soon" until built), People (Staff — live in Task 4; Agents — "Later"), Money (UPI & payments, Reports — "Later"); inactive items are not links; user block (initials, name, role) + Sign out at the bottom. Top bar: breadcrumb, today's date (IST), "View the radio" link. Under 1024 px the sidebar is an off-canvas drawer (menu button, focus trap, Escape closes). Overview: "Getting ready to sell" checklist (5 steps with progress, linking where pages exist, "Coming next" otherwise), key figures row, fleet list (thumbnail, code, name, layout summary, status), upcoming departures with a teaching empty state, recent activity.
- [ ] **Step 4:** Run tests, `tsc`, `build`; manual at 1440, 1024 and 390 px (drawer opens/closes, `scrollWidth` equals viewport).
- [ ] **Step 5:** Commit — `busradio: staff shell and admin overview`.

---

### Task 4: Staff accounts

**Files:**
- Create: `lib/server/staff.ts`, `lib/server/staff-actions.ts`, `app/(staff)/admin/staff/page.tsx`, `app/(staff)/admin/staff/new/page.tsx`, `app/(staff)/admin/staff/[id]/page.tsx`, `components/staff/StaffForm.tsx`.
- Test: `tests/db/staff.test.ts`.

**Interfaces:**
- Consumes: `normalizePhone`, bcrypt hashing from `lib/server/users.ts`, `requireRole`, `logActivity`, `StaffShell` and components.
- Produces: `listStaff(filter: { role?: 'admin'|'team'|'conductor'; q?: string }, database?)`; `getStaff(id, database?)`; `createStaff(input: { role: 'admin'|'team'|'conductor'; name: string; phone?: string; email?: string; password: string; busId?: number; canEditUpi?: boolean }, actorId: number, database?): Promise<number>`; `updateStaff(id, input, actorId, database?)`; `resetStaffPassword(id, password, actorId, database?)`; `setStaffStatus(id, status: 'active'|'disabled', actorId, database?)`; all throw `StaffError` with readable messages.

- [ ] **Step 1: Write the failing tests:** create a conductor for bus_101 → listed with bus code; a second active conductor for the same bus → "Bus 101 already has a conductor: Suresh"; conductor without a phone → "Conductors need a phone number"; duplicate phone in another format → "That phone number already belongs to Suresh (Conductor)"; team member with `canEditUpi` true round-trips; `resetStaffPassword` then `verifyLogin` works with the new password, not the old; `setStaffStatus(self, 'disabled')` → "You can't disable your own account"; disabling the last active admin → "There must be at least one active admin"; `createStaff` with role `customer` → refused; disabled conductor → `verifyLogin` null.
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Implement. People → Staff goes live in the sidebar. List: filter chips (All / Conductors / Ticket team / Admins), search, table (name, role badge, phone, email, bus, status, last sign-in from `activity_log` `sign_in`), stacked rows on phones. Add/Edit: role first, fields per role, password with Generate (shown once with Copy), disable/enable with a confirm that says they are signed out at once. Every action calls `requireRole('admin')` first and `logActivity` (never passwords). Overview gains a Staff figure.
- [ ] **Step 4:** Run tests, `tsc`, `build`; manual: create a conductor and a team member, reset a password, disable/enable, check 390 px.
- [ ] **Step 5:** Commit — `busradio: staff accounts for conductors, ticket team and admins`.

---

### Task 5: The booking section's front page

**Files:**
- Create: `styles/booking/*.css` (imported only by the `(booking)` layout), `components/booking/{BookingHeader,SearchShell,HowItWorks}.tsx`, `app/(booking)/book/page.tsx`, `app/(booking)/account/page.tsx`.
- Modify: `components/hero/Hero.tsx` only if the Book ticket link needs to change (it must open `/book` as a plain link).

**Interfaces:**
- Consumes: `currentUser`, `homeFor` (Task 2). City suggestions come with search in a later step; From/To are plain inputs for now.

- [ ] **Step 1:** Build `/book` in the radio's warm cream/red look at redBus-level polish: header with the Bus Radio wordmark, "Back to the radio", and the signed-in name with "My trips" or "Log in"; a search card (From, To, Date with Today/Tomorrow chips, swap button) that shows "Search opens soon" on submit; a "How booking works" strip (Search your bus · Pick seats · Send an enquiry · Get your ticket); a "Send an enquiry" call that sends signed-out visitors to `/login?next=/book` and shows signed-in customers "Enquiries open with search, coming next". `/account` (customers): their name, phone, email and an empty "Your trips" state.
- [ ] **Step 2:** Run `tsc`, `build`; manual: radio → Book ticket → `/book`; signed out → Send enquiry → `/login?next=/book` → sign in → back on `/book` with the name shown; 1440 and 390 px.
- [ ] **Step 3:** Commit — `busradio: booking section front page`.
