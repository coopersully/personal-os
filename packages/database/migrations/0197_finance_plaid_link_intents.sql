CREATE TABLE "finance_plaid_link_intents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"link_token_digest" text NOT NULL,
	"encrypted_link_token" jsonb,
	"public_token_digest" text,
	"duplicate_accounts" boolean DEFAULT false NOT NULL,
	"claimed_at" timestamp with time zone,
	"retained_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	CONSTRAINT "finance_plaid_link_claim_shape" CHECK (
      ("finance_plaid_link_intents"."encrypted_link_token" is null) = ("finance_plaid_link_intents"."claimed_at" is not null)
      and ("finance_plaid_link_intents"."public_token_digest" is null) = ("finance_plaid_link_intents"."claimed_at" is null)
      and (not "finance_plaid_link_intents"."duplicate_accounts" or "finance_plaid_link_intents"."failed_at" is not null)
      and ("finance_plaid_link_intents"."retained_at" is null or ("finance_plaid_link_intents"."claimed_at" is not null and "finance_plaid_link_intents"."failed_at" is null))
      and ("finance_plaid_link_intents"."failed_at" is null or "finance_plaid_link_intents"."claimed_at" is not null)
    )
);
--> statement-breakpoint
ALTER TABLE "finance_plaid_link_intents" ADD CONSTRAINT "finance_plaid_link_intents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_plaid_link_origin_idx" ON "finance_plaid_link_intents" USING btree ("link_token_digest");--> statement-breakpoint
CREATE UNIQUE INDEX "finance_plaid_link_token_digest_idx" ON "finance_plaid_link_intents" USING btree ("public_token_digest");--> statement-breakpoint
CREATE INDEX "finance_plaid_link_expires_idx" ON "finance_plaid_link_intents" USING btree ("expires_at");