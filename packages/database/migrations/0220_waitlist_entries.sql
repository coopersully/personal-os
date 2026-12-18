CREATE TABLE "waitlist_entries" (
	"email" text PRIMARY KEY NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"phone" text NOT NULL,
	"intended_use" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
