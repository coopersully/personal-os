CREATE TABLE "finance_payday_choices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"transaction_id" uuid NOT NULL,
	"goal_id" uuid NOT NULL,
	"status" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"hold_until" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finance_payday_choices_status_check" CHECK ("finance_payday_choices"."status" IN ('open', 'held', 'declined', 'moved')),
	CONSTRAINT "finance_payday_choices_amount_check" CHECK ("finance_payday_choices"."amount_cents" > 0),
	CONSTRAINT "finance_payday_choices_revision_check" CHECK ("finance_payday_choices"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "finance_payday_choices" ADD CONSTRAINT "finance_payday_choices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_payday_choices" ADD CONSTRAINT "finance_payday_choices_transaction_fk" FOREIGN KEY ("transaction_id","user_id") REFERENCES "public"."finance_transactions"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_payday_choices" ADD CONSTRAINT "finance_payday_choices_goal_fk" FOREIGN KEY ("user_id","goal_id") REFERENCES "public"."finance_goals"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_payday_choices_paycheck_goal_idx" ON "finance_payday_choices" USING btree ("user_id","transaction_id","goal_id");--> statement-breakpoint
CREATE INDEX "finance_payday_choices_held_idx" ON "finance_payday_choices" USING btree ("user_id","hold_until") WHERE "finance_payday_choices"."status" = 'held';