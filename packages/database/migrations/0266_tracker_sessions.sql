CREATE TABLE "tracker_sessions" (
	"user_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"tracker_id" uuid NOT NULL,
	"status" text NOT NULL,
	"outcome" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"paused_at" timestamp with time zone,
	"paused_ms" bigint DEFAULT 0 NOT NULL,
	"stopped_at" timestamp with time zone,
	"time_zone" text NOT NULL,
	"confirmation_revision" integer DEFAULT 0 NOT NULL,
	"observation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tracker_sessions_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "tracker_sessions_status_check" CHECK ("tracker_sessions"."status" in ('running','paused','stopped')),
	CONSTRAINT "tracker_sessions_outcome_check" CHECK ("tracker_sessions"."outcome" is null or ("tracker_sessions"."outcome" in ('confirmed','discarded') and "tracker_sessions"."status" = 'stopped')),
	CONSTRAINT "tracker_sessions_pause_check" CHECK (("tracker_sessions"."status" = 'paused') = ("tracker_sessions"."paused_at" is not null) and "tracker_sessions"."paused_ms" >= 0),
	CONSTRAINT "tracker_sessions_stop_check" CHECK (("tracker_sessions"."status" = 'stopped') = ("tracker_sessions"."stopped_at" is not null)),
	CONSTRAINT "tracker_sessions_revision_check" CHECK ("tracker_sessions"."revision" >= 1)
);
--> statement-breakpoint
ALTER TABLE "tracker_sessions" ADD CONSTRAINT "tracker_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracker_sessions" ADD CONSTRAINT "tracker_sessions_owner_tracker_fk" FOREIGN KEY ("user_id","tracker_id") REFERENCES "public"."tracker_definitions"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tracker_sessions_one_open_idx" ON "tracker_sessions" USING btree ("user_id","tracker_id") WHERE "tracker_sessions"."status" in ('running','paused');--> statement-breakpoint
CREATE INDEX "tracker_sessions_user_status_idx" ON "tracker_sessions" USING btree ("user_id","status");