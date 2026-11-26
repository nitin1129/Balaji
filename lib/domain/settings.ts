// The admin's settings: every key, its default, its check and the words it refuses with, plus the
// sentences the settings page previews. No database here: the server keeps them
// (lib/server/settings.ts) and the settings page checks with the same rules as it is typed.
import { addDays } from '@/lib/domain/documents';
import { formatIstDate, formatPhone, istDateKey } from '@/lib/format';
import { HOLD_LIMITS, STAFF_MAX_SEATS } from './booking';
import { isEmail, normalizePhone } from './contact';

export type Settings = {
  /** How long staff hold seats before they are let go, in minutes. */
  holdMinutes: number;

  /** Business details, shown to customers (the booking footer, the ticket page). */
  businessName: string;
  /** As normalizePhone keeps it, or null. */
  supportPhone: string | null;
  supportEmail: string | null;
  /** Several lines. */
  officeAddress: string | null;
  gstin: string | null;

  /** Booking rules for staff. */
  staffMaxSeats: number;
  /** Admin and the ticket team stop selling this many minutes before boarding (the trip's conductor never). */
  saleCutoffMinutes: number;
  /** A seat request goes to admin and the team after this long... */
  requestEscalateMinutes: number;
  /** ...or after this long when boarding is within requestUrgentHours. */
  requestEscalateUrgentMinutes: number;
  requestUrgentHours: number;

  /** Customer enquiries. */
  enquiryMaxSeats: number;
  enquiryMaxOpenPerTrip: number;
  enquiryMaxOpenAhead: number;
  enquiryMaxPerDay: number;
  /** Search finds buses up to this many days ahead. */
  bookAheadDays: number;

  /** The booking site: a notice over the search pages, and the trip page's "Good to know" lines. */
  noticeOn: boolean;
  noticeText: string | null;
  tripRules: string[];

  /** Enquiry routing (step 6): the city's agents have an enquiry this long before the team's queue takes it... */
  enquiryClaimMinutes: number;
  /** ...or this long when boarding is today or tomorrow (India time). Never longer than the usual. */
  enquiryClaimMinutesSoon: number;

  /** Agents (step 6): the default commission, in basis points (500 = 5 %), for agents without their own rate. */
  agentCommissionBps: number;

  /** Payments (step 7): each new pay request uses the next active UPI ID (off: always the first by order). */
  upiRotation: boolean;
  /** A payment screenshot stretches the booking's hold to at least this many minutes from the upload, once (0 = never). */
  proofHoldMinutes: number;

  /** Cancellations (step 8): refund tiers by hours before the passenger's boarding, highest first, the last at 0 h. After boarding: 0 %. */
  cancellationTiers: RefundTier[];

  /** Messages (step 8): send tickets and notices by email (needs the SMTP keys too) and by SMS (needs the Fast2SMS key). */
  emailOn: boolean;
  smsOn: boolean;
};

/** A refund tier: cancelling at least `minHours` before boarding refunds `percent` of the total. */
export type RefundTier = { minHours: number; percent: number };

/** Owner to provide the real tiers: 48 h or more 90 %, 24 to 48 h 50 %, under 24 h 10 % (after boarding 0 %). */
export const DEFAULT_REFUND_TIERS: RefundTier[] = [
  { minHours: 48, percent: 90 },
  { minHours: 24, percent: 50 },
  { minHours: 0, percent: 10 },
];

export const REFUND_TIER_LIMITS = { min: 2, max: 6, maxHours: 720 } as const;

export type SettingKey = keyof Settings;

/** The trip page's "Good to know" lines as they were written before they became a setting. */
export const DEFAULT_TRIP_RULES: string[] = [
  'Booking is by enquiry. Send your seats and details. Our team or an agent confirms the seats and the fare, then you pay and get your ticket.',
  'Seats free part of the way. The conductor decides on these. If they say yes, you may get this seat for part of the trip and another seat for the rest.',
  'Cancelling. Ask from My trips. Our team tells you what can be refunded before anything is final.',
  'On the day. Times are India time. Be at your boarding point a little early with your ticket on your phone.',
];

