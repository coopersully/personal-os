ALTER TABLE "mail_drafts" ADD COLUMN "create_request_id" uuid;--> statement-breakpoint
ALTER TABLE "mail_drafts" ADD COLUMN "create_request_fingerprint" text;--> statement-breakpoint
ALTER TABLE "mail_drafts" ADD COLUMN "send_released_claim_id" uuid;--> statement-breakpoint
ALTER TABLE "mail_drafts" ADD COLUMN "send_released_claimed_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "mail_drafts_create_request_idx" ON "mail_drafts" USING btree ("user_id","account_id","create_request_id") WHERE "mail_drafts"."create_request_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "mail_drafts" ADD CONSTRAINT "mail_drafts_create_request_check" CHECK (("mail_drafts"."create_request_id" IS NULL) = ("mail_drafts"."create_request_fingerprint" IS NULL));--> statement-breakpoint
ALTER TABLE "mail_drafts" ADD CONSTRAINT "mail_drafts_send_release_check" CHECK (
        ("mail_drafts"."send_released_claim_id" IS NULL) = ("mail_drafts"."send_released_claimed_at" IS NULL)
        AND ("mail_drafts"."send_released_claim_id" IS NULL OR "mail_drafts"."sent_at" IS NULL)
      );