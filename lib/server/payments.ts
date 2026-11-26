import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import nodePath from 'node:path';
import { and, asc, desc, eq, inArray, isNotNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookingEvents, bookingItems, bookingPassengers, bookings, buses, enquiries, enquiryEvents, payRequests, paymentProofs, routes, seatLegs, trips, users } from '@/lib/db/schema';
import { cleanUtr } from '@/lib/domain/booking';
import { seatState } from '@/lib/domain/segments';
import { isPayCode, utrTail } from '@/lib/domain/upi';
import { formatIstDateTime, formatIstTime } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';
import { logActivity } from '@/lib/server/activity';
import { BookingError, confirmBooking, onConfirmed } from '@/lib/server/holds';
import { stretchPayRequests } from '@/lib/server/pay';
import { getSettings } from '@/lib/server/settings';
import { env } from '@/lib/env';
import { uploadTarget } from '@/lib/server/uploads';

/* Payments to check (step 7). A payment screenshot (sent in the chat, on the pay page, or added by
   staff) becomes a `waiting` proof on the booking: the enquiry moves to "payment check", and a live
   hold is stretched once to proofHoldMinutes from the upload so the payer is not lost while staff
   look. Staff compare the screenshot with the amount and UPI ID, type the 12-digit UTR (used once)
   and confirm, which calls confirmBooking and so issues the ticket; or send it back with a reason.
   A screenshot whose SHA-256 matches an earlier one is flagged and needs a tick before confirming.

   Lock order: enquiry → booking → seat legs → payment_proofs. Screenshots and UTRs never go into
   logs: the activity log keeps ids and a UTR's last 4 digits. */

export class PaymentError extends Error {
  constructor(public fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? 'Not done');
    this.name = 'PaymentError';
  }
}
const fail = (field: string, message: string): never => {
  throw new PaymentError({ [field]: message });
};

const NO_PROOF = 'We could not find that screenshot. Someone may have checked it already.';
const MAX_WAITING = 3;
const MIN = 60_000;
const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;

/**
 * Runs inside the transaction of each proof change, after the proof row: the chat's system lines and
 * the `payment_to_check` notice hang here (step 6 notifications and chat register on it).
 */
export const onProofEvent: ((
  e: { kind: 'waiting' | 'confirmed' | 'rejected'; proofId: number; bookingId: number; bookingCode: string; enquiryId: number | null; reason?: string; actorId: number | null },
  tx: DbOrTx,
) => Promise<void>)[] = [];

/** Where staff open a proof's screenshot (/files/proofs/<id>: admin, team, the trip's conductor). */
export const proofImageUrl = (proofId: number) => `/files/proofs/${proofId}`;

/** Screenshots sent on the pay page or added by staff: never under the public /uploads. */
export const PROOF_FOLDER = 'private/proofs';
const MAX_BYTES = 10 * 1024 * 1024;
export const PROOF_MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** JPEG, PNG or WebP by the first bytes (never the name or the browser's type). */
function imageKind(h: Uint8Array): 'jpg' | 'png' | 'webp' | null {
  const at = (sig: number[], off = 0) => h.length >= off + sig.length && sig.every((b, i) => h[off + i] === b);
  if (at([0xff, 0xd8, 0xff])) return 'jpg';
  if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8)) return 'webp';
  return null;
}

/* ---------- a screenshot arrives ---------- */

type ProofInput = { bookingId: number; path: string; sha256: string; uploadedBy: number; messageId: number | null };

/**
 * A screenshot for a booking that is not paid yet: a waiting proof, the enquiry to "payment check",
 * a live hold stretched once. Inside the caller's transaction. Returns the proof id, or null when the
 * booking cannot take a payment any more (paid, let go, cancelled).
 */
