# Booking: follow-ups (from the step 1 and step 2 reviews, 2026-11-21)

Step 1 (one app, one login, customer sign-up, staff shell and overview, staff accounts, /book front page) passed
its task reviews and the final whole-branch review with nothing left that must be fixed before showing it.
These are the items found along the way, so none get lost.

## Before anything goes live on Hostinger (deploy step)

- Sign-in attempt limits and logging of failed attempts (/login and the credentials callback); sign-up also
  reveals whether a phone/email exists, so limit it too.
- `package.json` start script: use plain `next start` (Hostinger passes `PORT`; `-p 3000` ignores it).
- `lib/env.ts`: `AUTH_SECRET` must be at least 32 characters (`.min(32)`).
- `scripts/seed-admin.ts`: log through `logError` (a query error message can carry the bcrypt hash) and read the
  password from a prompt or env var instead of argv.
- Error and 404 pages: `error.tsx` per route group and `not-found.tsx` in (staff) and (booking).
- Security headers: `frame-ancestors 'none'` / `X-Frame-Options: DENY` on /admin, /login, /signup, /account.
- Index `activity_log(user_id, action, created_at)` (every sign-in writes a row; "last sign-in" uses MAX()).
- `lib/server/log.ts`: drop `sqlMessage` for `ER_DUP_ENTRY` (it contains the email/phone).
- A database outage during sign-in currently reads as "wrong password"; show a "try again" message instead.
- Runbook: the build needs devDependencies; `db:migrate` / `seed:admin` need drizzle-kit, tsx and `DATABASE_URL`
  in the SSH shell; `UPLOAD_DIR` absolute and outside the app; `engines` Node ≥ 20.9; apply migration 0000
  once on Hostinger's MariaDB before go-live.
- Server Action body limit (11 MB, for bus photos) applies to every action including signed-out ones: keep it
  only with the sign-in limits in place, or move photo upload to an admin-checked route handler and restore 1 MB.
- Apply migration 0002 on Hostinger's MariaDB once before go-live (same-table `UPDATE … JOIN`, `JSON_CONTAINS`),
  and make sure `sharp` is installed for linux-x64 so `next/image` thumbnails work.
- Before payments (Stage 4): serve `/uploads/payments/*` only to signed-in staff and the owning customer, with
  private caching.
- Seat holds (step 5) runbook, on Hostinger's MariaDB, in this order:
  1. Check the server first: `SELECT @@version, @@log_bin, @@binlog_format;`. Seat writes run in READ
     COMMITTED (`seatTransaction` in `lib/server/holds.ts`), which binary logging in `STATEMENT` format refuses
     (error 1665; the app logs "Seat writes need binlog_format ROW or MIXED; this server has STATEMENT").
     `ROW` or `MIXED` (MariaDB's default), or `log_bin` off, is fine.
  2. Back up the database (hPanel backup or `mysqldump`) before running `db:migrate`.
  3. Before migration 0007, check that no two live legs overlap (it must return no rows; 0007's backfill
     stops on the first overlap):
     ```sql
     SELECT a.trip_id, a.seat_id, a.id, b.id FROM seat_legs a
     JOIN seat_legs b ON a.trip_id = b.trip_id AND a.seat_id = b.seat_id AND a.id < b.id
       AND a.from_seq < b.to_seq AND b.from_seq < a.to_seq
     WHERE (a.kind = 'booked' OR a.expires_at IS NULL OR a.expires_at > UTC_TIMESTAMP())
       AND (b.kind = 'booked' OR b.expires_at IS NULL OR b.expires_at > UTC_TIMESTAMP());
     ```
  4. And that no leg is longer than the backfill's number table: `SELECT COUNT(*) FROM seat_legs WHERE
     to_seq - from_seq > 100;` must return 0 (a route has at most 40 stops, so it always should).
  5. Run `db:migrate` (0007 makes the booking tables and backfills `seat_leg_steps`; 0008 makes its key the
     primary key), then compare `SELECT COUNT(*) FROM seat_leg_steps` with
     `SELECT SUM(to_seq - from_seq) FROM seat_legs`: they must match.
  6. Set `CRON_SECRET` (24+ characters) and a cron every 5 minutes:
     `curl -fsS -H "x-cron-key: $CRON_SECRET" https://<host>/api/cron/sweep`.
  - Fallback if the binlog format can't be changed: switch `seatTransaction` to `isolationLevel: 'repeatable
    read'`. Double booking stays impossible (the step table's primary key refuses any overlap, and the refusal
    still reads "S1 was just taken"), but reads after the trip lock may be a moment stale, so a few more
    holds are refused by the key instead of by the code's check, and scans take gap locks: sellers on two
    trips can wait on each other, and a deadlock between them is retried (up to 2 more tries).

## Decide when the step that uses it is built

- Fares: `fareFor` can round a tiny hop to 0 paise (add a floor). `formatRupees` hides paise, shows ₹-5.
- Schedules: date keys are shape-checked only and ranges are uncapped.
- Bus pages (step 2): seat ids reused by label could move a booked berth; photo log/reorder races; photo upload
  body limit; resized thumbnails (the fleet list currently loads a 4500 px original).
- Bookings (Stage 2): whether `request` seat legs count as taken; freeze seats that have bookings.

- Bookings (Stage 2), from the step 2 review: lock the bus row (`FOR UPDATE`) in `saveLayout` and in booking
  writes so a booking can't land on a seat whose deck or kind is being changed at the same moment.
