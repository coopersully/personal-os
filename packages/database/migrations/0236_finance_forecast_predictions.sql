CREATE TABLE "finance_forecast_predictions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"recorded_on" date NOT NULL,
	"until_date" date NOT NULL,
	"predicted_lowest_cents" bigint NOT NULL,
	"currency_code" text NOT NULL,
	"accounts" jsonb NOT NULL,
	"actual_lowest_cents" bigint,
	"outcome" text,
	"scored_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finance_forecast_predictions_outcome_check" CHECK (("finance_forecast_predictions"."outcome" IS NULL AND "finance_forecast_predictions"."scored_at" IS NULL) OR ("finance_forecast_predictions"."outcome" IN ('hit', 'miss', 'unmeasured') AND "finance_forecast_predictions"."scored_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "finance_forecast_predictions" ADD CONSTRAINT "finance_forecast_predictions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_forecast_predictions_user_day_idx" ON "finance_forecast_predictions" USING btree ("user_id","recorded_on");--> statement-breakpoint
CREATE INDEX "finance_forecast_predictions_unscored_idx" ON "finance_forecast_predictions" USING btree ("user_id","until_date") WHERE "finance_forecast_predictions"."scored_at" IS NULL;