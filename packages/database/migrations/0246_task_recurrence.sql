ALTER TABLE "reminders" ADD COLUMN "task_recurrence" jsonb;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "task_series_id" uuid;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "task_occurrence_date" date;--> statement-breakpoint
CREATE UNIQUE INDEX "reminders_task_series_occurrence_idx" ON "reminders" USING btree ("user_id","task_series_id","task_occurrence_date") WHERE "reminders"."task_series_id" is not null;