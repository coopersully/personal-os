CREATE TABLE "note_upkeep" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"change" jsonb NOT NULL,
	"state" text NOT NULL,
	"before" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "note_upkeep_user_key_unique" UNIQUE("user_id","key"),
	CONSTRAINT "note_upkeep_state_check" CHECK ("note_upkeep"."state" in ('done', 'undone', 'waiting', 'kept'))
);
--> statement-breakpoint
ALTER TABLE "note_upkeep" ADD CONSTRAINT "note_upkeep_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_upkeep_user_created_idx" ON "note_upkeep" USING btree ("user_id","created_at");