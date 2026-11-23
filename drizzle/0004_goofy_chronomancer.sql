CREATE TABLE `crew_document_files` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`document_id` bigint unsigned NOT NULL,
	`path` varchar(255) NOT NULL,
	`mime` varchar(64) NOT NULL,
	`sort` int NOT NULL DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `crew_document_files_id` PRIMARY KEY(`id`),
	CONSTRAINT `crew_document_files_path_unique` UNIQUE(`path`)
);
--> statement-breakpoint
CREATE TABLE `crew_documents` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`crew_id` bigint unsigned NOT NULL,
	`type` enum('licence','badge','aadhaar','police','medical','address','other') NOT NULL,
	`label` varchar(64),
	`number` varchar(64),
	`issued_on` date,
	`expires_on` date,
	`notes` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `crew_documents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `crew` ADD `photo_path` varchar(255);--> statement-breakpoint
ALTER TABLE `crew` ADD `dob` date;--> statement-breakpoint
ALTER TABLE `crew` ADD `blood_group` varchar(3);--> statement-breakpoint
ALTER TABLE `crew` ADD `joined_on` date;--> statement-breakpoint
ALTER TABLE `crew` ADD `address` varchar(500);--> statement-breakpoint
ALTER TABLE `crew` ADD `emergency_name` varchar(191);--> statement-breakpoint
ALTER TABLE `crew` ADD `emergency_phone` varchar(32);--> statement-breakpoint
ALTER TABLE `crew` ADD `licence_class` varchar(64);--> statement-breakpoint
ALTER TABLE `crew` ADD `notes` varchar(1000);--> statement-breakpoint
ALTER TABLE `crew_document_files` ADD CONSTRAINT `crew_document_files_document_id_crew_documents_id_fk` FOREIGN KEY (`document_id`) REFERENCES `crew_documents`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `crew_documents` ADD CONSTRAINT `crew_documents_crew_id_crew_id_fk` FOREIGN KEY (`crew_id`) REFERENCES `crew`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `crew_document_files_document_idx` ON `crew_document_files` (`document_id`);--> statement-breakpoint
CREATE INDEX `crew_documents_crew_idx` ON `crew_documents` (`crew_id`);--> statement-breakpoint
CREATE INDEX `crew_documents_expires_idx` ON `crew_documents` (`expires_on`);