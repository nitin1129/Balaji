# Bus Radio Booking: design

Date: 2026-11-20 · Status: draft for owner approval

## 1. Intent and why

The owner runs a small fleet of **private buses** (not a marketplace of operators). Today tickets are sold
the old way: a customer goes to an **agent**, the agent phones the bus's **conductor** to ask if seats are
free, the customer pays (UPI), and a ticket is sent. This system moves that exact way of working onto the
owner's own website, keeping the human roles, and makes it fast, visible and safe:

- customers can see buses, times and which seats are free, and ask for seats without phoning around;
- agents and conductors see the same live seat state and talk inside the site;
- a ticket team handles customers who come straight to the website;
- the owner (admin) controls buses, routes, fares, UPI IDs, staff, and sees how everything is doing.

It is a separate tickets site on a subdomain of the Bus Radio domain (reached from the radio's "Book ticket" button), in the same look: cream and red
bus livery, hand-painted headline type, warm and friendly, with lively, polished interactions. It must be
**beautiful and smooth**, phone-first, and fast to book.

## 2. Roles

| Role | Who | Signs in with | Created by |
|---|---|---|---|
| Customer | anyone | Google | themselves |
| Agent | independent travel agents | phone + password (phone OTP when SMS is live) | themselves, then **approved by admin** |
| Conductor | one per bus | phone or email + password | admin only; each conductor is tied to one bus |
| Ticket team | owner's staff handling website customers | phone or email + password | admin only |
| Admin / owner | owner (and trusted managers) | email + password | seeded; admin can add admins |

Permissions are per role; a staff account can additionally be granted "may edit UPI IDs" (see §9).

## 3. Core concepts

- **Bus**: a name/number (e.g. `bus_101`), photos, amenities, and an exact **seat layout** built by the admin:
  any mix of **seaters** and **sleepers**; sleepers have **lower and upper decks**; seats are placed on a grid
  (rows × columns, aisle gaps) with labels (L1, U1, S1…). Example: bus_101 = 8 sleepers (4 lower, 4 upper)
  + 20 seats. Layout editor is visual (click to place/label/remove).
- **Route**: an ordered list of **stops** (city + boarding/drop point name + minutes from start). Example:
  Chennai (Koyambedu) → Trichy → Madurai.
- **Schedule / Trip**: a bus on a route at a departure date/time. Admin can create one-off trips or
  repeating ones (daily / chosen weekdays) for a date range. Each dated run is a **trip**.
- **Fare**: per route, per **stop-to-stop part** (segment pair), per seat type (sleeper lower / sleeper upper /
  seater). The admin enters the full-route fare; other pairs are pre-filled proportionally and can be edited.
  Fares are shown automatically wherever someone books; nobody types a price by hand.
- **Surcharges** (owner's decision): the admin adds **percentage surcharges** on top of route fares, e.g.
  +20 % for a festival date range or +10 % on weekends; each rule has a %, dates and/or weekdays, and can be
  limited to particular routes or buses. The applied surcharge is shown in the fare breakdown and stored on
  the booking (later rule changes never alter past bookings).
- **Booking**: one or more seats on a trip, each **from a stop to a stop**, with passenger details
  (name, age, phone; email optional), the booked-by user, optional **referring agent**, payment record,
  status, and ticket.
- **Seat state on a trip, for the part the viewer asked about**:
  - **Free** for the whole asked part,
  - **Booked** (overlaps an existing booking),
  - **Partly free**: e.g. "Free from Trichy" — free for some of the asked part but not all, or free only
    because an earlier passenger gets off. Selling a partly-free seat, or reselling a seat after a stop, is
    **never automatic**: it becomes a **request to that bus's conductor**, shown clearly on screen as
    "Conductor decides". The conductor approves or declines.
  - **Held**: someone is mid-booking (shows a countdown).
  - **Quota**: kept by the admin for the conductor's roadside passengers; only the conductor can sell it.

### Decisions settled after the builder review

- **Agents never book or hold seats.** They see live seats and conductor numbers, claim enquiries, and ask the
  conductor (chat). Booking is done only by conductors, the ticket team and admins.
- **Money** (owner's decision): payment details are agreed in the chat between the people involved; the
  system does not model cash or who collected what. A booking is confirmed by staff marking it paid
  (ticket team / conductor / admin), with the UPI transaction ID when one exists. UPI rotation, QR and
  one-use transaction IDs apply whenever the Pay button is used. **Agent commission** is a ledger the owner
  pays out (earned → paid), never deducted by the agent.
- **Partly-free approvals never create an overlap** (builder's call): approval books only the part that is
  actually free; if the passenger needs the whole journey, the conductor gives a second seat for the
  remaining part (one passenger can hold seat-legs on more than one seat). "No double booking" stays absolute
  in the database. A pending request holds the seat for its part while the conductor decides.
- **Conductor doesn't answer** (builder's call): after 10 minutes (3 minutes when departure is within 6
  hours), the request also appears for the admin and the ticket team; whoever acts first decides.
- **Tickets are always issued** as a page + QR shown on screen (builder's call); phone is required, email
  optional; SMS sends automatically once Fast2SMS is switched on, email when given.
- **Booking needs signal** (builder's call); only the conductor's passenger list works offline.

## 4. Seat locking (no double booking, ever)

- Two people must never book the same seat for overlapping parts of a trip, even at the same moment.
- When staff select seats, the system places a **hold** (default 20 minutes, admin setting) in the same
  database transaction that checks for overlaps; a competing hold or booking on an overlapping part is
  refused at the database level, not just in the UI.
- Holds release automatically when they expire or are abandoned; staff see "hold expired" in the chat.
- Confirming a booking converts the hold; if the hold expired and someone else took the seat meanwhile,
  confirmation fails with a clear message.

## 5. Customer flow (public, the tickets app home)

1. **Search**: from, to, date (with smart city suggestions from route stops; swap button; today/tomorrow chips).
2. **Bus list** with bus photos, departure/arrival times at the chosen stops, duration, seat types, fare from,
   seats left (sleeper / seater), amenities. **Filters**: departure time band, sleeper / seater, price,
   boarding and drop point, seats available. **Sort**: earliest, cheapest, most seats.
3. **Pick a bus → seat map** (decks side by side / tabs on phone) showing free / booked / partly-free /
   held / quota, with fare per seat. Viewing is instant and needs no login.
4. Customers **do not book or pay directly**. They choose one of:
   - **Send enquiry** (Google login required so they can track it): name, number of people, sleeper/seater
     counts (and preferred seats if picked on the map), phone (required), email (optional), trip, from/to.
     Goes to **agents** (§6).
   - **Chat with our team**: creates a **ticket** for the ticket team (§8).
5. **My trips** (`/account`): each enquiry/ticket with live stage (sent → claimed by agent/team → seats held →
   payment checked → ticket issued), the chat, the pay QR, the ticket, and **Request cancellation**.

## 6. Enquiries to agents

- An enquiry is sent to **every approved agent whose city is the boarding city or the drop city**.
- First agent to **claim** it owns it; others see it as taken.
- If no agent claims it in **15 minutes** (5 minutes when travel is today or tomorrow; both admin settings),
  it moves to the **ticket team queue** automatically.
- The owning agent arranges seats through the conductor (§7) and the agent's update ("your enquiry is
  processed", ticket issued) shows on the customer's tracking page.

## 7. Conductor (`/conductor`)

- Sees only **their bus**: upcoming trips, per-trip seat map, counts (booked / held / free / quota), takings.
- **Book seats**: pick seats and stops → enter passenger name, age, phone, email (optional) → optional
  **referring agent** → tick **"Payment received"** → seats are allocated and the ticket is issued.
  Without the payment tick, seats stay held only.
- **Approve or decline** partly-free / resale requests (from agents, team, own selection).
- **Chat with agents** (§10).
- **Passenger list** per trip in boarding order with tap-to-call, readable offline on the bus (cached).
- Sells **quota** seats.

## 8. Ticket team (`/team`)

- **Ticket queue** from website customers, ordered by urgency: travel **tonight / tomorrow first** (flagged
  urgent), then by travel date; shows age of each ticket and who is handling it.
- **Chat** with the customer, with **suggested questions** to tap (boarding point? how many sleeper / seater?
  travel date? names and ages?).
- Can **book** like a conductor (holds, partly-free requests go to the conductor).
- **Pay** button: after seats are chosen, the fare total is filled in automatically; the team taps **Pay**,
  the system picks the **next UPI ID in rotation** (§9) and posts in the chat:
  - a **UPI QR** (amount and booking code in the note, e.g. `BR-4821`), and
  - a **short pay link** that opens the customer's UPI app directly on a phone (a short URL on our domain
    that redirects to the `upi://pay?...` deep link).
- Customer uploads the **payment screenshot** in chat; team enters the **UPI transaction ID (UTR)** and
  confirms → seats allocated → ticket issued.

## 9. Payments and UPI IDs

- No payment gateway. Payment is **UPI to the owner's UPI IDs**, verified by staff from the screenshot + UTR.
- **Multiple UPI IDs** managed by admin; each can be **locked**. Locked IDs can only be changed by the
  admin; the admin can grant a trusted employee "may edit UPI IDs".
- **Rotation**: each new pay request uses the next active UPI ID in turn so they receive payments evenly.
- **Fraud guards**: a UTR can be used once only; a screenshot identical to an earlier one is flagged; the
  amount and booking code are in the QR so payments match bookings.
- **Unpaid holds expire** (default 20 minutes).

## 10. Chat

- Simple and fast, **not live sockets**: messages are fetched every few seconds while a chat is open
  (conversations are short, 3–6 messages). Unread badges on dashboards.
- Threads: customer ↔ ticket team (per ticket), customer ↔ agent (per enquiry), agent ↔ conductor
  (per bus/trip).
- Text, the pay QR card, and **image uploads only for payment screenshots**, under **10 MB** each.

## 11. Agents (`/agent`)

- **Registration**: full details including location/city (the owner will supply the remaining fields),
  phone mandatory. Phone **OTP verification** is built in and switched on once Fast2SMS is connected;
  until then the admin verifies by calling before approval.
- After admin approval: see trips with seats filled/free, **conductor phone numbers**, claim enquiries,
  chat with conductors, send payment screenshots, and get notified when a booking they referred is done.
- **Dashboard**: bookings referred, **commission earned / pending / paid**, per month. Commission rate is
  set by the admin (per agent or default), credited when a ticket is confirmed, reversed on cancellation.

## 12. Tickets, notifications

- Tickets are only ever issued by the website (never hand-made). Each ticket is a **web page with a QR**
  (ticket code, trip, stops, seats, passengers), shareable as a link.
- Sent by **SMS and/or email**; at least one is required. Email works from day one; SMS goes through a
  **Fast2SMS** adapter that stays switched off until the owner adds the key.
- In-site notifications for agents, conductors, team (new enquiry, claim, approval needed, payment to check).

## 13. Cancellations

- Customer (or staff on their behalf) **requests cancellation** from the ticket.
- Refund follows **admin-set time tiers**, redBus style, e.g. ≥ 48 h before departure 90 %, 24–48 h 50 %,
  < 24 h 10–20 %, after departure none (values are the admin's to set).
- Staff approve; refund is paid manually by UPI and recorded; seats free up; agent commission reversed.

## 14. Admin (`/admin`)

- Buses (layout editor, photos, amenities), routes and stops, schedules/trips, fares, quota seats.
- Staff accounts (conductors tied to buses, ticket team, admins); agent approvals; commission rates.
- UPI IDs (add, lock, rotation on/off, who may edit), cancellation tiers, hold time, enquiry timeouts.
- **Dashboard**: today's departures and fill %, occupancy by trip/route/day, takings by route/day/UPI ID,
  bookings by channel (agent / team / conductor), agent ranking and commissions, ticket-team response
  time and open urgent tickets, payments waiting to be checked, cancellations and refunds.
- **Reports** with date filters and CSV export.
- **Activity log**: every booking, cancellation, seat override, fare change, UPI change, approval — who and when.

## 15. Look and feel

- Same theme as Bus Radio: cream/red bus livery, the hand-painted headline face, rounded "ticket" shapes,
  bus-art details; the booking pages must feel like part of the radio, not a generic dashboard.
- Eye-catching but calm: an animated seat map (seats pop/fill, deck flip), smooth list filtering, skeleton
  loading, satisfying confirmation (ticket "printing" moment), toasts, micro-interactions on chips/buttons.
- **Bus photos** in the list and bus page (owner uploads; placeholders until then).
- Phone-first; every screen must hold up at 360–430 px wide; no sideways scroll.
- English first; Tamil later.

## 16. Constraints

- Hosting: **Hostinger Business** plan, which runs Node.js/Next.js apps, with **MySQL** included.
- Built as a **separate Next.js 16 / React 19 app** for a **subdomain** (`tickets.<domain>`; the real domain
  is decided later, so every domain/URL is configuration, never hard-coded). The radio (`busradio/`) stays the
  music site; its "Book ticket" button links to the tickets app's URL from config. The tickets app has its own
  sections (`/` search, `/account`, `/agent`, `/conductor`, `/team`, `/admin`). It reuses the radio's look:
  colour tokens, fonts, bus artwork and component styling are carried over from `busradio/` (copied into the
  tickets app, kept in sync by hand; no shared package).
- No WebSockets required. Uploads stored on the server's disk in a folder that survives deploys.
- No WhatsApp integration yet (later); no payment gateway; Fast2SMS later.
- Never push to git without the owner's explicit say-so.

## 17. Approaches considered

- A. Inside the existing Bus Radio app — one deploy, shared theme and login. Not chosen: the owner wants the
  radio to stay purely the music place.
- **B. Separate booking app on a subdomain (`tickets.<domain>`)** — **chosen by the owner**. Independent
  deploys (a booking bug can't break the radio), clean separation of the music site and the business system.
  Trade-offs accepted: the theme is copied and kept in sync, two Node apps run on Hostinger, and sign-in is
  separate from the radio (the radio has no login anyway).
- C. PHP + MySQL on standard hosting — no Node limits, but seat map, dashboards and chat would be slower to
  build well and split the stack.

## 18. Goals, non-goals, anti-goals

- **Goals**: fast, correct seat selling across agents, conductors and team; customers can see and ask without
  phoning; owner sees everything; beautiful.
- **Non-goals (now)**: online payment gateway, multi-operator marketplace, WhatsApp API, native apps,
  live sockets, Tamil UI.
- **Anti-goals**: any double booking; staff able to change locked UPI IDs; a slow or confusing booking path;
  a dashboard that looks generic and unlike Bus Radio.

## 19. Owner still to provide

- The remaining agent registration fields.
- Fast2SMS key and sender ID; the email sender address/domain.
- Bus photos; real routes, stops, fares, UPI IDs; cancellation tiers.

## 20. Left to the builder

- Database access library, auth library details, file layout, component structure, test approach, exact
  visual design within the theme, polling interval, QR/short-link implementation, how offline caching of the
  passenger list is done, how the build is phased (proposal: 1 admin setup + public search/seat map;
  2 conductor booking + locking + tickets; 3 customer login, enquiries, agents, chat; 4 ticket team, UPI
  rotation, payments; 5 cancellations, dashboards, reports, activity log).
