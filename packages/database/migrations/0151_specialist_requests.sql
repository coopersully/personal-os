CREATE TABLE manager_specialist_requests (
  id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace text NOT NULL,
  prompt text NOT NULL,
  answer text,
  lease uuid,
  lease_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  PRIMARY KEY (user_id, id)
);
--> statement-breakpoint
CREATE INDEX manager_specialist_requests_thread ON manager_specialist_requests(user_id, workspace, created_at, id);
