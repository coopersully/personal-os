CREATE TABLE "mail_learning_choices" (
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"choice" text NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mail_learning_choices_user_id_key_pk" PRIMARY KEY("user_id","key"),
	CONSTRAINT "mail_learning_choices_choice_check" CHECK ("mail_learning_choices"."choice" in ('removed', 'accepted', 'declined'))
);
--> statement-breakpoint
CREATE TABLE "mail_sender_signals" (
	"user_id" uuid NOT NULL,
	"address" text NOT NULL,
	"conversations" integer DEFAULT 0 NOT NULL,
	"replies" integer DEFAULT 0 NOT NULL,
	"reply_minutes" integer,
	"stars" integer DEFAULT 0 NOT NULL,
	"answered_yes" integer DEFAULT 0 NOT NULL,
	"answered_no" integer DEFAULT 0 NOT NULL,
	"opened_then_archived" integer DEFAULT 0 NOT NULL,
	"never_opened" integer DEFAULT 0 NOT NULL,
	"refreshed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mail_sender_signals_user_id_address_pk" PRIMARY KEY("user_id","address")
);
--> statement-breakpoint
ALTER TABLE "mail_learning_choices" ADD CONSTRAINT "mail_learning_choices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_sender_signals" ADD CONSTRAINT "mail_sender_signals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;