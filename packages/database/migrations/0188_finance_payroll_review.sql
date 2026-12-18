ALTER TABLE "finance_income_streams" ADD COLUMN "payroll_job_id" uuid;--> statement-breakpoint
ALTER TABLE "finance_income_streams" ADD COLUMN "setup_pay_reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "finance_income_streams" ADD COLUMN "payroll_transition" jsonb;