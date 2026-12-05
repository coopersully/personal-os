CREATE TABLE managed_mail_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  thread_id uuid NOT NULL REFERENCES mail_threads(id) ON DELETE CASCADE,
  action_key text NOT NULL,
  connection_id uuid NOT NULL,
  consent_epoch integer NOT NULL,
  due_at timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','submitted','suppressed','failed')),
  failures integer NOT NULL DEFAULT 0,
  message_id uuid,
  FOREIGN KEY (user_id, connection_id) REFERENCES texting_connections(user_id, id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, message_id) REFERENCES text_messages(user_id, id),
  UNIQUE (user_id, thread_id, action_key)
);
--> statement-breakpoint
CREATE INDEX managed_mail_notices_due_idx ON managed_mail_notices(due_at, id) WHERE state = 'pending';
