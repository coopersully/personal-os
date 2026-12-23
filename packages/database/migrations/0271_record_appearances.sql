CREATE TABLE "record_appearances" (
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"record_id" uuid NOT NULL,
	"icon" text,
	"color" text,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "record_appearances_user_id_kind_record_id_pk" PRIMARY KEY("user_id","kind","record_id"),
	CONSTRAINT "record_appearances_kind_check" CHECK ("record_appearances"."kind" IN ('task_list', 'task_project', 'goal', 'habit', 'ritual', 'calendar', 'finance_category', 'budget_bucket', 'finance_goal', 'finance_account', 'mail_list')),
	CONSTRAINT "record_appearances_icon_check" CHECK ("record_appearances"."icon" ~ '^[a-zA-Z]{1,40}$'),
	CONSTRAINT "record_appearances_color_check" CHECK ("record_appearances"."color" ~ '^#[0-9a-f]{6}$'),
	CONSTRAINT "record_appearances_description_check" CHECK (length("record_appearances"."description") BETWEEN 1 AND 500)
);
--> statement-breakpoint
ALTER TABLE "record_appearances" ADD CONSTRAINT "record_appearances_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;