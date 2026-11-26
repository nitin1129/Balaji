import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, upiIds, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { saveSettings } from '@/lib/server/settings';
import { LOCKED_ONLY_ADMIN, UpiError, listUpiIds, mayEditUpi, moveUpiId, nextUpiId, saveUpiId, setUpiFlags, setUpiGrant } from '@/lib/server/upi';
import { NOW, addUser, later } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

const refused = async (p: Promise<unknown>, text: string) => {
  const e = (await p.catch((x: unknown) => x)) as Error;
  expect(e).toBeInstanceOf(UpiError);
  expect(e.message).toContain(text);
};

describe('UPI IDs', () => {
  it('admin adds, a duplicate in another case is refused', async () => {
    const admin = await addUser(db, 'Owner', 'admin');
    const id = await saveUpiId({ vpa: ' Owner@OkAxis ', payee: 'Bus Radio Travels' }, admin, db);
    const [row] = await db.select().from(upiIds).where(eq(upiIds.id, id));
    expect(row.vpa).toBe('owner@okaxis');
    await refused(saveUpiId({ vpa: 'OWNER@okaxis', payee: 'Bus Radio' }, admin, db), 'already in the list');
  });

  it('team without the grant is refused; with it adds and edits unlocked, never locked, never locks', async () => {
    const admin = await addUser(db, 'Owner', 'admin');
    const team = await addUser(db, 'Asha', 'team');
    await refused(saveUpiId({ vpa: 'busradio.a@ybl', payee: 'Bus Radio' }, team, db), 'may not change UPI IDs');
    expect(await mayEditUpi(team, db)).toBe(false);
    await setUpiGrant(team.id, true, admin, db);
    expect(await mayEditUpi(team, db)).toBe(true);
    const mine = await saveUpiId({ vpa: 'busradio.a@ybl', payee: 'Bus Radio' }, team, db);
    await saveUpiId({ id: mine, vpa: 'busradio.a@ybl', payee: 'Bus Radio Travels' }, team, db);
    const locked = await saveUpiId({ vpa: 'busradio.b@ybl', payee: 'Bus Radio' }, admin, db);
    await setUpiFlags(locked, { isLocked: true }, admin, db);
    await refused(saveUpiId({ id: locked, vpa: 'busradio.c@ybl', payee: 'X Y' }, team, db), LOCKED_ONLY_ADMIN);
    await refused(setUpiFlags(locked, { isActive: false }, team, db), LOCKED_ONLY_ADMIN);
    await refused(setUpiFlags(locked, { isLocked: false }, team, db), LOCKED_ONLY_ADMIN);
    await refused(setUpiFlags(mine, { isLocked: true }, team, db), LOCKED_ONLY_ADMIN);
    const [still] = await db.select().from(upiIds).where(eq(upiIds.id, locked));
    expect(still.vpa).toBe('busradio.b@ybl');
    expect(still.isActive).toBe(true);
    expect(still.isLocked).toBe(true);
    await setUpiFlags(locked, { isLocked: false }, admin, db);
    const log = await db.select({ action: activityLog.action }).from(activityLog);
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['lock_upi', 'unlock_upi']));
  });

  it('a revoked or disabled grant stops at once', async () => {
    const admin = await addUser(db, 'Owner', 'admin');
    const ravi = await addUser(db, 'Ravi', 'conductor');
    await setUpiGrant(ravi.id, true, admin, db);
    expect(await mayEditUpi(ravi, db)).toBe(true);
    await db.update(users).set({ status: 'disabled' }).where(eq(users.id, ravi.id));
    expect(await mayEditUpi(ravi, db)).toBe(false);
  });

  it('moves an ID in the list', async () => {
    const admin = await addUser(db, 'Owner', 'admin');
    const a = await saveUpiId({ vpa: 'busradio.a@ybl', payee: 'Bus Radio' }, admin, db);
    const b = await saveUpiId({ vpa: 'busradio.b@ybl', payee: 'Bus Radio' }, admin, db);
    await moveUpiId(b, 'up', admin, db);
    expect((await listUpiIds(db)).map((r) => r.id)).toEqual([b, a]);
  });
});

describe('nextUpiId', () => {
  it('cycles A, B, A; skips switched-off IDs; null when none is active', async () => {
    const admin = await addUser(db, 'Owner', 'admin');
    const a = await saveUpiId({ vpa: 'busradio.a@ybl', payee: 'Bus Radio' }, admin, db);
    const b = await saveUpiId({ vpa: 'busradio.b@ybl', payee: 'Bus Radio' }, admin, db);
    const pick = (at: Date) => db.transaction((tx) => nextUpiId(tx, at));
    expect((await pick(NOW))!.id).toBe(a);
    expect((await pick(later(1)))!.id).toBe(b);
    expect((await pick(later(2)))!.id).toBe(a);
    await setUpiFlags(b, { isActive: false }, admin, db);
    expect((await pick(later(3)))!.id).toBe(a);
    await setUpiFlags(a, { isActive: false }, admin, db);
    expect(await pick(later(4))).toBeNull();
  });

  it('with rotation off always the first in the list', async () => {
    const admin = await addUser(db, 'Owner', 'admin');
    const a = await saveUpiId({ vpa: 'busradio.a@ybl', payee: 'Bus Radio' }, admin, db);
    await saveUpiId({ vpa: 'busradio.b@ybl', payee: 'Bus Radio' }, admin, db);
    await saveSettings({ upiRotation: false }, admin.id, db);
    for (let i = 0; i < 3; i++) expect((await db.transaction((tx) => nextUpiId(tx, later(i))))!.id).toBe(a);
  });
});
