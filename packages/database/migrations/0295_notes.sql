CREATE TABLE "note_links" (
	"user_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"target_kind" text NOT NULL,
	"target_id" uuid NOT NULL,
	CONSTRAINT "note_links_page_id_target_kind_target_id_pk" PRIMARY KEY("page_id","target_kind","target_id"),
	CONSTRAINT "note_links_target_kind_check" CHECK ("note_links"."target_kind" in ('page', 'task', 'project', 'goal', 'event', 'mail', 'account'))
);
--> statement-breakpoint
CREATE TABLE "note_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"parent_id" uuid,
	"kind" text DEFAULT 'page' NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"icon" text,
	"color" text,
	"private" boolean DEFAULT false NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"pinned_at" timestamp with time zone,
	"blocks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"view" jsonb,
	"properties" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"edited_by" text DEFAULT 'user' NOT NULL,
	"trashed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "note_pages_user_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "note_pages_kind_check" CHECK ("note_pages"."kind" in ('page', 'collection')),
	CONSTRAINT "note_pages_edited_by_check" CHECK ("note_pages"."edited_by" in ('user', 'agent')),
	CONSTRAINT "note_pages_hidden_check" CHECK ("note_pages"."private" or not "note_pages"."hidden"),
	CONSTRAINT "note_pages_revision_check" CHECK ("note_pages"."revision" > 0),
	CONSTRAINT "note_pages_not_own_parent_check" CHECK ("note_pages"."parent_id" <> "note_pages"."id"),
	CONSTRAINT "note_pages_json_check" CHECK (jsonb_typeof("note_pages"."blocks") = 'array' and jsonb_typeof("note_pages"."fields") = 'array' and jsonb_typeof("note_pages"."properties") = 'object')
);
--> statement-breakpoint
CREATE TABLE "note_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"title" text NOT NULL,
	"blocks" jsonb NOT NULL,
	"edited_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "note_versions_page_revision_unique" UNIQUE("page_id","revision"),
	CONSTRAINT "note_versions_edited_by_check" CHECK ("note_versions"."edited_by" in ('user', 'agent'))
);
--> statement-breakpoint
ALTER TABLE "note_links" ADD CONSTRAINT "note_links_page_fk" FOREIGN KEY ("user_id","page_id") REFERENCES "public"."note_pages"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_pages" ADD CONSTRAINT "note_pages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_pages" ADD CONSTRAINT "note_pages_parent_fk" FOREIGN KEY ("user_id","parent_id") REFERENCES "public"."note_pages"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_versions" ADD CONSTRAINT "note_versions_page_fk" FOREIGN KEY ("user_id","page_id") REFERENCES "public"."note_pages"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_links_user_target_idx" ON "note_links" USING btree ("user_id","target_kind","target_id");--> statement-breakpoint
CREATE INDEX "note_pages_user_updated_idx" ON "note_pages" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "note_pages_user_parent_idx" ON "note_pages" USING btree ("user_id","parent_id");