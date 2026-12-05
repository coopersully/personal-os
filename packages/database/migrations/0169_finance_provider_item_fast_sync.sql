ALTER TABLE "finance_provider_items" ADD COLUMN "sync_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "finance_provider_items" ADD COLUMN "webhook_url" text;--> statement-breakpoint
CREATE INDEX "finance_provider_items_provider_item_idx" ON "finance_provider_items" USING btree ("provider","provider_item_id") WHERE "finance_provider_items"."provider_item_id" IS NOT NULL;