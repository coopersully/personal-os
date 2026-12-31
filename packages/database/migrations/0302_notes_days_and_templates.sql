ALTER TABLE "note_pages" ADD COLUMN "day" date;--> statement-breakpoint
ALTER TABLE "note_pages" ADD COLUMN "template" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "note_pages" ADD CONSTRAINT "note_pages_user_day_unique" UNIQUE("user_id","day");