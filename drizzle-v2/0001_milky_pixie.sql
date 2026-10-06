CREATE TABLE `institutional_daily_history` (
	`symbol` text NOT NULL,
	`market` text NOT NULL,
	`trade_date` text NOT NULL,
	`foreign` integer,
	`investment_trust` integer,
	`dealer` integer,
	`total_institutional` integer,
	`source` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`symbol`, `market`, `trade_date`)
);
