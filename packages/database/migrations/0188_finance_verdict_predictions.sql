CREATE TABLE "finance_verdict_predictions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"recorded_on" date NOT NULL,
	"until_date" date NOT NULL,
	"state" text NOT NULL,
	"predicted_cents" bigint NOT NULL,
	"account_ids" jsonb NOT NULL,
	"actual_lowest_cents" bigint,
	"outcome" text,
	"scored_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "finance_verdict_predictions" ADD CONSTRAINT "finance_verdict_predictions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_verdict_predictions_user_day_idx" ON "finance_verdict_predictions" USING btree ("user_id","recorded_on");--> statement-breakpoint
CREATE INDEX "finance_verdict_predictions_unscored_idx" ON "finance_verdict_predictions" USING btree ("user_id","scored_at");