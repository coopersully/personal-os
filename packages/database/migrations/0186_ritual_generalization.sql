ALTER TABLE "ritual_definitions" RENAME COLUMN "kind" TO "template";--> statement-breakpoint
ALTER TABLE "ritual_definitions" DROP CONSTRAINT IF EXISTS "ritual_definitions_kind_check";--> statement-breakpoint
ALTER TABLE "ritual_definitions" DROP CONSTRAINT IF EXISTS "ritual_kind";--> statement-breakpoint
ALTER TABLE "ritual_definitions" DROP CONSTRAINT IF EXISTS "ritual_definitions_user_id_kind_key";--> statement-breakpoint
DROP INDEX IF EXISTS "ritual_definition_owner_kind";--> statement-breakpoint
ALTER TABLE "ritual_definitions" ALTER COLUMN "template" DROP NOT NULL;--> statement-breakpoint
-- Hard cutover: the stored `night` identity is `evening`, with no alias.
UPDATE "ritual_definitions" SET "template" = 'evening' WHERE "template" = 'night';--> statement-breakpoint
ALTER TABLE "ritual_definitions" ADD COLUMN "owner" text DEFAULT 'today' NOT NULL;--> statement-breakpoint
ALTER TABLE "ritual_definitions" ADD COLUMN "trigger" text DEFAULT 'schedule' NOT NULL;--> statement-breakpoint
ALTER TABLE "ritual_definitions" ADD COLUMN "event_kind" text;--> statement-breakpoint
ALTER TABLE "ritual_definitions" ADD COLUMN "window_ends" text DEFAULT 'next_ritual' NOT NULL;--> statement-breakpoint
ALTER TABLE "ritual_definitions" ADD COLUMN "notify" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ritual_definitions" ADD COLUMN "live_activity" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Morning and evening keep their Live Activity by default.
UPDATE "ritual_definitions" SET "live_activity" = true WHERE "template" IN ('morning', 'evening');--> statement-breakpoint
UPDATE "ritual_definitions" SET "data" = (("data") - 'kind') || jsonb_build_object('owner', 'today', 'template', CASE "data"->>'kind' WHEN 'night' THEN 'evening' ELSE "data"->>'kind' END, 'trigger', 'schedule', 'eventKind', NULL, 'windowEnds', 'next_ritual', 'notify', true, 'liveActivity', true) WHERE "data" ? 'kind';--> statement-breakpoint
UPDATE "ritual_definition_revisions" SET "data" = (("data") - 'kind') || jsonb_build_object('owner', 'today', 'template', CASE "data"->>'kind' WHEN 'night' THEN 'evening' ELSE "data"->>'kind' END, 'trigger', 'schedule', 'eventKind', NULL, 'windowEnds', 'next_ritual', 'notify', true, 'liveActivity', true) WHERE "data" ? 'kind';--> statement-breakpoint
-- Occurrence snapshots follow the same definition shape; snooze leaves the occurrence.
UPDATE "ritual_occurrences" SET "data" = jsonb_set("data" - 'snoozedUntil', '{definition}', (("data"->'definition') - 'kind') || jsonb_build_object('owner', 'today', 'template', CASE "data"->'definition'->>'kind' WHEN 'night' THEN 'evening' ELSE "data"->'definition'->>'kind' END, 'trigger', 'schedule', 'eventKind', NULL, 'windowEnds', 'next_ritual', 'notify', true, 'liveActivity', true)) WHERE "data"->'definition' ? 'kind';--> statement-breakpoint
UPDATE "ritual_occurrences" SET "data" = "data" - 'snoozedUntil' WHERE "data" ? 'snoozedUntil';--> statement-breakpoint
CREATE UNIQUE INDEX "ritual_definition_owner_template" ON "ritual_definitions" USING btree ("user_id","template") WHERE "ritual_definitions"."template" is not null;--> statement-breakpoint
ALTER TABLE "ritual_definitions" ADD CONSTRAINT "ritual_definition_owner" CHECK ("ritual_definitions"."owner" in ('today','tasks','calendar','finances','mail'));--> statement-breakpoint
ALTER TABLE "ritual_definitions" ADD CONSTRAINT "ritual_definition_template" CHECK ("ritual_definitions"."template" is null or "ritual_definitions"."template" in ('morning','evening','sunday_plan','payday'));--> statement-breakpoint
ALTER TABLE "ritual_definitions" ADD CONSTRAINT "ritual_definition_trigger" CHECK (("ritual_definitions"."trigger" = 'schedule' and "ritual_definitions"."event_kind" is null) or ("ritual_definitions"."trigger" = 'event' and "ritual_definitions"."event_kind" in ('paycheck_received')));--> statement-breakpoint
ALTER TABLE "ritual_definitions" ADD CONSTRAINT "ritual_definition_window_ends" CHECK ("ritual_definitions"."window_ends" in ('next_ritual','end_of_day') or "ritual_definitions"."window_ends" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');