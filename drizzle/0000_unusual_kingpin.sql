CREATE TABLE `activity_log` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`user_id` bigint unsigned,
	`action` varchar(64) NOT NULL,
	`entity` varchar(64) NOT NULL,
	`entity_id` bigint unsigned,
	`data` json,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `activity_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `bus_photos` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`bus_id` bigint unsigned NOT NULL,
	`path` varchar(255) NOT NULL,
	`sort` int NOT NULL DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `bus_photos_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `buses` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`code` varchar(64) NOT NULL,
	`name` varchar(191) NOT NULL,
	`amenities` json NOT NULL,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `buses_id` PRIMARY KEY(`id`),
	CONSTRAINT `buses_code_unique` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `fares` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`route_id` bigint unsigned NOT NULL,
	`from_seq` int NOT NULL,
	`to_seq` int NOT NULL,
	`seat_class` enum('seater','sleeper_lower','sleeper_upper') NOT NULL,
	`amount_paise` int NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `fares_id` PRIMARY KEY(`id`),
	CONSTRAINT `fares_route_from_to_class_unique` UNIQUE(`route_id`,`from_seq`,`to_seq`,`seat_class`)
);
--> statement-breakpoint
CREATE TABLE `routes` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(191) NOT NULL,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `routes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `schedules` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`bus_id` bigint unsigned NOT NULL,
	`route_id` bigint unsigned NOT NULL,
	`depart_time` varchar(5) NOT NULL,
	`weekdays` int NOT NULL,
	`date_from` date NOT NULL,
	`date_to` date NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `schedules_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `seat_legs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`trip_id` bigint unsigned NOT NULL,
	`seat_id` bigint unsigned NOT NULL,
	`from_seq` int NOT NULL,
	`to_seq` int NOT NULL,
	`kind` enum('booked','hold','request') NOT NULL,
	`expires_at` datetime,
	`booking_id` bigint unsigned,
	`created_by` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `seat_legs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `seats` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`bus_id` bigint unsigned NOT NULL,
	`label` varchar(16) NOT NULL,
	`kind` enum('seater','sleeper') NOT NULL,
	`deck` enum('main','lower','upper') NOT NULL,
	`row` int NOT NULL,
	`col` int NOT NULL,
	`is_quota` boolean NOT NULL DEFAULT false,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `seats_id` PRIMARY KEY(`id`),
	CONSTRAINT `seats_bus_label_unique` UNIQUE(`bus_id`,`label`),
	CONSTRAINT `seats_bus_deck_row_col_unique` UNIQUE(`bus_id`,`deck`,`row`,`col`)
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` varchar(128) NOT NULL,
	`value` json NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `settings_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `stops` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`route_id` bigint unsigned NOT NULL,
	`seq` int NOT NULL,
	`city` varchar(128) NOT NULL,
	`point` varchar(191) NOT NULL,
	`minutes_from_start` int NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `stops_id` PRIMARY KEY(`id`),
	CONSTRAINT `stops_route_seq_unique` UNIQUE(`route_id`,`seq`)
);
--> statement-breakpoint
CREATE TABLE `surcharges` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(191) NOT NULL,
	`percent` int NOT NULL,
	`date_from` date,
	`date_to` date,
	`weekdays` int,
	`route_id` bigint unsigned,
	`bus_id` bigint unsigned,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `surcharges_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `trips` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`schedule_id` bigint unsigned,
	`bus_id` bigint unsigned NOT NULL,
	`route_id` bigint unsigned NOT NULL,
	`depart_at` datetime NOT NULL,
	`status` enum('scheduled','cancelled','departed') NOT NULL DEFAULT 'scheduled',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `trips_id` PRIMARY KEY(`id`),
	CONSTRAINT `trips_bus_depart_unique` UNIQUE(`bus_id`,`depart_at`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`role` enum('admin','team','conductor','agent','customer') NOT NULL,
	`name` varchar(191) NOT NULL,
	`phone` varchar(32),
	`email` varchar(191),
	`password_hash` varchar(255),
	`bus_id` bigint unsigned,
	`can_edit_upi` boolean NOT NULL DEFAULT false,
	`status` enum('active','pending','disabled') NOT NULL DEFAULT 'active',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_phone_unique` UNIQUE(`phone`),
	CONSTRAINT `users_email_unique` UNIQUE(`email`)
);
--> statement-breakpoint
ALTER TABLE `bus_photos` ADD CONSTRAINT `bus_photos_bus_id_buses_id_fk` FOREIGN KEY (`bus_id`) REFERENCES `buses`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fares` ADD CONSTRAINT `fares_route_id_routes_id_fk` FOREIGN KEY (`route_id`) REFERENCES `routes`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_bus_id_buses_id_fk` FOREIGN KEY (`bus_id`) REFERENCES `buses`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_route_id_routes_id_fk` FOREIGN KEY (`route_id`) REFERENCES `routes`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_legs` ADD CONSTRAINT `seat_legs_trip_id_trips_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seat_legs` ADD CONSTRAINT `seat_legs_seat_id_seats_id_fk` FOREIGN KEY (`seat_id`) REFERENCES `seats`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `seats` ADD CONSTRAINT `seats_bus_id_buses_id_fk` FOREIGN KEY (`bus_id`) REFERENCES `buses`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stops` ADD CONSTRAINT `stops_route_id_routes_id_fk` FOREIGN KEY (`route_id`) REFERENCES `routes`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `surcharges` ADD CONSTRAINT `surcharges_route_id_routes_id_fk` FOREIGN KEY (`route_id`) REFERENCES `routes`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `surcharges` ADD CONSTRAINT `surcharges_bus_id_buses_id_fk` FOREIGN KEY (`bus_id`) REFERENCES `buses`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `trips` ADD CONSTRAINT `trips_schedule_id_schedules_id_fk` FOREIGN KEY (`schedule_id`) REFERENCES `schedules`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `trips` ADD CONSTRAINT `trips_bus_id_buses_id_fk` FOREIGN KEY (`bus_id`) REFERENCES `buses`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `trips` ADD CONSTRAINT `trips_route_id_routes_id_fk` FOREIGN KEY (`route_id`) REFERENCES `routes`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `users` ADD CONSTRAINT `users_bus_id_buses_id_fk` FOREIGN KEY (`bus_id`) REFERENCES `buses`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `seat_legs_trip_seat_idx` ON `seat_legs` (`trip_id`,`seat_id`);