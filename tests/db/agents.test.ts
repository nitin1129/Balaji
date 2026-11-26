import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, agentProfiles, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { AgentError, agentsForCities, approveAgent, getAgent, setAgentCommission, setAgentStatus, signUpAgent } from '@/lib/server/agents';
import { loginBlock, SignupError, verifyLogin } from '@/lib/server/users';
import { addUser } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

const PASSWORD = 'agent password 1';
const sign = (over: Partial<Parameters<typeof signUpAgent>[0]> = {}) =>
  signUpAgent({ name: 'Selvam K', phone: '98400 22222', password: PASSWORD, city: '  trichy ', businessName: 'Selvam Travels', ...over }, db);

describe('agent sign-up', () => {
  it('creates a waiting agent with a tidied city', async () => {
    const id = await sign();
    const [u] = await db.select().from(users).where(eq(users.id, id));
    expect(u).toMatchObject({ role: 'agent', status: 'pending', phone: '9840022222' });
    const [p] = await db.select().from(agentProfiles).where(eq(agentProfiles.userId, id));
    expect(p).toMatchObject({ city: 'Trichy', businessName: 'Selvam Travels', commissionBps: null, verifiedByCall: false });
  });

  it('refuses the same phone written another way', async () => {
    await sign();
    await expect(sign({ phone: '+91 9840022222' })).rejects.toBeInstanceOf(SignupError);
  });

  it('keeps a waiting agent out, and says why only after the right password', async () => {
    await sign();
    expect(await verifyLogin('9840022222', PASSWORD, db)).toBeNull();
    expect(await loginBlock('9840022222', PASSWORD, db)).toEqual({ kind: 'pending', phone: '9840022222' });
    expect(await loginBlock('9840022222', 'wrong password!', db)).toBeNull();
  });
});

describe('approval, switching off and commission', () => {
  it('approves only with the call tick, then they sign in', async () => {
    const admin = await addUser(db, 'Owner', 'admin');
    const id = await sign();
    await expect(approveAgent(id, { verifiedByCall: false }, admin.id, db)).rejects.toBeInstanceOf(AgentError);
    await approveAgent(id, { verifiedByCall: true }, admin.id, db);
    const a = await getAgent(id, db);
    expect(a).toMatchObject({ status: 'active', verifiedByCall: true, approvedBy: 'Owner' });
    expect(await verifyLogin('9840022222', PASSWORD, db)).not.toBeNull();
    const log = await db.select().from(activityLog).where(eq(activityLog.action, 'approve_agent'));
    expect(log).toHaveLength(1);
  });

  it('switching off bumps the session version and blocks sign-in', async () => {
    const admin = await addUser(db, 'Owner', 'admin');
    const id = await sign();
    await approveAgent(id, { verifiedByCall: true }, admin.id, db);
    const [before] = await db.select({ v: users.sessionVersion }).from(users).where(eq(users.id, id));
    await setAgentStatus(id, 'disabled', admin.id, db);
    const [after] = await db.select({ v: users.sessionVersion }).from(users).where(eq(users.id, id));
    expect(after.v).toBe(before.v + 1);
    expect(await loginBlock('9840022222', PASSWORD, db)).toEqual({ kind: 'disabled', phone: '9840022222' });
  });

  it('a waiting agent is approved, not switched on', async () => {
    const admin = await addUser(db, 'Owner', 'admin');
    const id = await sign();
    await expect(setAgentStatus(id, 'active', admin.id, db)).rejects.toBeInstanceOf(AgentError);
  });

  it('commission is 0 to 5000 bps, and null clears it', async () => {
    const admin = await addUser(db, 'Owner', 'admin');
    const id = await sign();
    await expect(setAgentCommission(id, 5001, admin.id, db)).rejects.toBeInstanceOf(AgentError);
    await setAgentCommission(id, 250, admin.id, db);
    expect((await getAgent(id, db))?.commissionBps).toBe(250);
    await setAgentCommission(id, null, admin.id, db);
    expect((await getAgent(id, db))?.commissionBps).toBeNull();
  });
});

describe('agentsForCities', () => {
  it('matches without case and skips waiting and switched-off agents', async () => {
    const admin = await addUser(db, 'Owner', 'admin');
    const a = await sign({ city: 'madurai' });
    await sign({ phone: '9840033333', city: 'Madurai' });
    const c = await sign({ phone: '9840044444', city: 'Madurai' });
    await approveAgent(a, { verifiedByCall: true }, admin.id, db);
    await approveAgent(c, { verifiedByCall: true }, admin.id, db);
    await setAgentStatus(c, 'disabled', admin.id, db);
    expect((await agentsForCities(['madurai '], db)).map((x) => x.id)).toEqual([a]);
  });
});
