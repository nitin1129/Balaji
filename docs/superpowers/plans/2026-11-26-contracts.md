# Bus Radio Booking: contracts for the four parallel builders (steps 6 to 8)

Written 2026-11-26 with the data foundation (commit `busradio: data for agents, chat, payments, cancellations and reports`). Read this, the step plans (`2026-11-25-booking-step6.md`, `-step7.md`, `-step8.md`) and `lib/db/schema.ts` before you start. Where this file and a plan differ on a name, **this file wins** (the plans were written before the schema existed).

## Ground rules for everyone

- **The schema is done.** Every table and column for steps 6 to 8 is in `lib/db/schema.ts`, migrated as `drizzle/0009_agents_chat_payments_cancellations.sql`. Do not run `db:generate` for your area. If you find something missing, stop and ask; one more migration from four builders at once would collide on its number.
- **The settings keys are done** (`lib/domain/settings.ts`, `lib/server/settings.ts`). Builders add the cards that edit them, never new keys without asking.
- **One working tree, four builders.** Edit shared files with exact-string edits on your own lines only, and stage only your hunks (`git diff <file>` then `git apply --cached` of your hunk; never `git add` a shared file whole). Shared files: `components/staff/nav.ts`, `app/(staff)/admin/settings/page.tsx`, `lib/server/holds.ts`, `lib/server/dashboards.ts`, `components/staff/{TopBar,Sidebar,StaffShell}.tsx`.
- **Not ours:** another builder owns `app/(booking)/t/`, `components/booking/Ticket*`, `lib/server/{outbox,passengers,qr,tickets,enquiries}.ts`, `components/staff/requests`, `components/staff/desk`. Call their exports; do not edit them. Where your plan says to change one of them (for example `createEnquiry` taking `route`), see "Hand-offs to the tickets builder" below.
- **Tests share one test database.** Run only your own test files (`npx vitest run tests/db/agents.test.ts ...`) and never truncate tables you do not own in `beforeEach`; the full `npm test` runs once at the end.
- Money is integer paise; percents of money in basis points where a fraction is possible (commission), whole percents for refund tiers. New tables' times are DATETIME in UTC (`created_at` defaults to `CURRENT_TIMESTAMP`; the app connection is pinned to UTC). MariaDB 10.6 safe: no JSON functions in SQL, no CHECK, no generated columns, index names at most 64 characters.
- Lock order (from step 5, extended): bus → route → people → trip → enquiry → booking → seat_request → seat legs → `upi_ids` → `pay_requests` → `payment_proofs` → `cancellations` → `commission_entries`. Chat and notification rows are written after the row they belong to.
- Every function takes `database: DbOrTx = appDb` last (or `tx` when it must run inside a caller's transaction), and `now: Date = new Date()` before it where time matters.
- Git: branch `tickets`, never push, no attribution lines, one commit per plan task with the plan's message.

## Settings (all keys exist now)

| Key | Default | Range / check | Card (group) | Owner |
|---|---|---|---|---|
| `enquiryClaimMinutes` | 15 | 1 to 120 minutes | `routing` | A |
| `enquiryClaimMinutesSoon` | 5 | 1 to 60 minutes, never above `enquiryClaimMinutes` (checked in `saveSettings`) | `routing` | A |
| `agentCommissionBps` | 0 (owner to provide) | 0 to 5000 bps ("Pick a rate from 0 % to 50 %.") | `agents` | A |
| `upiRotation` | true | boolean | `payments` | C |
| `proofHoldMinutes` | 30 | 0 to 120 minutes, 0 = never extend | `payments` | C |
| `cancellationTiers` | `[{48,90},{24,50},{0,10}]`, after boarding 0 % (owner to provide) | `checkRefundTiers`: 2 to 6 tiers, whole hours 0 to 720 strictly falling, last at 0 h, percent 0 to 100; a JSON string is accepted too | `cancellation` | D |
| `emailOn` | true (sends only once the SMTP keys are set too) | boolean | `messages` | later (step 8 Task 4) |
| `smsOn` | false (owner to provide the Fast2SMS key) | boolean | `messages` | later (step 8 Task 4) |

`SETTING_GROUPS` already has `routing`, `agents`, `payments`, `cancellation`, `messages`, so `saveSettingsAction(group, input)` saves each card as it is. Exports for D: `RefundTier`, `DEFAULT_REFUND_TIERS`, `REFUND_TIER_LIMITS`, `checkRefundTiers` from `lib/domain/settings.ts` (D's `lib/domain/refunds.ts` re-exports them as `DEFAULT_TIERS` and `checkTiers`; do not write a second check). `NUMBER_LIMITS` has the four new number keys. The `cancellationTiers` card sends an array (or its JSON); `readField` in `settings-actions.ts` passes a non-string through unchanged.

Settings cards: each area writes its card as its own file, `components/staff/settings/{RoutingCard,AgentsCard}.tsx` (A), `PaymentsCard.tsx` (C), `CancellationCard.tsx` (D), and adds one line to `app/(staff)/admin/settings/page.tsx` (stage only that line). Follow the `SettingsCard` / `EditCard` pattern in `SettingsCards.tsx`, with the one-line effect sentence.

## Nav keys

Add to the `NavKey` union only the keys below that you own; give an item an `href` only when its page exists.

| Key | Section, href | Owner | Badge from `navBadges` |
|---|---|---|---|
| `agents` (exists) | admin `/admin/agents` (drop the `Later` tag) | A | agents waiting for approval |
| `queue` (exists) | admin `/admin/queue`, team `/team/queue` (drop `Soon`) | A | admin: unclaimed urgent + team-queue; team: unclaimed in the team queue |
| `home` (exists) | agent `/agent` (replaces `my-bookings`) | A | agent: new for his cities |
| `trips` (exists) | agent `/agent/trips` | A | none |
| `chats` (new) | conductor `/conductor/chats` | B | unread chat messages (conductor, agent: on `home`, team: on `queue` added by B in `navBadges`) |
| `upi` (exists) | admin `/admin/upi` with `also: ['/admin/payments']`; team `/team/upi`, conductor `/conductor/upi` only with `can_edit_upi` | C | none |
| `payments` (new) | team `/team/payments`, conductor `/conductor/payments` | C | proofs waiting |
| `commission` (new) | agent `/agent/commission` | C | none |
| `reports` (exists) | admin `/admin/reports` (drop `Later`) | D | none |
| `activity` (new) | admin `/admin/activity` (Money group) | D | none |
| `bookings` (exists) | Cancellations tab on the Bookings page | D | cancellations requested (admin, team) |

`navBadges` lives in B's `lib/server/notifications.ts`; it calls one count function per area (below), so each area writes its own count and B only imports it.

## Area A: agents, enquiry routing, the team queue (step 6 Tasks 1 and 2)

**Tables it writes:** `agent_profiles` (all), `users` rows with `role='agent'` (sign-up, status, `session_version`), `enquiries.route`, `.team_at`, `.claimed_by`, `.claimed_at`, `.notified_team_at`, `enquiry_events` (`claimed`, `taken_back`, `to_team`).

**Modules:** `lib/domain/queue.ts`, `lib/server/agents.ts`, `lib/server/agent-actions.ts`, `lib/server/enquiry-queue.ts` (routing-aware queue and claims; not `enquiries.ts`), `lib/server/enquiry-queue-actions.ts`.

```ts
// lib/server/agents.ts
type AgentSignupInput = { name: string; phone: string; email?: string; password: string; city: string; businessName?: string; address?: string };
signUpAgent(input: AgentSignupInput, database?): Promise<number>               // throws SignupError (lib/server/users.ts)
type AgentRow = { id: number; name: string; phone: string; email: string | null; city: string; businessName: string | null; status: 'pending' | 'active' | 'disabled'; commissionBps: number | null; verifiedByCall: boolean; createdAt: Date; approvedAt: Date | null; referred: number };
listAgents(filter: { status?: AgentRow['status']; q?: string }, database?): Promise<AgentRow[]>
getAgent(id: number, database?): Promise<AgentRow | null>
approveAgent(id: number, input: { verifiedByCall: boolean }, actorId: number, database?): Promise<void>
setAgentStatus(id: number, status: 'active' | 'disabled', actorId: number, database?): Promise<void>
setAgentCommission(id: number, bps: number | null, actorId: number, database?): Promise<void>
agentRate(agentId: number, database?): Promise<number>                         // own bps, else agentCommissionBps (C uses it)
agentsForCities(cities: string[], database?): Promise<{ id: number; name: string }[]>
tidyCity(raw: string): string                                                  // "  trichy " -> "Trichy"
loginBlock(identifier: string, password: string, database?): Promise<{ kind: 'pending' | 'disabled'; phone: string } | null>   // lives in lib/server/users.ts
tripsForAgents(istDate: string, now?, database?): Promise<{ tripId: number; departAt: Date; routeName: string; busCode: string; free: number; booked: number; conductor: { name: string; phone: string } | null }[]>
pendingAgentCount(database?): Promise<number>                                  // for navBadges

// lib/domain/queue.ts
teamAt(createdAt: Date, boardAt: Date, s: { enquiryClaimMinutes: number; enquiryClaimMinutesSoon: number }): Date
isUrgent(boardAt: Date, now: Date): boolean
routeFor(hasAgents: boolean, asked: 'agents' | 'team'): 'agents' | 'team'
queueOrder(a: QueueItem, b: QueueItem): number

// lib/server/enquiry-queue.ts
type QueueItem = { id: number; ...step 5 fields; route: 'agents' | 'team'; teamAt: Date; urgent: boolean; handler: { id: number; name: string; role: 'agent' | 'team' | 'admin' } | null };
routingFor(tripId: number, fromSeq: number, toSeq: number, asked: 'agents' | 'team', now: Date, tx): Promise<{ route: 'agents' | 'team'; teamAt: Date; agentIds: number[] }>   // createEnquiry calls this (hand-off)
listQueue(viewer: SessionUser, now?, database?): Promise<QueueItem[]>
claimEnquiry(id: number, actor: SessionUser, now?, database?): Promise<void>  // "Our team has taken this one"
agentInbox(agent: SessionUser, now?, database?): Promise<{ open: QueueItem[]; mine: QueueItem[] }>
agentAsks(conductor: SessionUser, now?, database?): Promise<QueueItem[]>
takeBack(id: number, actor: SessionUser, now?, database?): Promise<void>
enquiryOwner(enquiryId: number, database?): Promise<{ side: 'agent' | 'team'; agentId: number | null; conductorId: number | null; customerId: number }>   // B's thread access uses it
sweepToTeam(now: Date, tx): Promise<{ enquiryId: number }[]>                   // stamps notified_team_at; B's notify is called by the sweep
queueCounts(viewer: SessionUser, now?, database?): Promise<{ queue: number; agentNew: number }>   // for navBadges
```

Pages: `app/(booking)/signup/agent/*`, `app/(staff)/agent/{layout,page}.tsx`, `agent/trips`, `agent/enquiries/[id]`, `admin/agents/{page,[id]/page}.tsx`, `admin/queue/{page,[id]/page}.tsx`, `team/queue/{page,[id]/page}.tsx`, the "Agent asks" section as its own component `components/staff/queue/AgentAsks.tsx` (the conductor requests page imports it; `components/staff/requests` is not ours, so mount it with one line in `app/(staff)/conductor/requests/page.tsx`). Components in `components/staff/agents/*` and `components/staff/queue/*`. Settings cards `RoutingCard`, `AgentsCard`.

## Area B: chat and notifications (step 6 Tasks 3 and 4)

**Tables it writes:** `chat_threads`, `chat_messages`, `chat_reads`, `notifications`, `seat_requests.notified_at` (escalation notice once).

**Modules:** `lib/domain/chat.ts`, `lib/server/chat.ts`, `lib/server/chat-actions.ts`, `lib/server/notifications.ts`, `lib/server/uploads.ts` (the `payments` folder becomes `private/payments`; only B edits it), `app/api/chat/[threadId]/route.ts`, `app/api/badges/route.ts`, `app/api/notifications/route.ts`, `app/files/payments/[...path]/route.ts`.

```ts
// lib/domain/chat.ts
SUGGESTED_QUESTIONS: string[]; MAX_MESSAGE = 1000; POLL_MS = { open: 4000, hidden: 20000 }; BADGE_POLL_MS = 30000
type ThreadKind = 'customer' | 'conductor'
cleanMessage(raw: unknown): { ok: true; body: string } | { ok: false; error: string }

// lib/server/chat.ts
type ChatMessage = { id: number; at: Date; author: { id: number | null; name: string; side: 'customer' | 'agent' | 'team' | 'conductor' | 'admin' | 'system' }; kind: 'text' | 'image' | 'pay' | 'system'; body: string | null; imageUrl: string | null; duplicate: boolean; payRequestId: number | null }
openThread(enquiryId: number, kind: ThreadKind, viewer: SessionUser, database?): Promise<{ threadId: number } | null>
canUseThread(threadId: number, viewer: SessionUser, database?): Promise<'write' | 'read' | null>
postText(threadId: number, body: string, viewer: SessionUser, now?, database?): Promise<ChatMessage>
postScreenshot(threadId: number, file: File, viewer: SessionUser, now?, database?): Promise<ChatMessage>
postSystem(enquiryId: number, kind: ThreadKind, body: string, tx): Promise<void>
postPay(enquiryId: number, payRequestId: number, by: number, tx): Promise<number>     // a `pay` message in the customer thread; C calls it
messagesAfter(threadId: number, afterId: number, viewer: SessionUser, database?): Promise<ChatMessage[] | null>
markRead(threadId: number, viewer: SessionUser, lastId: number, database?): Promise<void>
unreadByThread(viewer: SessionUser, database?): Promise<Map<number, number>>
unreadTotal(viewer: SessionUser, database?): Promise<number>
onScreenshot: ((m: { id: number; threadId: number; enquiryId: number; path: string; sha256: string; by: number }, tx) => Promise<void>)[]   // C pushes its hook
conductorThreads(viewer: SessionUser, database?): Promise<{ threadId: number; enquiryId: number; agent: string; lastAt: Date | null; unread: number }[]>

// lib/server/notifications.ts
type NoticeKind = 'enquiry_new' | 'enquiry_to_team' | 'request_new' | 'request_escalated' | 'agent_signup' | 'chat_message' | 'booking_referred' | 'payment_to_check' | 'cancellation_request'
notify(to: { userIds: number[] } | { roles: ('team' | 'admin')[] }, n: { kind: NoticeKind; text: string; href: string; actorId?: number }, tx): Promise<void>   // active accounts only, never the actor
listNotices(viewer: SessionUser, limit?: number, database?): Promise<{ items: { id: number; kind: NoticeKind; text: string; href: string; at: Date; read: boolean }[]; unread: number }>
markNoticesRead(viewer: SessionUser, ids: number[] | 'all', database?): Promise<void>
navBadges(viewer: SessionUser, now?, database?): Promise<Partial<Record<NavKey, number>>>   // imports A's queueCounts/pendingAgentCount, C's proofsWaitingCount, D's cancellationsWaitingCount
sweepNotices(now: Date, tx): Promise<void>                                     // escalations once (seat_requests.notified_at) and A's sweepToTeam
```

Notify call sites outside B's files are written by the owner of that file, calling B's `notify` (A: `enquiry_new`, `agent_signup`; C: `payment_to_check`, `booking_referred`; D: `cancellation_request`). Until B lands, those calls are the only cross-area import: write them against the signature above. UI: `components/chat/*`, `styles/chat.css`, `components/staff/{Bell,NavBadge}.tsx`, the edits to `TopBar`, `Sidebar`, `StaffShell` and `components/booking/BookingHeader.tsx`. B mounts `ChatPanel` on A's enquiry pages by one line each, and on `/account/enquiries/[id]`; the conductor pages `/conductor/chats` and `/conductor/chats/[id]` are B's.

## Area C: UPI, payments, commission (step 7)

**Tables it writes:** `upi_ids`, `pay_requests`, `payment_proofs`, `bookings.paid_upi_id`, `bookings.hold_extended_at`, `bookings.hold_expires_at` (the screenshot extension only), `commission_entries`, `commission_payouts`. Reads `users.can_edit_upi` (the grant; the Staff page toggle for it is C's, one field in the staff form).

**Modules:** `lib/domain/upi.ts`, `lib/server/upi.ts`, `lib/server/upi-actions.ts`, `lib/server/pay.ts`, `lib/server/pay-actions.ts`, `lib/server/payments.ts`, `lib/server/payment-actions.ts`, `lib/server/commission.ts`, `lib/server/commission-actions.ts`.

```ts
// lib/domain/upi.ts
isVpa(s: string): boolean
upiUri(p: { vpa: string; payee: string; amountPaise: number; note: string }): string
payCode(): string                                                              // 8 chars, booking-code alphabet

// lib/server/upi.ts
type UpiIdRow = { id: number; vpa: string; payee: string; label: string | null; isActive: boolean; isLocked: boolean; sort: number; lastUsedAt: Date | null; requests: number; takingsPaise: number }
listUpiIds(database?): Promise<UpiIdRow[]>
mayEditUpi(actor: SessionUser, database?): Promise<boolean>
saveUpiId(input: { id?: number; vpa: string; payee: string; label?: string }, actor: SessionUser, database?): Promise<number>
setUpiFlags(id: number, flags: { isActive?: boolean; isLocked?: boolean }, actor: SessionUser, database?): Promise<void>
moveUpiId(id: number, direction: 'up' | 'down', actor: SessionUser, database?): Promise<void>
nextUpiId(tx, now: Date): Promise<{ id: number; vpa: string; payee: string } | null>

// lib/server/pay.ts
createPayRequest(bookingId: number, actor: SessionUser, now?, database?): Promise<{ id: number; code: string; url: string; uri: string; amountPaise: number; vpa: string; payee: string; expiresAt: Date }>
type PayView = { code: string; bookingCode: string; amountPaise: number; vpa: string; payee: string; uri: string; qr: string; expiresAt: Date; state: 'open' | 'paid' | 'expired' | 'replaced' }
getPayRequest(code: string, now?, database?): Promise<PayView | null>
expirePayRequests(now: Date, tx): Promise<number>                              // called from sweepExpired (one line in holds.ts)

// lib/server/payments.ts
type ProofRow = { id: number; bookingId: number; bookingCode: string; amountPaise: number; upi: { vpa: string; payee: string } | null; tripLine: string; customer: { name: string; phone: string }; imageUrl: string; uploadedAt: Date; holdEndsAt: Date | null; duplicateOf: { bookingCode: string } | null; seatsLost: string[] }
paymentsToCheck(viewer: SessionUser, now?, database?): Promise<ProofRow[]>
proofsWaitingCount(viewer: SessionUser, database?): Promise<number>            // for navBadges
confirmPayment(proofId: number, input: { utr: string; duplicateChecked?: boolean }, actor: SessionUser, now?, database?): Promise<{ code: string; ticketToken: string }>
rejectPayment(proofId: number, reason: string, actor: SessionUser, now?, database?): Promise<void>
proofFromScreenshot(m: Parameters<typeof onScreenshot[number]>[0], tx): Promise<void>   // pushed onto B's onScreenshot

// lib/server/commission.ts
earnCommission(bookingId: number, now: Date, tx): Promise<number>               // pushed onto holds.ts onConfirmed
reverseCommission(bookingId: number, actorId: number, now: Date, tx): Promise<number>   // D calls it on approve
type CommissionSummary = { earnedPaise: number; pendingPaise: number; paidPaise: number; months: { month: string; bookings: number; earnedPaise: number; reversedPaise: number; paidPaise: number }[]; entries: { at: Date; bookingCode: string; kind: 'earned' | 'reversed'; amountPaise: number; paid: boolean }[] }
commissionSummary(agentId: number, database?): Promise<CommissionSummary>
pendingByAgent(database?): Promise<Map<number, number>>                        // the admin Agents list column
payOut(agentId: number, input: { utr?: string; note?: string }, actorId: number, now?, database?): Promise<{ payoutId: number; amountPaise: number }>
```

`holds.ts` edits by C (stage only these): `confirmBooking` records `paid_upi_id` from the latest open pay request and marks it `paid`; `sweepExpired` calls `expirePayRequests`; `onConfirmed.push(earnCommission)` at module load in `commission.ts` (not in holds.ts). Pages: `/admin/upi`, `/team/upi`, `/conductor/upi`, `/admin/payments`, `/team/payments`, `/conductor/payments`, `/agent/commission`, `app/(booking)/p/[code]/page.tsx`; the Commission card on A's `/admin/agents/[id]` is C's component `components/staff/agents/CommissionCard.tsx`, mounted by one line. The Pay button is C's `components/staff/pay/PayButton.tsx` (not under `components/staff/desk`, which is not ours); the desk mounts it after the tickets builder is done. `scripts/seed-demo.ts`: C adds the two sample UPI IDs. Settings card `PaymentsCard`.

## Area D: cancellations, reports, the activity page (step 8 Tasks 1 and 2)

**Tables it writes:** `cancellations`; `bookings.status = 'cancelled'` and seat legs (through `removeLegs`) on approve; `booking_events` (`cancel_requested`, `cancelled`, `refunded`). Reads everything for reports; writes nothing there. `activity_log` has the new index `(user_id, action, created_at)` for the activity filters.

**Modules:** `lib/domain/refunds.ts`, `lib/domain/csv.ts`, `lib/domain/reports.ts`, `lib/server/cancellations.ts`, `lib/server/cancellation-actions.ts`, `lib/server/reports.ts`, `lib/server/activity-log.ts`, `app/(staff)/admin/reports/export/route.ts`.

```ts
// lib/domain/refunds.ts
export { type RefundTier, DEFAULT_REFUND_TIERS as DEFAULT_TIERS, checkRefundTiers as checkTiers } from './settings'
refundFor(totalPaise: number, boardAt: Date, at: Date, tiers: RefundTier[]): { percent: number; refundPaise: number; hoursBefore: number }   // refund rounded down to the rupee; after boarding 0 %

// lib/server/cancellations.ts
cancellationPreview(bookingId: number, viewer: SessionUser, now?, database?): Promise<{ percent: number; refundPaise: number; hoursBefore: number; allowed: boolean; why: string | null }>
requestCancellation(bookingId: number, reason: string | null, actor: SessionUser, now?, database?): Promise<{ id: number; percent: number; refundPaise: number }>
approveCancellation(id: number, input: { refundPaise?: number; note?: string }, actor: SessionUser, now?, database?): Promise<void>   // calls C's reverseCommission in the same transaction
declineCancellation(id: number, reason: string, actor: SessionUser, now?, database?): Promise<void>
recordRefund(id: number, input: { utr?: string; note?: string }, actor: SessionUser, now?, database?): Promise<void>
listCancellations(filter: { status?: 'requested' | 'approved' | 'declined' | 'refunded' }, viewer: SessionUser, database?): Promise<CancellationRow[]>
cancellationsWaitingCount(viewer: SessionUser, database?): Promise<number>     // for navBadges (requested + approved not refunded)
bookingCancellation(bookingId: number, database?): Promise<{ status: string; percent: number; refundPaise: number; refundedAt: Date | null } | null>   // the ticket page's CANCELLED stamp and refund line (the tickets builder mounts it)

// lib/domain/reports.ts, lib/domain/csv.ts
type Range = { from: string; to: string }; rangeFor(preset, now): Range; checkRange(input): { ok: true; range: Range } | { ok: false; error: string }
csvCell(v: unknown): string; toCsv(header: string[], rows: unknown[][]): string

// lib/server/reports.ts
takingsReport(range, database?); occupancyReport(range, database?); channelReport(range, database?); agentRanking(range, database?); teamResponse(range, database?); cancellationsReport(range, database?)   // shapes as in step 8 Task 2

// lib/server/activity-log.ts
listActivity(filter: { userId?: number; action?: string; from?: string; to?: string; page?: number }, database?): Promise<{ items: ThingActivity[]; more: boolean }>   // wording from overview.ts recentActivity
```

Data notes for D: takings by `bookings.confirmed_at`; by UPI via `bookings.paid_upi_id` (null = "Marked paid by staff"); refunds by `cancellations.refunded_at` (`refund_paise`); the quoted figure stays in `quoted_paise`. Team response uses `enquiries.team_at` (or `created_at` for `route='team'`) to the first of `enquiries.claimed_at` by staff or the first staff `chat_messages` row. Agent ranking commission from `commission_entries`. UI: `components/booking/CancelBooking.tsx`, `components/staff/bookings/{CancelSheet,CancellationsTab}.tsx`, `components/staff/reports/*`, `styles/staff/reports.css`, `/admin/reports`, `/admin/activity`. Settings card `CancellationCard`.

## Not in A to D (left for the pass after them)

- `lib/server/dashboards.ts` stubs (`loadPaymentsToCheck`, `loadCancellations`, `loadAgentRanking`, `loadChatsWaiting`) are wired to C, D, D and B's functions in one integration pass after the four land; nobody edits `dashboards.ts` now.
- Step 8 Task 4 (the `messages` card, email and SMS senders, `outbox.next_try_at` backoff in `outbox.ts`, OTP on `otp_codes`) and Task 5 (`signin_attempts` limits, headers, error pages, TIMESTAMP to DATETIME for the older tables, runbook). Their tables and keys exist already.

## Hand-offs to the tickets builder (files we must not edit)

- `lib/server/enquiries.ts` `createEnquiry`: must call A's `routingFor(...)` inside its transaction and write `route` and `team_at`, then B's `notify` for `enquiry_new`. Until then new enquiries get `route='agents'` and `team_at = now` (the column default), so they land straight in the team queue: safe, never lost.
- `components/staff/desk`: mounting C's `PayButton`.
- `app/(booking)/t/[token]`: D's CANCELLED stamp and refund line from `bookingCancellation`.
