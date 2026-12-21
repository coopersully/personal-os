CREATE TABLE "observation_records" (
	"user_id" uuid NOT NULL,
	"id" text NOT NULL,
	"tracker_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"erased" boolean DEFAULT false NOT NULL,
	"record" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "observation_records_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "observation_records_revision_check" CHECK ("observation_records"."revision" >= 1)
);
--> statement-breakpoint
CREATE TABLE "tracker_definitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"unit" text,
	"sensitive" boolean DEFAULT false NOT NULL,
	"historical_sensitive" boolean DEFAULT false NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tracker_definitions_user_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "tracker_definitions_kind_check" CHECK ("tracker_definitions"."kind" in ('yes_no','count','duration','rating','quantity','text')),
	CONSTRAINT "tracker_definitions_unit_check" CHECK (case when "tracker_definitions"."kind" in ('quantity','duration') then nullif(btrim("tracker_definitions"."unit"), '') is not null when "tracker_definitions"."kind" in ('yes_no','text') then "tracker_definitions"."unit" is null else true end),
	CONSTRAINT "tracker_definitions_name_check" CHECK (length(btrim("tracker_definitions"."name")) between 1 and 200),
	CONSTRAINT "tracker_definitions_revision_check" CHECK ("tracker_definitions"."revision" >= 1)
);
--> statement-breakpoint
ALTER TABLE "observation_records" ADD CONSTRAINT "observation_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observation_records" ADD CONSTRAINT "observation_records_owner_tracker_fk" FOREIGN KEY ("user_id","tracker_id") REFERENCES "public"."tracker_definitions"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracker_definitions" ADD CONSTRAINT "tracker_definitions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "observation_records_user_tracker_idx" ON "observation_records" USING btree ("user_id","tracker_id");--> statement-breakpoint
CREATE INDEX "tracker_definitions_user_idx" ON "tracker_definitions" USING btree ("user_id","archived_at");