CREATE TABLE `admin_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`note` text NOT NULL,
	`before_state` text NOT NULL,
	`after_state` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `analysis_history` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`stock_id` text NOT NULL,
	`company_name` text NOT NULL,
	`trade_date` text NOT NULL,
	`charged` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `membership_periods` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`starts_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`actor_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `members` ADD `status` text DEFAULT 'trial' NOT NULL;--> statement-breakpoint
ALTER TABLE `members` ADD `role` text DEFAULT 'member' NOT NULL;--> statement-breakpoint
ALTER TABLE `members` ADD `last_login_at` integer;--> statement-breakpoint
ALTER TABLE `members` ADD `opens_count` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE members SET status=CASE WHEN suspended=1 THEN 'suspended' WHEN expires_at>CAST(strftime('%s','now') AS INTEGER)*1000 THEN 'active' WHEN expires_at>0 THEN 'expired' ELSE 'trial' END;
--> statement-breakpoint
INSERT INTO analysis_history (id,member_id,stock_id,company_name,trade_date,charged,created_at) SELECT member_id||':'||stock_id||':'||trade_date,member_id,stock_id,stock_id,trade_date,charged,created_at FROM member_analyses;
--> statement-breakpoint
CREATE INDEX analysis_history_member_date ON analysis_history(member_id,created_at);
--> statement-breakpoint
CREATE VIEW sessions AS SELECT token_hash,member_id,expires_at FROM email_sessions;
--> statement-breakpoint
CREATE VIEW trial_usage AS SELECT member_id,stock_id,trade_date,charged,created_at FROM member_analyses WHERE charged=1;

--> statement-breakpoint
INSERT INTO admin_actions (id,member_id,actor_id,action,note,before_state,after_state,created_at) SELECT id,member_id,actor_id,action,note,'{}','{}',created_at FROM member_actions;