export async function addProof(p: ProofInput, now: Date, tx: DbOrTx): Promise<number | null> {
  const [peek] = await tx.select({ enquiryId: bookings.enquiryId }).from(bookings).where(eq(bookings.id, p.bookingId)).limit(1);
  if (!peek) return null;
  if (isId(peek.enquiryId)) await tx.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.id, peek.enquiryId)).for('update');
  const [b] = await tx.select().from(bookings).where(eq(bookings.id, p.bookingId)).for('update');
  if (!b || (b.status !== 'held' && b.status !== 'expired')) return null;

  const [{ n }] = await tx
    .select({ n: sql<string>`count(*)` })
    .from(paymentProofs)
    .where(and(eq(paymentProofs.bookingId, b.id), eq(paymentProofs.status, 'waiting')));
  if (Number(n) >= MAX_WAITING) fail('file', 'This payment already has screenshots waiting. Staff will check them soon.');

  // a live hold, once: kept until proofHoldMinutes from now when that is later
  const { proofHoldMinutes } = await getSettings(tx);
  const live = b.status === 'held' && b.holdExpiresAt && b.holdExpiresAt.getTime() > now.getTime();
  let keptUntil: Date | null = null;
  if (live && proofHoldMinutes > 0 && !b.holdExtendedAt) {
    const until = new Date(now.getTime() + proofHoldMinutes * MIN);
    if (until.getTime() > b.holdExpiresAt!.getTime()) {
      keptUntil = until;
      await tx.update(bookings).set({ holdExpiresAt: until, holdExtendedAt: now }).where(eq(bookings.id, b.id));
      // the legs' own expiry is what keeps the seats (changing expires_at is fine; from/to never)
      await tx.update(seatLegs).set({ expiresAt: until }).where(and(eq(seatLegs.bookingId, b.id), isNotNull(seatLegs.expiresAt), ne(seatLegs.kind, 'booked')));
      await stretchPayRequests(b.id, until, tx);
    }
  }

  const [res] = await tx.insert(paymentProofs).values({
    bookingId: b.id,
    messageId: p.messageId,
    path: p.path,
    sha256: p.sha256,
    uploadedBy: p.uploadedBy,
    status: 'waiting',
    createdAt: now,
  });
  const proofId = Number(res.insertId);
  await tx.insert(bookingEvents).values({
    bookingId: b.id,
    kind: 'payment_proof',
    text: keptUntil ? `Seats kept until ${formatIstTime(keptUntil)} while staff check it` : null,
    byUser: p.uploadedBy,
    createdAt: now,
  });
  if (isId(b.enquiryId)) {
    const [e] = await tx.select({ status: enquiries.status }).from(enquiries).where(eq(enquiries.id, b.enquiryId)).limit(1);
    if (e?.status === 'seats_held') {
      await tx.update(enquiries).set({ status: 'payment_check' }).where(eq(enquiries.id, b.enquiryId));
      await tx.insert(enquiryEvents).values({ enquiryId: b.enquiryId, kind: 'payment_check', text: `${b.code}: payment screenshot received`, byUser: p.uploadedBy, createdAt: now });
    }
  }
  await logActivity(p.uploadedBy, 'payment_proof', 'booking', b.id, { code: b.code, proofId, extended: Boolean(keptUntil) }, tx);
  for (const hook of onProofEvent) await hook({ kind: 'waiting', proofId, bookingId: b.id, bookingCode: b.code, enquiryId: b.enquiryId, actorId: p.uploadedBy }, tx);
  return proofId;
}

/**
 * The chat's hook (step 6 `onScreenshot`): a screenshot in a thread whose enquiry has a booking not
 * paid yet (the latest one, held or run out) becomes a proof. Otherwise it stays just a message.
 */
export async function proofFromScreenshot(
  m: { id: number; threadId: number; enquiryId: number; path: string; sha256: string; by: number; at: Date },
  tx: DbOrTx,
): Promise<void> {
  const [b] = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.enquiryId, m.enquiryId), inArray(bookings.status, ['held', 'expired'])))
    .orderBy(desc(bookings.id))
    .limit(1);
  if (!b) return;
  try {
    await addProof({ bookingId: b.id, path: m.path, sha256: m.sha256, uploadedBy: m.by, messageId: m.id }, m.at, tx);
  } catch (error) {
    // too many waiting: the message stays in the chat, staff see it there
    if (!(error instanceof PaymentError)) throw error;
  }
}

