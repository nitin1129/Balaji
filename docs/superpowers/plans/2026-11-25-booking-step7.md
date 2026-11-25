# Bus Radio Booking, Step 7 (UPI and payments) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Staff press Pay on a held booking and the customer gets a UPI QR and a short pay link for the next UPI ID in rotation, with the amount and the booking code filled in; the customer's screenshot lands in a "payments to check" queue where staff enter the UTR and confirm, which issues the ticket; unpaid holds expire; agents earn commission on confirmed bookings they referred, reversed on cancellation and paid out by the admin.

**Architecture:** Same app and patterns. Pure rules in `lib/domain/upi.ts`; `lib/server/{upi,pay,payments,commission}.ts`; Pay posts a `pay` message into the enquiry's customer thread (step 6 chat); `/p/[code]` is a public page in `(booking)`; confirming a payment calls step 5 `confirmBooking`, whose `onConfirmed` hooks queue the ticket messages and (new) earn commission. QR SVGs from step 5 `qrSvg`.

**Tech Stack:** unchanged.

**Spec:** `busradio/docs/superpowers/specs/2026-11-20-booking-design.md` §2 ("may edit UPI IDs" grant), §3 (money decisions: staff mark paid; commission ledger earned → paid), §8 (Pay button, QR, short link), §9 (UPI IDs, rotation, fraud guards, unpaid holds expire), §11 (commission dashboard), §14 (UPI IDs); step 5 and 6 plans for the names reused.

## Decisions

