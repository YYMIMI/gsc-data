CREATE TABLE `seo_enquiries` (
	`id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`site_id` text NOT NULL,
	`site_domain` text NOT NULL,
	`occurred_at` text NOT NULL,
	`local_date` text NOT NULL,
	`source` text NOT NULL,
	`status` text NOT NULL,
	`channel` text NOT NULL,
	`page_path` text,
	`archived_at` text NOT NULL,
	`reviewed_at` text
);
--> statement-breakpoint
CREATE INDEX `seo_enquiries_site_date_idx` ON `seo_enquiries` (`site_id`,`local_date`);--> statement-breakpoint
CREATE TABLE `seo_enquiry_coverage` (
	`site_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`source` text NOT NULL,
	`observed_at` text NOT NULL,
	PRIMARY KEY(`site_id`, `source`, `start_date`, `end_date`)
);
