import { and, asc, desc, eq, gte, inArray, lt, type SQL } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { activityLog, users } from '@/lib/db/schema';
import { rangeBounds } from '@/lib/domain/reports';
import { isDayKey } from '@/lib/domain/reports';
import { formatRupees } from '@/lib/format';
import { parseActivityData } from '@/lib/server/activity';
import { readActivity, type ThingActivity } from '@/lib/server/overview';

/* The admin's activity page: the whole log, newest first, 50 a page, filtered by person, kind and
   India days, in the overview's own words (bookings and cancellations worded here). Read only. */

export const ACTIVITY_PAGE = 50;

/** The kinds the filter offers, grouped, with what each reads as. */
export const ACTION_GROUPS: { label: string; actions: { action: string; label: string }[] }[] = [
  {
    label: 'Bookings',
    actions: [
      { action: 'confirm_booking', label: 'Payment received' },
      { action: 'release_hold', label: 'Hold let go' },
      { action: 'expire_hold', label: 'Hold ran out' },
      { action: 'add_seat', label: 'Seat added' },
      { action: 'decline_request', label: 'Seat request declined' },
    ],
  },
  {
    label: 'Cancellations',
    actions: [
      { action: 'request_cancellation', label: 'Cancellation asked' },
      { action: 'approve_cancellation', label: 'Cancellation approved' },
      { action: 'decline_cancellation', label: 'Cancellation declined' },
      { action: 'record_refund', label: 'Refund paid' },
    ],
  },
  {
    label: 'Enquiries',
    actions: [
      { action: 'send_enquiry', label: 'Enquiry sent' },
      { action: 'claim_enquiry', label: 'Enquiry picked up' },
      { action: 'cancel_enquiry', label: 'Enquiry cancelled' },
      { action: 'expire_enquiry', label: 'Enquiry closed' },
    ],
  },
  {
    label: 'Trips and fares',
    actions: [
      { action: 'create_trip', label: 'Trip added' },
      { action: 'cancel_trip', label: 'Trip cancelled' },
      { action: 'set_trip_crew', label: 'Trip crew changed' },
      { action: 'create_schedule', label: 'Schedule added' },
      { action: 'update_schedule', label: 'Schedule changed' },
      { action: 'save_fares', label: 'Fares saved' },
      { action: 'update_surcharge', label: 'Surcharge changed' },
    ],
  },
  {
    label: 'People and settings',
    actions: [
      { action: 'sign_in', label: 'Signed in' },
      { action: 'create_staff', label: 'Staff added' },
      { action: 'update_staff', label: 'Staff changed' },
      { action: 'disable_staff', label: 'Staff disabled' },
      { action: 'reset_password', label: 'Password reset' },
      { action: 'change_settings', label: 'Settings changed' },
    ],
  },
];

const KNOWN = new Set(ACTION_GROUPS.flatMap((g) => g.actions.map((a) => a.action)));

export type ActivityFilter = { userId?: number; action?: string; from?: string; to?: string; page?: number };
export type ActivityItem = ThingActivity & { id: number; bookingId: number | null };

type Detail = Record<string, unknown>;
const asDetail = (v: unknown): Detail => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Detail) : {});
const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const paise = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? formatRupees(v) : null);

/** Booking and cancellation entries in words; null leaves the overview's sentence. */
function bookingSentence(action: string, d: Detail): string | null {
  const code = s(d.code) ? `booking ${s(d.code)}` : 'a booking';
  const bus = s(d.busCode) ? ` on ${s(d.busCode)}` : '';
  switch (action) {
    case 'confirm_booking':
      return `took the payment for ${code}${bus}${paise(d.totalPaise) ? ` (${paise(d.totalPaise)})` : ''}`;
    case 'release_hold':
      return `let the hold on ${code}${bus} go`;
    case 'expire_hold':
      return `let the hold on ${code}${bus} run out`;
    case 'add_seat':
      return `added seat ${s(d.seat) ?? ''} to ${code}`.replace('seat  to', 'a seat to');
    case 'decline_request':
      return `declined a seat request on ${code}`;
    case 'request_cancellation':
      return `asked to cancel ${code}${bus}${paise(d.refundPaise) ? `, ${paise(d.refundPaise)} back` : ''}`;
    case 'approve_cancellation':
      return `approved cancelling ${code}${bus}${paise(d.refundPaise) ? `, refund ${paise(d.refundPaise)}` : ''}`;
    case 'decline_cancellation':
      return `declined cancelling ${code}`;
    case 'record_refund':
      return `recorded the refund for ${code}${paise(d.refundPaise) ? ` (${paise(d.refundPaise)})` : ''}`;
    case 'claim_enquiry':
      return 'picked up an enquiry';
    case 'expire_enquiry':
      return 'closed an enquiry after its bus left';
    case 'change_settings':
      return 'changed the settings';
    default:
      return null;
  }
}

/** One page of the log, newest first; `more` when there is a next page. */
export async function listActivity(filter: ActivityFilter, database: DbOrTx = appDb): Promise<{ items: ActivityItem[]; more: boolean }> {
  const where: SQL[] = [];
  if (typeof filter.userId === 'number' && Number.isSafeInteger(filter.userId) && filter.userId > 0) where.push(eq(activityLog.userId, filter.userId));
  if (filter.action && KNOWN.has(filter.action)) where.push(eq(activityLog.action, filter.action));
  if (isDayKey(filter.from)) where.push(gte(activityLog.createdAt, rangeBounds({ from: filter.from, to: filter.from }).start));
  if (isDayKey(filter.to)) where.push(lt(activityLog.createdAt, rangeBounds({ from: filter.to, to: filter.to }).end));
  const page = Math.max(1, Math.min(1000, Math.floor(filter.page ?? 1) || 1));
  const rows = await database
    .select({ id: activityLog.id, action: activityLog.action, entity: activityLog.entity, entityId: activityLog.entityId, data: activityLog.data })
    .from(activityLog)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
    .limit(ACTIVITY_PAGE + 1)
    .offset((page - 1) * ACTIVITY_PAGE);
  const more = rows.length > ACTIVITY_PAGE;
  const pageRows = rows.slice(0, ACTIVITY_PAGE);
  if (pageRows.length === 0) return { items: [], more: false };
  // the same rows in the same order, worded by the overview
  const worded = await readActivity(inArray(activityLog.id, pageRows.map((r) => r.id)), pageRows.length, database);
  const items = pageRows.map((r, i) => {
    const w = worded[i];
    const own = bookingSentence(r.action, asDetail(parseActivityData(r.data)));
    return {
      ...(w ?? { at: new Date(0), who: 'Someone', action: r.action, text: '' }),
      text: own ?? w?.text ?? 'made a change',
      id: r.id,
      bookingId: r.entity === 'booking' ? r.entityId : null,
    };
  });
  return { items, more };
}

/** The people the person filter offers: staff and agents, by name. */
export async function activityPeople(database: DbOrTx = appDb): Promise<{ id: number; name: string; role: string }[]> {
  return database
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(inArray(users.role, ['admin', 'team', 'conductor', 'agent']))
    .orderBy(asc(users.name))
    .limit(500);
}
