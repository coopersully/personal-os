CREATE TABLE "finance_account_gaps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"item_record_id" uuid NOT NULL,
	"previous_cursor" text,
	"last_observed_at" timestamp with time zone,
	"missing_at" timestamp with time zone NOT NULL,
	"restored_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "finance_transactions" ADD COLUMN "provider_removal" jsonb;--> statement-breakpoint
ALTER TABLE "finance_account_gaps" ADD CONSTRAINT "finance_account_gaps_owner_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."finance_accounts"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_account_gaps_open_idx" ON "finance_account_gaps" USING btree ("user_id","account_id") WHERE "finance_account_gaps"."restored_at" IS NULL;--> statement-breakpoint
CREATE VIEW "public"."finance_active_transactions" AS (select "contextual_revision", "reimbursement_relationship_revision", "reimbursement_relationship_state", "id", "user_id", "account_id", "merchant_id", "category_id", "provider_transaction_id", "pending_transaction_id", "provider_category", "provider_category_detailed", "provider_category_confidence", "provider_direction", "merchant", "amount_cents", "currency_code", "direction", "transaction_date", "category", "category_confidence_basis_points", "category_source", "category_rationale", "category_decided_at", "needs_review", "pending", "reconciliation_status", "transfer_group_id", "notes", "created_at", "updated_at", "provider_removal" from "finance_transactions" where "finance_transactions"."provider_removal" is null);