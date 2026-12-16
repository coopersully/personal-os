ALTER TABLE "finance_income_streams" ADD COLUMN "schedule_carry" jsonb;--> statement-breakpoint
ALTER TABLE "finance_recurring_obligations" ADD COLUMN "schedule_carry" jsonb;