- Public seat map: block quota seats in view mode (or never pass `isQuota` to customers); work out "partly free"
  against the customer's own part of the route; give the booking section its own copy of the seat-map styles
  (they use staff tokens today).
- Bus editor: deck sizes aren't stored (empty rows vanish on reload); a seater bus can't open an upper deck
  without first adding a berth; a lone double half draws as single; the pattern stays as created while the type
  follows the layout ("Seater + Sleeper 1+1" can appear).

## Small polish (any time)

- Honour `next` after login only when it fits the user's role (a customer can land on a 403).
- Remove `getActiveUser` (only tests use it) so nothing can skip the session version check.
- Accessibility: dangling `aria-describedby` in sign-up; dead `#sf-role` link in the staff error summary; skip
  link and toaster outside the inert region while the drawer is open; breadcrumb lacks the current page.
- UX: no way forward when there are no buses for a conductor; "bus_101" vs "Bus 101" naming; `/account`
  "Not given" fallback; signed-in name hidden in the booking header on phones; a typed past date silently
  becomes today; the /book meta description speaks of UPI tickets in the present tense.
- Tests to add: 404 and CSS isolation, the duplicate-key race mapping, date helpers, format edge cases.
- `created_at` columns are TIMESTAMP (2038); move to DATETIME in a later migration.
- Dead booking-form CSS in the radio stylesheet (remove when the radio is next unlocked).

## Step 3 (schedules, trips, crew, routes and fares; from the task reviews and the final review, 2026-11-24)

Deferred on purpose. The blocking and important findings of the whole-step review were fixed in the final fix
round (extending for a bus out of service or a route not in use, the seed's borrowed conductor, longer route
journeys checked against each bus and its crew, one lock order, switch-off counts and Trips tags, indexes).

### Bookings step (decide when booking writes land)

- Routes: `bookedReach` is a plain read; saving a route should lock what bookings rely on (the route row in
  booking writes, or a locking read here) so a seat sold mid-save can't lose its stop.
- `cancelTrip` ignores live holds; it should refuse, or release them, once holds are real.
- `planTrips`: a cancelled trip of another route at the very same time is counted as "already there" (skipped).
- Moving a schedule's time or a route's stops only refuses booked trips; decide how a held seat is treated.

### Routes and fares

- Fares are dropped without a warning or a log entry when a stop they use is removed or the order changes.
- `copyReversedFares` locks the target route, then the source: saving A to B while B to A is copied the other
  way can deadlock (MySQL picks one; the other gets "Not saved"). Lock both by ascending id.
- A stale editor can remove a stop another admin just added (no version token).
- Route name uniqueness is checked in code only; `tidyCity` capitalises after an apostrophe; `plural()` is
  defined in several files; "Not saved" can show if `getRoute` throws after the commit.
- A plain read of the route's duration at the start of a save (and in `updateSchedule`'s first look, before the
  bus lock) fixes the transaction's snapshot early; other routes' journeys read later can be a moment stale.

### Schedules and trips

- Shortening a schedule's last day is refused (cancel single trips instead); the owner may want it later.
- The schedule form's licence preview checks to the last day, not to the last arrival as the server does.
- The aside's "trips still to come" counts cancelled trips; `aria-controls` is missing on the trip row buttons.
- Single trips have no 180-day cap.
- The bus page's Plan card week strip has no phone wrap rule; a duplicate `.pl-week__today` rule.

### Crew, staff and files

- A photo retried after a dropped-but-saved upload can be stored twice; `sendPhoto` doesn't stop when signed
  out; failed photo tiles are lost on reload.
- Seed: the crew insert is not in a transaction.
- A corrupt image's thumbnail is a 404 (the broken image is tolerated); each thumbnail reads the whole file and
  a PDF placeholder is drawn again each time; the placeholder's text needs a host font.
- Forms: the unsaved bar can show after a save when the tidied value equals the stored one; the phone bar wraps
  to two rows and can overlap a toast; `FareSummary`'s live region is chatty; Ctrl+S is swallowed with no dirty
  form; fare `stopIds` are sliced at 200; `PasswordPanel` is not guarded; `SectionNav` uses
  `aria-current="location"`.
- Dev data: test rows (bus_105, bus_110, Durai Raj, Kannan T) in the dev database; one past trip of bus_105
  still shares a conductor with bus_102.

## Step 4 (search, the trip page and enquiries; 2026-11-24)

- The public seat map shows held seats as "On hold" without the countdown the spec mentions (section 3): on
  purpose for now. A customer's page does not need to know when another person's hold runs out, and showing it
  would invite refresh-racing. Revisit if the owner wants it; `seat_legs.expires_at` already has the time.
- Search results: a card's "from" price counts fully free seats only, while the seat map may show a cheaper
  seat that is free part of the way (conductor decides). Decide whether the card should say "from" the
  cheaper part-way price, or keep counting only seats that are surely free. (Final review M2.)
- Enquiries keep only stop positions (`from_seq`, `to_seq`), so a route edit can shift what they point at.
  In the bookings step, either count open enquiries in `bookedReach` so a route can't be cut under them, or
  snapshot the city, point and minutes on the enquiry. (Final review M4.)
- Search matches only the first stop in the boarding city on a route (Koyambedu, not Perungalathur, for
  Chennai), so the card's time and price are for that stop. Decide whether search should offer each stop
  in the city. (Final review M7.)
- The tracking page's label column (Bus, Seats, Passengers...) is tight at 360 px: stack the label over the
  value below 400 px. (Final review M10.)
