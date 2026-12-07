ALTER TABLE "account_action_tokens" ADD COLUMN "verification_email" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "is_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "hidden_workspaces" jsonb DEFAULT '[]'::jsonb NOT NULL;