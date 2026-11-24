import {
  bigint,
  boolean,
  date,
  datetime,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

/*
 * One schema for MySQL 8 (local) and MariaDB 10.6+ (Hostinger): no CHECK
 * constraints, no generated columns. Rules are enforced in code and by the
 * unique keys below.
 *
 *  - money is integer paise
 *  - DATETIME columns hold UTC (the connection pins its session to UTC)
 *  - DATE columns reach code as "YYYY-MM-DD" strings
 *  - `row`, `key`, `value` and `point` are reserved or awkward words in MySQL:
 *    always backtick them in hand-written SQL (Drizzle does it for you)
 */

/** bigint unsigned auto_increment primary key */
const id = () => bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey();
/** bigint unsigned column, to match an id */
const idRef = (name: string) => bigint(name, { mode: 'number', unsigned: true });
const createdAt = () => timestamp('created_at').notNull().defaultNow();

export const buses = mysqlTable(
  'buses',
  {
    id: id(),
    code: varchar('code', { length: 64 }).notNull(), // e.g. bus_101
    name: varchar('name', { length: 191 }).notNull(),
    amenities: json('amenities').$type<string[]>().notNull(),
    isActive: boolean('is_active').notNull().default(true),
    isAc: boolean('is_ac').notNull().default(false),
    busType: mysqlEnum('bus_type', ['seater', 'sleeper', 'seater_sleeper']).notNull().default('seater'),
    seatPattern: varchar('seat_pattern', { length: 8 }).notNull().default('2+2'), // 2+2, 2+1, 1+1
    registration: varchar('registration', { length: 20 }), // e.g. TN 01 AB 1234
    makeModel: varchar('make_model', { length: 80 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('buses_code_unique').on(t.code)],
);

export const users = mysqlTable(
  'users',
  {
    id: id(),
    role: mysqlEnum('role', ['admin', 'team', 'conductor', 'agent', 'customer']).notNull(),
    name: varchar('name', { length: 191 }).notNull(),
    phone: varchar('phone', { length: 32 }),
    email: varchar('email', { length: 191 }),
    passwordHash: varchar('password_hash', { length: 255 }),
    busId: idRef('bus_id').references(() => buses.id, { onDelete: 'restrict' }), // conductors
    canEditUpi: boolean('can_edit_upi').notNull().default(false),
    status: mysqlEnum('status', ['active', 'pending', 'disabled']).notNull().default('active'),
    // goes up when the password is reset or the account is disabled: sessions signed in under an
    // older number are no longer accepted, so the person is signed out everywhere
    sessionVersion: int('session_version').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('users_phone_unique').on(t.phone), uniqueIndex('users_email_unique').on(t.email)],
);

/**
 * Drivers and cleaners: they work on the buses but never sign in, so they are not users. Conductors stay
 * staff accounts. A phone (as normalizePhone keeps it) belongs to one driver and one cleaner at most.
 */
export const crew = mysqlTable(
  'crew',
  {
    id: id(),
    role: mysqlEnum('role', ['driver', 'cleaner']).notNull(),
    name: varchar('name', { length: 191 }).notNull(),
    phone: varchar('phone', { length: 32 }).notNull(),
    licenceNo: varchar('licence_no', { length: 32 }), // drivers only, optional
    status: mysqlEnum('status', ['active', 'disabled']).notNull().default('active'),
    // their file: all optional. The photo is under UPLOAD_DIR/private/crew/, served to admins only.
    photoPath: varchar('photo_path', { length: 255 }),
    dob: date('dob', { mode: 'string' }),
    bloodGroup: varchar('blood_group', { length: 3 }), // A+ ... O-
    joinedOn: date('joined_on', { mode: 'string' }),
    address: varchar('address', { length: 500 }),
    emergencyName: varchar('emergency_name', { length: 191 }),
    emergencyPhone: varchar('emergency_phone', { length: 32 }), // as normalizePhone keeps it
    licenceClass: varchar('licence_class', { length: 64 }), // drivers only, e.g. TRANSPORT
    notes: varchar('notes', { length: 1000 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('crew_role_phone_unique').on(t.role, t.phone)],
);

/**
 * A crew member's paperwork: one row per document (a licence, an Aadhaar card...), with up to four
 * files (front and back, or scanned pages). One of each type per person except `other`, which the
 * admin names in `label`; that rule is kept in code. An Aadhaar number is kept as its 12 digits and
 * only ever shown masked.
 */
export const crewDocuments = mysqlTable(
  'crew_documents',
  {
    id: id(),
    crewId: idRef('crew_id')
      .notNull()
      .references(() => crew.id, { onDelete: 'restrict' }),
    type: mysqlEnum('type', ['licence', 'badge', 'aadhaar', 'police', 'medical', 'address', 'other']).notNull(),
    label: varchar('label', { length: 64 }), // `other` only
    number: varchar('number', { length: 64 }),
    issuedOn: date('issued_on', { mode: 'string' }),
    expiresOn: date('expires_on', { mode: 'string' }),
    notes: varchar('notes', { length: 500 }),
    createdAt: createdAt(),
  },
  (t) => [index('crew_documents_crew_idx').on(t.crewId), index('crew_documents_expires_idx').on(t.expiresOn)],
);

/** The copies of a document: images or PDFs under UPLOAD_DIR/private/crew/, served to admins only. */
export const crewDocumentFiles = mysqlTable(
  'crew_document_files',
  {
    id: id(),
    documentId: idRef('document_id')
      .notNull()
      .references(() => crewDocuments.id, { onDelete: 'restrict' }),
    path: varchar('path', { length: 255 }).notNull(),
    mime: varchar('mime', { length: 64 }).notNull(),
    sort: int('sort').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('crew_document_files_document_idx').on(t.documentId), uniqueIndex('crew_document_files_path_unique').on(t.path)],
);

export const busPhotos = mysqlTable('bus_photos', {
  id: id(),
  busId: idRef('bus_id')
    .notNull()
    .references(() => buses.id, { onDelete: 'restrict' }),
  path: varchar('path', { length: 255 }).notNull(),
  sort: int('sort').notNull().default(0),
  createdAt: createdAt(),
});

export const seats = mysqlTable(
  'seats',
  {
    id: id(),
    busId: idRef('bus_id')
      .notNull()
      .references(() => buses.id, { onDelete: 'restrict' }),
    label: varchar('label', { length: 16 }).notNull(),
    // a seater takes one cell and sits on the lower deck only; a sleeper berth takes one column by two
    // rows (`row` is its front row) on either deck. Overlaps are checked in code (lib/domain/layout.ts).
    kind: mysqlEnum('kind', ['seater', 'sleeper']).notNull(),
    deck: mysqlEnum('deck', ['lower', 'upper']).notNull(),
    row: int('row').notNull(),
    col: int('col').notNull(),
    isQuota: boolean('is_quota').notNull().default(false),
    isDouble: boolean('is_double').notNull().default(false), // one half of a double berth
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('seats_bus_label_unique').on(t.busId, t.label),
    uniqueIndex('seats_bus_deck_row_col_unique').on(t.busId, t.deck, t.row, t.col),
  ],
);

export const routes = mysqlTable('routes', {
  id: id(),
  name: varchar('name', { length: 191 }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
});

export const stops = mysqlTable(
  'stops',
  {
    id: id(),
    routeId: idRef('route_id')
      .notNull()
      .references(() => routes.id, { onDelete: 'restrict' }),
    seq: int('seq').notNull(), // 0-based position along the route
    city: varchar('city', { length: 128 }).notNull(),
    point: varchar('point', { length: 191 }).notNull(),
    minutesFromStart: int('minutes_from_start').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('stops_route_seq_unique').on(t.routeId, t.seq)],
);

export const fares = mysqlTable(
  'fares',
  {
    id: id(),
    routeId: idRef('route_id')
      .notNull()
      .references(() => routes.id, { onDelete: 'restrict' }),
    fromSeq: int('from_seq').notNull(),
    toSeq: int('to_seq').notNull(),
    seatClass: mysqlEnum('seat_class', ['seater', 'sleeper_lower', 'sleeper_upper']).notNull(),
    amountPaise: int('amount_paise').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('fares_route_from_to_class_unique').on(t.routeId, t.fromSeq, t.toSeq, t.seatClass)],
);

export const surcharges = mysqlTable('surcharges', {
  id: id(),
  name: varchar('name', { length: 191 }).notNull(),
  percent: int('percent').notNull(),
  dateFrom: date('date_from', { mode: 'string' }),
  dateTo: date('date_to', { mode: 'string' }),
  weekdays: int('weekdays'), // bitmask, Sun=1 ... Sat=64
  routeId: idRef('route_id').references(() => routes.id, { onDelete: 'restrict' }),
  busId: idRef('bus_id').references(() => buses.id, { onDelete: 'restrict' }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
});

export const schedules = mysqlTable('schedules', {
  id: id(),
  busId: idRef('bus_id')
    .notNull()
    .references(() => buses.id, { onDelete: 'restrict' }),
  routeId: idRef('route_id')
    .notNull()
    .references(() => routes.id, { onDelete: 'restrict' }),
  departTime: varchar('depart_time', { length: 5 }).notNull(), // HH:MM, IST
  weekdays: int('weekdays').notNull(), // bitmask, Sun=1 ... Sat=64
  dateFrom: date('date_from', { mode: 'string' }).notNull(),
  dateTo: date('date_to', { mode: 'string' }).notNull(),
  // who works its trips: copied onto each trip when it is made, and changeable per trip
  driverId: idRef('driver_id').references(() => crew.id, { onDelete: 'restrict' }),
  conductorId: idRef('conductor_id').references(() => users.id, { onDelete: 'restrict' }),
  cleanerId: idRef('cleaner_id').references(() => crew.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
});

export const trips = mysqlTable(
  'trips',
  {
    id: id(),
    scheduleId: idRef('schedule_id').references(() => schedules.id, { onDelete: 'restrict' }),
    busId: idRef('bus_id')
      .notNull()
      .references(() => buses.id, { onDelete: 'restrict' }),
    routeId: idRef('route_id')
      .notNull()
      .references(() => routes.id, { onDelete: 'restrict' }),
    departAt: datetime('depart_at', { mode: 'date' }).notNull(), // UTC, leaving stop 0
    status: mysqlEnum('status', ['scheduled', 'cancelled', 'departed']).notNull().default('scheduled'),
    // the crew for this one trip, copied from its schedule (a sick driver is changed here, not there)
    driverId: idRef('driver_id').references(() => crew.id, { onDelete: 'restrict' }),
    conductorId: idRef('conductor_id').references(() => users.id, { onDelete: 'restrict' }),
    cleanerId: idRef('cleaner_id').references(() => crew.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('trips_bus_depart_unique').on(t.busId, t.departAt),
    // a day's trips (the Trips page, search), and each person's trips in a window (nobody on two buses)
    index('trips_depart_idx').on(t.departAt),
    index('trips_driver_depart_idx').on(t.driverId, t.departAt),
    index('trips_conductor_depart_idx').on(t.conductorId, t.departAt),
    index('trips_cleaner_depart_idx').on(t.cleanerId, t.departAt),
  ],
);

export const seatLegs = mysqlTable(
  'seat_legs',
  {
    id: id(),
    tripId: idRef('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'restrict' }),
    seatId: idRef('seat_id')
      .notNull()
      .references(() => seats.id, { onDelete: 'restrict' }),
    fromSeq: int('from_seq').notNull(),
    toSeq: int('to_seq').notNull(),
    kind: mysqlEnum('kind', ['booked', 'hold', 'request']).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date' }), // UTC
    bookingId: idRef('booking_id'), // Stage 2
    createdBy: idRef('created_by'),
    createdAt: createdAt(),
  },
  (t) => [index('seat_legs_trip_seat_idx').on(t.tripId, t.seatId)],
);

export const activityLog = mysqlTable(
  'activity_log',
  {
    id: id(),
    userId: idRef('user_id'),
    action: varchar('action', { length: 64 }).notNull(),
    entity: varchar('entity', { length: 64 }).notNull(),
    entityId: idRef('entity_id'),
    data: json('data'),
    createdAt: createdAt(),
  },
  // one bus's, person's or route's history on its profile, newest first
  (t) => [index('activity_log_entity_idx').on(t.entity, t.entityId, t.createdAt)],
);

/** One passenger on an enquiry, as the customer typed them. */
export type EnquiryPassenger = { name: string; age: number; gender: 'female' | 'male' | 'other' };

/** One asked-for seat, with the price quoted when the enquiry was sent (paise, surcharge included). */
export type EnquirySeat = {
  label: string;
  seatClass: 'seater' | 'sleeper_lower' | 'sleeper_upper';
  farePaise: number | null;
  /** Free only part of the way when sent: a request the conductor decides on. */
  partly: boolean;
  /** Partly free only: the stops (seq) it was free between, within the asked part. */
  freeFrom?: number;
  freeTo?: number;
  /** True for a partly free seat: the price holds only if the conductor agrees. */
  fareProvisional: boolean;
};

export const ENQUIRY_STATUSES = ['sent', 'claimed', 'seats_held', 'payment_check', 'ticketed', 'cancelled', 'expired'] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

/**
 * A customer asking for seats on a trip, for one part of its route. An enquiry never holds a seat:
 * an agent or the ticket team holds them when they pick it up (step 5). The prices are a snapshot
 * of what the customer was shown when they sent it, so later fare changes never alter it.
 */
export const enquiries = mysqlTable(
  'enquiries',
  {
    id: id(),
    customerId: idRef('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    tripId: idRef('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'restrict' }),
    fromSeq: int('from_seq').notNull(),
    toSeq: int('to_seq').notNull(),
    seats: json('seats').$type<EnquirySeat[]>().notNull(),
    seaterCount: int('seater_count').notNull().default(0),
    sleeperCount: int('sleeper_count').notNull().default(0),
    passengers: json('passengers').$type<EnquiryPassenger[]>().notNull(),
    contactPhone: varchar('contact_phone', { length: 32 }).notNull(), // as normalizePhone keeps it
    email: varchar('email', { length: 191 }),
    totalPaise: int('total_paise').notNull(),
    // the surcharge rule applied when it was sent (no foreign key: a rule may be deleted later)
    surchargePercent: int('surcharge_percent').notNull().default(0),
    surchargeRuleId: idRef('surcharge_rule_id'),
    surchargeName: varchar('surcharge_name', { length: 191 }),
    status: mysqlEnum('status', ENQUIRY_STATUSES).notNull().default('sent'),
    claimedBy: idRef('claimed_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  },
  (t) => [index('enquiries_customer_created_idx').on(t.customerId, t.createdAt), index('enquiries_trip_idx').on(t.tripId)],
);

/** What happened to an enquiry, oldest first: sent, claimed, seats held, cancelled... with who did it. */
export const enquiryEvents = mysqlTable(
  'enquiry_events',
  {
    id: id(),
    enquiryId: idRef('enquiry_id')
      .notNull()
      .references(() => enquiries.id, { onDelete: 'restrict' }),
    kind: varchar('kind', { length: 32 }).notNull(),
    text: varchar('text', { length: 500 }),
    byUser: idRef('by_user').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  },
  (t) => [index('enquiry_events_enquiry_idx').on(t.enquiryId, t.createdAt)],
);

export const settings = mysqlTable('settings', {
  key: varchar('key', { length: 128 }).primaryKey(),
  value: json('value').notNull(),
  createdAt: createdAt(),
});
