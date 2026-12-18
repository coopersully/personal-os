CREATE TABLE "tasks_agent_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"dedupe_key" text NOT NULL,
	"task_id" uuid,
	"task_revision" integer,
	"result_revision" integer,
	"mail_message_id" uuid,
	"mail_thread_id" uuid,
	"host_schedule_id" uuid,
	"title" text NOT NULL,
	"proposal" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"previous" jsonb,
	"evidence_kind" text,
	"evidence_id" uuid,
	"evidence_summary" text,
	"reason" text,
	"input_fingerprint" text NOT NULL,
	"answered_at" timestamp with time zone,
	"answered_by" text,
	"undone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tasks_agent_items_kind_check" CHECK ("tasks_agent_items"."kind" IN ('suggestion', 'close_out', 'stale', 'week_plan')),
	CONSTRAINT "tasks_agent_items_status_check" CHECK ("tasks_agent_items"."status" IN ('pending', 'accepted', 'declined', 'closed', 'undone')),
	CONSTRAINT "tasks_agent_items_evidence_kind_check" CHECK ("tasks_agent_items"."evidence_kind" IS NULL OR "tasks_agent_items"."evidence_kind" IN ('mail_message', 'calendar_event', 'reminder')),
	CONSTRAINT "tasks_agent_items_fingerprint_check" CHECK ("tasks_agent_items"."input_fingerprint" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "tasks_agent_items" ADD CONSTRAINT "tasks_agent_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks_agent_items" ADD CONSTRAINT "tasks_agent_items_task_id_reminders_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."reminders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks_agent_items" ADD CONSTRAINT "tasks_agent_items_mail_message_id_mail_messages_id_fk" FOREIGN KEY ("mail_message_id") REFERENCES "public"."mail_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks_agent_items" ADD CONSTRAINT "tasks_agent_items_mail_thread_id_mail_threads_id_fk" FOREIGN KEY ("mail_thread_id") REFERENCES "public"."mail_threads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks_agent_items" ADD CONSTRAINT "tasks_agent_items_host_schedule_id_automation_host_schedules_id_fk" FOREIGN KEY ("host_schedule_id") REFERENCES "public"."automation_host_schedules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_agent_items_dedupe_idx" ON "tasks_agent_items" USING btree ("user_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "tasks_agent_items_user_created_idx" ON "tasks_agent_items" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "tasks_agent_items_task_idx" ON "tasks_agent_items" USING btree ("task_id");