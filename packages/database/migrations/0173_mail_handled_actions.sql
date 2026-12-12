CREATE TABLE "mail_handled_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"thread_id" uuid,
	"draft_id" uuid,
	"kind" text NOT NULL,
	"actor_id" text,
	"before" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"handled_at" timestamp with time zone NOT NULL,
	"undone_at" timestamp with time zone,
	CONSTRAINT "mail_handled_actions_kind_check" CHECK ("mail_handled_actions"."kind" in ('archived', 'snoozed', 'drafted'))
);
--> statement-breakpoint
ALTER TABLE "mail_handled_actions" ADD CONSTRAINT "mail_handled_actions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_handled_actions" ADD CONSTRAINT "mail_handled_actions_thread_id_mail_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."mail_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_handled_actions" ADD CONSTRAINT "mail_handled_actions_draft_id_mail_drafts_id_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."mail_drafts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mail_handled_actions_user_time_idx" ON "mail_handled_actions" USING btree ("user_id","handled_at");