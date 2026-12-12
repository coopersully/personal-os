-- The Finance chat moves onto the shared Finance channel (docs/specs/workspace-agents.md).
-- Expand step: every Finance chat message is also written to workspace_chat_messages under the
-- same id, so the channel holds the whole conversation while Finance still reads its own tables.
-- Finance chat messages are never updated or deleted, so an insert trigger keeps them in step.
CREATE FUNCTION public.finance_conversation_message_to_channel() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	INSERT INTO "workspace_chat_messages"
		("user_id", "workspace", "id", "body", "author_kind", "record_refs", "created_at")
	VALUES (
		NEW."user_id",
		'finances',
		NEW."id",
		NEW."text",
		CASE WHEN NEW."author_kind" = 'user' THEN 'person' ELSE 'agent' END,
		NEW."record_refs",
		NEW."created_at"
	)
	ON CONFLICT DO NOTHING;
	RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER finance_conversation_message_to_channel AFTER INSERT ON public.finance_conversation_messages FOR EACH ROW EXECUTE FUNCTION public.finance_conversation_message_to_channel();--> statement-breakpoint
-- Copy the history already written. Finance chat is in a small beta (two people), so this is small.
INSERT INTO "workspace_chat_messages"
	("user_id", "workspace", "id", "body", "author_kind", "record_refs", "created_at")
SELECT
	"user_id",
	'finances',
	"id",
	"text",
	CASE WHEN "author_kind" = 'user' THEN 'person' ELSE 'agent' END,
	"record_refs",
	"created_at"
FROM "finance_conversation_messages"
ON CONFLICT DO NOTHING;
