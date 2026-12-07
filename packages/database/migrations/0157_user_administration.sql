ALTER TABLE users ADD COLUMN is_admin boolean NOT NULL DEFAULT false,
  ADD COLUMN hidden_workspaces jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE account_action_tokens ADD COLUMN verification_email text;