async function storeScreenshot(file: File): Promise<{ path: string; sha256: string }> {
  if (!(file instanceof Blob) || file.size === 0) fail('file', 'Pick the screenshot of the payment.');
  if (file.size >= MAX_BYTES) fail('file', 'The screenshot must be under 10 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = imageKind(bytes.subarray(0, 12));
  if (!kind) fail('file', 'Send the screenshot as a JPEG, PNG or WebP picture.');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const name = `${randomBytes(16).toString('hex')}.${kind}`;
  // runtime data, not part of the build: keep the bundler from tracing this folder
  const dir = nodePath.join(/*turbopackIgnore: true*/ env.UPLOAD_DIR, PROOF_FOLDER);
  await mkdir(dir, { recursive: true });
  await writeFile(nodePath.join(/*turbopackIgnore: true*/ dir, name), bytes, { flag: 'wx' });
  return { path: `${PROOF_FOLDER}/${name}`, sha256 };
}

/** The customer sends the screenshot on the pay page (/p/<code>): no sign-in, the code is the key. */
export async function proofFromPayPage(code: string, file: File, now: Date = new Date(), database: DbOrTx = appDb): Promise<void> {
  if (!isPayCode(code)) fail('form', 'That pay link is not right.');
  const [r] = await database
    .select({ bookingId: payRequests.bookingId, status: payRequests.status, createdBy: payRequests.createdBy, customerId: bookings.customerId, bStatus: bookings.status })
    .from(payRequests)
    .innerJoin(bookings, eq(bookings.id, payRequests.bookingId))
    .where(eq(payRequests.code, code))
    .limit(1);
  if (!r || r.status === 'replaced') fail('form', 'This pay link was replaced by a newer one. Use the latest link you were sent.');
  if (r!.bStatus === 'confirmed') fail('form', 'This booking is already paid for.');
  if (r!.bStatus !== 'held' && r!.bStatus !== 'expired') fail('form', 'This booking can no longer be paid for.');
  const shot = await storeScreenshot(file);
  const id = await database.transaction((tx) => addProof({ bookingId: r!.bookingId, ...shot, uploadedBy: r!.customerId ?? r!.createdBy, messageId: null }, now, tx));
  if (id === null) fail('form', 'This booking can no longer be paid for.');
}

/** Staff add a screenshot the customer sent another way (WhatsApp): the same queue. */
export async function proofFromStaff(bookingId: number, file: File, actor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<number> {
  await mayCheck(bookingId, actor, database);
  const shot = await storeScreenshot(file);
  const id = await database.transaction((tx) => addProof({ bookingId, ...shot, uploadedBy: actor.id, messageId: null }, now, tx));
  if (id === null) fail('form', 'This booking can no longer be paid for.');
  return id!;
}

/* ---------- the queue ---------- */

export type ProofRow = {
  id: number;
  bookingId: number;
  bookingCode: string;
  amountPaise: number;
  upi: { vpa: string; payee: string } | null;
  tripLine: string;
  customer: { name: string; phone: string };
  imageUrl: string;
  uploadedAt: Date;
  holdEndsAt: Date | null;
  /** The hold ran out (the booking can still be confirmed while its seats are free). */
  ranOut: boolean;
  duplicateOf: { bookingCode: string } | null;
  seatsLost: string[];
};

function scopeFor(viewer: SessionUser) {
  if (viewer.role === 'admin' || viewer.role === 'team') return undefined;
  if (viewer.role === 'conductor') return eq(trips.conductorId, viewer.id);
  return sql`false`;
}

/** Waiting proofs, oldest first: all for admin and team, his trips' for a conductor. */
export async function paymentsToCheck(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<ProofRow[]> {
  if (!viewer || !['admin', 'team', 'conductor'].includes(viewer.role)) return [];
  const customer = alias(users, 'customer');
  const rows = await database
    .select({
      p: paymentProofs,
      b: { id: bookings.id, code: bookings.code, status: bookings.status, totalPaise: bookings.totalPaise, holdExpiresAt: bookings.holdExpiresAt, tripId: bookings.tripId, phone: bookings.contactPhone },
      customerName: customer.name,
      routeName: routes.name,
      busCode: buses.code,
      departAt: trips.departAt,
    })
    .from(paymentProofs)
    .innerJoin(bookings, eq(bookings.id, paymentProofs.bookingId))
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .leftJoin(customer, eq(customer.id, bookings.customerId))
    .where(and(eq(paymentProofs.status, 'waiting'), scopeFor(viewer)))
    .orderBy(asc(paymentProofs.createdAt), asc(paymentProofs.id))
    .limit(200);
  if (rows.length === 0) return [];

  const bookingIds = [...new Set(rows.map((r) => r.b.id))];
  const [reqs, firstNames, twins] = await Promise.all([
    database
      .select({ bookingId: payRequests.bookingId, vpa: payRequests.vpa, payee: payRequests.payee, id: payRequests.id })
      .from(payRequests)
      .where(inArray(payRequests.bookingId, bookingIds))
      .orderBy(desc(payRequests.id)),
    database
      .select({ bookingId: bookingPassengers.bookingId, name: bookingPassengers.name, sort: bookingPassengers.sort })
      .from(bookingPassengers)
      .where(inArray(bookingPassengers.bookingId, bookingIds))
      .orderBy(asc(bookingPassengers.sort)),
    database
      .select({ id: paymentProofs.id, sha256: paymentProofs.sha256, code: bookings.code })
      .from(paymentProofs)
      .innerJoin(bookings, eq(bookings.id, paymentProofs.bookingId))
      .where(inArray(paymentProofs.sha256, [...new Set(rows.map((r) => r.p.sha256))]))
      .orderBy(asc(paymentProofs.id)),
  ]);
  const upiOf = new Map<number, { vpa: string; payee: string }>();
  for (const r of reqs) if (!upiOf.has(r.bookingId)) upiOf.set(r.bookingId, { vpa: r.vpa, payee: r.payee });
  const nameOf = new Map<number, string>();
  for (const n of firstNames) if (!nameOf.has(n.bookingId)) nameOf.set(n.bookingId, n.name);

  const lostOf = new Map<number, string[]>();
  for (const r of rows) {
    const ranOut = r.b.status === 'expired' || !r.b.holdExpiresAt || r.b.holdExpiresAt.getTime() <= now.getTime();
    if (ranOut && !lostOf.has(r.b.id)) lostOf.set(r.b.id, await seatsTaken(r.b.id, r.b.tripId, now, database));
  }

  return rows.map((r) => {
    const twin = twins.find((t) => t.sha256 === r.p.sha256 && t.id !== r.p.id);
    const ranOut = r.b.status === 'expired' || !r.b.holdExpiresAt || r.b.holdExpiresAt.getTime() <= now.getTime();
    return {
      id: r.p.id,
      bookingId: r.b.id,
      bookingCode: r.b.code,
      amountPaise: r.b.totalPaise,
      upi: upiOf.get(r.b.id) ?? null,
      tripLine: `${r.routeName}, ${r.busCode}, leaves ${formatIstDateTime(r.departAt, now)}`,
      customer: { name: r.customerName ?? nameOf.get(r.b.id) ?? 'Customer', phone: r.b.phone },
      imageUrl: proofImageUrl(r.p.id),
      uploadedAt: r.p.createdAt,
      holdEndsAt: r.b.status === 'held' ? r.b.holdExpiresAt : null,
      ranOut,
      duplicateOf: twin ? { bookingCode: twin.code } : null,
      seatsLost: lostOf.get(r.b.id) ?? [],
    };
  });
}

/** A run-out booking's seats that someone else holds or bought since (read only, no locks). */
async function seatsTaken(bookingId: number, tripId: number, now: Date, database: DbOrTx): Promise<string[]> {
  const [items, legs] = await Promise.all([
    database.select({ seatId: bookingItems.seatId, label: bookingItems.seatLabel, fromSeq: bookingItems.fromSeq, toSeq: bookingItems.toSeq }).from(bookingItems).where(eq(bookingItems.bookingId, bookingId)),
    database
      .select({ seatId: seatLegs.seatId, fromSeq: seatLegs.fromSeq, toSeq: seatLegs.toSeq, kind: seatLegs.kind, expiresAt: seatLegs.expiresAt })
      .from(seatLegs)
      .where(and(eq(seatLegs.tripId, tripId), or(sql`${seatLegs.bookingId} is null`, ne(seatLegs.bookingId, bookingId)))),
  ]);
  const lost = items.filter((i) => seatState(legs.filter((l) => l.seatId === i.seatId), { from: i.fromSeq, to: i.toSeq }, now).state !== 'free').map((i) => i.label);
  return [...new Set(lost)];
}

/** How many proofs wait for this viewer (the nav badge). */
export async function proofsWaitingCount(viewer: SessionUser, database: DbOrTx = appDb): Promise<number> {
  if (!viewer || !['admin', 'team', 'conductor'].includes(viewer.role)) return 0;
  const [r] = await database
    .select({ n: sql<string>`count(*)` })
    .from(paymentProofs)
    .innerJoin(bookings, eq(bookings.id, paymentProofs.bookingId))
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .where(and(eq(paymentProofs.status, 'waiting'), scopeFor(viewer)));
  return Number(r?.n ?? 0);
}

/** For the admin dashboard: how many wait, the oldest, and the first few. */
export async function waitingSummary(database: DbOrTx = appDb): Promise<{ count: number; oldestAt: Date | null; items: { id: number; code: string; amountPaise: number; at: Date }[] }> {
  const rows = await database
    .select({ id: paymentProofs.id, code: bookings.code, amountPaise: bookings.totalPaise, at: paymentProofs.createdAt })
    .from(paymentProofs)
    .innerJoin(bookings, eq(bookings.id, paymentProofs.bookingId))
    .where(eq(paymentProofs.status, 'waiting'))
    .orderBy(asc(paymentProofs.createdAt), asc(paymentProofs.id));
  return { count: rows.length, oldestAt: rows[0]?.at ?? null, items: rows.slice(0, 5) };
}

/* ---------- checking ---------- */

/** Admin, team, or the trip's own conductor; anyone else learns nothing. */
async function mayCheck(bookingId: number, actor: SessionUser, database: DbOrTx): Promise<void> {
  if (!actor || !['admin', 'team', 'conductor'].includes(actor.role)) fail('form', 'Only the admin, the ticket team and the trip’s conductor check payments.');
  const [t] = await database.select({ conductorId: trips.conductorId }).from(bookings).innerJoin(trips, eq(trips.id, bookings.tripId)).where(eq(bookings.id, bookingId)).limit(1);
  if (!t) fail('form', 'We could not find that booking.');
  if (actor.role === 'conductor' && t!.conductorId !== actor.id) fail('form', 'You are not the conductor of this trip.');
}

async function waitingProof(proofId: number, actor: SessionUser, database: DbOrTx) {
  if (!isId(proofId)) fail('form', NO_PROOF);
  const [p] = await database.select().from(paymentProofs).where(eq(paymentProofs.id, proofId)).limit(1);
  if (!p) fail('form', NO_PROOF);
  await mayCheck(p!.bookingId, actor, database);
  if (p!.status !== 'waiting') fail('form', NO_PROOF);
  return p!;
}

/** The first other proof with the same screenshot, with its booking code. */
async function twinOf(proofId: number, sha256: string, database: DbOrTx): Promise<string | null> {
  const [t] = await database
    .select({ code: bookings.code })
    .from(paymentProofs)
    .innerJoin(bookings, eq(bookings.id, paymentProofs.bookingId))
    .where(and(eq(paymentProofs.sha256, sha256), ne(paymentProofs.id, proofId)))
    .orderBy(asc(paymentProofs.id))
    .limit(1);
  return t?.code ?? null;
}

/**
 * Confirm a waiting proof: the UTR (12 digits, used once), the duplicate tick when flagged, then
 * confirmBooking, which issues the ticket (its onConfirmed hooks close the proofs). Refused with the
 * seat named when a run-out hold's seat was taken; the proof then stays waiting.
 */
export async function confirmPayment(
  proofId: number,
  input: { utr: string; duplicateChecked?: boolean },
  actor: SessionUser,
  now: Date = new Date(),
  database: DbOrTx = appDb,
): Promise<{ code: string; ticketToken: string }> {
  const p = await waitingProof(proofId, actor, database);
  const u = cleanUtr(input?.utr);
  if (!u.ok) fail('utr', u.error);
  const utr = u.ok ? u.utr : null;
  if (!utr) fail('utr', 'Type the 12-digit UPI reference from the screenshot.');
  // a UTR typed on another waiting or confirmed proof is the same payment
  const [other] = await database
    .select({ code: bookings.code })
    .from(paymentProofs)
    .innerJoin(bookings, eq(bookings.id, paymentProofs.bookingId))
    .where(and(eq(paymentProofs.utr, utr!), ne(paymentProofs.bookingId, p.bookingId), notInArray(paymentProofs.status, ['rejected'])))
    .limit(1);
  if (other) fail('utr', `That UPI reference was already used for ${other.code}.`);
  const twin = await twinOf(p.id, p.sha256, database);
  if (twin && input?.duplicateChecked !== true) fail('duplicate', `This is the same screenshot as ${twin}. Compare the two, then tick that it is a different payment.`);

  pendingProof.set(p.bookingId, { proofId: p.id, utr: utr!, duplicateOk: Boolean(twin) });
  try {
    const done = await confirmBooking(p.bookingId, { utr }, actor, now, database);
    if (twin) await logActivity(actor.id, 'duplicate_checked', 'payment_proof', p.id, { code: done.code, twinOf: twin }, database);
    return done;
  } finally {
    pendingProof.delete(p.bookingId);
  }
}

/** The proof being confirmed, per booking, for the onConfirmed hook (set only around one call). */
const pendingProof = new Map<number, { proofId: number; utr: string; duplicateOk: boolean }>();

/**
 * onConfirmed: however a booking is confirmed (the queue, "Payment received" on the booking page),
 * its waiting proofs are closed as confirmed by whoever confirmed it; the UTR goes on the proof checked.
 */
export async function closeProofs(bookingId: number, tx: DbOrTx): Promise<void> {
  const [b] = await tx.select({ code: bookings.code, utr: bookings.utr, by: bookings.confirmedBy, at: bookings.confirmedAt, enquiryId: bookings.enquiryId }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!b) return;
  const waiting = await tx.select({ id: paymentProofs.id }).from(paymentProofs).where(and(eq(paymentProofs.bookingId, bookingId), eq(paymentProofs.status, 'waiting'))).for('update');
  if (waiting.length === 0) return;
  const picked = pendingProof.get(bookingId);
  const at = b.at ?? new Date();
  for (const w of waiting) {
    const mine = picked ? picked.proofId === w.id : w.id === waiting[waiting.length - 1].id;
    await tx
      .update(paymentProofs)
      .set({ status: 'confirmed', checkedBy: b.by, checkedAt: at, utr: mine ? b.utr : null, duplicateOk: mine && picked ? picked.duplicateOk : false })
      .where(eq(paymentProofs.id, w.id));
    for (const hook of onProofEvent) await hook({ kind: 'confirmed', proofId: w.id, bookingId, bookingCode: b.code, enquiryId: b.enquiryId, actorId: b.by }, tx);
  }
  await logActivity(b.by, 'confirm_payment', 'booking', bookingId, { code: b.code, proofs: waiting.length, utrLast4: utrTail(b.utr) }, tx);
}

if (!onConfirmed.includes(closeProofs)) onConfirmed.push(closeProofs);

/** Send a screenshot back with a reason: the proof is rejected, the enquiry back to "seats held". */
export async function rejectPayment(proofId: number, reason: string, actor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<void> {
  const p = await waitingProof(proofId, actor, database);
  const why = typeof reason === 'string' ? reason.replace(/\s+/g, ' ').trim() : '';
  if (why.length < 3) fail('reason', 'Say why, so the customer knows what to send.');
  if (why.length > 300) fail('reason', 'Keep the reason under 300 characters.');
  await database.transaction(async (tx) => {
    const [peek] = await tx.select({ enquiryId: bookings.enquiryId }).from(bookings).where(eq(bookings.id, p.bookingId)).limit(1);
    const enquiryId = peek?.enquiryId ?? null;
    if (isId(enquiryId)) await tx.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.id, enquiryId)).for('update');
    const [b] = await tx.select({ id: bookings.id, code: bookings.code }).from(bookings).where(eq(bookings.id, p.bookingId)).for('update');
    const [row] = await tx.select({ status: paymentProofs.status }).from(paymentProofs).where(eq(paymentProofs.id, p.id)).for('update');
    if (!b || row?.status !== 'waiting') fail('form', NO_PROOF);
    await tx.update(paymentProofs).set({ status: 'rejected', checkedBy: actor.id, checkedAt: now, reason: why }).where(eq(paymentProofs.id, p.id));
    await tx.insert(bookingEvents).values({ bookingId: b!.id, kind: 'payment_rejected', text: why, byUser: actor.id, createdAt: now });
    const [{ n }] = await tx.select({ n: sql<string>`count(*)` }).from(paymentProofs).where(and(eq(paymentProofs.bookingId, b!.id), eq(paymentProofs.status, 'waiting')));
    if (isId(enquiryId) && Number(n) === 0) {
      const [e] = await tx.select({ status: enquiries.status }).from(enquiries).where(eq(enquiries.id, enquiryId)).limit(1);
      if (e?.status === 'payment_check') {
        await tx.update(enquiries).set({ status: 'seats_held' }).where(eq(enquiries.id, enquiryId));
        await tx.insert(enquiryEvents).values({ enquiryId, kind: 'payment_rejected', text: why, byUser: actor.id, createdAt: now });
      }
    }
    await logActivity(actor.id, 'reject_payment', 'payment_proof', p.id, { code: b!.code }, tx);
    for (const hook of onProofEvent) await hook({ kind: 'rejected', proofId: p.id, bookingId: b!.id, bookingCode: b!.code, enquiryId, reason: why, actorId: actor.id }, tx);
  });
}

export { BookingError };

/** A proof's screenshot for admin, team and the trip's conductor; anyone else gets a 404. */
export async function serveProofImage(proofId: number, viewer: SessionUser, database: DbOrTx = appDb): Promise<Response> {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  const missing = () => new Response('Not found', { status: 404, headers });
  if (!isId(proofId) || !viewer) return missing();
  const [p] = await database
    .select({ path: paymentProofs.path, conductorId: trips.conductorId })
    .from(paymentProofs)
    .innerJoin(bookings, eq(bookings.id, paymentProofs.bookingId))
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .where(eq(paymentProofs.id, proofId))
    .limit(1);
  if (!p) return missing();
  const allowed = viewer.role === 'admin' || viewer.role === 'team' || (viewer.role === 'conductor' && p.conductorId === viewer.id);
  if (!allowed) return missing();
  const ext = p.path.split('.').pop() ?? '';
  const target = uploadTarget(p.path.split('/'));
  if (!target || !PROOF_MIME[ext]) return missing();
  try {
    const body = await readFile(target);
    return new Response(new Uint8Array(body), { headers: { ...headers, 'Content-Type': PROOF_MIME[ext], 'Content-Length': String(body.length), 'Content-Disposition': 'inline' } });
  } catch {
    return missing();
  }
}
