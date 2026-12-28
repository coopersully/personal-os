CREATE TABLE "custom_automation_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"automation_id" uuid NOT NULL,
	"authorization_connection_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"since" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"outcome" text,
	"summary" text,
	CONSTRAINT "custom_automation_runs_finished_check" CHECK (("custom_automation_runs"."finished_at" IS NULL) = ("custom_automation_runs"."outcome" IS NULL) AND ("custom_automation_runs"."finished_at" IS NULL) = ("custom_automation_runs"."summary" IS NULL)),
	CONSTRAINT "custom_automation_runs_outcome_check" CHECK ("custom_automation_runs"."outcome" IS NULL OR "custom_automation_runs"."outcome" IN ('changed', 'nothing', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "custom_automations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"name" text NOT NULL,
	"icon" text NOT NULL,
	"request" text NOT NULL,
	"steps" jsonb NOT NULL,
	"steps_outdated" boolean DEFAULT false NOT NULL,
	"access" jsonb NOT NULL,
	"host_surface" text NOT NULL,
	"trigger" jsonb NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"waiting_since" timestamp with time zone,
	"active_since" timestamp with time zone,
	"authorization_connection_id" uuid,
	"host_automation_id" text,
	"task_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "custom_automations_owner_id_uq" UNIQUE("user_id","id"),
	CONSTRAINT "custom_automations_active_check" CHECK ("custom_automations"."active_since" IS NOT NULL OR "custom_automations"."waiting_since" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "custom_automation_runs" ADD CONSTRAINT "custom_automation_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_automation_runs" ADD CONSTRAINT "custom_automation_runs_owner_fk" FOREIGN KEY ("user_id","automation_id") REFERENCES "public"."custom_automations"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_automations" ADD CONSTRAINT "custom_automations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "custom_automation_runs_owner_idx" ON "custom_automation_runs" USING btree ("user_id","automation_id","started_at");