- **UPI IDs:** `vpa` (checked `name@handle`, lower-cased), payee name (shown in the UPI app), optional label, active, locked, sort. Admin can do everything; a staff account with `can_edit_upi` (team or conductor) can add IDs and edit or switch off unlocked ones, never lock, unlock or touch a locked one (spec). The page is `/admin/upi`; a granted team member or conductor gets the same page at `/team/upi` or `/conductor/upi` (builder's call). An ID with pay requests is never deleted, only switched off (builder's call: history and reports keep it).
- **Rotation:** `nextUpiId` picks the active ID used least recently (`last_used_at`, then id) under `FOR UPDATE`, so two Pay presses at once get different IDs; with rotation off (admin setting `upiRotation`, default on) it picks the first active ID by sort (builder's call). No active ID → Pay is refused "Add a UPI ID first" with a link for admins.
- **Pay request:** amount = the booking total; note `tn` = the booking code; expires with the hold; short code 8 characters from the booking-code alphabet; link `${APP_URL}/p/<code>`. `/p/[code]` is a page, not a bare 302 (builder's call: WhatsApp and other in-app browsers drop redirects to `upi://`): it tries the `upi://pay?pa=…&pn=…&am=1250.00&cu=INR&tn=BR-7K4Q2M` link once on load on phones, shows a big "Pay ₹1,250 in your UPI app" button, the QR, the UPI ID with Copy, the code and the time left; expired or paid → says so, with no link.
- **Who presses Pay:** team, admin and the trip's conductor, on held bookings (agents never; spec §3). Pressing Pay again makes a new request on the next ID and marks the older one replaced (builder's call). Walk-in bookings without an enquiry show the QR and link on the booking page to show or send by hand.
- **UTR:** exactly 12 digits (step 5 `cleanUtr`); used once across all bookings (`bookings.utr` unique, and checked against waiting proofs) (spec).
- **Duplicate screenshots:** flagged when the SHA-256 matches any earlier screenshot (step 6 stores it). A flagged proof can be confirmed only after the checker ticks "I compared it with BR-… and it is a different payment", which is logged (builder's call).
- **Proofs:** a screenshot posted in a thread whose enquiry has a held booking becomes a `payment_proofs` row (`waiting`) and moves the enquiry to `payment_check`; the hold is extended once to at least 30 minutes from the upload so a payer is not lost while staff check (builder's call). Reject needs a reason and posts it to the customer.
- **Payments to check:** `/admin/payments`, `/team/payments` (all), `/conductor/payments` (his trips) (builder's call: agent-sourced payments reach the conductor); oldest first, hold time left shown.
- **Commission:** rate snapshot at confirm (agent's `commission_bps`, else the default setting), on the booking total, rounded down to the paisa; one `earned` entry per confirmed booking with an agent; cancellation adds a `reversed` entry for the full earned amount whatever the refund tier (builder's call); payout pays every unpaid entry up to now in one record (net; refused when the net is ₹0 or less; a reversal after payout carries into the next payout as a negative) (builder's call).
- **Owner to provide:** the real UPI IDs and payee names. Safe default: none seeded in production; `npm run seed:demo` adds two sample IDs (`busradio.demo1@upi`, `busradio.demo2@upi`) for dev only.

## Global Constraints

- Everything from steps 1 to 6 (see `2026-11-25-booking-step5.md`), including the lock order with `upi_ids` and `pay_requests` after the booking row, and `commission_entries` last.
- The amount, VPA and note in every QR and link come from the server's booking row, never from the client; amounts formatted as rupees with two decimals in the URI (`am=1250.00`).
- Screenshots and UTRs are never written to logs; `logActivity` records ids and the last 4 digits of a UTR only.
- Before UI: `impeccable:impeccable` (product for staff, brand for `/p/[code]`), `frontend-design:frontend-design`, `interfaces:better-ui`, plus each task's list.
- Git: branch `tickets`, stage only the task's paths, never push, no attribution.

## Review Focus

- A conductor with "may edit UPI IDs" tries to edit, unlock or switch off a locked ID (also by posting the action directly): refused, nothing changes → Task 1 test.
- Two Pay presses at the same moment on two bookings with two active IDs: each gets a different ID → Task 2 test.
- The same UTR typed for a second booking, with spaces or dashes: refused naming the first booking → Task 3 test.
- A hold expires while the customer's screenshot waits, and another person takes the seat: confirm is refused with the seat named, the proof stays waiting with a "Seats lost" banner, and nothing is charged twice → Task 3 test.
- A booking with an agent is confirmed, cancelled (step 8 calls `reverseCommission`) after a payout: the agent's pending balance goes negative and the next payout nets it → Task 4 test.

---

### Task 1: UPI IDs

**Files:** migration `drizzle/0012_*` (`upi_ids`: id, vpa varchar(100) unique, payee varchar(100), label null, is_active, is_locked, sort, last_used_at null, created_by, created_at), `lib/db/schema.ts`, `lib/domain/upi.ts`, `lib/server/upi.ts`, `lib/server/upi-actions.ts`, `lib/server/settings.ts` (`upiRotation`), `components/staff/upi/{UpiList,UpiForm,LockSwitch}.tsx`, pages `app/(staff)/admin/upi/page.tsx`, `team/upi/page.tsx`, `conductor/upi/page.tsx` (both `notFound()` without the grant), `components/staff/nav.ts` (admin UPI & payments live, at `/admin/upi`, `also: ['/admin/payments']`; granted staff get the item), `scripts/seed-demo.ts`, tests `tests/domain/upi.test.ts`, `tests/db/upi.test.ts`.

**Interfaces — Produces:** `isVpa(s: string): boolean`; `upiUri(p: { vpa: string; payee: string; amountPaise: number; note: string }): string`; `type UpiIdRow = { id; vpa; payee; label: string | null; isActive: boolean; isLocked: boolean; sort: number; lastUsedAt: Date | null; requests: number; takingsPaise: number }`; `listUpiIds(database?): Promise<UpiIdRow[]>`; `mayEditUpi(actor: SessionUser, database?): Promise<boolean>` (admin, or `can_edit_upi`); `saveUpiId(input: { id?: number; vpa: string; payee: string; label?: string }, actor, database?): Promise<number>`; `setUpiFlags(id, flags: { isActive?: boolean; isLocked?: boolean }, actor, database?)`; `moveUpiId(id, direction: 'up' | 'down', actor, database?)`; `nextUpiId(tx, now: Date): Promise<{ id: number; vpa: string; payee: string } | null>`.

- [ ] **Step 1: Failing tests.** `isVpa`: `owner@okaxis` yes, `owner@`, `@ybl`, `a b@upi` no; `upiUri` encodes `pn` ("Bus Radio Travels" → `Bus%20Radio%20Travels`), `am=1250.00`, `cu=INR`, `tn=BR-7K4Q2M`; save, duplicate VPA in another case refused; team without the grant refused; with the grant: add ok, edit unlocked ok, edit locked refused "Only the admin can change a locked UPI ID", lock refused; admin locks and unlocks (logged `lock_upi`); `nextUpiId` cycles A, B, A; switched-off IDs skipped; rotation off → always the first; none active → null.
- [ ] **Step 2:** Run, FAIL.
- [ ] **Step 3:** Invoke `impeccable:impeccable`, `frontend-design:frontend-design`, `interfaces:better-ui`, `interaction-design:form-design`. List with the VPA in mono, payee, uses and takings, active switch, lock (padlock icon with text "Locked"), reorder; "Rotation" switch with a sentence ("Each new pay request uses the next active ID"); who may edit (link to Staff with the grant explained). Settings page: Payments card mirrors the rotation switch.
- [ ] **Step 4:** Tests, tsc, build; manual 1440 and 390.
- [ ] **Step 5: Commit** `busradio: UPI IDs with locks and rotation`.

### Task 2: The Pay button, QR and short pay link

**Files:** migration `drizzle/0013_*` (`pay_requests`: id, booking_id, upi_id, vpa, payee, amount_paise, code char(8) unique, status enum(open, replaced, paid, expired), created_by, created_at, expires_at; index (booking_id)), `lib/server/pay.ts`, `lib/server/pay-actions.ts`, `lib/server/chat.ts` (`pay` messages render a card), `components/chat/PayCard.tsx`, `components/staff/desk/PayButton.tsx` (desk, booking detail, chat composer for staff), `app/(booking)/p/[code]/page.tsx`, `components/booking/PayPage.tsx`, `styles/booking/pay.css`, `lib/server/holds.ts` (`sweepExpired` expires open requests with their hold), tests `tests/db/pay.test.ts`.

**Interfaces:**
- Consumes: Task 1 `nextUpiId`, `upiUri`; step 5 `qrSvg`, booking rows; step 6 `postSystem`, chat `pay` kind.
- Produces: `createPayRequest(bookingId: number, actor: SessionUser, now?, database?): Promise<{ id: number; code: string; url: string; uri: string; amountPaise: number; vpa: string; payee: string; expiresAt: Date }>`; `type PayView = { code: string; bookingCode: string; amountPaise: number; vpa: string; payee: string; uri: string; qr: string; expiresAt: Date; state: 'open' | 'paid' | 'expired' | 'replaced' }`; `getPayRequest(code: string, now?, database?): Promise<PayView | null>`.

- [ ] **Step 1: Failing tests.** Pay on a held booking → request with the booking total and code, next ID, `expires_at` = hold expiry, a `pay` message in the customer thread; Pay again → the first `replaced`, the second on the next ID; Pay on a confirmed, expired or released booking refused; an agent refused (`requireRole`); a conductor of another trip refused; two simultaneous Pay presses on two bookings get different IDs (two connections); `getPayRequest` for an expired hold → `state: 'expired'` and the page shows no link; unknown code → null.
- [ ] **Step 2:** Run, FAIL.
- [ ] **Step 3:** Invoke `impeccable:impeccable` (brand for the pay page and the chat card), `frontend-design:frontend-design`, `interfaces:better-ui`, `interaction-design:feedback-patterns`. Pay card in chat: amount large, code, QR, "Open UPI app" button, UPI ID with Copy, time left; the pay page as decided, with "After paying, send the screenshot in the chat" and a link back to the enquiry for a signed-in customer.
- [ ] **Step 4:** Tests, tsc, build; manual at 390 on an Android browser or emulator if available (the UPI intent opens a UPI app), else check the link format.
- [ ] **Step 5: Commit** `busradio: Pay button with UPI QR and pay link`.

### Task 3: Payments to check and confirming

**Files:** migration `drizzle/0014_*` (`payment_proofs`: id, booking_id, message_id, path, sha256, uploaded_by, utr null, status enum(waiting, confirmed, rejected), checked_by null, checked_at null, reason null, duplicate_ok bool, created_at; index (status, created_at), (booking_id); `bookings.paid_upi_id` null), `lib/server/payments.ts`, `lib/server/payment-actions.ts`, `lib/server/chat.ts` (register the `onScreenshot` hook), `lib/server/holds.ts` (`confirmBooking` records `paid_upi_id` from the latest pay request; sweep marks `paid` requests), `components/staff/payments/{PaymentsQueue,ProofCard,ConfirmSheet}.tsx`, pages `app/(staff)/admin/payments/page.tsx`, `team/payments/page.tsx`, `conductor/payments/page.tsx`, nav (Payments to check for team and conductor, with badge), `lib/server/notifications.ts` call (`payment_to_check` to the enquiry's handler, or team and admins), tests `tests/db/payments.test.ts`.

**Interfaces:**
- Consumes: step 5 `confirmBooking`, `cleanUtr`; step 6 `onScreenshot`, `postSystem`, `notify`; Task 2 pay requests.
- Produces: `type ProofRow = { id; bookingId; bookingCode; amountPaise; upi: { vpa; payee } | null; tripLine: string; customer: { name; phone }; imageUrl: string; uploadedAt: Date; holdEndsAt: Date | null; duplicateOf: { bookingCode: string } | null; seatsLost: string[] }`; `paymentsToCheck(viewer: SessionUser, now?, database?): Promise<ProofRow[]>`; `confirmPayment(proofId: number, input: { utr: string; duplicateChecked?: boolean }, actor: SessionUser, now?, database?): Promise<{ code: string; ticketToken: string }>`; `rejectPayment(proofId: number, reason: string, actor: SessionUser, now?, database?): Promise<void>`.

- [ ] **Step 1: Failing tests.** A customer screenshot on an enquiry with a held booking → proof `waiting`, enquiry `payment_check`, hold extended to now + 30 min when shorter, notification; no held booking → no proof (just a message); confirm with a good UTR → booking confirmed with `utr` and `paid_upi_id`, pay request `paid`, proof `confirmed`, enquiry `ticketed`, ticket messages queued, system line "Payment received. Your ticket: …"; UTR `4123-4567-8901` normalised; reused UTR refused naming the other booking; flagged duplicate without the tick refused, with it ok and logged; seats retaken after expiry → refused, proof stays `waiting` with `seatsLost`; reject without a reason refused, with one → proof `rejected`, enquiry back to `seats_held`, the reason posted; a conductor sees only his trips' proofs.
- [ ] **Step 2:** Run, FAIL.
- [ ] **Step 3:** Invoke `impeccable:impeccable`, `frontend-design:frontend-design`, `interfaces:better-ui`, `interaction-design:form-design`, `interaction-design:feedback-patterns`. Queue cards: screenshot thumbnail (tap to zoom), expected amount and UPI ID beside it to compare, code, time left on the hold, flags ("Same screenshot as BR-…", "Seats lost"); confirm sheet with the UTR field (numeric keypad, grouped as typed), the duplicate tick when flagged, Confirm and Reject (reason chips: "Amount does not match", "Screenshot unclear", "Payment not received" plus free text).
- [ ] **Step 4:** Tests, tsc, build; manual end to end at 390: customer enquiry → team holds → Pay → customer uploads → team confirms → customer sees the ticket.
- [ ] **Step 5: Commit** `busradio: payments to check, confirming issues the ticket`.

### Task 4: The agent commission ledger

**Files:** migration `drizzle/0015_*` (`commission_entries`: id, agent_id, booking_id, kind enum(earned, reversed), bps, amount_paise (signed), payout_id null, created_at; unique (booking_id, kind); index (agent_id, payout_id); `commission_payouts`: id, agent_id, amount_paise, utr null, note null, paid_by, created_at), `lib/server/commission.ts`, `lib/server/commission-actions.ts`, `lib/server/holds.ts` (register `earnCommission` on `onConfirmed`), pages `app/(staff)/agent/commission/page.tsx`, `app/(staff)/admin/agents/[id]/page.tsx` (Commission card with Pay out), `admin/agents/page.tsx` (pending commission column), `components/staff/agents/{CommissionTable,PayoutSheet,MonthBars}.tsx`, agent nav (Commission), tests `tests/db/commission.test.ts`.

**Interfaces:**
- Consumes: step 5 `onConfirmed`; step 6 `agent_profiles.commission_bps`, setting `agentCommissionBps`, `notify` (`booking_referred`).
- Produces: `earnCommission(bookingId: number, now: Date, tx): Promise<number>` (0 and no row when the booking has no agent or the rate is 0); `reverseCommission(bookingId: number, actorId: number, now: Date, tx): Promise<number>` (step 8 calls it on cancel; idempotent by the unique key); `type CommissionSummary = { earnedPaise: number; pendingPaise: number; paidPaise: number; months: { month: string; bookings: number; earnedPaise: number; reversedPaise: number; paidPaise: number }[]; entries: { at: Date; bookingCode: string; kind: 'earned' | 'reversed'; amountPaise: number; paid: boolean }[] }`; `commissionSummary(agentId: number, database?): Promise<CommissionSummary>`; `payOut(agentId: number, input: { utr?: string; note?: string }, actorId: number, now?, database?): Promise<{ payoutId: number; amountPaise: number }>`.

- [ ] **Step 1: Failing tests.** 5 % on ₹1,250 → ₹62.50 (6250 paise); 3.33 % rounds down; agent rate overrides the default; rate change after confirm does not alter the entry; no agent → nothing; reverse twice → one row; payout pays all unpaid entries and marks them; net ₹0 refused; reversal after payout makes pending negative and the next payout nets it; summary months in IST; agent sees only his own page (`requireRole('agent')` and own id).
- [ ] **Step 2:** Run, FAIL.
- [ ] **Step 3:** Invoke `impeccable:impeccable`, `frontend-design:frontend-design`, `interfaces:better-ui`, `ui-design:data-visualization`, `dataviz`. Agent page: three figures (earned, waiting to be paid, paid) in tabular numerals, per-month bars, the entries list with booking codes; admin: Pay out sheet showing the net and the entries it covers, optional UTR and note.
- [ ] **Step 4:** Tests, tsc, build; manual 1440 and 390.
- [ ] **Step 5: Commit** `busradio: agent commission ledger and payouts`.
