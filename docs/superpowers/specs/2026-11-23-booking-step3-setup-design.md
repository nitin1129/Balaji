# Booking step 3: photos on Add-a-bus, routes, fares, surcharges, schedules with crew, trips (design, 2026-11-23)

Extends the one-app design and step 2. Owner (2026-11-23): "finish all the rest of the pages; when we create a
bus we can add bus photos; when we allocate a bus to a route we can add the driver's name and phone number, pick
ones we already added, and the conductor too, and the cleaner (optional)." The owner asked for everything to be
built without stopping for approval between steps; the builder's calls below stand unless the owner changes them.

## Crew (builder's call)

- **Drivers and cleaners** do not sign in. New table `crew` (`id`, `role` enum(`driver`,`cleaner`), `name`,
  `phone` (normalised like staff phones, unique per role), `licence_no` (drivers, optional), `status`
  enum(`active`,`disabled`), `created_at`). Managed at People → Crew (`/admin/crew`): list with filters, add, edit,
  disable. Also addable inline while allocating a bus to a route.
- **Conductors** stay staff accounts (they sign in). `users.bus_id` stays as the conductor's usual bus (a default,
  no longer a rule of "one per bus" for scheduling). While allocating, the admin picks a conductor or adds one
  inline (name, phone, password shown once), creating the staff account.
- Each **schedule** stores `driver_id` (required), `conductor_id` (required, a conductor user), `cleaner_id`
  (optional). Each **trip** copies them at creation and can be changed per trip (a sick driver on one day).

## Pages

1. **Add-a-bus photos:** a Photos section in `/admin/buses/new` (drag or pick up to 12 images, previews, reorder,
   remove before saving); they are saved right after the bus is created, using the existing photo rules
   (images only, under 10 MB, first is the cover). A failed photo never loses the new bus: the bus page then
   shows which photos to retry.
2. **Routes & stops** (`/admin/routes`, `/admin/routes/new`, `/admin/routes/[id]`): list (name, from → to, stops,
   duration, buses running, status); editor: ordered stops (city with suggestions, boarding/drop point, minutes
   from the start as hours:minutes), add/remove/reorder; cities stored trimmed and title-cased; minutes start at 0
   and strictly increase; a stop used by booked seats can't be removed. A clear route timeline preview.
3. **Fares & surcharges** (`/admin/fares` with a route picker, `/admin/surcharges`): fares grid per route — rows are
   stop pairs (from < to), columns Seater / Lower berth / Upper berth; the admin types the full-route fares and
   presses "Fill the rest" (proportional default by minutes, rounded to ₹10, at least ₹10), every cell editable,
   blank = not sold; surcharges: name, %, date range, weekday chips, optional route/bus, active switch, with a live
   "applies on …" sentence.
4. **Schedules** (`/admin/schedules`, `/admin/schedules/new`, `/admin/schedules/[id]`): allocate a bus to a route —
   bus, route, departure time (IST), days (weekday chips with "Every day"/"Mon to Sat" shortcuts), date range
   (max 180 days), driver (pick or add), conductor (pick or add; the bus's usual conductor pre-selected), cleaner
   (optional, pick or add). Saving creates the trips (skipping ones that already exist) and says how many. The
   same bus can't be in two places at once: a schedule whose trips overlap another trip of that bus (by route
   duration) is refused with the clashing date and time. Editing a schedule changes future trips only; the date
   range can be extended (creates the new trips).
5. **Trips** (`/admin/trips`): by date (Today/Tomorrow chips and a date picker), each trip: time, bus, route,
   seats booked/free, driver, conductor, cleaner, status; change crew for one trip; cancel a trip (refused when it
   has bookings, in this step); filters by route and bus.
6. **Overview and nav:** Routes & stops, Fares & surcharges, Schedules, Trips and Crew become live in the sidebar;
   the checklist links work; upcoming departures show the driver.

## Rules (as before)

requireRole('admin') first in every action, server-side validation, transactions, logActivity, readable errors,
no secrets in logs, phone-first 360–430 px, keyboard usable, no em dashes in copy, the staff design system.
`npm run seed:demo` gets sample drivers/cleaners and crew on the sample schedules.
