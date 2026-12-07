ALTER TABLE "today_dashboard_settings" ADD COLUMN "morning_minute" integer DEFAULT 450 NOT NULL;--> statement-breakpoint
ALTER TABLE "today_dashboard_settings" ADD COLUMN "morning_briefing_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "today_dashboard_settings" ADD COLUMN "setup_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "today_dashboard_settings" ADD COLUMN "setup_completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "today_dashboard_settings" ADD COLUMN "agent_order_asked_at" timestamp with time zone;--> statement-breakpoint
-- Existing rows keep the morning hour they already had (one row per account; bounded).
UPDATE "today_dashboard_settings" SET "morning_minute" = "morning_hour" * 60;--> statement-breakpoint
ALTER TABLE "today_dashboard_settings" ADD CONSTRAINT "today_dashboard_settings_morning_minute_check" CHECK ("today_dashboard_settings"."morning_minute" between 0 and 1439);