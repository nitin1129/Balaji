import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TRIP_RULES,
  lastSaleDay,
  onSale,
  ruleParts,
  SETTING_DEFAULTS,
  SETTING_KEYS,
  cleanSetting,
  cutoffSentence,
  escalationSentence,
  needHelp,
  type SettingKey,
} from '@/lib/domain/settings';

const ok = (key: SettingKey, value: unknown) => {
  const r = cleanSetting(key, value);
  if (!r.ok) throw new Error(`${key} refused ${JSON.stringify(value)}: ${r.error}`);
  return r.value;
};
const no = (key: SettingKey, value: unknown) => {
  const r = cleanSetting(key, value);
  if (r.ok) throw new Error(`${key} took ${JSON.stringify(value)}`);
  return r.error;
};

describe('setting defaults', () => {
  it('has a default for every key, and every default passes its own check unchanged', () => {
    expect(SETTING_DEFAULTS).toEqual({
      holdMinutes: 20,
      businessName: 'Bus Radio',
      supportPhone: null,
      supportEmail: null,
      officeAddress: null,
      gstin: null,
      staffMaxSeats: 10,
      saleCutoffMinutes: 0,
      requestEscalateMinutes: 10,
      requestEscalateUrgentMinutes: 3,
      requestUrgentHours: 6,
      enquiryMaxSeats: 6,
      enquiryMaxOpenPerTrip: 3,
      enquiryMaxOpenAhead: 10,
      enquiryMaxPerDay: 20,
      bookAheadDays: 90,
      noticeOn: false,
      noticeText: null,
      tripRules: DEFAULT_TRIP_RULES,
      enquiryClaimMinutes: 15,
      enquiryClaimMinutesSoon: 5,
      agentCommissionBps: 0,
      upiRotation: true,
      proofHoldMinutes: 30,
      cancellationTiers: [
        { minHours: 48, percent: 90 },
        { minHours: 24, percent: 50 },
        { minHours: 0, percent: 10 },
      ],
      emailOn: true,
      smsOn: false,
    });
    for (const key of SETTING_KEYS) expect(ok(key, SETTING_DEFAULTS[key])).toEqual(SETTING_DEFAULTS[key]);
    expect(DEFAULT_TRIP_RULES).toHaveLength(4);
    expect(DEFAULT_TRIP_RULES[0]).toMatch(/^Booking is by enquiry\. /);
  });
});

describe('whole-number settings', () => {
  const bounds: [SettingKey, number, number][] = [
    ['holdMinutes', 5, 120],
    ['staffMaxSeats', 1, 10],
    ['saleCutoffMinutes', 0, 180],
    ['requestEscalateMinutes', 1, 60],
    ['requestEscalateUrgentMinutes', 1, 30],
    ['requestUrgentHours', 1, 24],
    ['enquiryMaxSeats', 1, 6],
    ['enquiryMaxOpenPerTrip', 1, 10],
    ['enquiryMaxOpenAhead', 1, 50],
    ['enquiryMaxPerDay', 1, 100],
    ['bookAheadDays', 7, 365],
  ];
  it.each(bounds)('%s takes %i to %i and refuses either side, a fraction or text', (key, min, max) => {
    expect(ok(key, min)).toBe(min);
    expect(ok(key, max)).toBe(max);
    expect(no(key, min - 1)).toContain(`${min} to ${max}`);
    expect(no(key, max + 1)).toContain(`${min} to ${max}`);
    expect(no(key, min + 0.5)).toBeTruthy();
    expect(no(key, String(min))).toBeTruthy();
    expect(no(key, null)).toBeTruthy();
  });
});

describe('business details', () => {
  it('tidies the business name and keeps it 2 to 80 characters', () => {
    expect(ok('businessName', '  Bus   Radio Travels ')).toBe('Bus Radio Travels');
    expect(no('businessName', 'B')).toContain('2 to 80');
    expect(no('businessName', 'x'.repeat(81))).toContain('2 to 80');
    expect(no('businessName', 42)).toBeTruthy();
  });

  it('stores the support phone as normalizePhone keeps it, and lets it be empty', () => {
    expect(ok('supportPhone', '+91 98400 12345')).toBe('9840012345');
    expect(ok('supportPhone', '')).toBeNull();
    expect(ok('supportPhone', null)).toBeNull();
    expect(no('supportPhone', '12345')).toContain('10-digit');
  });

  it('checks the support email and lower-cases it', () => {
    expect(ok('supportEmail', ' Help@BusRadio.in ')).toBe('help@busradio.in');
    expect(ok('supportEmail', '')).toBeNull();
    expect(no('supportEmail', 'help.busradio.in')).toBeTruthy();
    // nothing that would add to or break the mailto: link
    for (const bad of ['help@busradio.in?cc=x@y.in', 'help#x@busradio.in', 'help@busradio.in#top', 'a&b@busradio.in', 'a,b@busradio.in', 'a;b@busradio.in', 'a%b@busradio.in', 'a<b@busradio.in', 'a>b@busradio.in', 'a"b@busradio.in', "a'b@busradio.in"]) {
      expect(no('supportEmail', bad)).toBeTruthy();
    }
  });

  it('keeps the office address to 300 characters over several lines', () => {
    expect(ok('officeAddress', ' 12 Anna Salai \r\n\r\n\r\n Chennai 600002 ')).toBe('12 Anna Salai\n\nChennai 600002');
    expect(ok('officeAddress', '   ')).toBeNull();
    expect(ok('officeAddress', 'a'.repeat(300))).toHaveLength(300);
    expect(no('officeAddress', 'a'.repeat(301))).toContain('300');
  });

  it('takes a GSTIN in its 15-character form, upper-cased', () => {
    expect(ok('gstin', ' 33abcde1234f1z5 ')).toBe('33ABCDE1234F1Z5');
    expect(ok('gstin', '')).toBeNull();
    expect(no('gstin', '33ABCDE1234F1Z')).toContain('15');
    expect(no('gstin', '33ABCDE1234F1X5')).toContain('15');
  });
});

