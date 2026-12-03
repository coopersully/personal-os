CREATE TABLE today_dashboard_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  planning_date text NOT NULL,
  revision integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('morning', 'weekly', 'plans_changed')),
  connection_id uuid NOT NULL,
  consent_epoch integer NOT NULL,
  next_attempt_at timestamptz,
  failures integer NOT NULL DEFAULT 0,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'submitted', 'suppressed', 'failed')),
  message_id uuid,
  FOREIGN KEY (user_id, connection_id) REFERENCES texting_connections(user_id, id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, message_id) REFERENCES text_messages(user_id, id),
  UNIQUE (user_id, planning_date, revision)
);
--> statement-breakpoint
CREATE INDEX today_dashboard_notices_due_idx ON today_dashboard_notices(next_attempt_at, id) WHERE state = 'pending';
