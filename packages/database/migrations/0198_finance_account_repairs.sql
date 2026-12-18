CREATE TABLE "finance_account_repairs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"provider_item_record_id" uuid NOT NULL,
	"provider_account_id" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"history_start" date NOT NULL,
	"history_end" date NOT NULL,
	"next_window_start" date,
	"windows_read" integer DEFAULT 0 NOT NULL,
	"window_days" integer DEFAULT 14 NOT NULL,
	"findings" jsonb NOT NULL,
	"revision" text,
	"result" jsonb,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claim_id" uuid,
	"claim_expires_at" timestamp with time zone,
	"last_read_at" timestamp with time zone,
	"failure_code" text,
	"failure_message" text,
	"requested_by_actor_type" text NOT NULL,
	"requested_by_actor_id" text NOT NULL,
	"completed_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finance_account_repairs_status_check" CHECK ("finance_account_repairs"."status" in ('queued', 'running', 'preview_ready', 'applied', 'failed')),
	CONSTRAINT "finance_account_repairs_window_check" CHECK ("finance_account_repairs"."history_start" <= "finance_account_repairs"."history_end")
);
--> statement-breakpoint
ALTER TABLE "finance_account_repairs" ADD CONSTRAINT "finance_account_repairs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_account_repairs" ADD CONSTRAINT "finance_account_repairs_account_id_finance_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."finance_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_account_repairs_active_account_unique" ON "finance_account_repairs" USING btree ("account_id") WHERE "finance_account_repairs"."status" in ('queued', 'running');--> statement-breakpoint
CREATE INDEX "finance_account_repairs_due_idx" ON "finance_account_repairs" USING btree ("next_attempt_at") WHERE "finance_account_repairs"."status" in ('queued', 'running');--> statement-breakpoint
CREATE INDEX "finance_account_repairs_account_idx" ON "finance_account_repairs" USING btree ("user_id","account_id","created_at");