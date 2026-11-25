# Bus Radio Booking, Step 4 close (sign-out icon, dev badge, live sidebar items) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The owner's small asks from the sidebar screenshot (2026-11-25) land before step 5: sign-out is an icon button beside the signed-in name, the Next dev badge no longer covers the sidebar, and the rule for turning greyed sidebar items live is fixed for steps 5 to 8.

**Architecture:** Two small edits to the staff shell (`components/staff/Sidebar.tsx`, `styles/staff/shell.css`) and one to `next.config.mjs`. No database change.

**Tech Stack:** unchanged (Next.js 16.4, React 19.3).

**Spec:** owner's message of 2026-11-25 ("the sign out make it like an icon next to the username instead of sign out at the bottom"); `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/devIndicators.md` (key: `devIndicators: { position: 'bottom-right' }`, values `'bottom-left' | 'bottom-right' | 'top-left' | 'top-right'`).

## Decisions

- The sign-out control is a 40 px icon button (`SignOutIcon`) at the right end of the user card, `aria-label="Sign out"`, with a visible tooltip on hover and keyboard focus (CSS, `role="tooltip"`, `aria-hidden` since the label already names it), not the `title` attribute (builder's call: `title` never shows on keyboard focus or touch).
- No confirm dialog on sign-out (builder's call: signing back in is cheap, a dialog costs every user a tap). The one exception comes in step 5 Task 4: the conductor's offline passenger cache is cleared on sign-out.
- Sidebar items go live in the step that builds their page: Bookings (step 5), Agents (step 6), UPI & payments (step 7), Reports (step 8); each of those tasks gives the item its `href` and drops its tag in `components/staff/nav.ts` and adds a `tests/nav.test.ts` case (builder's call, already the pattern in nav.ts).

## Global Constraints

- Everything from steps 1 to 4: staff design system, phone-first 360 to 430 px with no sideways scroll, 40 px touch targets, visible focus, AA contrast, reduced motion respected, no em dashes in copy.
- Before UI: `impeccable:impeccable` (product register), `interfaces:better-ui`.
- Git: branch `tickets`, stage only the task's paths, never push, no Claude or AI attribution. Commands from `busradio/`: `npm test` (about 5 minutes; never a short timeout), `npx tsc --noEmit`, `npm run build`.

## Review Focus

- The drawer (below 1024 px) still traps focus and the icon button is reachable by Tab inside it; Escape still closes → manual at 390 px.
- A long name ("Muthukrishnan Ramasubramanian") truncates with an ellipsis and never pushes the icon out of the card → manual at 1440 and 360.
- The tooltip never sits under the drawer edge or off-screen at 360 px → manual.
- `next.config.mjs` keeps every existing key (`reactStrictMode: false`, images, experimental) → Task 1 test.

---

### Task 1: Sign-out icon and the dev badge

**Files:** `components/staff/Sidebar.tsx` (the `st-user` block), `styles/staff/shell.css` (`.st-user`, new `.st-user__out` icon button and `.st-tip` tooltip, remove `.st-signout` row styles), `next.config.mjs`, test `tests/next-config.test.ts`.

**Interfaces:**
- Consumes: `signOutAction` (`lib/server/auth-actions.ts`), `SignOutIcon` (`components/icons.tsx`).
- Produces: `.st-tip` tooltip class (reused by later icon buttons: the bell in step 6); nav live-item rule above.

- [ ] **Step 1: Failing test** `tests/next-config.test.ts`: `import config from '@/next.config.mjs'` (or a relative import if the alias does not reach the root); `expect(config.devIndicators).toEqual({ position: 'bottom-right' })`; `expect(config.reactStrictMode).toBe(false)`; `expect(config.experimental.globalNotFound).toBe(true)`.
- [ ] **Step 2:** `npm test -- tests/next-config.test.ts` → FAIL (`devIndicators` undefined).
- [ ] **Step 3:** Add `devIndicators: { position: 'bottom-right' }` to `next.config.mjs` with a one-line comment (the badge covered the sidebar's user card). In `Sidebar.tsx` the user card becomes one row: avatar, name and role (name `text-overflow: ellipsis`), then `<form action={signOutAction}><button className="st-user__out" type="submit" aria-label="Sign out"><SignOutIcon /><span className="st-tip" aria-hidden="true">Sign out</span></button></form>`; delete the bottom `Sign out` text row. Night-sidebar colours from the shell tokens, AA against the dark card, focus ring as other night icon buttons (`.st-iconbtn--night`).
- [ ] **Step 4:** `npm test`, `npx tsc --noEmit`, `npm run build`; manual with `npm run dev`: 1440 (sidebar fixed) and 390 (drawer): icon at the right of the name, tooltip on hover and on Tab focus, pressing it signs out to `/login`, the N badge sits bottom-right, long-name truncation, reduced motion (tooltip appears without the slide).
- [ ] **Step 5: Commit** `busradio: sign-out as an icon beside the name; dev badge bottom-right`.

### Task 2: Step 4 leftovers (skip any that `git log` shows already landed)

**Files:** `lib/server/enquiries.ts`, `app/(booking)/account/enquiries/[id]/page.tsx`, `tests/db/enquiries.test.ts`.

- [ ] **Step 1:** No new failing test: the race needs a second connection to write between two reads of one transaction, which the shared test DB cannot stage reliably. Existing `tests/db/enquiries.test.ts` must stay green; the reviewer checks the order by reading.
- [ ] **Step 2:** In `createEnquiry` move the `trips … .for('update')` read above the duplicate-window read (lock order stays: customer row, then trip), so the transaction's first consistent read happens after the trip lock. Tracking page: the "Enquiry sent" copy matches the hold wording on the trip page (no seat is held until staff act).
- [ ] **Step 3:** `npm test`, tsc, build. **Step 4: Commit** `busradio: enquiry snapshot after the trip lock; sent copy`.