export const SETTING_DEFAULTS: Settings = {
  holdMinutes: HOLD_LIMITS.default,
  businessName: 'Bus Radio',
  supportPhone: null,
  supportEmail: null,
  officeAddress: null,
  gstin: null,
  staffMaxSeats: STAFF_MAX_SEATS,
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
  cancellationTiers: DEFAULT_REFUND_TIERS,
  emailOn: true,
  smsOn: false,
};

export const SETTING_KEYS = Object.keys(SETTING_DEFAULTS) as SettingKey[];

type NumberKey = {
  [K in SettingKey]: Settings[K] extends number ? K : never;
}[SettingKey];

/** The range of each whole-number setting, and the word for its unit. */
export const NUMBER_LIMITS: Record<NumberKey, { min: number; max: number; unit: string }> = {
  holdMinutes: { min: HOLD_LIMITS.min, max: HOLD_LIMITS.max, unit: 'minutes' },
  staffMaxSeats: { min: 1, max: STAFF_MAX_SEATS, unit: 'seats' },
  saleCutoffMinutes: { min: 0, max: 180, unit: 'minutes' },
  requestEscalateMinutes: { min: 1, max: 60, unit: 'minutes' },
  requestEscalateUrgentMinutes: { min: 1, max: 30, unit: 'minutes' },
  requestUrgentHours: { min: 1, max: 24, unit: 'hours' },
  enquiryMaxSeats: { min: 1, max: 6, unit: 'seats' },
  enquiryMaxOpenPerTrip: { min: 1, max: 10, unit: 'enquiries' },
  enquiryMaxOpenAhead: { min: 1, max: 50, unit: 'enquiries' },
  enquiryMaxPerDay: { min: 1, max: 100, unit: 'enquiries' },
  bookAheadDays: { min: 7, max: 365, unit: 'days' },
  enquiryClaimMinutes: { min: 1, max: 120, unit: 'minutes' },
  enquiryClaimMinutesSoon: { min: 1, max: 60, unit: 'minutes' },
  agentCommissionBps: { min: 0, max: 5000, unit: 'basis points' },
  proofHoldMinutes: { min: 0, max: 120, unit: 'minutes' },
};

export const TEXT_LIMITS = { businessName: { min: 2, max: 80 }, officeAddress: 300, noticeText: 200, tripRules: { lines: 8, chars: 160 } } as const;

/** The settings page's cards: which keys each one saves. */
export const SETTING_GROUPS = {
  business: ['businessName', 'supportPhone', 'supportEmail', 'officeAddress', 'gstin'],
  booking: ['holdMinutes', 'staffMaxSeats', 'saleCutoffMinutes', 'requestEscalateMinutes', 'requestEscalateUrgentMinutes', 'requestUrgentHours'],
  enquiries: ['enquiryMaxSeats', 'enquiryMaxOpenPerTrip', 'enquiryMaxOpenAhead', 'enquiryMaxPerDay', 'bookAheadDays'],
  site: ['noticeOn', 'noticeText', 'tripRules'],
  routing: ['enquiryClaimMinutes', 'enquiryClaimMinutesSoon'],
  agents: ['agentCommissionBps'],
  payments: ['upiRotation', 'proofHoldMinutes'],
  cancellation: ['cancellationTiers'],
  messages: ['emailOn', 'smsOn'],
} as const satisfies Record<string, readonly SettingKey[]>;

export type SettingGroup = keyof typeof SETTING_GROUPS;

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
/** Characters that would add to or break a mailto: link (or the page around it); a # would cut the address short. */
const EMAIL_UNSAFE = /[?&#,;%<>"']/;
const HAS_TAG = /[<>]/;

type Clean<T> = { ok: true; value: T } | { ok: false; error: string };
const good = <T>(value: T): Clean<T> => ({ ok: true, value });
const bad = (error: string): Clean<never> => ({ ok: false, error });

/** Empty text (or null) is "not set". */
const blank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

function wholeNumber(key: NumberKey, v: unknown): Clean<number> {
  const { min, max, unit } = NUMBER_LIMITS[key];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    return bad(key === 'holdMinutes' ? `Pick a hold time from ${min} to ${max} minutes.` : `Pick a whole number from ${min} to ${max} ${unit}.`);
  }
  return good(v);
}

