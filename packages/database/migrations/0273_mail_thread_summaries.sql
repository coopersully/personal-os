CREATE TABLE "mail_thread_summaries" (
	"thread_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"summary" text NOT NULL,
	"event" jsonb,
	"written_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mail_thread_summaries_length_check" CHECK (length("mail_thread_summaries"."summary") between 1 and 400)
);
--> statement-breakpoint
ALTER TABLE "mail_thread_summaries" ADD CONSTRAINT "mail_thread_summaries_thread_id_mail_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."mail_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_thread_summaries" ADD CONSTRAINT "mail_thread_summaries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_thread_summaries" ADD CONSTRAINT "mail_thread_summaries_message_id_mail_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."mail_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mail_thread_summaries_user_idx" ON "mail_thread_summaries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "mail_thread_summaries_message_idx" ON "mail_thread_summaries" USING btree ("message_id");