describe('booking site', () => {
  it('takes the notice switch as a true or false only', () => {
    expect(ok('noticeOn', true)).toBe(true);
    expect(ok('noticeOn', false)).toBe(false);
    expect(no('noticeOn', 'yes')).toBeTruthy();
  });

  it('keeps the notice to one line of plain words, 200 characters at most', () => {
    expect(ok('noticeText', '  Pongal rush:   book early,\nbuses fill fast. ')).toBe('Pongal rush: book early, buses fill fast.');
    expect(ok('noticeText', '')).toBeNull();
    expect(ok('noticeText', 'a'.repeat(200))).toHaveLength(200);
    expect(no('noticeText', 'a'.repeat(201))).toContain('200');
    expect(no('noticeText', 'Book <b>now</b>')).toContain('<');
  });

  it('keeps up to 8 trip rules of 160 characters each, blank lines dropped', () => {
    expect(ok('tripRules', ['  Carry an ID.  ', '', '   ', 'Be early.'])).toEqual(['Carry an ID.', 'Be early.']);
    expect(ok('tripRules', [])).toEqual([]);
    expect(ok('tripRules', Array.from({ length: 8 }, (_, i) => `Rule ${i + 1}.`))).toHaveLength(8);
    expect(no('tripRules', Array.from({ length: 9 }, (_, i) => `Rule ${i + 1}.`))).toContain('8');
    expect(no('tripRules', ['Fine.', 'x'.repeat(161)])).toContain('Line 2');
    expect(no('tripRules', ['<script>'])).toContain('<');
    expect(no('tripRules', 'Carry an ID.')).toBeTruthy();
  });
});

describe('the sentences the settings page shows', () => {
  it('says when requests go to the team', () => {
    expect(escalationSentence({ requestEscalateMinutes: 10, requestEscalateUrgentMinutes: 3, requestUrgentHours: 6 })).toBe(
      'Requests go to the team after 10 minutes (3 minutes within 6 hours of boarding).',
    );
    expect(escalationSentence({ requestEscalateMinutes: 1, requestEscalateUrgentMinutes: 1, requestUrgentHours: 1 })).toBe(
      'Requests go to the team after 1 minute (1 minute within 1 hour of boarding).',
    );
  });

  it('says when team sales close', () => {
    expect(cutoffSentence(30)).toBe('Team sales close 30 minutes before boarding.');
    expect(cutoffSentence(1)).toBe('Team sales close 1 minute before boarding.');
    expect(cutoffSentence(0)).toBe('Team sales stay open until the bus leaves the boarding stop.');
  });
});

describe('needHelp', () => {
  it('is there only when a phone or an email is set', () => {
    expect(needHelp({ ...SETTING_DEFAULTS })).toBeNull();
    expect(needHelp({ ...SETTING_DEFAULTS, officeAddress: 'Chennai' })).toBeNull();
    expect(needHelp({ ...SETTING_DEFAULTS, supportPhone: '9840012345' })).toEqual({
      name: 'Bus Radio',
      phone: { href: 'tel:+919840012345', text: '98400 12345' },
      email: null,
      address: null,
      gstin: null,
    });
    expect(needHelp({ ...SETTING_DEFAULTS, supportEmail: 'help@busradio.in', gstin: '33ABCDE1234F1Z5' })).toMatchObject({
      phone: null,
      email: { href: 'mailto:help@busradio.in', text: 'help@busradio.in' },
      gstin: '33ABCDE1234F1Z5',
    });
  });
});

describe('days to book ahead', () => {
  const NOW = new Date('2026-11-24T06:30:00Z'); // noon in India, Tue 24 Nov
  it('names the last India day on sale, and says whether a boarding time is on sale', () => {
    expect(lastSaleDay(NOW, 30)).toBe('2026-12-24');
    // 21:30 in India on 24 Dec is on sale; 03:00 on 25 Dec is not
    expect(onSale(new Date('2026-12-24T16:00:00Z'), NOW, 30)).toBe(true);
    expect(onSale(new Date('2026-12-24T21:30:00Z'), NOW, 30)).toBe(false);
  });
});

describe('ruleParts', () => {
  it('bolds a line’s first sentence only when another follows', () => {
    expect(ruleParts('Cancelling. Ask from My trips.')).toEqual({ lead: 'Cancelling.', rest: 'Ask from My trips.' });
    expect(ruleParts('Carry an ID.')).toEqual({ lead: '', rest: 'Carry an ID.' });
    expect(ruleParts('Carry an ID')).toEqual({ lead: '', rest: 'Carry an ID' });
  });
});
