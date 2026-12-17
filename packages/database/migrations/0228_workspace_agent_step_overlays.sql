CREATE TABLE "workspace_agent_step_overlays" (
	"user_id" uuid NOT NULL,
	"workspace" text NOT NULL,
	"overlay" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_agent_step_overlays_user_id_workspace_pk" PRIMARY KEY("user_id","workspace"),
	CONSTRAINT "workspace_agent_step_overlays_workspace_check" CHECK ("workspace_agent_step_overlays"."workspace" IN ('finances')),
	CONSTRAINT "workspace_agent_step_overlays_version_check" CHECK ("workspace_agent_step_overlays"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "workspace_agent_step_overlays" ADD CONSTRAINT "workspace_agent_step_overlays_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;