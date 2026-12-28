CREATE TABLE "agent_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"agent" text NOT NULL,
	"schedule_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"since" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"outcome" text,
	"summary" text,
	CONSTRAINT "agent_runs_finished_check" CHECK (("agent_runs"."finished_at" IS NULL) = ("agent_runs"."outcome" IS NULL) AND ("agent_runs"."finished_at" IS NULL) = ("agent_runs"."summary" IS NULL)),
	CONSTRAINT "agent_runs_outcome_check" CHECK ("agent_runs"."outcome" IS NULL OR "agent_runs"."outcome" IN ('changed', 'nothing', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "agent_setups" (
	"user_id" uuid NOT NULL,
	"agent" text NOT NULL,
	"host_surface" text NOT NULL,
	"trigger" jsonb NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_setups_user_id_agent_pk" PRIMARY KEY("user_id","agent")
);
--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_schedule_owner_fk" FOREIGN KEY ("user_id","schedule_id") REFERENCES "public"."automation_host_schedules"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_setups" ADD CONSTRAINT "agent_setups_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_runs_owner_agent_idx" ON "agent_runs" USING btree ("user_id","agent","started_at");