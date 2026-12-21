ALTER TABLE "invitations" ADD COLUMN "workspace_grants" jsonb DEFAULT '["calendar","tasks","mail","finances"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "workspace_grants" jsonb DEFAULT '["calendar","tasks","mail","finances"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "entitlement_revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
-- Keep the revision monotonic for all writers. Visibility and profile edits leave it untouched.
CREATE FUNCTION advance_workspace_entitlement_revision() RETURNS trigger AS $$
BEGIN
  NEW.entitlement_revision := OLD.entitlement_revision +
    CASE WHEN NEW.workspace_grants IS DISTINCT FROM OLD.workspace_grants THEN 1 ELSE 0 END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER users_workspace_entitlement_revision
BEFORE UPDATE OF workspace_grants, entitlement_revision ON users
FOR EACH ROW EXECUTE FUNCTION advance_workspace_entitlement_revision();
