CREATE TABLE "finance_channel_outbox" (
	"user_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finance_channel_outbox_user_id_message_id_pk" PRIMARY KEY("user_id","message_id"),
	CONSTRAINT "finance_channel_outbox_attempts_check" CHECK ("finance_channel_outbox"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "finance_channel_outbox" ADD CONSTRAINT "finance_channel_outbox_message_fk" FOREIGN KEY ("user_id","message_id") REFERENCES "public"."finance_conversation_messages"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "finance_channel_outbox_due_idx" ON "finance_channel_outbox" USING btree ("next_attempt_at");--> statement-breakpoint
-- Finance writes stop touching the shared channel inside their own transaction. The old trigger
-- copied each message synchronously, so channel lock contention could roll back a Finance write
-- such as an approval's terminal state. Each insert now only queues an owner-scoped outbox row;
-- the API drains it into the channel in separate short transactions through the same projection.
-- Swapping the trigger in this migration's transaction leaves no gap between the two paths.
DROP TRIGGER finance_conversation_message_to_channel ON public.finance_conversation_messages;
--> statement-breakpoint
DROP FUNCTION public.finance_conversation_message_to_channel();
--> statement-breakpoint
CREATE FUNCTION public.finance_conversation_message_to_outbox() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.finance_channel_outbox (user_id, message_id)
  VALUES (NEW.user_id, NEW.id)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER finance_conversation_message_to_outbox
AFTER INSERT ON public.finance_conversation_messages
FOR EACH ROW EXECUTE FUNCTION public.finance_conversation_message_to_outbox();
