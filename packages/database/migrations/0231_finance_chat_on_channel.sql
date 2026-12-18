CREATE TABLE "finance_chat_deferred_posts" (
	"user_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"author_kind" text NOT NULL,
	"text" text NOT NULL,
	"record_refs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error_code" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "finance_chat_deferred_posts_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "finance_chat_deferred_posts_author_check" CHECK ("finance_chat_deferred_posts"."author_kind" = 'agent'),
	CONSTRAINT "finance_chat_deferred_posts_text_check" CHECK (length(btrim("finance_chat_deferred_posts"."text")) BETWEEN 1 AND 10000),
	CONSTRAINT "finance_chat_deferred_posts_attempts_check" CHECK ("finance_chat_deferred_posts"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "finance_chat_message_facts" (
	"user_id" uuid NOT NULL,
	"workspace" text DEFAULT 'finances' NOT NULL,
	"id" uuid NOT NULL,
	"sequence" bigint NOT NULL,
	"author_kind" text NOT NULL,
	"case_id" uuid,
	"case_owner_id" uuid,
	"source_message_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"run_id" uuid,
	"source_operation_id" uuid,
	"idempotency_key" text NOT NULL,
	CONSTRAINT "finance_chat_message_facts_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "finance_chat_message_facts_workspace_check" CHECK ("finance_chat_message_facts"."workspace" = 'finances'),
	CONSTRAINT "finance_chat_message_facts_case_owner_check" CHECK (("finance_chat_message_facts"."case_id" IS NULL AND "finance_chat_message_facts"."case_owner_id" IS NULL) OR ("finance_chat_message_facts"."case_id" IS NOT NULL AND "finance_chat_message_facts"."case_owner_id" IS NOT NULL AND "finance_chat_message_facts"."case_owner_id" = "finance_chat_message_facts"."user_id")),
	CONSTRAINT "finance_chat_message_facts_sequence_check" CHECK ("finance_chat_message_facts"."sequence" > 0),
	CONSTRAINT "finance_chat_message_facts_author_check" CHECK ("finance_chat_message_facts"."author_kind" IN ('user', 'agent'))
);
--> statement-breakpoint
ALTER TABLE "finance_conversation_batch_messages" DROP CONSTRAINT "finance_conversation_batch_messages_message_fk";
--> statement-breakpoint
ALTER TABLE "finance_conversation_turn_messages" DROP CONSTRAINT "finance_conversation_turn_messages_source_fk";
--> statement-breakpoint
ALTER TABLE "finance_conversation_turn_messages" DROP CONSTRAINT "finance_conversation_turn_messages_reply_fk";
--> statement-breakpoint
ALTER TABLE "finance_chat_deferred_posts" ADD CONSTRAINT "finance_chat_deferred_posts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_chat_message_facts" ADD CONSTRAINT "finance_chat_message_facts_channel_fk" FOREIGN KEY ("user_id","workspace","id") REFERENCES "public"."workspace_chat_messages"("user_id","workspace","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_chat_message_facts" ADD CONSTRAINT "finance_chat_message_facts_case_fk" FOREIGN KEY ("case_owner_id","case_id") REFERENCES "public"."finance_review_cases"("user_id","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_chat_message_facts" ADD CONSTRAINT "finance_chat_message_facts_run_fk" FOREIGN KEY ("run_id","user_id") REFERENCES "public"."workspace_maintenance_runs"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_chat_deferred_posts_idempotency_idx" ON "finance_chat_deferred_posts" USING btree ("user_id","author_kind","idempotency_key");--> statement-breakpoint
CREATE INDEX "finance_chat_deferred_posts_due_idx" ON "finance_chat_deferred_posts" USING btree ("next_attempt_at");--> statement-breakpoint
CREATE UNIQUE INDEX "finance_chat_message_facts_sequence_idx" ON "finance_chat_message_facts" USING btree ("user_id","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "finance_chat_message_facts_idempotency_idx" ON "finance_chat_message_facts" USING btree ("user_id","author_kind","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "finance_chat_message_facts_operation_idx" ON "finance_chat_message_facts" USING btree ("user_id","source_operation_id");--> statement-breakpoint
-- The shared Finance channel becomes Finance chat's message store. Every Finance message is
-- copied into the channel under its own id (rows the history copy or outbox already delivered
-- are kept), then its Finance-only facts move to finance_chat_message_facts. Finance chat is one
-- owner's conversation, so this is bounded by that history; it replaces the remaining resumable
-- history copy and the outbox, whose rows it delivers.
INSERT INTO "workspace_chat_messages" ("user_id", "workspace", "id", "body", "author_kind", "record_refs", "created_at")
SELECT m."user_id", 'finances', m."id", m."text", CASE m."author_kind" WHEN 'user' THEN 'person' ELSE 'agent' END, m."record_refs", m."created_at"
FROM "finance_conversation_messages" m
ON CONFLICT ("user_id", "workspace", "id") DO NOTHING;
--> statement-breakpoint
-- Fail closed, keeping both records, if an existing channel row with a Finance id differs.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "finance_conversation_messages" m
    WHERE NOT EXISTS (
      SELECT 1 FROM "workspace_chat_messages" c
      WHERE c."user_id" = m."user_id" AND c."workspace" = 'finances' AND c."id" = m."id"
        AND c."body" = m."text"
        AND c."author_kind" = CASE m."author_kind" WHEN 'user' THEN 'person' ELSE 'agent' END
        AND c."record_refs" = m."record_refs"
        AND c."created_at" = m."created_at"::timestamptz(3)
        AND c."reply_to" IS NULL AND c."idempotency_key" IS NULL
    )
  ) THEN
    RAISE EXCEPTION 'Finance channel message conflicts with existing record' USING ERRCODE = '23505';
  END IF;
END
$$;
--> statement-breakpoint
INSERT INTO "finance_chat_message_facts" ("user_id", "workspace", "id", "sequence", "author_kind", "case_id", "case_owner_id", "source_message_ids", "run_id", "source_operation_id", "idempotency_key")
SELECT m."user_id", 'finances', m."id", m."sequence", m."author_kind", m."case_id", m."case_owner_id", m."source_message_ids", m."run_id", m."source_operation_id", m."idempotency_key"
FROM "finance_conversation_messages" m;
--> statement-breakpoint
DELETE FROM "finance_channel_outbox";
--> statement-breakpoint
-- An API instance from the previous release may still insert into the archive during the
-- switch. Its outbox row now also records the message's facts, so the message reaches Finance
-- chat once drained. Nothing in this release writes the archive.
CREATE OR REPLACE FUNCTION public.copy_finance_channel_message(source_id uuid)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  message public.finance_conversation_messages;
  author text;
BEGIN
  SELECT * INTO STRICT message FROM public.finance_conversation_messages WHERE id = source_id FOR KEY SHARE;
  author := CASE message.author_kind WHEN 'user' THEN 'person' ELSE 'agent' END;
  INSERT INTO public.workspace_chat_messages
    (user_id, workspace, id, body, author_kind, record_refs, created_at)
  VALUES
    (message.user_id, 'finances', message.id, message.text, author, message.record_refs, message.created_at)
  ON CONFLICT (user_id, workspace, id) DO NOTHING;

  IF NOT FOUND THEN
    PERFORM 1 FROM public.workspace_chat_messages AS c
    WHERE c.user_id = message.user_id AND c.workspace = 'finances' AND c.id = message.id
      AND c.body = message.text AND c.author_kind = author AND c.record_refs = message.record_refs
      AND c.created_at = message.created_at::timestamptz(3)
      AND c.reply_to IS NULL AND c.idempotency_key IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Finance channel message conflicts with existing record' USING ERRCODE = '23505';
    END IF;
  END IF;

  INSERT INTO public.finance_chat_message_facts
    (user_id, workspace, id, sequence, author_kind, case_id, case_owner_id, source_message_ids,
     run_id, source_operation_id, idempotency_key)
  VALUES
    (message.user_id, 'finances', message.id, message.sequence, message.author_kind,
     message.case_id, message.case_owner_id, message.source_message_ids, message.run_id,
     message.source_operation_id, message.idempotency_key)
  -- Only an exact replay of this message is skipped. A different message already holding this
  -- Finance key, sequence or operation (written by this release) raises 23505, which rolls back
  -- the channel row above and leaves the outbox row held as a conflict for an operator.
  ON CONFLICT (user_id, id) DO NOTHING;
END
$$;
--> statement-breakpoint
-- Members follow their facts. The archive's NO ACTION keys made deleting an owner with batch
-- members fail, because the message check ran before the batch cascade removed the member; facts
-- are only ever removed with their channel row, so cascading here loses no ledger record.
ALTER TABLE "finance_conversation_batch_messages" ADD CONSTRAINT "finance_conversation_batch_messages_message_fk" FOREIGN KEY ("user_id","message_id") REFERENCES "public"."finance_chat_message_facts"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_conversation_turn_messages" ADD CONSTRAINT "finance_conversation_turn_messages_source_fk" FOREIGN KEY ("user_id","message_id") REFERENCES "public"."finance_chat_message_facts"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_conversation_turn_messages" ADD CONSTRAINT "finance_conversation_turn_messages_reply_fk" FOREIGN KEY ("user_id","reply_message_id") REFERENCES "public"."finance_chat_message_facts"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Finance chat stays an immutable causal ledger on the channel. A Finance message's content and
-- facts never change; only a review case's deletion may clear its case link (ON DELETE SET NULL).
-- Delivery columns on the channel row remain writable for the channel's own leases.
CREATE FUNCTION public.finance_chat_message_facts_reject_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() > 1
    AND OLD.case_id IS NOT NULL AND OLD.case_owner_id IS NOT NULL
    AND NEW.case_id IS NULL AND NEW.case_owner_id IS NULL
    AND (to_jsonb(NEW) - 'case_id' - 'case_owner_id') = (to_jsonb(OLD) - 'case_id' - 'case_owner_id')
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Finance conversation messages, batches and evidence are immutable';
END
$$;
--> statement-breakpoint
CREATE TRIGGER finance_chat_message_facts_immutable BEFORE UPDATE ON public.finance_chat_message_facts
FOR EACH ROW EXECUTE FUNCTION public.finance_chat_message_facts_reject_update();
--> statement-breakpoint
CREATE FUNCTION public.finance_chat_channel_reject_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.user_id, NEW.workspace, NEW.id, NEW.body, NEW.author_kind, NEW.record_refs, NEW.created_at, NEW.reply_to, NEW.idempotency_key)
    IS DISTINCT FROM
    (OLD.user_id, OLD.workspace, OLD.id, OLD.body, OLD.author_kind, OLD.record_refs, OLD.created_at, OLD.reply_to, OLD.idempotency_key)
    AND EXISTS (
      SELECT 1 FROM public.finance_chat_message_facts f
      WHERE f.user_id = OLD.user_id AND f.workspace = OLD.workspace AND f.id = OLD.id
    )
  THEN
    RAISE EXCEPTION 'Finance conversation messages, batches and evidence are immutable';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
-- The archive checked a Finance message's text; the facts cannot see it, so this trigger checks
-- the channel body the facts row describes, exactly as the archive did.
CREATE FUNCTION public.finance_chat_message_facts_check_text() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- A missing channel row is left to the facts' foreign key.
  IF EXISTS (
    SELECT 1 FROM public.workspace_chat_messages c
    WHERE c.user_id = NEW.user_id AND c.workspace = NEW.workspace AND c.id = NEW.id
      AND length(btrim(c.body)) NOT BETWEEN 1 AND 10000
  ) THEN
    RAISE EXCEPTION 'A Finance chat message needs 1 to 10000 characters'
      USING ERRCODE = '23514', CONSTRAINT = 'finance_chat_message_facts_text_check';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER finance_chat_message_facts_text BEFORE INSERT ON public.finance_chat_message_facts
FOR EACH ROW EXECUTE FUNCTION public.finance_chat_message_facts_check_text();
--> statement-breakpoint
CREATE TRIGGER finance_chat_channel_immutable BEFORE UPDATE ON public.workspace_chat_messages
FOR EACH ROW WHEN (OLD.workspace = 'finances')
EXECUTE FUNCTION public.finance_chat_channel_reject_update();
--> statement-breakpoint
-- Finance reads its chat through this view: content from the channel, Finance facts beside it.
-- drizzle-kit does not manage it (schema.ts declares it as existing).
CREATE VIEW "public"."finance_chat_messages" AS
SELECT f."id", f."user_id", f."sequence", f."author_kind", c."body" AS "text", f."case_id",
  f."case_owner_id", c."record_refs", f."source_message_ids", f."run_id", f."source_operation_id",
  f."idempotency_key", c."created_at"
FROM "finance_chat_message_facts" f
INNER JOIN "workspace_chat_messages" c
  ON c."user_id" = f."user_id" AND c."workspace" = f."workspace" AND c."id" = f."id";
