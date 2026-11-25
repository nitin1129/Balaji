import { describe, expect, it } from 'vitest';
import { SETTING_DEFAULTS, settingsFromRows, unwrapStored } from '@/lib/domain/settings';

/* How stored rows read back. MySQL hands a JSON column back parsed; MariaDB hands back its text. A
   value is stored as {"v": value}; rows saved bare before (holdMinutes) still read. */

describe('unwrapStored', () => {
  it('reads the stored envelope as text (MariaDB) and parsed (MySQL)', () => {
    expect(unwrapStored('{"v":"9840012345"}')).toBe('9840012345');
    expect(unwrapStored({ v: '9840012345' })).toBe('9840012345');
    expect(unwrapStored({ v: 30 })).toBe(30);
    expect(unwrapStored('{"v":null}')).toBeNull();
    expect(unwrapStored('{"v":["a","b"]}')).toEqual(['a', 'b']);
  });

  it('reads bare values saved before the envelope', () => {
    expect(unwrapStored('20')).toBe(20);
    expect(unwrapStored(20)).toBe(20);
  });

  it('leaves text that is not JSON as it is', () => {
    expect(unwrapStored('{"v":')).toBe('{"v":');
    expect(unwrapStored('garbage')).toBe('garbage');
  });
});

describe('settingsFromRows', () => {
  it('gives each row its value, or the default when it does not read right', () => {
    const s = settingsFromRows([
      { key: 'supportPhone', value: '{"v":"9840012345"}' },
      { key: 'holdMinutes', value: '20' },
      { key: 'staffMaxSeats', value: '{"v":' },
      { key: 'gstin', value: 'garbage' },
      { key: 'saleCutoffMinutes', value: { v: 30 } },
      { key: 'noticeOn', value: '{"v":true}' },
      { key: 'tripRules', value: '{"v":["Carry an ID."]}' },
      { key: 'nonsense', value: 1 },
    ]);
    expect(s).toEqual({
      ...SETTING_DEFAULTS,
      supportPhone: '9840012345',
      holdMinutes: 20,
      saleCutoffMinutes: 30,
      noticeOn: true,
      tripRules: ['Carry an ID.'],
    });
    expect(settingsFromRows([{ key: 'holdMinutes', value: 25 }]).holdMinutes).toBe(25);
  });
});
