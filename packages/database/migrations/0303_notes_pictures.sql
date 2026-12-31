CREATE TABLE "note_files" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"size" integer NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "note_files_type_check" CHECK ("note_files"."type" in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')),
	CONSTRAINT "note_files_size_check" CHECK ("note_files"."size" = octet_length("note_files"."data") and "note_files"."width" > 0 and "note_files"."height" > 0)
);
--> statement-breakpoint
ALTER TABLE "note_pages" ADD COLUMN "cover" uuid;--> statement-breakpoint
ALTER TABLE "note_files" ADD CONSTRAINT "note_files_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_files_user_created_idx" ON "note_files" USING btree ("user_id","created_at");