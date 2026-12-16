DROP INDEX "finance_recurring_user_merchant_idx";--> statement-breakpoint
ALTER TABLE "finance_recurring_obligations" ADD COLUMN "anchor_transaction_id" uuid;--> statement-breakpoint
ALTER TABLE "finance_recurring_obligations" ADD COLUMN "source_currency_code" text;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_recurring_anchor_idx" ON "finance_recurring_obligations" USING btree ("user_id","anchor_transaction_id");--> statement-breakpoint
CREATE UNIQUE INDEX "finance_recurring_inferred_series_idx" ON "finance_recurring_obligations" USING btree ("user_id","account_id","merchant") WHERE "finance_recurring_obligations"."anchor_transaction_id" is null;