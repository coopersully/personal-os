ALTER TABLE "today_dashboard_settings" ADD COLUMN "morning_minute" integer DEFAULT 450 NOT NULL;--> statement-breakpoint
ALTER TABLE "today_dashboard_settings" ADD COLUMN "morning_briefing_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "today_dashboard_settings" ADD COLUMN "setup_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "today_dashboard_settings" ADD COLUMN "setup_completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "today_dashboard_settings" ADD COLUMN "agent_order_asked_at" timestamp with time zone;--> statement-breakpoint
-- A row whose morning hour was changed from the 8:00 default keeps that hour; every other row
-- gets the 7:30 briefing default (one row per account; bounded).
UPDATE "today_dashboard_settings" SET "morning_minute" = "morning_hour" * 60 WHERE "morning_hour" <> 8;--> statement-breakpoint
ALTER TABLE "today_dashboard_settings" ADD CONSTRAINT "today_dashboard_settings_morning_minute_check" CHECK ("today_dashboard_settings"."morning_minute" between 0 and 1439);