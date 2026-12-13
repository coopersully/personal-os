CREATE TABLE "task_suggestions" (
	"user_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"kind" text NOT NULL,
	"task_id" uuid,
	"source_message_id" uuid,
	"suggestion" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	CONSTRAINT "task_suggestions_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "task_suggestions_kind_check" CHECK ("task_suggestions"."kind" IN ('create','stale')),
	CONSTRAINT "task_suggestions_status_check" CHECK ("task_suggestions"."status" IN ('pending','accepted','declined','stale')),
	CONSTRAINT "task_suggestions_source_check" CHECK (("task_suggestions"."kind" = 'create') = ("task_suggestions"."source_message_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "task_suggestions" ADD CONSTRAINT "task_suggestions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "task_suggestions_message_idx" ON "task_suggestions" USING btree ("user_id","source_message_id") WHERE "task_suggestions"."source_message_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "task_suggestions_pending_idx" ON "task_suggestions" USING btree ("user_id","created_at") WHERE "task_suggestions"."status"='pending';--> statement-breakpoint
CREATE INDEX "task_suggestions_task_idx" ON "task_suggestions" USING btree ("user_id","task_id");