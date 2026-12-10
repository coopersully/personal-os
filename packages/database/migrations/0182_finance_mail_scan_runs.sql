CREATE TABLE "finance_mail_scan_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text NOT NULL,
	"mailboxes" jsonb NOT NULL,
	"found" integer DEFAULT 0 NOT NULL,
	"pass_failures" integer DEFAULT 0 NOT NULL,
	"lease_claim_id" uuid,
	"lease_expires_at" timestamp with time zone,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finance_mail_scan_runs_status_check" CHECK ("finance_mail_scan_runs"."status" IN ('queued', 'running', 'done', 'failed')),
	CONSTRAINT "finance_mail_scan_runs_lease_check" CHECK (("finance_mail_scan_runs"."status" = 'running') = ("finance_mail_scan_runs"."lease_claim_id" IS NOT NULL AND "finance_mail_scan_runs"."lease_expires_at" IS NOT NULL) AND ("finance_mail_scan_runs"."lease_claim_id" IS NULL) = ("finance_mail_scan_runs"."lease_expires_at" IS NULL)),
	CONSTRAINT "finance_mail_scan_runs_finished_check" CHECK (("finance_mail_scan_runs"."status" IN ('done', 'failed')) = ("finance_mail_scan_runs"."finished_at" IS NOT NULL)),
	CONSTRAINT "finance_mail_scan_runs_found_check" CHECK ("finance_mail_scan_runs"."found" >= 0),
	CONSTRAINT "finance_mail_scan_runs_pass_failures_check" CHECK ("finance_mail_scan_runs"."pass_failures" >= 0),
	CONSTRAINT "finance_mail_scan_runs_mailboxes_check" CHECK (jsonb_typeof("finance_mail_scan_runs"."mailboxes") = 'array' AND jsonb_array_length("finance_mail_scan_runs"."mailboxes") <= 20)
);
--> statement-breakpoint
ALTER TABLE "finance_mail_scan_runs" ADD CONSTRAINT "finance_mail_scan_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_mail_scan_runs_open_user_idx" ON "finance_mail_scan_runs" USING btree ("user_id") WHERE "finance_mail_scan_runs"."status" IN ('queued', 'running');--> statement-breakpoint
CREATE INDEX "finance_mail_scan_runs_due_idx" ON "finance_mail_scan_runs" USING btree ("status","next_attempt_at","lease_expires_at") WHERE "finance_mail_scan_runs"."status" IN ('queued', 'running');--> statement-breakpoint
CREATE INDEX "finance_mail_scan_runs_user_created_idx" ON "finance_mail_scan_runs" USING btree ("user_id","created_at");