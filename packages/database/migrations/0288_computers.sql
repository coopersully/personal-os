CREATE TABLE "computer_access" (
	"computer_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"level" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "computer_access_computer_id_connection_id_pk" PRIMARY KEY("computer_id","connection_id"),
	CONSTRAINT "computer_access_level_check" CHECK ("computer_access"."level" IN ('look', 'run'))
);
--> statement-breakpoint
CREATE TABLE "computer_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"computer_id" uuid NOT NULL,
	"runner_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"connection_id" uuid,
	"asked_by" text,
	"digest" text,
	"label" text,
	"bytes" bigint,
	"reason" text,
	"asked_at" timestamp with time zone NOT NULL,
	"allowed_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "computer_actions_kind_check" CHECK ("computer_actions"."kind" IN ('wake', 'restart_nohmi', 'restart', 'clear')),
	CONSTRAINT "computer_actions_status_check" CHECK ("computer_actions"."status" IN ('asked', 'waiting', 'running', 'done', 'failed', 'declined')),
	CONSTRAINT "computer_actions_digest_check" CHECK (("computer_actions"."kind" = 'clear') = ("computer_actions"."digest" IS NOT NULL)),
	CONSTRAINT "computer_actions_finished_check" CHECK (("computer_actions"."status" IN ('done', 'failed', 'declined')) = ("computer_actions"."finished_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "computer_answers" (
	"computer_id" uuid NOT NULL,
	"question_id" text NOT NULL,
	"answered_at" timestamp with time zone NOT NULL,
	CONSTRAINT "computer_answers_computer_id_question_id_pk" PRIMARY KEY("computer_id","question_id")
);
--> statement-breakpoint
CREATE TABLE "computer_days" (
	"computer_id" uuid NOT NULL,
	"day" date NOT NULL,
	"used_bytes" bigint NOT NULL,
	"total_bytes" bigint NOT NULL,
	CONSTRAINT "computer_days_computer_id_day_pk" PRIMARY KEY("computer_id","day"),
	CONSTRAINT "computer_days_bytes_check" CHECK ("computer_days"."used_bytes" BETWEEN 0 AND "computer_days"."total_bytes")
);
--> statement-breakpoint
CREATE TABLE "computer_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"computer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"detail" text,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "computer_events_kind_check" CHECK ("computer_events"."kind" IN ('added', 'update', 'restart'))
);
--> statement-breakpoint
CREATE TABLE "computer_pairings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "computer_pairings_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
CREATE TABLE "computers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"platform" text NOT NULL,
	"kind" text NOT NULL,
	"always_on" boolean DEFAULT false NOT NULL,
	"token_hash" text NOT NULL,
	"machine_hash" text NOT NULL,
	"reporter_version" text,
	"last_seen_at" timestamp with time zone,
	"reading" jsonb,
	"can" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"wake" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"storage" jsonb,
	"cleanup" jsonb,
	"update_since" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "computers_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "computers_user_machine_uq" UNIQUE("user_id","machine_hash"),
	CONSTRAINT "computers_name_check" CHECK (length("computers"."name") BETWEEN 1 AND 40),
	CONSTRAINT "computers_platform_check" CHECK ("computers"."platform" IN ('macos', 'windows')),
	CONSTRAINT "computers_kind_check" CHECK ("computers"."kind" IN ('mini', 'laptop', 'desktop'))
);
--> statement-breakpoint
ALTER TABLE "computer_access" ADD CONSTRAINT "computer_access_computer_id_computers_id_fk" FOREIGN KEY ("computer_id") REFERENCES "public"."computers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "computer_actions" ADD CONSTRAINT "computer_actions_computer_id_computers_id_fk" FOREIGN KEY ("computer_id") REFERENCES "public"."computers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "computer_actions" ADD CONSTRAINT "computer_actions_runner_id_computers_id_fk" FOREIGN KEY ("runner_id") REFERENCES "public"."computers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "computer_answers" ADD CONSTRAINT "computer_answers_computer_id_computers_id_fk" FOREIGN KEY ("computer_id") REFERENCES "public"."computers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "computer_days" ADD CONSTRAINT "computer_days_computer_id_computers_id_fk" FOREIGN KEY ("computer_id") REFERENCES "public"."computers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "computer_events" ADD CONSTRAINT "computer_events_computer_id_computers_id_fk" FOREIGN KEY ("computer_id") REFERENCES "public"."computers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "computer_pairings" ADD CONSTRAINT "computer_pairings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "computers" ADD CONSTRAINT "computers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "computer_access_connection_idx" ON "computer_access" USING btree ("connection_id");--> statement-breakpoint
CREATE UNIQUE INDEX "computer_actions_open_uq" ON "computer_actions" USING btree ("computer_id","kind") WHERE "computer_actions"."status" IN ('asked', 'waiting', 'running');--> statement-breakpoint
CREATE INDEX "computer_actions_computer_idx" ON "computer_actions" USING btree ("computer_id","asked_at");--> statement-breakpoint
CREATE INDEX "computer_actions_runner_idx" ON "computer_actions" USING btree ("runner_id","status");--> statement-breakpoint
CREATE INDEX "computer_events_computer_idx" ON "computer_events" USING btree ("computer_id","at");--> statement-breakpoint
CREATE INDEX "computer_pairings_user_idx" ON "computer_pairings" USING btree ("user_id");