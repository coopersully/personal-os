ALTER TABLE "workspace_chat_messages" ADD COLUMN "author_kind" text DEFAULT 'person' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_chat_messages" ADD COLUMN "record_refs" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_chat_messages" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
-- Existing replies were written by the agent. The table holds only Mail chat so far, so this is small.
UPDATE "workspace_chat_messages" SET "author_kind" = 'agent' WHERE "reply_to" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_chat_idempotency_idx" ON "workspace_chat_messages" USING btree ("user_id","workspace","author_kind","idempotency_key");--> statement-breakpoint
ALTER TABLE "workspace_chat_messages" ADD CONSTRAINT "workspace_chat_author_kind_check" CHECK ("workspace_chat_messages"."author_kind" IN ('person', 'agent'));--> statement-breakpoint
ALTER TABLE "workspace_chat_messages" ADD CONSTRAINT "workspace_chat_reply_author_check" CHECK ("workspace_chat_messages"."reply_to" IS NULL OR "workspace_chat_messages"."author_kind" = 'agent');