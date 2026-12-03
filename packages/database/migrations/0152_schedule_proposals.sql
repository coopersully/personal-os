ALTER TABLE workspace_decision_deferrals DROP CONSTRAINT workspace_decision_deferrals_workspace_check;
--> statement-breakpoint
ALTER TABLE workspace_decision_deferrals ADD CONSTRAINT workspace_decision_deferrals_workspace_check CHECK (workspace IN ('finances','mail','tasks','calendar'));
--> statement-breakpoint
CREATE TABLE workspace_schedule_proposals (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  source_id uuid NOT NULL,
  workspace text NOT NULL CHECK(workspace IN ('tasks','calendar')),
  proposal jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','stale')),
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  PRIMARY KEY(user_id,id)
);
--> statement-breakpoint
CREATE INDEX workspace_schedule_pending_idx ON workspace_schedule_proposals(user_id,workspace,created_at) WHERE status='pending';
