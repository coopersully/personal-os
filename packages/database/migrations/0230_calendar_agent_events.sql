CREATE TABLE "calendar_agent_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"mail_message_id" uuid,
	"mail_thread_id" uuid,
	"event_id" uuid,
	"host_schedule_id" uuid,
	"title" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"timezone" text NOT NULL,
	"evidence_kind" text NOT NULL,
	"evidence_summary" text NOT NULL,
	"input_fingerprint" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"undone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_agent_events_status_check" CHECK ("calendar_agent_events"."status" IN ('pending', 'added', 'undone')),
	CONSTRAINT "calendar_agent_events_evidence_kind_check" CHECK ("calendar_agent_events"."evidence_kind" IN ('ticket', 'booking', 'registration', 'explicit_acceptance')),
	CONSTRAINT "calendar_agent_events_fingerprint_check" CHECK ("calendar_agent_events"."input_fingerprint" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "calendar_agent_events" ADD CONSTRAINT "calendar_agent_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_agent_events" ADD CONSTRAINT "calendar_agent_events_mail_message_id_mail_messages_id_fk" FOREIGN KEY ("mail_message_id") REFERENCES "public"."mail_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_agent_events" ADD CONSTRAINT "calendar_agent_events_mail_thread_id_mail_threads_id_fk" FOREIGN KEY ("mail_thread_id") REFERENCES "public"."mail_threads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_agent_events" ADD CONSTRAINT "calendar_agent_events_event_id_calendar_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."calendar_events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_agent_events" ADD CONSTRAINT "calendar_agent_events_host_schedule_id_automation_host_schedules_id_fk" FOREIGN KEY ("host_schedule_id") REFERENCES "public"."automation_host_schedules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_agent_events_message_idx" ON "calendar_agent_events" USING btree ("user_id","mail_message_id");--> statement-breakpoint
CREATE INDEX "calendar_agent_events_user_created_idx" ON "calendar_agent_events" USING btree ("user_id","created_at");