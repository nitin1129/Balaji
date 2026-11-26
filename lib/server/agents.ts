import { and, asc, count, eq, inArray, like, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { agentProfiles, bookings, buses, routes, stops, trips, users } from '@/lib/db/schema';
import { tidyCity } from '@/lib/domain/queue';
import { istDateKey } from '@/lib/format';
import { logActivity } from '@/lib/server/activity';
import { noticeAgentSignup } from '@/lib/server/notifications';
import { tripCounts } from '@/lib/server/desk';
import { getSettings } from '@/lib/server/settings';
import {
  BAD_EMAIL,
  BAD_PHONE,
  duplicateKey,
  hashPassword,
  isEmail,
  MAX_PASSWORD,
  MIN_PASSWORD,
  nextSessionVersion,
  normalizeEmail,
  normalizePhone,
  SignupError,
} from '@/lib/server/users';

/* Travel agents (spec sections 2 and 11): they sign themselves up at /signup/agent and wait for the
   admin, who calls the number, ticks "I called and checked this number" and approves. Approved
   agents get the enquiries for their city, see trips with seats free and the conductors' phones,
   and never book or hold. The admin can switch an agent off (signed out everywhere) and set their
   own commission rate (blank = the default setting agentCommissionBps).

   Lock order: an agent's own `users` row is the "people" lock; nothing else is locked here. */

export { tidyCity };

export class AgentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentError';
  }
}

const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const MIN = 60_000;

export type AgentSignupInput = { name: string; phone: string; email?: string; password: string; city: string; businessName?: string; address?: string };

const DUPLICATE_PHONE = 'That phone number already has an account';
const DUPLICATE_EMAIL = 'That email already has an account';

/**
 * A travel agent signs up: an `agent` account waiting for approval (`pending`), with their city
 * tidied ("  trichy " is "Trichy"), shop name and address. They cannot sign in until the admin
 * approves. Throws SignupError (name, phone, email, password) or AgentSignupError (city, shop
 * name, address) for anything they can fix. Returns the new id.
 */
export async function signUpAgent(input: AgentSignupInput, database: DbOrTx = appDb): Promise<number> {
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
  const phone = normalizePhone(String(input.phone ?? ''));
  const email = input.email ? normalizeEmail(String(input.email)) : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const city = tidyCity(String(input.city ?? ''));
  const businessName = String(input.businessName ?? '').trim().replace(/\s+/g, ' ');
  const address = String(input.address ?? '').trim();

  if (!name) throw new SignupError('name', 'Type your name');
  if (name.length > 191) throw new SignupError('name', 'Use a shorter name');
  if (!phone) throw new SignupError('phone', BAD_PHONE);
  if (email && !isEmail(email)) throw new SignupError('email', BAD_EMAIL);
  if (password.length < MIN_PASSWORD) throw new SignupError('password', `Use at least ${MIN_PASSWORD} characters`);
  if (password.length > MAX_PASSWORD) throw new SignupError('password', `Use ${MAX_PASSWORD} characters or fewer`);
  if (!city) throw new AgentSignupError('city', 'Type the city you work in');
  if (city.length > 128) throw new AgentSignupError('city', 'Use a shorter city name');
  if (businessName.length > 191) throw new AgentSignupError('businessName', 'Use a shorter name');
  if (address.length > 500) throw new AgentSignupError('address', 'Keep the address under 500 characters');

  const taken = await database
    .select({ phone: users.phone, email: users.email })
    .from(users)
    .where(email ? or(eq(users.phone, phone), eq(users.email, email)) : eq(users.phone, phone));
  if (taken.some((row) => row.phone === phone)) throw new SignupError('phone', DUPLICATE_PHONE);
  if (email && taken.some((row) => row.email === email)) throw new SignupError('email', DUPLICATE_EMAIL);

  const passwordHash = await hashPassword(password);
  try {
    return await database.transaction(async (tx) => {
      const [res] = await tx.insert(users).values({ role: 'agent', status: 'pending', name, phone, email: email || null, passwordHash });
      const id = Number(res.insertId);
      await tx.insert(agentProfiles).values({ userId: id, city, businessName: businessName || null, address: address || null });
      await logActivity(id, 'agent_sign_up', 'user', id, { city }, tx);
      await noticeAgentSignup(id, tx);
      return id;
    });
  } catch (error) {
    const duplicate = duplicateKey(error);
    if (duplicate !== null) {
      if (duplicate.includes('users_email_unique')) throw new SignupError('email', DUPLICATE_EMAIL);
      throw new SignupError('phone', DUPLICATE_PHONE);
    }
    throw error;
  }
}

