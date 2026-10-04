CREATE TABLE `data_snapshots` (
	`key` text PRIMARY KEY NOT NULL,
	`payload` text NOT NULL,
	`data_date` text,
	`updated_at` integer NOT NULL
);
