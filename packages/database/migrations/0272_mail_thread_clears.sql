CREATE TABLE "mail_thread_clears" (
	"thread_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"cleared_through" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mail_thread_clears" ADD CONSTRAINT "mail_thread_clears_thread_id_mail_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."mail_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_thread_clears" ADD CONSTRAINT "mail_thread_clears_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mail_thread_clears_user_idx" ON "mail_thread_clears" USING btree ("user_id");