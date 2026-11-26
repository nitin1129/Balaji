import {
  type AnyMySqlColumn,
  bigint,
  boolean,
  date,
  datetime,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';
import { BOOKING_STATUSES } from '../domain/booking';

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
/** Tables from step 6 on: DATETIME (UTC, like every other time here), not TIMESTAMP. */
const createdAtDt = () => datetime('created_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`);
/** A nullable UTC DATETIME. */
const at = (name: string) => datetime(name, { mode: 'date' });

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
 * A travel agent's details (step 6): one row per `agent` user. The city is tidied on save ("  trichy "
 * is "Trichy"); enquiries go to the active agents whose city is the boarding or the drop city (the
 * column's collation makes the match case-insensitive). `commission_bps` null = the admin's default
 * (setting agentCommissionBps). An agent signs in only once approved (users.status 'active').
 */
export const agentProfiles = mysqlTable(
  'agent_profiles',
  {
    userId: idRef('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'restrict' }),
    city: varchar('city', { length: 128 }).notNull(),
    businessName: varchar('business_name', { length: 191 }),
    address: varchar('address', { length: 500 }),
    /** Basis points (500 = 5 %), 0 to 5000; null = the default setting. */
    commissionBps: int('commission_bps'),
    /** The admin ticked "I called and checked this number" when approving. */
    verifiedByCall: boolean('verified_by_call').notNull().default(false),
    /** The phone was checked by an SMS code at sign-up (step 8, when SMS is on). */
    otpVerifiedAt: at('otp_verified_at'),
    approvedBy: idRef('approved_by').references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: at('approved_at'),
    createdAt: createdAtDt(),
  },
  (t) => [index('agent_profiles_city_idx').on(t.city)],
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
    // no foreign key: legs made before step 5 (sample data) carry none
    bookingId: idRef('booking_id'),
    /** The passenger this leg seats (step 5 on). */
    passengerId: idRef('passenger_id').references((): AnyMySqlColumn => bookingPassengers.id, { onDelete: 'restrict' }),
    /** A `request` leg: the seat request it waits on. */
    requestId: idRef('request_id').references((): AnyMySqlColumn => seatRequests.id, { onDelete: 'restrict' }),
    createdBy: idRef('created_by'),
    createdAt: createdAt(),
  },
  (t) => [index('seat_legs_trip_seat_idx').on(t.tripId, t.seatId), index('seat_legs_booking_idx').on(t.bookingId)],
);

/**
 * The lock behind "no double booking, ever": one row per stop step a live leg covers (a leg from stop
 * 1 to stop 4 has steps 1, 2 and 3). Two legs on one seat of one trip that overlap would share a step,
 * and the unique key refuses the second, whatever the code above it checked. That key is the table's primary key. Written and removed with
 * its leg (lib/server/holds.ts placeLeg and removeLegs).
 */
export const seatLegSteps = mysqlTable(
  'seat_leg_steps',
  {
    legId: idRef('leg_id')
      .notNull()
      .references(() => seatLegs.id, { onDelete: 'restrict' }),
    tripId: idRef('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'restrict' }),
    seatId: idRef('seat_id')
      .notNull()
      .references(() => seats.id, { onDelete: 'restrict' }),
    step: int('step').notNull(),
  },
  (t) => [primaryKey({ name: 'seat_leg_steps_pk', columns: [t.tripId, t.seatId, t.step] }), index('seat_leg_steps_leg_idx').on(t.legId)],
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
  // one bus's, person's or route's history on its profile, newest first; the activity page's filters
  (t) => [index('activity_log_entity_idx').on(t.entity, t.entityId, t.createdAt), index('activity_log_user_action_idx').on(t.userId, t.action, t.createdAt)],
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
    /* routing (step 6): `agents` = the agents of the boarding or drop city have it until `team_at`,
       then the ticket team's queue; `team` = straight to the team ("Chat with our team", or no agent
       for those cities). `team_at` is stored at creation (enquiryClaimMinutes / ...Soon). */
    route: mysqlEnum('route', ['agents', 'team']).notNull().default('agents'),
    // the default only covers rows written before routing (createEnquiry sets it from step 6 on)
    teamAt: datetime('team_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
    claimedAt: at('claimed_at'),
    /** The "moved to the team" notice went out (the sweep sends it once). */
    notifiedTeamAt: at('notified_team_at'),
  },
  (t) => [
    index('enquiries_customer_created_idx').on(t.customerId, t.createdAt),
    index('enquiries_trip_idx').on(t.tripId),
    index('enquiries_route_status_team_idx').on(t.route, t.status, t.teamAt),
    index('enquiries_claimed_status_idx').on(t.claimedBy, t.status),
  ],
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

/* ---------- bookings (step 5) ---------- */

// one list of statuses, the booking rules' own (a relative import: drizzle-kit reads this file too)

/**
 * Seats held or sold by staff (admin, ticket team, a trip's own conductor) on one trip, for one part
 * of its route. `code` is what people read out and put in UPI notes; `ticket_token` (128 random bits)
 * is the only thing that opens the ticket page. Prices and the surcharge are a snapshot taken when
 * the seats were held. Whole bookings only: held, then confirmed, or let go (released), or run out
 * (expired), or cancelled later (step 8).
 */
export const bookings = mysqlTable(
  'bookings',
  {
    id: id(),
    code: varchar('code', { length: 12 }).notNull(),
    ticketToken: varchar('ticket_token', { length: 32 }).notNull(),
    tripId: idRef('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'restrict' }),
    fromSeq: int('from_seq').notNull(),
    toSeq: int('to_seq').notNull(),
    status: mysqlEnum('status', BOOKING_STATUSES).notNull(),
    channel: mysqlEnum('channel', ['admin', 'team', 'conductor']).notNull(),
    bookedBy: idRef('booked_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    /** The agent who sent the customer, for commission (step 7). */
    agentId: idRef('agent_id').references(() => users.id, { onDelete: 'restrict' }),
    customerId: idRef('customer_id').references(() => users.id, { onDelete: 'restrict' }),
    enquiryId: idRef('enquiry_id').references(() => enquiries.id, { onDelete: 'restrict' }),
    contactPhone: varchar('contact_phone', { length: 32 }).notNull(), // as normalizePhone keeps it
    email: varchar('email', { length: 191 }),
    totalPaise: int('total_paise').notNull(),
    // the surcharge rule applied when the seats were held (no foreign key: a rule may be deleted later)
    surchargePercent: int('surcharge_percent').notNull().default(0),
    surchargeRuleId: idRef('surcharge_rule_id'),
    surchargeName: varchar('surcharge_name', { length: 191 }),
    holdExpiresAt: datetime('hold_expires_at', { mode: 'date' }), // UTC; null once confirmed
    confirmedAt: datetime('confirmed_at', { mode: 'date' }),
    confirmedBy: idRef('confirmed_by').references(() => users.id, { onDelete: 'restrict' }),
    /** The UPI reference number (12 digits), used once across all bookings. */
    utr: varchar('utr', { length: 32 }),
    createdAt: createdAt(),
    /** The UPI ID the confirmed payment went to (step 7; null = marked paid by staff without a pay request). */
    paidUpiId: idRef('paid_upi_id').references((): AnyMySqlColumn => upiIds.id, { onDelete: 'restrict' }),
    /** The hold was stretched for a payment screenshot (step 7): once per booking. */
    holdExtendedAt: at('hold_extended_at'),
  },
  (t) => [
    uniqueIndex('bookings_code_unique').on(t.code),
    index('bookings_paid_upi_confirmed_idx').on(t.paidUpiId, t.confirmedAt),
    uniqueIndex('bookings_ticket_token_unique').on(t.ticketToken),
    uniqueIndex('bookings_utr_unique').on(t.utr),
    index('bookings_trip_idx').on(t.tripId),
    index('bookings_status_expires_idx').on(t.status, t.holdExpiresAt),
    index('bookings_enquiry_idx').on(t.enquiryId),
    index('bookings_agent_confirmed_idx').on(t.agentId, t.confirmedAt),
    index('bookings_confirmed_idx').on(t.confirmedAt),
  ],
);

export const bookingPassengers = mysqlTable(
  'booking_passengers',
  {
    id: id(),
    bookingId: idRef('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 191 }).notNull(),
    age: int('age').notNull(),
    gender: mysqlEnum('gender', ['female', 'male', 'other']).notNull(),
    sort: int('sort').notNull().default(0),
  },
  (t) => [index('booking_passengers_booking_idx').on(t.bookingId)],
);

/**
 * One seat for one passenger for one run of stops. A passenger's first item carries their fare for
 * the booking's whole part; a seat that covers the rest of their way (`is_extra`) carries ₹0.
 */
export const bookingItems = mysqlTable(
  'booking_items',
  {
    id: id(),
    bookingId: idRef('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    passengerId: idRef('passenger_id')
      .notNull()
      .references(() => bookingPassengers.id, { onDelete: 'restrict' }),
    seatId: idRef('seat_id')
      .notNull()
      .references(() => seats.id, { onDelete: 'restrict' }),
    seatLabel: varchar('seat_label', { length: 16 }).notNull(),
    seatClass: mysqlEnum('seat_class', ['seater', 'sleeper_lower', 'sleeper_upper']).notNull(),
    fromSeq: int('from_seq').notNull(),
    toSeq: int('to_seq').notNull(),
    farePaise: int('fare_paise').notNull(),
    isQuota: boolean('is_quota').notNull().default(false),
    isExtra: boolean('is_extra').notNull().default(false),
  },
  (t) => [index('booking_items_booking_idx').on(t.bookingId)],
);

/** What happened to a booking, oldest first: held, confirmed, released, expired... with who did it. */
export const bookingEvents = mysqlTable(
  'booking_events',
  {
    id: id(),
    bookingId: idRef('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    kind: varchar('kind', { length: 32 }).notNull(),
    text: varchar('text', { length: 500 }),
    byUser: idRef('by_user').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  },
  (t) => [index('booking_events_booking_idx').on(t.bookingId, t.createdAt)],
);

/**
 * A partly free seat picked by admin or the ticket team: the trip's conductor decides. While it
 * waits, a `request` leg holds the seat on its free run, for as long as the booking's hold.
 */
export const seatRequests = mysqlTable(
  'seat_requests',
  {
    id: id(),
    tripId: idRef('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'restrict' }),
    seatId: idRef('seat_id')
      .notNull()
      .references(() => seats.id, { onDelete: 'restrict' }),
    bookingId: idRef('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    passengerId: idRef('passenger_id')
      .notNull()
      .references(() => bookingPassengers.id, { onDelete: 'restrict' }),
    askFrom: int('ask_from').notNull(),
    askTo: int('ask_to').notNull(),
    freeFrom: int('free_from').notNull(),
    freeTo: int('free_to').notNull(),
    status: mysqlEnum('status', ['pending', 'approved', 'declined', 'lapsed']).notNull().default('pending'),
    askedBy: idRef('asked_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    decidedBy: idRef('decided_by').references(() => users.id, { onDelete: 'restrict' }),
    decidedAt: datetime('decided_at', { mode: 'date' }),
    reason: varchar('reason', { length: 300 }),
    /** When admin and the team see it too (stored at creation). */
    escalatesAt: datetime('escalates_at', { mode: 'date' }).notNull(),
    createdAt: createdAt(),
    /** The escalation notice went out (step 6: the sweep sends it once). */
    notifiedAt: at('notified_at'),
  },
  (t) => [index('seat_requests_trip_status_idx').on(t.tripId, t.status), index('seat_requests_status_escalates_idx').on(t.status, t.escalatesAt)],
);

/**
 * Tickets and notices waiting to go out by email or SMS. Rows stay `queued` until the senders are
 * switched on (step 8), so nothing is lost while they are off.
 */
export const outbox = mysqlTable(
  'outbox',
  {
    id: id(),
    channel: mysqlEnum('channel', ['email', 'sms']).notNull(),
    toAddress: varchar('to_address', { length: 191 }).notNull(),
    subject: varchar('subject', { length: 191 }),
    body: text('body').notNull(),
    status: mysqlEnum('status', ['queued', 'sent', 'failed', 'off']).notNull().default('queued'),
    tries: int('tries').notNull().default(0),
    lastError: varchar('last_error', { length: 500 }),
    bookingId: idRef('booking_id').references(() => bookings.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
    sentAt: datetime('sent_at', { mode: 'date' }),
    /** A failed row is tried again from this time (step 8: 1, 5, then 30 minutes; 3 tries). */
    nextTryAt: at('next_try_at'),
  },
  (t) => [
    index('outbox_status_created_idx').on(t.status, t.createdAt),
    index('outbox_booking_idx').on(t.bookingId),
    index('outbox_status_next_try_idx').on(t.status, t.nextTryAt),
  ],
);

/* ---------- chat and notifications (step 6) ---------- */

/**
 * A chat thread. Per enquiry and kind (enquiry_id set): `customer` is the customer and whoever owns
 * the enquiry; `conductor` is the claiming agent and the trip's conductor (admin can read).
 * Per trip and agent (kind `trip`, trip_id and agent_id set, enquiry_id null): one agent and that
 * trip's conductor, whoever the conductor is now (admin can read).
 */
export const chatThreads = mysqlTable(
  'chat_threads',
  {
    id: id(),
    enquiryId: idRef('enquiry_id').references(() => enquiries.id, { onDelete: 'restrict' }),
    kind: mysqlEnum('kind', ['customer', 'conductor', 'trip']).notNull(),
    tripId: idRef('trip_id').references(() => trips.id, { onDelete: 'restrict' }),
    agentId: idRef('agent_id').references(() => users.id, { onDelete: 'restrict' }),
    /** Stamped with each message, for lists ordered by the latest. */
    lastMessageAt: at('last_message_at'),
    createdAt: createdAtDt(),
  },
  (t) => [
    uniqueIndex('chat_threads_enquiry_kind_unique').on(t.enquiryId, t.kind),
    index('chat_threads_kind_last_idx').on(t.kind, t.lastMessageAt),
    // a (trip, agent) thread is one; enquiry threads leave both null, which a unique key allows many of
    uniqueIndex('chat_threads_trip_agent_unique').on(t.tripId, t.agentId),
    index('chat_threads_agent_last_idx').on(t.agentId, t.lastMessageAt),
  ],
);

/**
 * A message: plain text (max 1000), an image (a payment screenshot under UPLOAD_DIR/private/payments/,
 * with its SHA-256 to spot the same screenshot twice), a pay card (step 7) or a system line (author
 * null). One image per message: these columns are the attachment.
 */
export const chatMessages = mysqlTable(
  'chat_messages',
  {
    id: id(),
    threadId: idRef('thread_id')
      .notNull()
      .references(() => chatThreads.id, { onDelete: 'restrict' }),
    authorId: idRef('author_id').references(() => users.id, { onDelete: 'restrict' }),
    kind: mysqlEnum('kind', ['text', 'image', 'pay', 'system']).notNull(),
    body: varchar('body', { length: 1000 }),
    imagePath: varchar('image_path', { length: 255 }),
    imageMime: varchar('image_mime', { length: 32 }),
    imageBytes: int('image_bytes'),
    imageSha256: varchar('image_sha256', { length: 64 }),
    payRequestId: idRef('pay_request_id').references((): AnyMySqlColumn => payRequests.id, { onDelete: 'restrict' }),
    createdAt: createdAtDt(),
  },
  (t) => [index('chat_messages_thread_id_idx').on(t.threadId, t.id), index('chat_messages_sha256_idx').on(t.imageSha256)],
);

/** How far each person has read a thread (unread = messages after last_message_id). */
export const chatReads = mysqlTable(
  'chat_reads',
  {
    threadId: idRef('thread_id')
      .notNull()
      .references(() => chatThreads.id, { onDelete: 'restrict' }),
    userId: idRef('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    lastMessageId: idRef('last_message_id').notNull().default(0),
  },
  (t) => [primaryKey({ name: 'chat_reads_pk', columns: [t.threadId, t.userId] }), index('chat_reads_user_idx').on(t.userId)],
);

/** In-site notices, one row per recipient (fanned out when written). `kind` is a NoticeKind. */
export const notifications = mysqlTable(
  'notifications',
  {
    id: id(),
    userId: idRef('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    kind: varchar('kind', { length: 32 }).notNull(),
    text: varchar('text', { length: 200 }).notNull(),
    href: varchar('href', { length: 255 }).notNull(),
    readAt: at('read_at'),
    createdAt: createdAtDt(),
  },
  (t) => [index('notifications_user_read_created_idx').on(t.userId, t.readAt, t.createdAt)],
);

/* ---------- UPI and payments (step 7) ---------- */

/**
 * Where customers pay. Admin does everything; a staff account with users.can_edit_upi may add IDs and
 * edit or switch off unlocked ones. Never deleted once used, only switched off. Rotation picks the
 * active ID used least recently (last_used_at, then id), under FOR UPDATE.
 */
export const upiIds = mysqlTable(
  'upi_ids',
  {
    id: id(),
    vpa: varchar('vpa', { length: 100 }).notNull(), // lower-cased name@handle
    payee: varchar('payee', { length: 100 }).notNull(),
    label: varchar('label', { length: 64 }),
    isActive: boolean('is_active').notNull().default(true),
    isLocked: boolean('is_locked').notNull().default(false),
    sort: int('sort').notNull().default(0),
    lastUsedAt: at('last_used_at'),
    createdBy: idRef('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAtDt(),
  },
  (t) => [uniqueIndex('upi_ids_vpa_unique').on(t.vpa), index('upi_ids_active_used_idx').on(t.isActive, t.lastUsedAt, t.id)],
);

/**
 * A Pay press on a held booking: the amount (the booking total), the UPI ID used (copied, so a later
 * edit never changes a sent link) and the 8-character code of the short link /p/<code>. Expires with
 * the hold; pressing Pay again marks the older one `replaced`.
 */
export const payRequests = mysqlTable(
  'pay_requests',
  {
    id: id(),
    bookingId: idRef('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    upiId: idRef('upi_id')
      .notNull()
      .references(() => upiIds.id, { onDelete: 'restrict' }),
    vpa: varchar('vpa', { length: 100 }).notNull(),
    payee: varchar('payee', { length: 100 }).notNull(),
    amountPaise: int('amount_paise').notNull(),
    code: varchar('code', { length: 8 }).notNull(),
    status: mysqlEnum('status', ['open', 'replaced', 'paid', 'expired']).notNull().default('open'),
    createdBy: idRef('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAtDt(),
    expiresAt: datetime('expires_at', { mode: 'date' }).notNull(),
  },
  (t) => [
    uniqueIndex('pay_requests_code_unique').on(t.code),
    index('pay_requests_booking_idx').on(t.bookingId),
    index('pay_requests_status_expires_idx').on(t.status, t.expiresAt),
  ],
);

/**
 * A payment screenshot waiting for staff: made when a screenshot lands in a thread whose enquiry has a
 * held booking. Confirming needs the 12-digit UTR (used once: bookings.utr is unique, and waiting
 * proofs are checked too). `duplicate_ok`: the checker ticked that a same-hash screenshot is a
 * different payment.
 */
export const paymentProofs = mysqlTable(
  'payment_proofs',
  {
    id: id(),
    bookingId: idRef('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    messageId: idRef('message_id').references(() => chatMessages.id, { onDelete: 'restrict' }),
    path: varchar('path', { length: 255 }).notNull(),
    sha256: varchar('sha256', { length: 64 }).notNull(),
    uploadedBy: idRef('uploaded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    utr: varchar('utr', { length: 32 }),
    status: mysqlEnum('status', ['waiting', 'confirmed', 'rejected']).notNull().default('waiting'),
    checkedBy: idRef('checked_by').references(() => users.id, { onDelete: 'restrict' }),
    checkedAt: at('checked_at'),
    reason: varchar('reason', { length: 300 }),
    duplicateOk: boolean('duplicate_ok').notNull().default(false),
    createdAt: createdAtDt(),
  },
  (t) => [
    index('payment_proofs_status_created_idx').on(t.status, t.createdAt),
    index('payment_proofs_booking_idx').on(t.bookingId),
    index('payment_proofs_sha256_idx').on(t.sha256),
    index('payment_proofs_utr_idx').on(t.utr),
  ],
);

/** An admin paying an agent every unpaid commission entry up to now, net (step 7). */
export const commissionPayouts = mysqlTable(
  'commission_payouts',
  {
    id: id(),
    agentId: idRef('agent_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    amountPaise: int('amount_paise').notNull(),
    utr: varchar('utr', { length: 32 }),
    note: varchar('note', { length: 300 }),
    paidBy: idRef('paid_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAtDt(),
  },
  (t) => [index('commission_payouts_agent_created_idx').on(t.agentId, t.createdAt)],
);

/**
 * The agent commission ledger: one `earned` entry per confirmed booking with an agent (rate snapshot
 * in bps, amount rounded down to the paisa) and one `reversed` entry (negative) if it is cancelled.
 * `payout_id` null = not paid yet.
 */
export const commissionEntries = mysqlTable(
  'commission_entries',
  {
    id: id(),
    agentId: idRef('agent_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    bookingId: idRef('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    kind: mysqlEnum('kind', ['earned', 'reversed']).notNull(),
    bps: int('bps').notNull(),
    /** Signed: earned positive, reversed negative. */
    amountPaise: int('amount_paise').notNull(),
    payoutId: idRef('payout_id').references(() => commissionPayouts.id, { onDelete: 'restrict' }),
    createdBy: idRef('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAtDt(),
  },
  (t) => [
    uniqueIndex('commission_entries_booking_kind_unique').on(t.bookingId, t.kind),
    index('commission_entries_agent_payout_idx').on(t.agentId, t.payoutId),
    index('commission_entries_agent_created_idx').on(t.agentId, t.createdAt),
  ],
);

/* ---------- cancellations, sign-up codes, sign-in limits (step 8) ---------- */

/**
 * A request to cancel a whole booking. The percent and refund are fixed when it is asked (from the
 * refund tiers, by hours before the passenger's boarding); `quoted_paise` keeps that figure and
 * `refund_paise` is what will be paid (staff may change it on approval, with a note).
 */
export const cancellations = mysqlTable(
  'cancellations',
  {
    id: id(),
    bookingId: idRef('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    requestedBy: idRef('requested_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reason: varchar('reason', { length: 300 }),
    requestedAt: datetime('requested_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
    /** Whole hours before boarding when asked (negative after boarding). */
    hoursBefore: int('hours_before').notNull(),
    percent: int('percent').notNull(),
    quotedPaise: int('quoted_paise').notNull(),
    refundPaise: int('refund_paise').notNull(),
    status: mysqlEnum('status', ['requested', 'approved', 'declined', 'refunded']).notNull().default('requested'),
    decidedBy: idRef('decided_by').references(() => users.id, { onDelete: 'restrict' }),
    decidedAt: at('decided_at'),
    decisionNote: varchar('decision_note', { length: 300 }),
    refundUtr: varchar('refund_utr', { length: 32 }),
    refundNote: varchar('refund_note', { length: 300 }),
    refundedBy: idRef('refunded_by').references(() => users.id, { onDelete: 'restrict' }),
    refundedAt: at('refunded_at'),
  },
  (t) => [
    uniqueIndex('cancellations_booking_unique').on(t.bookingId),
    index('cancellations_status_requested_idx').on(t.status, t.requestedAt),
    index('cancellations_refunded_idx').on(t.refundedAt),
    index('cancellations_decided_idx').on(t.decidedAt),
  ],
);

/** One-time sign-up codes by SMS (step 8, only when SMS is on): hashed, 5 minutes, 5 tries. */
export const otpCodes = mysqlTable(
  'otp_codes',
  {
    id: id(),
    phone: varchar('phone', { length: 32 }).notNull(), // as normalizePhone keeps it
    purpose: mysqlEnum('purpose', ['agent_signup']).notNull(),
    codeHash: varchar('code_hash', { length: 255 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date' }).notNull(),
    tries: int('tries').notNull().default(0),
    usedAt: at('used_at'),
    createdAt: createdAtDt(),
  },
  (t) => [index('otp_codes_phone_purpose_created_idx').on(t.phone, t.purpose, t.createdAt)],
);

/**
 * Sign-in and sign-up tries, for the limits (step 8: 5 failures per identifier and 20 per IP in 15
 * minutes). Never the password. `identifier` is the phone or email as typed, tidied.
 */
export const signinAttempts = mysqlTable(
  'signin_attempts',
  {
    id: id(),
    kind: mysqlEnum('kind', ['signin', 'signup']).notNull().default('signin'),
    identifier: varchar('identifier', { length: 191 }),
    ip: varchar('ip', { length: 45 }),
    ok: boolean('ok').notNull(),
    createdAt: createdAtDt(),
  },
  (t) => [index('signin_attempts_identifier_created_idx').on(t.identifier, t.createdAt), index('signin_attempts_ip_created_idx').on(t.ip, t.createdAt)],
);
