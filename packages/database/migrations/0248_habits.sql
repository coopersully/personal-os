CREATE TABLE "habit_adjustments" (
	"user_id" uuid NOT NULL,
	"habit_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"status" text NOT NULL,
	"evidence" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"task_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "habit_adjustments_habit_id_week_start_pk" PRIMARY KEY("habit_id","week_start"),
	CONSTRAINT "habit_adjustments_status_check" CHECK ("habit_adjustments"."status" in ('dismissed','accepted'))
);
--> statement-breakpoint
CREATE TABLE "habits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"tracker_id" uuid NOT NULL,
	"name" text NOT NULL,
	"cue" text,
	"schedule" jsonb NOT NULL,
	"session_minutes" integer DEFAULT 30 NOT NULL,
	"paused_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "habits_user_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "habits_name_check" CHECK (length(btrim("habits"."name")) between 1 and 200),
	CONSTRAINT "habits_schedule_check" CHECK (jsonb_typeof("habits"."schedule") = 'array' and jsonb_array_length("habits"."schedule") > 0),
	CONSTRAINT "habits_session_minutes_check" CHECK ("habits"."session_minutes" between 5 and 480),
	CONSTRAINT "habits_revision_check" CHECK ("habits"."revision" >= 1)
);
--> statement-breakpoint
ALTER TABLE "habit_adjustments" ADD CONSTRAINT "habit_adjustments_owner_habit_fk" FOREIGN KEY ("user_id","habit_id") REFERENCES "public"."habits"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habits" ADD CONSTRAINT "habits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habits" ADD CONSTRAINT "habits_owner_tracker_fk" FOREIGN KEY ("user_id","tracker_id") REFERENCES "public"."tracker_definitions"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "habits_user_tracker_unique" ON "habits" USING btree ("user_id","tracker_id");