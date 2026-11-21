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
