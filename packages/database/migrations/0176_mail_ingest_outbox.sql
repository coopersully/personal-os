CREATE TABLE "mail_ingest_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"dedupe_key" text NOT NULL,
	"schema_version" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claim_id" uuid,
	"claim_expires_at" timestamp with time zone,
	"last_error_code" text,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_ingest_outbox_status_check" CHECK ("mail_ingest_outbox"."status" IN ('pending', 'delivered', 'failed')),
	CONSTRAINT "mail_ingest_outbox_attempt_count_check" CHECK ("mail_ingest_outbox"."attempt_count" >= 0),
	CONSTRAINT "mail_ingest_outbox_claim_check" CHECK (("mail_ingest_outbox"."claim_id" IS NULL) = ("mail_ingest_outbox"."claim_expires_at" IS NULL)),
	CONSTRAINT "mail_ingest_outbox_delivered_check" CHECK (("mail_ingest_outbox"."status" = 'delivered') = ("mail_ingest_outbox"."delivered_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "mail_ingest_outbox" ADD CONSTRAINT "mail_ingest_outbox_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_ingest_outbox" ADD CONSTRAINT "mail_ingest_outbox_account_id_calendar_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."calendar_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_ingest_outbox" ADD CONSTRAINT "mail_ingest_outbox_message_id_mail_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."mail_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mail_ingest_outbox_dedupe_idx" ON "mail_ingest_outbox" USING btree ("account_id","dedupe_key");--> statement-breakpoint
CREATE UNIQUE INDEX "mail_ingest_outbox_message_idx" ON "mail_ingest_outbox" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "mail_ingest_outbox_due_idx" ON "mail_ingest_outbox" USING btree ("status","available_at");--> statement-breakpoint
CREATE INDEX "mail_ingest_outbox_created_idx" ON "mail_ingest_outbox" USING btree ("created_at");