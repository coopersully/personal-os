CREATE TABLE "workspace_alert_settings" (
	"user_id" uuid NOT NULL,
	"workspace" text NOT NULL,
	"badge" boolean NOT NULL,
	"sound" boolean NOT NULL,
	"decisions" text NOT NULL,
	"replies" boolean NOT NULL,
	"updates" boolean NOT NULL,
	"event_minutes" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_alert_settings_user_id_workspace_pk" PRIMARY KEY("user_id","workspace"),
	CONSTRAINT "workspace_alert_settings_workspace_check" CHECK ("workspace_alert_settings"."workspace" IN ('mail','tasks','calendar','finances','notes')),
	CONSTRAINT "workspace_alert_settings_decisions_check" CHECK ("workspace_alert_settings"."decisions" IN ('off','daily','soon')),
	CONSTRAINT "workspace_alert_settings_event_check" CHECK ("workspace_alert_settings"."event_minutes" IS NULL OR "workspace_alert_settings"."event_minutes" BETWEEN 0 AND 1440)
);
--> statement-breakpoint
CREATE TABLE "workspace_decision_counts" (
	"user_id" uuid NOT NULL,
	"workspace" text NOT NULL,
	"count" integer NOT NULL,
	"known" integer NOT NULL,
	"alerted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_decision_counts_user_id_workspace_pk" PRIMARY KEY("user_id","workspace"),
	CONSTRAINT "workspace_decision_counts_workspace_check" CHECK ("workspace_decision_counts"."workspace" IN ('mail','tasks','calendar','finances','notes')),
	CONSTRAINT "workspace_decision_counts_count_check" CHECK ("workspace_decision_counts"."known" >= 0 AND "workspace_decision_counts"."known" <= "workspace_decision_counts"."count")
);
--> statement-breakpoint
ALTER TABLE "native_push_devices" ADD COLUMN "badge" integer;--> statement-breakpoint
ALTER TABLE "workspace_alert_settings" ADD CONSTRAINT "workspace_alert_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_decision_counts" ADD CONSTRAINT "workspace_decision_counts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;