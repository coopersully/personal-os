CREATE TABLE "knowledge_usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"record_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"actor_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"surface" text NOT NULL,
	"purpose" text,
	"outcome_key" text,
	"request_hash" text,
	"stale" boolean DEFAULT false NOT NULL,
	"required_scopes" jsonb NOT NULL,
	"sensitive" boolean NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "knowledge_usage_events" ADD CONSTRAINT "knowledge_usage_revision_fk" FOREIGN KEY ("user_id","record_id","revision") REFERENCES "public"."knowledge_revisions"("user_id","record_id","revision") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "knowledge_usage_owner_record_time_idx" ON "knowledge_usage_events" USING btree ("user_id","record_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_usage_outcome_record_idx" ON "knowledge_usage_events" USING btree ("user_id","actor_id","surface","outcome_key","record_id");