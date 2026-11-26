ALTER TABLE `chat_threads` MODIFY COLUMN `enquiry_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `chat_threads` MODIFY COLUMN `kind` enum('customer','conductor','trip') NOT NULL;--> statement-breakpoint
ALTER TABLE `chat_threads` ADD `trip_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `chat_threads` ADD `agent_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `chat_threads` ADD CONSTRAINT `chat_threads_trip_agent_unique` UNIQUE(`trip_id`,`agent_id`);--> statement-breakpoint
ALTER TABLE `chat_threads` ADD CONSTRAINT `chat_threads_trip_id_trips_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_threads` ADD CONSTRAINT `chat_threads_agent_id_users_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `chat_threads_agent_last_idx` ON `chat_threads` (`agent_id`,`last_message_at`);