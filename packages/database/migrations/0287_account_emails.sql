CREATE TABLE "account_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"address" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_emails_kind_check" CHECK ("account_emails"."kind" in ('password_reset', 'email_changed')),
	CONSTRAINT "account_emails_attempts_check" CHECK ("account_emails"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "account_emails" ADD CONSTRAINT "account_emails_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_emails_due_idx" ON "account_emails" USING btree ("next_attempt_at");--> statement-breakpoint
CREATE INDEX "account_emails_user_idx" ON "account_emails" USING btree ("user_id");