const onOff = (what: string) => (v: unknown) => (typeof v === 'boolean' ? good(v) : bad(`Switch ${what} on or off.`));

const CLEAN: { [K in SettingKey]: (v: unknown) => Clean<Settings[K]> } = {
  holdMinutes: (v) => wholeNumber('holdMinutes', v),
  businessName: (v) => {
    const s = typeof v === 'string' ? oneLine(v) : '';
    const { min, max } = TEXT_LIMITS.businessName;
    return typeof v === 'string' && s.length >= min && s.length <= max ? good(s) : bad(`Type the business name, ${min} to ${max} characters.`);
  },
  supportPhone: (v) => {
    if (blank(v)) return good(null);
    const p = typeof v === 'string' ? normalizePhone(v.slice(0, 40)) : null;
    return p ? good(p) : bad('Type a 10-digit mobile number, or leave it empty.');
  },
  supportEmail: (v) => {
    if (blank(v)) return good(null);
    const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
    return e && isEmail(e) && !EMAIL_UNSAFE.test(e) ? good(e) : bad('Type an email like help@example.com, or leave it empty.');
  },
  officeAddress: (v) => {
    if (blank(v)) return good(null);
    if (typeof v !== 'string') return bad('Type the address as plain text.');
    const lines = v
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((l) => l.replace(/[ \t]+/g, ' ').trim());
    // no more than one empty line in a row, none at either end
    const tidy = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (tidy.length > TEXT_LIMITS.officeAddress) return bad(`Keep the address to ${TEXT_LIMITS.officeAddress} characters.`);
    return good(tidy);
  },
  gstin: (v) => {
    if (blank(v)) return good(null);
    const g = typeof v === 'string' ? v.replace(/\s+/g, '').toUpperCase() : '';
    return GSTIN.test(g) ? good(g) : bad('A GSTIN is 15 characters, like 33ABCDE1234F1Z5. Check it, or leave it empty.');
  },
  staffMaxSeats: (v) => wholeNumber('staffMaxSeats', v),
  saleCutoffMinutes: (v) => wholeNumber('saleCutoffMinutes', v),
  requestEscalateMinutes: (v) => wholeNumber('requestEscalateMinutes', v),
  requestEscalateUrgentMinutes: (v) => wholeNumber('requestEscalateUrgentMinutes', v),
  requestUrgentHours: (v) => wholeNumber('requestUrgentHours', v),
  enquiryMaxSeats: (v) => wholeNumber('enquiryMaxSeats', v),
  enquiryMaxOpenPerTrip: (v) => wholeNumber('enquiryMaxOpenPerTrip', v),
  enquiryMaxOpenAhead: (v) => wholeNumber('enquiryMaxOpenAhead', v),
  enquiryMaxPerDay: (v) => wholeNumber('enquiryMaxPerDay', v),
  bookAheadDays: (v) => wholeNumber('bookAheadDays', v),
  noticeOn: (v) => (typeof v === 'boolean' ? good(v) : bad('Switch the notice on or off.')),
  noticeText: (v) => {
    if (blank(v)) return good(null);
    if (typeof v !== 'string') return bad('Type the notice as plain words.');
    const s = oneLine(v);
    if (HAS_TAG.test(s)) return bad('Plain words only: take out the < and > signs.');
    if (s.length > TEXT_LIMITS.noticeText) return bad(`Keep the notice to ${TEXT_LIMITS.noticeText} characters.`);
    return good(s);
  },
  tripRules: (v) => {
    const { lines, chars } = TEXT_LIMITS.tripRules;
    if (!Array.isArray(v) || v.some((l) => typeof l !== 'string')) return bad('Type each line as plain words.');
    const kept = (v as string[]).map(oneLine).filter(Boolean);
    if (kept.length > lines) return bad(`Keep it to ${lines} lines.`);
    const long = kept.findIndex((l) => l.length > chars);
    if (long >= 0) return bad(`Line ${long + 1} is longer than ${chars} characters. Shorten it.`);
    const tag = kept.findIndex((l) => HAS_TAG.test(l));
    if (tag >= 0) return bad(`Line ${tag + 1}: plain words only, take out the < and > signs.`);
    return good(kept);
  },
  enquiryClaimMinutes: (v) => wholeNumber('enquiryClaimMinutes', v),
  enquiryClaimMinutesSoon: (v) => wholeNumber('enquiryClaimMinutesSoon', v),
  agentCommissionBps: (v) => {
    const { min, max } = NUMBER_LIMITS.agentCommissionBps;
    return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? good(v) : bad(`Pick a rate from ${min / 100} % to ${max / 100} %.`);
  },
  upiRotation: onOff('rotation'),
  proofHoldMinutes: (v) => wholeNumber('proofHoldMinutes', v),
  cancellationTiers: (v) => checkRefundTiers(v),
  emailOn: onOff('email'),
  smsOn: onOff('SMS'),
};

