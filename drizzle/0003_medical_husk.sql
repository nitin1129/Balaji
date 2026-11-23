CREATE TABLE `crew` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`role` enum('driver','cleaner') NOT NULL,
	`name` varchar(191) NOT NULL,
	`phone` varchar(32) NOT NULL,
	`licence_no` varchar(32),
	`status` enum('active','disabled') NOT NULL DEFAULT 'active',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `crew_id` PRIMARY KEY(`id`),
	CONSTRAINT `crew_role_phone_unique` UNIQUE(`role`,`phone`)
);
--> statement-breakpoint
ALTER TABLE `schedules` ADD `driver_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `schedules` ADD `conductor_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `schedules` ADD `cleaner_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `trips` ADD `driver_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `trips` ADD `conductor_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `trips` ADD `cleaner_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_driver_id_crew_id_fk` FOREIGN KEY (`driver_id`) REFERENCES `crew`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_conductor_id_users_id_fk` FOREIGN KEY (`conductor_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_cleaner_id_crew_id_fk` FOREIGN KEY (`cleaner_id`) REFERENCES `crew`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `trips` ADD CONSTRAINT `trips_driver_id_crew_id_fk` FOREIGN KEY (`driver_id`) REFERENCES `crew`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `trips` ADD CONSTRAINT `trips_conductor_id_users_id_fk` FOREIGN KEY (`conductor_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `trips` ADD CONSTRAINT `trips_cleaner_id_crew_id_fk` FOREIGN KEY (`cleaner_id`) REFERENCES `crew`(`id`) ON DELETE restrict ON UPDATE no action;