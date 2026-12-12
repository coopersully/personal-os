CREATE TABLE "mail_sender_screens" (
	"user_id" uuid NOT NULL,
	"address" text NOT NULL,
	"decision" text NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mail_sender_screens_user_id_address_pk" PRIMARY KEY("user_id","address"),
	CONSTRAINT "mail_sender_screens_decision_check" CHECK ("mail_sender_screens"."decision" in ('allowed', 'blocked'))
);
--> statement-breakpoint
ALTER TABLE "mail_sender_screens" ADD CONSTRAINT "mail_sender_screens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;