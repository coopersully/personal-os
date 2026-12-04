CREATE TABLE workspace_chat_messages (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  body text NOT NULL,
  reply_to uuid,
  delivery_id uuid,
  delivery_host_id uuid,
  delivery_until timestamptz,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, workspace, id),
  UNIQUE (user_id, workspace, reply_to),
  FOREIGN KEY (user_id, workspace, reply_to) REFERENCES workspace_chat_messages(user_id, workspace, id)
);
--> statement-breakpoint
CREATE INDEX workspace_chat_history_idx ON workspace_chat_messages(user_id, workspace, created_at, id);
