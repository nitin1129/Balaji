/* A driver's or cleaner's paperwork: which kinds there are, how near each is to running out, and
   how an Aadhaar number is shown. Pure: no database, no clock. Every date is a calendar day as
   "YYYY-MM-DD" (India's day, as the forms pick it); "today" is passed in by the caller. */

export const DOCUMENT_TYPES = ['licence', 'badge', 'aadhaar', 'police', 'medical', 'address', 'other'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** Only drivers carry a driving licence and a PSV badge. */
export const DRIVER_ONLY: readonly DocumentType[] = ['licence', 'badge'];

/** A document can hold this many files: front and back, or the pages of a PDF scan. */
export const MAX_DOCUMENT_FILES = 4;

/** Within this many days of its expiry a document is shown as running out. */
export const SOON_DAYS = 30;

const TITLES: Record<DocumentType, string> = {
  licence: 'Driving licence',
  badge: 'PSV badge',
  aadhaar: 'Aadhaar',
  police: 'Police verification',
  medical: 'Medical fitness',
  address: 'Address proof',
  other: 'Other document',
};

export const isDocumentType = (value: unknown): value is DocumentType =>
  typeof value === 'string' && (DOCUMENT_TYPES as readonly string[]).includes(value);

/** The kinds of document a role keeps, in the order the file lists them. */
export function documentTypesFor(role: 'driver' | 'cleaner'): DocumentType[] {
  return DOCUMENT_TYPES.filter((t) => role === 'driver' || !DRIVER_ONLY.includes(t));
}

/** "Driving licence"; an other document by the name the admin gave it. */
export function documentTitle(type: DocumentType, label?: string | null): string {
  if (type === 'other' && label && label.trim()) return label.trim();
  return TITLES[type];
}

/* ---------- calendar days ---------- */

const DAY_MS = 86_400_000;

/** A real calendar day written "YYYY-MM-DD". */
export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const utc = (key: string) => Date.parse(`${key}T00:00:00Z`);

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/** The day `days` after `key`. */
export function addDays(key: string, days: number): string {
  return new Date(utc(key) + days * DAY_MS).toISOString().slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2027-03-05" -> "5 Mar 2027". */
export function formatDateKey(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/* ---------- expiry ---------- */

export type ExpiryStatus = 'ok' | 'soon' | 'expired' | 'none';
export type DocumentStatus = { status: ExpiryStatus; days: number | null };

/**
 * How a document stands on `today`: expired once its expiry date has passed (it is good through
 * that day), soon from that day back to 30 days out, ok beyond, none without an expiry date.
 * `days` is the days left (negative once expired).
 */
export function documentStatus(expiresOn: string | null | undefined, today: string): DocumentStatus {
  if (!expiresOn) return { status: 'none', days: null };
  const days = daysBetween(today, expiresOn);
  return { status: days < 0 ? 'expired' : days <= SOON_DAYS ? 'soon' : 'ok', days };
}

const RANK: Record<ExpiryStatus, number> = { expired: 3, soon: 2, ok: 1, none: 0 };

/** The status that most needs attention; between two alike, the one that runs out first. */
export function worstStatus<T extends DocumentStatus>(statuses: T[]): T | DocumentStatus {
  let worst: T | DocumentStatus = { status: 'none', days: null };
  for (const s of statuses) {
    const better = RANK[s.status] > RANK[worst.status];
    const sooner = RANK[s.status] === RANK[worst.status] && s.days !== null && (worst.days === null || s.days < worst.days);
    if (better || sooner) worst = s;
  }
  return worst;
}

/** "Expired on 20 Nov 2026", "Expires today", "Expires in 12 days", "Valid till 1 Jun 2027". */
export function expiryText(s: DocumentStatus, expiresOn: string | null): string {
  if (s.status === 'none' || s.days === null || !expiresOn) return 'No expiry date';
  if (s.status === 'expired') return `Expired on ${formatDateKey(expiresOn)}`;
  if (s.status === 'soon') return s.days === 0 ? 'Expires today' : s.days === 1 ? 'Expires tomorrow' : `Expires in ${s.days} days`;
  return `Valid till ${formatDateKey(expiresOn)}`;
}

/* ---------- Aadhaar ---------- */

/** An Aadhaar number as it may be shown: only the last four digits, "XXXX XXXX 1234". */
export function maskAadhaar(number: string | null | undefined): string {
  if (!number) return '';
  const digits = number.replace(/\D/g, '');
  return `XXXX XXXX ${digits.length >= 4 ? digits.slice(-4) : 'XXXX'}`;
}
