CREATE INDEX `activity_log_entity_idx` ON `activity_log` (`entity`,`entity_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `trips_depart_idx` ON `trips` (`depart_at`);--> statement-breakpoint
CREATE INDEX `trips_driver_depart_idx` ON `trips` (`driver_id`,`depart_at`);--> statement-breakpoint
CREATE INDEX `trips_conductor_depart_idx` ON `trips` (`conductor_id`,`depart_at`);--> statement-breakpoint
CREATE INDEX `trips_cleaner_depart_idx` ON `trips` (`cleaner_id`,`depart_at`);