/**
 * Refund tiers as the admin typed them: 2 to 6 rows of whole hours (0 to 720) and percents (0 to
 * 100), hours strictly falling, the last at 0 h. A JSON string of the same is taken too.
 */
export function checkRefundTiers(input: unknown): Clean<RefundTier[]> {
  let v = input;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return bad('Set the refund tiers again.');
    }
  }
  const { min, max, maxHours } = REFUND_TIER_LIMITS;
  if (!Array.isArray(v) || v.length < min || v.length > max) return bad(`Keep ${min} to ${max} refund tiers.`);
  const tiers: RefundTier[] = [];
  for (const [i, row] of v.entries()) {
    const r = row as { minHours?: unknown; percent?: unknown } | null;
    const h = r?.minHours;
    const p = r?.percent;
    if (typeof h !== 'number' || !Number.isInteger(h) || h < 0 || h > maxHours) return bad(`Tier ${i + 1}: pick whole hours from 0 to ${maxHours}.`);
    if (typeof p !== 'number' || !Number.isInteger(p) || p < 0 || p > 100) return bad(`Tier ${i + 1}: pick a refund from 0 to 100 %.`);
    if (i > 0 && h >= tiers[i - 1].minHours) return bad(`Tier ${i + 1}: make its hours fewer than the tier above (${tiers[i - 1].minHours} h).`);
    tiers.push({ minHours: h, percent: p });
  }
  if (tiers[tiers.length - 1].minHours !== 0) return bad('The last tier starts at 0 hours (cancelling just before boarding).');
  return good(tiers);
}