/** A sign-up field only agents have (city, business name, address), with a message for it. */
export class AgentSignupError extends Error {
  constructor(
    readonly field: 'city' | 'businessName' | 'address',
    message: string,
  ) {
    super(message);
    this.name = 'AgentSignupError';
  }
}

export type AgentStatus = 'pending' | 'active' | 'disabled';

export type AgentRow = {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  city: string;
  businessName: string | null;
  address: string | null;
  status: AgentStatus;
  commissionBps: number | null;
  verifiedByCall: boolean;
  createdAt: Date;
  approvedAt: Date | null;
  approvedBy: string | null;
  /** Confirmed bookings this agent referred. */
  referred: number;
};

const approver = alias(users, 'agent_approver');

function agentSelect(database: DbOrTx) {
  return database
    .select({
      id: users.id,
      name: users.name,
      phone: users.phone,
      email: users.email,
      status: users.status,
      createdAt: users.createdAt,
      city: agentProfiles.city,
      businessName: agentProfiles.businessName,
      address: agentProfiles.address,
      commissionBps: agentProfiles.commissionBps,
      verifiedByCall: agentProfiles.verifiedByCall,
      approvedAt: agentProfiles.approvedAt,
      approvedBy: approver.name,
    })
    .from(users)
    .innerJoin(agentProfiles, eq(agentProfiles.userId, users.id))
    .leftJoin(approver, eq(approver.id, agentProfiles.approvedBy));
}

type Raw = Awaited<ReturnType<ReturnType<typeof agentSelect>['where']>>[number];

async function withReferred(rows: Raw[], database: DbOrTx): Promise<AgentRow[]> {
  const ids = rows.map((r) => r.id);
  const counts = ids.length
    ? await database
        .select({ agentId: bookings.agentId, n: count() })
        .from(bookings)
        .where(and(inArray(bookings.agentId, ids), eq(bookings.status, 'confirmed')))
        .groupBy(bookings.agentId)
    : [];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone ?? '',
    email: r.email ?? null,
    city: r.city,
    businessName: r.businessName ?? null,
    address: r.address ?? null,
    status: r.status,
    commissionBps: r.commissionBps ?? null,
    verifiedByCall: Boolean(r.verifiedByCall),
    createdAt: r.createdAt,
    approvedAt: r.approvedAt ?? null,
    approvedBy: r.approvedBy ?? null,
    referred: Number(counts.find((c) => c.agentId === r.id)?.n ?? 0),
  }));
}

/** Agents for the admin's list: waiting for approval first, then by name. Search by name, phone, city or shop. */
export async function listAgents(filter: { status?: AgentStatus; q?: string } = {}, database: DbOrTx = appDb): Promise<AgentRow[]> {
  const where: SQL[] = [eq(users.role, 'agent')];
  if (filter.status) where.push(eq(users.status, filter.status));
  const q = (filter.q ?? '').trim().slice(0, 100);
  if (q) {
    const digits = q.replace(/\D/g, '');
    const term = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const any = [like(users.name, term), like(agentProfiles.city, term), like(agentProfiles.businessName, term)];
    if (digits.length >= 3) any.push(like(users.phone, `%${digits}%`));
    where.push(or(...any)!);
  }
  const rows = await agentSelect(database)
    .where(and(...where))
    .orderBy(sql`case when ${users.status} = 'pending' then 0 else 1 end`, asc(users.name), asc(users.id))
    .limit(500);
  return withReferred(rows, database);
}

/** How many agents in each status, for the list's tabs. */
export async function agentCounts(database: DbOrTx = appDb): Promise<Record<AgentStatus, number>> {
  const rows = await database.select({ status: users.status, n: count() }).from(users).where(eq(users.role, 'agent')).groupBy(users.status);
  const out: Record<AgentStatus, number> = { pending: 0, active: 0, disabled: 0 };
  for (const r of rows) out[r.status] = Number(r.n);
  return out;
}

/** Agents waiting for approval, for the admin's nav badge. */
export async function pendingAgentCount(database: DbOrTx = appDb): Promise<number> {
  return (await agentCounts(database)).pending;
}

export async function getAgent(id: number, database: DbOrTx = appDb): Promise<AgentRow | null> {
  if (!isId(id)) return null;
  const rows = await agentSelect(database)
    .where(and(eq(users.id, id), eq(users.role, 'agent')))
    .limit(1);
  return rows.length ? (await withReferred(rows, database))[0] : null;
}

