ALTER TABLE mail_rules ADD COLUMN declined_version integer;
--> statement-breakpoint
CREATE TABLE workspace_decision_deferrals (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace text NOT NULL CHECK (workspace IN ('finances','mail')),
  decision_id uuid NOT NULL,
  revision text NOT NULL,
  planning_date date NOT NULL,
  PRIMARY KEY (user_id,workspace,decision_id)
);
