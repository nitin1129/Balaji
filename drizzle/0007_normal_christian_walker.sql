CREATE TABLE `booking_events` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`booking_id` bigint unsigned NOT NULL,
	`kind` varchar(32) NOT NULL,
	`text` varchar(500),
	`by_user` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `booking_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `booking_items` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`booking_id` bigint unsigned NOT NULL,
	`passenger_id` bigint unsigned NOT NULL,
	`seat_id` bigint unsigned NOT NULL,
	`seat_label` varchar(16) NOT NULL,
	`seat_class` enum('seater','sleeper_lower','sleeper_upper') NOT NULL,
	`from_seq` int NOT NULL,
	`to_seq` int NOT NULL,
	`fare_paise` int NOT NULL,
	`is_quota` boolean NOT NULL DEFAULT false,
	`is_extra` boolean NOT NULL DEFAULT false,
	CONSTRAINT `booking_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `booking_passengers` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`booking_id` bigint unsigned NOT NULL,
	`name` varchar(191) NOT NULL,
	`age` int NOT NULL,
	`gender` enum('female','male','other') NOT NULL,
	`sort` int NOT NULL DEFAULT 0,
	CONSTRAINT `booking_passengers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `bookings` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`code` varchar(12) NOT NULL,
	`ticket_token` varchar(32) NOT NULL,
	`trip_id` bigint unsigned NOT NULL,
	`from_seq` int NOT NULL,
	`to_seq` int NOT NULL,
	`status` enum('held','confirmed','released','expired','cancelled') NOT NULL,
	`channel` enum('admin','team','conductor') NOT NULL,
	`booked_by` bigint unsigned NOT NULL,
	`agent_id` bigint unsigned,
	`customer_id` bigint unsigned,
	`enquiry_id` bigint unsigned,
	`contact_phone` varchar(32) NOT NULL,
	`email` varchar(191),
	`total_paise` int NOT NULL,
	`surcharge_percent` int NOT NULL DEFAULT 0,
	`surcharge_rule_id` bigint unsigned,
	`surcharge_name` varchar(191),
	`hold_expires_at` datetime,
	`confirmed_at` datetime,
	`confirmed_by` bigint unsigned,
	`utr` varchar(32),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `bookings_id` PRIMARY KEY(`id`),
	CONSTRAINT `bookings_code_unique` UNIQUE(`code`),
	CONSTRAINT `bookings_ticket_token_unique` UNIQUE(`ticket_token`),
	CONSTRAINT `bookings_utr_unique` UNIQUE(`utr`)
);
--> statement-breakpoint
CREATE TABLE `outbox` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`channel` enum('email','sms') NOT NULL,
	`to_address` varchar(191) NOT NULL,
	`subject` varchar(191),
	`body` text NOT NULL,
	`status` enum('queued','sent','failed','off') NOT NULL DEFAULT 'queued',
	`tries` int NOT NULL DEFAULT 0,
	`last_error` varchar(500),
	`booking_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`sent_at` datetime,
	CONSTRAINT `outbox_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `seat_leg_steps` (
	`leg_id` bigint unsigned NOT NULL,
	`trip_id` bigint unsigned NOT NULL,
	`seat_id` bigint unsigned NOT NULL,
	`step` int NOT NULL,
	CONSTRAINT `seat_leg_steps_trip_seat_step_unique` UNIQUE(`trip_id`,`seat_id`,`step`)
);
--> statement-breakpoint
CREATE TABLE `seat_requests` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`trip_id` bigint unsigned NOT NULL,
	`seat_id` bigint unsigned NOT NULL,
	`booking_id` bigint unsigned NOT NULL,
	`passenger_id` bigint unsigned NOT NULL,
	`ask_from` int NOT NULL,
	`ask_to` int NOT NULL,
	`free_from` int NOT NULL,
	`free_to` int NOT NULL,
	`status` enum('pending','approved','declined','lapsed') NOT NULL DEFAULT 'pending',
	`asked_by` bigint unsigned NOT NULL,
	`decided_by` bigint unsigned,
	`decided_at` datetime,
	`reason` varchar(300),
	`escalates_at` datetime NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `seat_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `seat_legs` ADD `passenger_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `seat_legs` ADD `request_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `booking_events` ADD CONSTRAINT `booking_events_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_events` ADD CONSTRAINT `booking_events_by_user_users_id_fk` FOREIGN KEY (`by_user`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_items` ADD CONSTRAINT `booking_items_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_items` ADD CONSTRAINT `booking_items_passenger_id_booking_passengers_id_fk` FOREIGN KEY (`passenger_id`) REFERENCES `booking_passengers`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_items` ADD CONSTRAINT `booking_items_seat_id_seats_id_fk` FOREIGN KEY (`seat_id`) REFERENCES `seats`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_passengers` ADD CONSTRAINT `booking_passengers_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_trip_id_trips_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_booked_by_users_id_fk` FOREIGN KEY (`booked_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_agent_id_users_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_customer_id_users_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_enquiry_id_enquiries_id_fk` FOREIGN KEY (`enquiry_id`) REFERENCES `enquiries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_confirmed_by_users_id_fk` FOREIGN KEY (`confirmed_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `outbox` ADD CONSTRAINT `outbox_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_leg_steps` ADD CONSTRAINT `seat_leg_steps_leg_id_seat_legs_id_fk` FOREIGN KEY (`leg_id`) REFERENCES `seat_legs`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_leg_steps` ADD CONSTRAINT `seat_leg_steps_trip_id_trips_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_leg_steps` ADD CONSTRAINT `seat_leg_steps_seat_id_seats_id_fk` FOREIGN KEY (`seat_id`) REFERENCES `seats`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_requests` ADD CONSTRAINT `seat_requests_trip_id_trips_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_requests` ADD CONSTRAINT `seat_requests_seat_id_seats_id_fk` FOREIGN KEY (`seat_id`) REFERENCES `seats`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_requests` ADD CONSTRAINT `seat_requests_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_requests` ADD CONSTRAINT `seat_requests_passenger_id_booking_passengers_id_fk` FOREIGN KEY (`passenger_id`) REFERENCES `booking_passengers`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_requests` ADD CONSTRAINT `seat_requests_asked_by_users_id_fk` FOREIGN KEY (`asked_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_requests` ADD CONSTRAINT `seat_requests_decided_by_users_id_fk` FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `booking_events_booking_idx` ON `booking_events` (`booking_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `booking_items_booking_idx` ON `booking_items` (`booking_id`);--> statement-breakpoint
CREATE INDEX `booking_passengers_booking_idx` ON `booking_passengers` (`booking_id`);--> statement-breakpoint
CREATE INDEX `bookings_trip_idx` ON `bookings` (`trip_id`);--> statement-breakpoint
CREATE INDEX `bookings_status_expires_idx` ON `bookings` (`status`,`hold_expires_at`);--> statement-breakpoint
CREATE INDEX `bookings_enquiry_idx` ON `bookings` (`enquiry_id`);--> statement-breakpoint
CREATE INDEX `bookings_agent_confirmed_idx` ON `bookings` (`agent_id`,`confirmed_at`);--> statement-breakpoint
CREATE INDEX `bookings_confirmed_idx` ON `bookings` (`confirmed_at`);--> statement-breakpoint
CREATE INDEX `outbox_status_created_idx` ON `outbox` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `outbox_booking_idx` ON `outbox` (`booking_id`);--> statement-breakpoint
CREATE INDEX `seat_leg_steps_leg_idx` ON `seat_leg_steps` (`leg_id`);--> statement-breakpoint
CREATE INDEX `seat_requests_trip_status_idx` ON `seat_requests` (`trip_id`,`status`);--> statement-breakpoint
CREATE INDEX `seat_requests_status_escalates_idx` ON `seat_requests` (`status`,`escalates_at`);--> statement-breakpoint
ALTER TABLE `seat_legs` ADD CONSTRAINT `seat_legs_passenger_id_booking_passengers_id_fk` FOREIGN KEY (`passenger_id`) REFERENCES `booking_passengers`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_legs` ADD CONSTRAINT `seat_legs_request_id_seat_requests_id_fk` FOREIGN KEY (`request_id`) REFERENCES `seat_requests`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `seat_legs_booking_idx` ON `seat_legs` (`booking_id`);--> statement-breakpoint
/* Backfill: every seat leg already there gets one seat_leg_steps row per stop step it covers (a leg from
   stop 1 to stop 4 sits on steps 1, 2 and 3, as legSteps in lib/domain/booking.ts). Holds and requests
   that have run out are dropped first: they no longer hold a seat. Written without a CTE (a derived table
   of 0 to 99; a route has at most 40 stops), so the very same statements run on MySQL 8 and on MariaDB
   10.6 with no syntax difference. */
DELETE FROM `seat_legs` WHERE `kind` IN ('hold', 'request') AND `expires_at` IS NOT NULL AND `expires_at` <= UTC_TIMESTAMP();--> statement-breakpoint
INSERT INTO `seat_leg_steps` (`leg_id`, `trip_id`, `seat_id`, `step`)
SELECT l.`id`, l.`trip_id`, l.`seat_id`, l.`from_seq` + n.`n`
FROM `seat_legs` l
JOIN (
	SELECT ones.`d` + 10 * tens.`d` AS `n`
	FROM (SELECT 0 AS `d` UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) ones
	CROSS JOIN (SELECT 0 AS `d` UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) tens
) n ON n.`n` < l.`to_seq` - l.`from_seq`;
