ALTER TABLE "finance_budget_allocations" ADD COLUMN "line_identity" text;--> statement-breakpoint
ALTER TABLE "finance_budget_allocations" ADD COLUMN "obligation_id" uuid;--> statement-breakpoint
ALTER TABLE "finance_budgets" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "finance_budget_allocations" ADD CONSTRAINT "finance_budget_allocations_obligation_id_finance_recurring_obligations_id_fk" FOREIGN KEY ("obligation_id") REFERENCES "public"."finance_recurring_obligations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_budgets" ADD CONSTRAINT "finance_budgets_category_id_finance_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."finance_categories"("id") ON DELETE set null ON UPDATE no action;