CREATE TABLE `enquiries` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`customer_id` bigint unsigned NOT NULL,
	`trip_id` bigint unsigned NOT NULL,
	`from_seq` int NOT NULL,
	`to_seq` int NOT NULL,
	`seats` json NOT NULL,
	`seater_count` int NOT NULL DEFAULT 0,
	`sleeper_count` int NOT NULL DEFAULT 0,
	`passengers` json NOT NULL,
	`contact_phone` varchar(32) NOT NULL,
	`email` varchar(191),
	`total_paise` int NOT NULL,
	`surcharge_percent` int NOT NULL DEFAULT 0,
	`surcharge_rule_id` bigint unsigned,
	`surcharge_name` varchar(191),
	`status` enum('sent','claimed','seats_held','payment_check','ticketed','cancelled','expired') NOT NULL DEFAULT 'sent',
	`claimed_by` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `enquiries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `enquiry_events` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`enquiry_id` bigint unsigned NOT NULL,
	`kind` varchar(32) NOT NULL,
	`text` varchar(500),
	`by_user` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `enquiry_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `enquiries` ADD CONSTRAINT `enquiries_customer_id_users_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiries` ADD CONSTRAINT `enquiries_trip_id_trips_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiries` ADD CONSTRAINT `enquiries_claimed_by_users_id_fk` FOREIGN KEY (`claimed_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiry_events` ADD CONSTRAINT `enquiry_events_enquiry_id_enquiries_id_fk` FOREIGN KEY (`enquiry_id`) REFERENCES `enquiries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiry_events` ADD CONSTRAINT `enquiry_events_by_user_users_id_fk` FOREIGN KEY (`by_user`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `enquiries_customer_created_idx` ON `enquiries` (`customer_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `enquiries_trip_idx` ON `enquiries` (`trip_id`);--> statement-breakpoint
CREATE INDEX `enquiry_events_enquiry_idx` ON `enquiry_events` (`enquiry_id`,`created_at`);