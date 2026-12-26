ALTER TABLE "cloud_storage_accounts" ADD COLUMN "files_computer_id" uuid;--> statement-breakpoint
ALTER TABLE "cloud_storage_accounts" ADD COLUMN "files_held_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cloud_storage_accounts" ADD COLUMN "files_blocked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cloud_storage_accounts" ADD CONSTRAINT "cloud_storage_accounts_files_computer_id_computers_id_fk" FOREIGN KEY ("files_computer_id") REFERENCES "public"."computers"("id") ON DELETE set null ON UPDATE no action;