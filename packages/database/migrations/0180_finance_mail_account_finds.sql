CREATE TABLE "finance_mail_account_finds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"mail_account_id" uuid NOT NULL,
	"find_key" text NOT NULL,
	"institution_key" text NOT NULL,
	"institution" text NOT NULL,
	"kind" text NOT NULL,
	"last4" text,
	"sender" text NOT NULL,
	"remote_thread_id" text NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"answer" text,
	"answered_at" timestamp with time zone,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finance_mail_account_finds_revision_check" CHECK ("finance_mail_account_finds"."revision" > 0),
	CONSTRAINT "finance_mail_account_finds_kind_check" CHECK ("finance_mail_account_finds"."kind" IN ('account', 'checking', 'credit_card', 'investment', 'loan', 'savings')),
	CONSTRAINT "finance_mail_account_finds_answer_check" CHECK ("finance_mail_account_finds"."answer" IS NULL OR "finance_mail_account_finds"."answer" IN ('closed', 'connected', 'not_mine')),
	CONSTRAINT "finance_mail_account_finds_last4_check" CHECK ("finance_mail_account_finds"."last4" IS NULL OR "finance_mail_account_finds"."last4" ~ '^[0-9]{4}$')
);
--> statement-breakpoint
ALTER TABLE "finance_mail_account_finds" ADD CONSTRAINT "finance_mail_account_finds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_mail_account_finds" ADD CONSTRAINT "finance_mail_account_finds_mail_account_id_calendar_accounts_id_fk" FOREIGN KEY ("mail_account_id") REFERENCES "public"."calendar_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_mail_account_finds_user_key_idx" ON "finance_mail_account_finds" USING btree ("user_id","find_key");