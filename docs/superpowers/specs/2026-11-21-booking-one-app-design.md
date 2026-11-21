# Bus Radio booking inside the radio app: design change (approved 2026-11-21)

This changes §16–§17 of `2026-11-20-booking-design.md`. Everything else in that design (roles, seat rules,
enquiries, chat, UPI, cancellations, dashboards) still holds unless this file says otherwise.

## Why

The owner wants one program: the radio, the booking site, the staff areas and the API all in `busradio/`,
built once and started once on Hostinger Business (Node.js + MySQL). A separate `bustickets/` app was built
first; on 2026-11-21 the owner had it removed (commit `0948946` on branch `tickets`). Its reviewed engine code
(seat state, fares and surcharges, schedule dates, layout rules, database schema, password sign-in, uploads)
is carried over from git history; every screen is designed new.

The staff screens must look like a professional product built for a client ("not an intern's college project"):
product-grade admin like Stripe / Linear / Shopify admin, and a booking flow as complete as redBus, in Bus
Radio's own brand (never redBus's logo, colours or artwork).

## Decisions (owner's)

- **One Next.js app** in `busradio/` with route groups, one `npm run build`, one `npm start`, one MySQL
  database. Approach A of the old §17 (inside the radio app) is now the chosen one.
- **Book ticket** on the radio opens `/book`, the booking section. Anyone can search and view seats.
  **Sending an enquiry or a seat request requires login.**
- **Customer login:** sign up with name, phone, email and password now; Google sign-in later when the client
  provides Google OAuth keys. (Changes §2: customers no longer Google-only.)
- **Delivery is step by step**, each shown to the owner before the next.

## Structure (builder's calls)

```
app/
  layout.tsx            <html>, fonts only (no section styles)
  (radio)/              /, /about — the radio exactly as today, its own layout + styles/index.css
  (booking)/            /book, /login, /signup, /account — booking site layout + styles
  (staff)/              /admin, /conductor, /team, /agent — staff shell (sidebar) + styles
  api/auth/[...nextauth]/route.ts, media/[...path]/route.ts
proxy.ts                Next 16 request interception (login redirects for /admin, /conductor, /team, /agent, /account)
lib/domain/             pure rules (ported)      lib/db/   Drizzle schema, client, migrations (ported)
lib/server/             DB access + Server Actions
```

Each section's CSS is imported only by its own layout so the radio's look cannot leak into staff pages and
staff styles cannot touch the locked radio. The radio's engines stay on `/` only.

- **One login page** (`/login`) for every role; after sign-in: admin → `/admin`, team → `/team`,
  conductor → `/conductor`, agent → `/agent`, customer → back to where they came from (or `/book`).
  `?next=` only accepts same-origin relative paths.
- Agents sign up themselves later (Stage 3) and need admin approval; customers sign up at `/signup`.

## Step 1 (this plan)

1. Port the engine and tests into `busradio/` (domain rules, schema + migrations, db client, env, format,
   uploads + `/media`, Vitest), with the route-group restructure; the radio looks and works exactly as before.
2. Auth for all roles: `/login` (professional split layout), `/signup` for customers, sign-out, role guards,
   activity log.
3. Staff shell: sidebar (Operations / Setup / People / Money; unbuilt items shown inactive), top bar, phone
   drawer, and an admin overview with real figures, a setup checklist and recent activity.
4. Staff accounts: the admin creates, edits, resets and disables conductors (tied to one bus), ticket team and
   admins.
5. `/book` landing: the booking section's front page in the radio's look (search form shell, "how booking
   works", login prompt on Send enquiry). Search results and the seat map come in later steps.

## Later steps (owner sees each)

2 bus types (AC / non-AC; seater / sleeper / seater + sleeper; patterns) with a guided Add-a-bus and the
redBus-convention seat map (lower and upper decks side by side, berths 2 rows long, doubles, wheel front right);
3 routes, stops, fares, surcharges; 4 schedules and trips; 5 public search and seat map; then the old Stages 2–5
(booking and seat locking, enquiries, agents, chat, team queue, UPI, cancellations, dashboards, reports).
