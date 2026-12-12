CREATE TABLE "finance_channel_copy_progress" (
	"singleton" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"last_id" uuid,
	"processed" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "finance_channel_copy_singleton" CHECK ("finance_channel_copy_progress"."singleton")
);
--> statement-breakpoint
INSERT INTO public.finance_channel_copy_progress DEFAULT VALUES;
--> statement-breakpoint
-- One projection for both paths. Take identity and content only from the source row.
CREATE FUNCTION public.copy_finance_channel_message(source_id uuid)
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

  IF FOUND THEN RETURN; END IF;

  -- The channel stores milliseconds. The Finance source retains full precision and sequence.
  PERFORM 1 FROM public.workspace_chat_messages AS c
  WHERE c.user_id = message.user_id AND c.workspace = 'finances' AND c.id = message.id
    AND c.body = message.text AND c.author_kind = author AND c.record_refs = message.record_refs
    AND c.created_at = message.created_at::timestamptz(3)
    AND c.reply_to IS NULL AND c.idempotency_key IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Finance channel message conflicts with existing record' USING ERRCODE = '23505';
  END IF;
END
$$;
--> statement-breakpoint
CREATE FUNCTION public.finance_conversation_message_to_channel() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.copy_finance_channel_message(NEW.id);
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER finance_conversation_message_to_channel
AFTER INSERT ON public.finance_conversation_messages
FOR EACH ROW EXECUTE FUNCTION public.finance_conversation_message_to_channel();
--> statement-breakpoint
-- One operational call per transaction. The trigger also covers concurrent inserts behind the cursor.
CREATE FUNCTION public.copy_finance_channel_batch(batch_size integer DEFAULT 100)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  cursor_id uuid;
  next_id uuid;
  scanned integer := 0;
BEGIN
  IF batch_size IS NULL OR batch_size NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Finance copy batch size must be between 1 and 500' USING ERRCODE = '22023';
  END IF;
  SELECT last_id INTO STRICT cursor_id FROM public.finance_channel_copy_progress FOR UPDATE;
  FOR next_id IN
    SELECT id FROM public.finance_conversation_messages
    WHERE id >= COALESCE(cursor_id, '00000000-0000-0000-0000-000000000000'::uuid)
      AND id IS DISTINCT FROM cursor_id
    ORDER BY id LIMIT batch_size
  LOOP
    PERFORM public.copy_finance_channel_message(next_id);
    cursor_id := next_id;
    scanned := scanned + 1;
  END LOOP;
  UPDATE public.finance_channel_copy_progress SET last_id = cursor_id, processed = processed + scanned;
  RETURN scanned;
END
$$;
