CREATE TABLE "credential_revocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"encrypted_credentials" jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credential_revocations_provider_check" CHECK ("credential_revocations"."provider" in ('google', 'plaid', 'x')),
	CONSTRAINT "credential_revocations_attempts_check" CHECK ("credential_revocations"."attempts" >= 0)
);
--> statement-breakpoint
CREATE INDEX "credential_revocations_due_idx" ON "credential_revocations" USING btree ("next_attempt_at");--> statement-breakpoint
CREATE INDEX "fin_balance_inclusion_transaction_lookup_idx" ON "finance_balance_inclusions" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "finance_event_transactions_transaction_lookup_idx" ON "finance_event_transactions" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "finance_event_transactions_event_idx" ON "finance_event_transactions" USING btree ("economic_event_id");--> statement-breakpoint
CREATE INDEX "fin_occ_match_income_idx" ON "finance_occurrence_match_events" USING btree ("income_transaction_id");--> statement-breakpoint
CREATE INDEX "fin_occ_match_allocation_idx" ON "finance_occurrence_match_events" USING btree ("allocation_id");--> statement-breakpoint
CREATE INDEX "finance_review_cases_transaction_idx" ON "finance_review_cases" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "finance_transaction_allocations_transaction_idx" ON "finance_transaction_allocations" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "mail_obligations_thread_idx" ON "mail_obligations" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "mail_obligations_source_message_idx" ON "mail_obligations" USING btree ("source_message_id");