/** One setting's value tidied (trimmed, phone normalised, GSTIN upper-cased...), or why it can't be used. */
export function cleanSetting<K extends SettingKey>(key: K, value: unknown): Clean<Settings[K]> {
  return CLEAN[key](value) as Clean<Settings[K]>;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Requests go to the team after 10 minutes (3 minutes within 6 hours of boarding)." */
export function escalationSentence(s: Pick<Settings, 'requestEscalateMinutes' | 'requestEscalateUrgentMinutes' | 'requestUrgentHours'>): string {
  return `Requests go to the team after ${count(s.requestEscalateMinutes, 'minute')} (${count(s.requestEscalateUrgentMinutes, 'minute')} within ${count(s.requestUrgentHours, 'hour')} of boarding).`;
}

/** "Team sales close 30 minutes before boarding." */
export function cutoffSentence(minutes: number): string {
  return minutes > 0 ? `Team sales close ${count(minutes, 'minute')} before boarding.` : 'Team sales stay open until the bus leaves the boarding stop.';
}

export type NeedHelp = {
  name: string;
  phone: { href: string; text: string } | null;
  email: { href: string; text: string } | null;
  address: string | null;
  gstin: string | null;
};

/** The booking footer's "Need help?" block: only when a phone or an email is set. */
export function needHelp(s: Pick<Settings, 'businessName' | 'supportPhone' | 'supportEmail' | 'officeAddress' | 'gstin'>): NeedHelp | null {
  if (!s.supportPhone && !s.supportEmail) return null;
  const tel = s.supportPhone ? (/^\d{10}$/.test(s.supportPhone) ? `+91${s.supportPhone}` : s.supportPhone) : null;
  return {
    name: s.businessName,
    phone: s.supportPhone && tel ? { href: `tel:${tel}`, text: formatPhone(s.supportPhone) } : null,
    email: s.supportEmail ? { href: `mailto:${encodeURI(s.supportEmail)}`, text: s.supportEmail } : null,
    address: s.officeAddress,
    gstin: s.gstin,
  };
}

/** The settings a customer page needs: business details, the notice, the trip rules, the limits. Nothing else leaves the server. */
export type PublicSettings = Pick<
  Settings,
  'businessName' | 'supportPhone' | 'supportEmail' | 'officeAddress' | 'gstin' | 'noticeOn' | 'noticeText' | 'tripRules' | 'enquiryMaxSeats' | 'bookAheadDays'
>;

/* ---------- reading what is stored ---------- */

/**
 * A stored value: settings are stored as `{"v": value}`. MySQL hands a JSON column back parsed and
 * MariaDB hands it back as text, so a bare JSON string ("9840012345") could not be told from text
 * that needs parsing; inside an object it always can. Rows saved bare before (holdMinutes, step 5
 * task 1) still read: text is parsed when it is JSON, and kept as it is when it is not.
 */
export function unwrapStored(raw: unknown): unknown {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return raw;
    }
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && 'v' in value) return (value as { v: unknown }).v;
  return value;
}

/** The settings from their rows: each key's value when it reads right, else its default. Unknown keys are left out. */
export function settingsFromRows(rows: { key: string; value: unknown }[]): Settings {
  const out: Settings = { ...SETTING_DEFAULTS };
  for (const key of SETTING_KEYS) {
    const row = rows.find((r) => r.key === key);
    if (!row) continue;
    const r = cleanSetting(key, unwrapStored(row.value));
    if (r.ok) (out as Record<SettingKey, unknown>)[key] = r.value;
  }
  return out;
}

/* ---------- days to book ahead ---------- */

/** The last India day seats are on sale for: today plus the admin's days ahead. */
export function lastSaleDay(now: Date, bookAheadDays: number): string {
  return addDays(istDateKey(now), bookAheadDays);
}

/** Whether a bus boarding at `boardAt` is on sale yet (its India boarding day is not past the last day). */
export function onSale(boardAt: Date, now: Date, bookAheadDays: number): boolean {
  return istDateKey(boardAt) <= lastSaleDay(now, bookAheadDays);
}

/** "This date is not on sale yet. We sell seats up to 90 days ahead, so up to Mon, 23 Feb." */
export function notOnSale(now: Date, bookAheadDays: number): string {
  const [y, m, d] = lastSaleDay(now, bookAheadDays).split('-').map(Number);
  return `This date is not on sale yet. We sell seats up to ${bookAheadDays} days ahead, so up to ${formatIstDate(new Date(Date.UTC(y, m - 1, d, 6)))}.`;
}

/* ---------- the trip page's lines ---------- */

/**
 * A "Good to know" line as its title and the rest: "Cancelling. Ask from My trips." is "Cancelling."
 * in bold and the rest plain. A line of one sentence has no title: all of it is plain.
 */
export function ruleParts(line: string): { lead: string; rest: string } {
  const m = /^(.+?[.!?:])\s+(\S.*)$/.exec(line);
  return m ? { lead: m[1], rest: m[2] } : { lead: '', rest: line };
}
