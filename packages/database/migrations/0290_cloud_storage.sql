CREATE TABLE "cloud_storage_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"label" text,
	"encrypted_credentials" jsonb,
	"detail" text DEFAULT 'totals' NOT NULL,
	"granted_access" text DEFAULT 'off' NOT NULL,
	"agent_access" text DEFAULT 'off' NOT NULL,
	"total_bytes" bigint,
	"total_is_guess" boolean DEFAULT false NOT NULL,
	"used_bytes" bigint,
	"parts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"read_at" timestamp with time zone,
	"read_by" text,
	"problem" text,
	"failures" integer DEFAULT 0 NOT NULL,
	"next_read_at" timestamp with time zone DEFAULT now() NOT NULL,
	"files_cursor" text,
	"files_started_at" timestamp with time zone,
	"files_read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cloud_storage_accounts_provider_check" CHECK ("cloud_storage_accounts"."provider" in ('icloud', 'google', 'dropbox')),
	CONSTRAINT "cloud_storage_accounts_credentials_check" CHECK (("cloud_storage_accounts"."provider" = 'icloud') = ("cloud_storage_accounts"."encrypted_credentials" is null)),
	CONSTRAINT "cloud_storage_accounts_access_check" CHECK ("cloud_storage_accounts"."agent_access" in ('off', 'read', 'change') and "cloud_storage_accounts"."granted_access" in ('off', 'read', 'change')),
	CONSTRAINT "cloud_storage_accounts_failures_check" CHECK ("cloud_storage_accounts"."failures" >= 0)
);
--> statement-breakpoint
CREATE TABLE "cloud_storage_answers" (
	"account_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"cost_cents" integer,
	"until" timestamp with time zone,
	"answered_at" timestamp with time zone NOT NULL,
	CONSTRAINT "cloud_storage_answers_account_id_kind_pk" PRIMARY KEY("account_id","kind"),
	CONSTRAINT "cloud_storage_answers_kind_check" CHECK ("cloud_storage_answers"."kind" in ('empty_trash', 'stop_paying'))
);
--> statement-breakpoint
CREATE TABLE "cloud_storage_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"remote_id" text NOT NULL,
	"size" bigint NOT NULL,
	"from_path" text NOT NULL,
	"to_path" text,
	"revision" text NOT NULL,
	"status" text NOT NULL,
	"problem" text,
	"reason" text NOT NULL,
	"asked_by" text,
	"actor_id" text NOT NULL,
	"actor_type" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tried_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "cloud_storage_changes_kind_check" CHECK ("cloud_storage_changes"."kind" in ('move', 'trash') and ("cloud_storage_changes"."kind" = 'move') = ("cloud_storage_changes"."to_path" is not null)),
	CONSTRAINT "cloud_storage_changes_status_check" CHECK ("cloud_storage_changes"."status" in ('asked', 'waiting', 'done', 'failed', 'declined', 'undoing', 'undone'))
);
--> statement-breakpoint
CREATE TABLE "cloud_storage_files" (
	"account_id" uuid NOT NULL,
	"remote_id" text NOT NULL,
	"name" text NOT NULL,
	"is_folder" boolean DEFAULT false NOT NULL,
	"folder" text,
	"parent_id" text,
	"size" bigint NOT NULL,
	"modified_at" timestamp with time zone NOT NULL,
	"opened_at" timestamp with time zone,
	"revision" text,
	"seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "cloud_storage_files_account_id_remote_id_pk" PRIMARY KEY("account_id","remote_id")
);
--> statement-breakpoint
CREATE TABLE "cloud_storage_readings" (
	"account_id" uuid NOT NULL,
	"day" date NOT NULL,
	"used_bytes" bigint NOT NULL,
	CONSTRAINT "cloud_storage_readings_account_id_day_pk" PRIMARY KEY("account_id","day"),
	CONSTRAINT "cloud_storage_readings_used_check" CHECK ("cloud_storage_readings"."used_bytes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "credential_revocations" DROP CONSTRAINT "credential_revocations_provider_check";--> statement-breakpoint
ALTER TABLE "cloud_storage_accounts" ADD CONSTRAINT "cloud_storage_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cloud_storage_answers" ADD CONSTRAINT "cloud_storage_answers_account_id_cloud_storage_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."cloud_storage_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cloud_storage_changes" ADD CONSTRAINT "cloud_storage_changes_account_id_cloud_storage_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."cloud_storage_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cloud_storage_files" ADD CONSTRAINT "cloud_storage_files_account_id_cloud_storage_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."cloud_storage_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cloud_storage_readings" ADD CONSTRAINT "cloud_storage_readings_account_id_cloud_storage_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."cloud_storage_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cloud_storage_accounts_remote_idx" ON "cloud_storage_accounts" USING btree ("user_id","provider","provider_account_id");--> statement-breakpoint
CREATE INDEX "cloud_storage_accounts_due_idx" ON "cloud_storage_accounts" USING btree ("next_read_at");--> statement-breakpoint
CREATE UNIQUE INDEX "cloud_storage_changes_batch_idx" ON "cloud_storage_changes" USING btree ("batch_id","position");--> statement-breakpoint
CREATE INDEX "cloud_storage_changes_account_idx" ON "cloud_storage_changes" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "cloud_storage_changes_waiting_idx" ON "cloud_storage_changes" USING btree ("created_at") WHERE "cloud_storage_changes"."status" in ('waiting', 'undoing');--> statement-breakpoint
CREATE INDEX "cloud_storage_files_size_idx" ON "cloud_storage_files" USING btree ("account_id","size");--> statement-breakpoint
CREATE INDEX "cloud_storage_files_folder_idx" ON "cloud_storage_files" USING btree ("account_id","folder");--> statement-breakpoint
CREATE INDEX "cloud_storage_files_modified_idx" ON "cloud_storage_files" USING btree ("account_id","modified_at");--> statement-breakpoint
ALTER TABLE "credential_revocations" ADD CONSTRAINT "credential_revocations_provider_check" CHECK ("credential_revocations"."provider" in ('dropbox', 'google', 'plaid', 'x'));