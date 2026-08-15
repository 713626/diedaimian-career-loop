CREATE TABLE `job_catalog_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`payload` text DEFAULT '' NOT NULL,
	`generated_at` text DEFAULT '' NOT NULL,
	`lease_token` text,
	`lease_until` text DEFAULT '' NOT NULL,
	`last_error` text,
	`updated_at` text NOT NULL
);