/** The agent's row, locked (the "people" lock), or AgentError when there is no such agent. */
async function lockAgent(id: number, tx: DbOrTx) {
  if (!isId(id)) throw new AgentError('We could not find that agent.');
  const [u] = await tx.select({ id: users.id, role: users.role, status: users.status, name: users.name }).from(users).where(eq(users.id, id)).for('update');
  if (!u || u.role !== 'agent') throw new AgentError('We could not find that agent.');
  const [p] = await tx.select({ approvedAt: agentProfiles.approvedAt, commissionBps: agentProfiles.commissionBps }).from(agentProfiles).where(eq(agentProfiles.userId, id)).limit(1);
  if (!p) throw new AgentError('We could not find that agent.');
  return { ...u, ...p };
}

/** Approve a waiting agent: only once the admin has called and checked the number. They can sign in at once. */
export async function approveAgent(id: number, input: { verifiedByCall: boolean }, actorId: number, database: DbOrTx = appDb, now: Date = new Date()): Promise<void> {
  if (input?.verifiedByCall !== true) throw new AgentError('Call the agent first and tick “I called and checked this number”.');
  await database.transaction(async (tx) => {
    const a = await lockAgent(id, tx);
    if (a.status === 'active') throw new AgentError(`${a.name} is already approved.`);
    if (a.status === 'disabled' && a.approvedAt) throw new AgentError(`${a.name} is switched off. Switch them on instead.`);
    await tx.update(users).set({ status: 'active' }).where(eq(users.id, id));
    await tx.update(agentProfiles).set({ verifiedByCall: true, approvedBy: actorId, approvedAt: now }).where(eq(agentProfiles.userId, id));
    await logActivity(actorId, 'approve_agent', 'user', id, { verifiedByCall: true }, tx);
  });
}

/**
 * Switch an approved agent off or back on. Off raises their session version, so they are signed out
 * everywhere on their next click. An agent still waiting is approved, not switched on.
 */
export async function setAgentStatus(id: number, status: 'active' | 'disabled', actorId: number, database: DbOrTx = appDb): Promise<void> {
  if (status !== 'active' && status !== 'disabled') throw new AgentError('Pick on or off.');
  await database.transaction(async (tx) => {
    const a = await lockAgent(id, tx);
    if (a.status === status) return;
    if (status === 'active' && !a.approvedAt) throw new AgentError(`${a.name} has not been approved yet. Call them and approve instead.`);
    await tx
      .update(users)
      .set(status === 'disabled' ? { status, sessionVersion: nextSessionVersion } : { status })
      .where(eq(users.id, id));
    await logActivity(actorId, status === 'disabled' ? 'disable_agent' : 'enable_agent', 'user', id, { from: a.status }, tx);
  });
}

/** The agent's own commission rate in basis points (0 to 5000), or null for the default. */
export async function setAgentCommission(id: number, bps: number | null, actorId: number, database: DbOrTx = appDb): Promise<void> {
  if (bps !== null && (!Number.isInteger(bps) || bps < 0 || bps > 5000)) throw new AgentError('Pick a rate from 0 % to 50 %, or leave it blank for the default.');
  await database.transaction(async (tx) => {
    const a = await lockAgent(id, tx);
    if ((a.commissionBps ?? null) === bps) return;
    await tx.update(agentProfiles).set({ commissionBps: bps }).where(eq(agentProfiles.userId, id));
    await logActivity(actorId, 'set_agent_commission', 'user', id, { from: a.commissionBps ?? null, to: bps }, tx);
  });
}

/** The rate an agent earns in basis points: their own, else the default setting. */
export async function agentRate(agentId: number, database: DbOrTx = appDb): Promise<number> {
  const [p] = isId(agentId) ? await database.select({ bps: agentProfiles.commissionBps }).from(agentProfiles).where(eq(agentProfiles.userId, agentId)).limit(1) : [];
  if (p && p.bps !== null && p.bps !== undefined) return p.bps;
  return (await getSettings(database)).agentCommissionBps;
}

/** Active agents whose city is one of these (case and spaces do not count). */
export async function agentsForCities(cities: string[], database: DbOrTx = appDb): Promise<{ id: number; name: string }[]> {
  const tidy = [...new Set(cities.map(tidyCity).filter(Boolean))];
  if (tidy.length === 0) return [];
  // the city column's collation compares without case; tidying makes the spaces match too
  return database
    .select({ id: users.id, name: users.name })
    .from(users)
    .innerJoin(agentProfiles, eq(agentProfiles.userId, users.id))
    .where(and(eq(users.role, 'agent'), eq(users.status, 'active'), inArray(agentProfiles.city, tidy)))
    .orderBy(asc(users.id));
}

/** An agent's own city, or null. */
export async function agentCity(agentId: number, database: DbOrTx = appDb): Promise<string | null> {
  if (!isId(agentId)) return null;
  const [p] = await database.select({ city: agentProfiles.city }).from(agentProfiles).where(eq(agentProfiles.userId, agentId)).limit(1);
  return p?.city ?? null;
}

