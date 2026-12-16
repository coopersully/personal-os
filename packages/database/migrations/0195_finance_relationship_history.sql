DROP INDEX "finance_event_transactions_event_transaction_idx";--> statement-breakpoint
DROP INDEX "finance_event_transactions_transaction_idx";--> statement-breakpoint
ALTER TABLE "finance_event_transactions" ADD COLUMN "retired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "finance_event_transactions" ADD COLUMN "retirement_reason" text;--> statement-breakpoint
ALTER TABLE "finance_transaction_relationships" ADD COLUMN "retired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "finance_transaction_relationships" ADD COLUMN "retirement_reason" text;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_event_transactions_event_transaction_idx" ON "finance_event_transactions" USING btree ("economic_event_id","transaction_id") WHERE "finance_event_transactions"."retired_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_event_transactions_transaction_idx" ON "finance_event_transactions" USING btree ("transaction_id") WHERE "finance_event_transactions"."retired_at" is null;--> statement-breakpoint
CREATE VIEW "public"."finance_active_event_transactions" AS (select "id", "user_id", "economic_event_id", "transaction_id", "created_at", "updated_at", "retired_at", "retirement_reason" from "finance_event_transactions" where "finance_event_transactions"."retired_at" is null);--> statement-breakpoint
CREATE VIEW "public"."finance_active_transaction_relationships" AS (select "id", "user_id", "economic_event_id", "relationship", "transaction_ids", "rationale", "provenance", "created_at", "retired_at", "retirement_reason" from "finance_transaction_relationships" where "finance_transaction_relationships"."retired_at" is null);