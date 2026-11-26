CREATE TABLE `agent_profiles` (
	`user_id` bigint unsigned NOT NULL,
	`city` varchar(128) NOT NULL,
	`business_name` varchar(191),
	`address` varchar(500),
	`commission_bps` int,
	`verified_by_call` boolean NOT NULL DEFAULT false,
	`otp_verified_at` datetime,
	`approved_by` bigint unsigned,
	`approved_at` datetime,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `agent_profiles_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
CREATE TABLE `cancellations` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`booking_id` bigint unsigned NOT NULL,
	`requested_by` bigint unsigned NOT NULL,
	`reason` varchar(300),
	`requested_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`hours_before` int NOT NULL,
	`percent` int NOT NULL,
	`quoted_paise` int NOT NULL,
	`refund_paise` int NOT NULL,
	`status` enum('requested','approved','declined','refunded') NOT NULL DEFAULT 'requested',
	`decided_by` bigint unsigned,
	`decided_at` datetime,
	`decision_note` varchar(300),
	`refund_utr` varchar(32),
	`refund_note` varchar(300),
	`refunded_by` bigint unsigned,
	`refunded_at` datetime,
	CONSTRAINT `cancellations_id` PRIMARY KEY(`id`),
	CONSTRAINT `cancellations_booking_unique` UNIQUE(`booking_id`)
);
--> statement-breakpoint
CREATE TABLE `chat_messages` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`thread_id` bigint unsigned NOT NULL,
	`author_id` bigint unsigned,
	`kind` enum('text','image','pay','system') NOT NULL,
	`body` varchar(1000),
	`image_path` varchar(255),
	`image_mime` varchar(32),
	`image_bytes` int,
	`image_sha256` varchar(64),
	`pay_request_id` bigint unsigned,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `chat_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `chat_reads` (
	`thread_id` bigint unsigned NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`last_message_id` bigint unsigned NOT NULL DEFAULT 0,
	CONSTRAINT `chat_reads_pk` PRIMARY KEY(`thread_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `chat_threads` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`enquiry_id` bigint unsigned NOT NULL,
	`kind` enum('customer','conductor') NOT NULL,
	`last_message_at` datetime,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `chat_threads_id` PRIMARY KEY(`id`),
	CONSTRAINT `chat_threads_enquiry_kind_unique` UNIQUE(`enquiry_id`,`kind`)
);
--> statement-breakpoint
CREATE TABLE `commission_entries` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`agent_id` bigint unsigned NOT NULL,
	`booking_id` bigint unsigned NOT NULL,
	`kind` enum('earned','reversed') NOT NULL,
	`bps` int NOT NULL,
	`amount_paise` int NOT NULL,
	`payout_id` bigint unsigned,
	`created_by` bigint unsigned,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `commission_entries_id` PRIMARY KEY(`id`),
	CONSTRAINT `commission_entries_booking_kind_unique` UNIQUE(`booking_id`,`kind`)
);
--> statement-breakpoint
CREATE TABLE `commission_payouts` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`agent_id` bigint unsigned NOT NULL,
	`amount_paise` int NOT NULL,
	`utr` varchar(32),
	`note` varchar(300),
	`paid_by` bigint unsigned NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `commission_payouts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`kind` varchar(32) NOT NULL,
	`text` varchar(200) NOT NULL,
	`href` varchar(255) NOT NULL,
	`read_at` datetime,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `otp_codes` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`phone` varchar(32) NOT NULL,
	`purpose` enum('agent_signup') NOT NULL,
	`code_hash` varchar(255) NOT NULL,
	`expires_at` datetime NOT NULL,
	`tries` int NOT NULL DEFAULT 0,
	`used_at` datetime,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `otp_codes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `pay_requests` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`booking_id` bigint unsigned NOT NULL,
	`upi_id` bigint unsigned NOT NULL,
	`vpa` varchar(100) NOT NULL,
	`payee` varchar(100) NOT NULL,
	`amount_paise` int NOT NULL,
	`code` varchar(8) NOT NULL,
	`status` enum('open','replaced','paid','expired') NOT NULL DEFAULT 'open',
	`created_by` bigint unsigned NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`expires_at` datetime NOT NULL,
	CONSTRAINT `pay_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `pay_requests_code_unique` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `payment_proofs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`booking_id` bigint unsigned NOT NULL,
	`message_id` bigint unsigned,
	`path` varchar(255) NOT NULL,
	`sha256` varchar(64) NOT NULL,
	`uploaded_by` bigint unsigned NOT NULL,
	`utr` varchar(32),
	`status` enum('waiting','confirmed','rejected') NOT NULL DEFAULT 'waiting',
	`checked_by` bigint unsigned,
	`checked_at` datetime,
	`reason` varchar(300),
	`duplicate_ok` boolean NOT NULL DEFAULT false,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `payment_proofs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `signin_attempts` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`kind` enum('signin','signup') NOT NULL DEFAULT 'signin',
	`identifier` varchar(191),
	`ip` varchar(45),
	`ok` boolean NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `signin_attempts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `upi_ids` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`vpa` varchar(100) NOT NULL,
	`payee` varchar(100) NOT NULL,
	`label` varchar(64),
	`is_active` boolean NOT NULL DEFAULT true,
	`is_locked` boolean NOT NULL DEFAULT false,
	`sort` int NOT NULL DEFAULT 0,
	`last_used_at` datetime,
	`created_by` bigint unsigned NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `upi_ids_id` PRIMARY KEY(`id`),
	CONSTRAINT `upi_ids_vpa_unique` UNIQUE(`vpa`)
);
--> statement-breakpoint
ALTER TABLE `bookings` ADD `paid_upi_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `bookings` ADD `hold_extended_at` datetime;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `route` enum('agents','team') DEFAULT 'agents' NOT NULL;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `team_at` datetime DEFAULT CURRENT_TIMESTAMP NOT NULL;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `claimed_at` datetime;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `notified_team_at` datetime;--> statement-breakpoint
/* Enquiries sent before routing were always the team's: keep them there, past their team time. */
UPDATE `enquiries` SET `route` = 'team', `team_at` = `created_at`;--> statement-breakpoint
ALTER TABLE `outbox` ADD `next_try_at` datetime;--> statement-breakpoint
ALTER TABLE `seat_requests` ADD `notified_at` datetime;--> statement-breakpoint
ALTER TABLE `agent_profiles` ADD CONSTRAINT `agent_profiles_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `agent_profiles` ADD CONSTRAINT `agent_profiles_approved_by_users_id_fk` FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cancellations` ADD CONSTRAINT `cancellations_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cancellations` ADD CONSTRAINT `cancellations_requested_by_users_id_fk` FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cancellations` ADD CONSTRAINT `cancellations_decided_by_users_id_fk` FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cancellations` ADD CONSTRAINT `cancellations_refunded_by_users_id_fk` FOREIGN KEY (`refunded_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_thread_id_chat_threads_id_fk` FOREIGN KEY (`thread_id`) REFERENCES `chat_threads`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_pay_request_id_pay_requests_id_fk` FOREIGN KEY (`pay_request_id`) REFERENCES `pay_requests`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_reads` ADD CONSTRAINT `chat_reads_thread_id_chat_threads_id_fk` FOREIGN KEY (`thread_id`) REFERENCES `chat_threads`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_reads` ADD CONSTRAINT `chat_reads_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_threads` ADD CONSTRAINT `chat_threads_enquiry_id_enquiries_id_fk` FOREIGN KEY (`enquiry_id`) REFERENCES `enquiries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_entries` ADD CONSTRAINT `commission_entries_agent_id_users_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_entries` ADD CONSTRAINT `commission_entries_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_entries` ADD CONSTRAINT `commission_entries_payout_id_commission_payouts_id_fk` FOREIGN KEY (`payout_id`) REFERENCES `commission_payouts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_entries` ADD CONSTRAINT `commission_entries_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_payouts` ADD CONSTRAINT `commission_payouts_agent_id_users_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `commission_payouts` ADD CONSTRAINT `commission_payouts_paid_by_users_id_fk` FOREIGN KEY (`paid_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pay_requests` ADD CONSTRAINT `pay_requests_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pay_requests` ADD CONSTRAINT `pay_requests_upi_id_upi_ids_id_fk` FOREIGN KEY (`upi_id`) REFERENCES `upi_ids`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pay_requests` ADD CONSTRAINT `pay_requests_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_proofs` ADD CONSTRAINT `payment_proofs_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_proofs` ADD CONSTRAINT `payment_proofs_message_id_chat_messages_id_fk` FOREIGN KEY (`message_id`) REFERENCES `chat_messages`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_proofs` ADD CONSTRAINT `payment_proofs_uploaded_by_users_id_fk` FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_proofs` ADD CONSTRAINT `payment_proofs_checked_by_users_id_fk` FOREIGN KEY (`checked_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `upi_ids` ADD CONSTRAINT `upi_ids_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `agent_profiles_city_idx` ON `agent_profiles` (`city`);--> statement-breakpoint
CREATE INDEX `cancellations_status_requested_idx` ON `cancellations` (`status`,`requested_at`);--> statement-breakpoint
CREATE INDEX `cancellations_refunded_idx` ON `cancellations` (`refunded_at`);--> statement-breakpoint
CREATE INDEX `cancellations_decided_idx` ON `cancellations` (`decided_at`);--> statement-breakpoint
CREATE INDEX `chat_messages_thread_id_idx` ON `chat_messages` (`thread_id`,`id`);--> statement-breakpoint
CREATE INDEX `chat_messages_sha256_idx` ON `chat_messages` (`image_sha256`);--> statement-breakpoint
CREATE INDEX `chat_reads_user_idx` ON `chat_reads` (`user_id`);--> statement-breakpoint
CREATE INDEX `chat_threads_kind_last_idx` ON `chat_threads` (`kind`,`last_message_at`);--> statement-breakpoint
CREATE INDEX `commission_entries_agent_payout_idx` ON `commission_entries` (`agent_id`,`payout_id`);--> statement-breakpoint
CREATE INDEX `commission_entries_agent_created_idx` ON `commission_entries` (`agent_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `commission_payouts_agent_created_idx` ON `commission_payouts` (`agent_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_user_read_created_idx` ON `notifications` (`user_id`,`read_at`,`created_at`);--> statement-breakpoint
CREATE INDEX `otp_codes_phone_purpose_created_idx` ON `otp_codes` (`phone`,`purpose`,`created_at`);--> statement-breakpoint
CREATE INDEX `pay_requests_booking_idx` ON `pay_requests` (`booking_id`);--> statement-breakpoint
CREATE INDEX `pay_requests_status_expires_idx` ON `pay_requests` (`status`,`expires_at`);--> statement-breakpoint
CREATE INDEX `payment_proofs_status_created_idx` ON `payment_proofs` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `payment_proofs_booking_idx` ON `payment_proofs` (`booking_id`);--> statement-breakpoint
CREATE INDEX `payment_proofs_sha256_idx` ON `payment_proofs` (`sha256`);--> statement-breakpoint
CREATE INDEX `payment_proofs_utr_idx` ON `payment_proofs` (`utr`);--> statement-breakpoint
CREATE INDEX `signin_attempts_identifier_created_idx` ON `signin_attempts` (`identifier`,`created_at`);--> statement-breakpoint
CREATE INDEX `signin_attempts_ip_created_idx` ON `signin_attempts` (`ip`,`created_at`);--> statement-breakpoint
CREATE INDEX `upi_ids_active_used_idx` ON `upi_ids` (`is_active`,`last_used_at`,`id`);--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_paid_upi_id_upi_ids_id_fk` FOREIGN KEY (`paid_upi_id`) REFERENCES `upi_ids`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `activity_log_user_action_idx` ON `activity_log` (`user_id`,`action`,`created_at`);--> statement-breakpoint
CREATE INDEX `bookings_paid_upi_confirmed_idx` ON `bookings` (`paid_upi_id`,`confirmed_at`);--> statement-breakpoint
CREATE INDEX `enquiries_route_status_team_idx` ON `enquiries` (`route`,`status`,`team_at`);--> statement-breakpoint
CREATE INDEX `enquiries_claimed_status_idx` ON `enquiries` (`claimed_by`,`status`);--> statement-breakpoint
CREATE INDEX `outbox_status_next_try_idx` ON `outbox` (`status`,`next_try_at`);