export type AgentTrip = {
  tripId: number;
  departAt: Date;
  routeName: string;
  busCode: string;
  cities: string[];
  free: number;
  booked: number;
  held: number;
  conductor: { name: string; phone: string } | null;
};

const conductorUser = alias(users, 'trip_conductor');

/**
 * Trips leaving on this India day that have not left yet, for agents: how many seats are booked and
 * free, the stops' cities, and the conductor's name and phone (agents arrange seats through them).
 */
export async function tripsForAgents(istDate: string, now: Date = new Date(), database: DbOrTx = appDb): Promise<AgentTrip[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(istDate)) return [];
  const [y, m, d] = istDate.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, d) - 330 * MIN);
  const end = new Date(start.getTime() + 1440 * MIN);
  const rows = await database
    .select({
      tripId: trips.id,
      departAt: trips.departAt,
      routeId: trips.routeId,
      routeName: routes.name,
      busCode: buses.code,
      conductorName: conductorUser.name,
      conductorPhone: conductorUser.phone,
    })
    .from(trips)
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .leftJoin(conductorUser, eq(conductorUser.id, trips.conductorId))
    .where(and(eq(trips.status, 'scheduled'), sql`${trips.departAt} >= ${start}`, sql`${trips.departAt} < ${end}`))
    .orderBy(asc(trips.departAt), asc(trips.id))
    .limit(200);
  const live = rows.filter((r) => r.departAt.getTime() > now.getTime() - 12 * 60 * MIN);
  const routeIds = [...new Set(live.map((r) => r.routeId))];
  const [counts, stopRows] = await Promise.all([
    tripCounts(
      live.map((r) => r.tripId),
      now,
      database,
    ),
    routeIds.length
      ? database.select({ routeId: stops.routeId, city: stops.city, seq: stops.seq }).from(stops).where(inArray(stops.routeId, routeIds)).orderBy(asc(stops.routeId), asc(stops.seq))
      : Promise.resolve([] as { routeId: number; city: string; seq: number }[]),
  ]);
  return live.map((r) => {
    const c = counts.get(r.tripId) ?? { total: 0, booked: 0, held: 0, quota: 0 };
    return {
      tripId: r.tripId,
      departAt: r.departAt,
      routeName: r.routeName,
      busCode: r.busCode,
      cities: [...new Set(stopRows.filter((s) => s.routeId === r.routeId).map((s) => s.city))],
      free: Math.max(0, c.total - c.booked - c.held),
      booked: c.booked,
      held: c.held,
      conductor: r.conductorName ? { name: r.conductorName, phone: r.conductorPhone ?? '' } : null,
    };
  });
}

/**
 * How many scheduled buses leave on each India day from `fromKey` to `toKey` (both included), for the
 * agents' month view. Days with none are left out.
 */
export async function tripDaysForAgents(fromKey: string, toKey: string, now: Date = new Date(), database: DbOrTx = appDb): Promise<Map<string, number>> {
  const key = /^\d{4}-\d{2}-\d{2}$/;
  if (!key.test(fromKey) || !key.test(toKey) || fromKey > toKey) return new Map();
  const startOf = (k: string) => {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d) - 330 * MIN);
  };
  const start = startOf(fromKey);
  const end = new Date(startOf(toKey).getTime() + 1440 * MIN);
  const rows = await database
    .select({ departAt: trips.departAt })
    .from(trips)
    .where(and(eq(trips.status, 'scheduled'), sql`${trips.departAt} >= ${start}`, sql`${trips.departAt} < ${end}`))
    .limit(5000);
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.departAt.getTime() <= now.getTime() - 12 * 60 * MIN) continue;
    const k = istDateKey(r.departAt);
    out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

/** An agent's referred bookings, newest first: for their dashboard. */
export async function agentBookingStats(agentId: number, now: Date = new Date(), database: DbOrTx = appDb): Promise<{ confirmed: number; thisMonth: number }> {
  if (!isId(agentId)) return { confirmed: 0, thisMonth: 0 };
  const key = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(now);
  const [yy, mm] = key.split('-').map(Number);
  const monthStart = new Date(Date.UTC(yy, mm - 1, 1) - 330 * MIN);
  const [r] = await database
    .select({ n: count(), month: sql<string>`coalesce(sum(case when ${bookings.confirmedAt} >= ${monthStart} then 1 else 0 end), 0)` })
    .from(bookings)
    .where(and(eq(bookings.agentId, agentId), eq(bookings.status, 'confirmed')));
  return { confirmed: Number(r?.n ?? 0), thisMonth: Number(r?.month ?? 0) };
}
