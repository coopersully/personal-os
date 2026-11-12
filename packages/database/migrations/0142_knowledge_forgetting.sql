ALTER TABLE "knowledge_receipts" ALTER COLUMN "request_hash" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "knowledge_receipts" ADD COLUMN "actor_id" uuid;
--> statement-breakpoint
CREATE TABLE "knowledge_forget_operations" (
  "id" uuid PRIMARY KEY,
  "user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
  "record_id" uuid NOT NULL,
  "preview_id" uuid NOT NULL,
  "epoch" bigint NOT NULL,
  "mutation_key" uuid NOT NULL,
  "status" text NOT NULL,
  "phase" text NOT NULL,
  "scrub_cursor" uuid,
  "key_proof" text NOT NULL,
  "suppression_fingerprints" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "deleted_selection_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "failures" integer DEFAULT 0 NOT NULL,
  "due_at" timestamptz NOT NULL,
  "lease_id" uuid,
  "lease_until" timestamptz,
  CONSTRAINT "knowledge_forget_operations_status" CHECK ("status" IN ('pending', 'blocked', 'completed')),
  CONSTRAINT "knowledge_forget_operations_phase" CHECK ("phase" IN ('plan', 'erase', 'scrub', 'ledger')),
  CONSTRAINT "knowledge_forget_operations_lease" CHECK (("lease_id" IS NULL) = ("lease_until" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_forget_operations_owner_id_idx" ON "knowledge_forget_operations" ("user_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_forget_operations_owner_key_idx" ON "knowledge_forget_operations" ("user_id", "mutation_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_forget_operations_active_owner_idx" ON "knowledge_forget_operations" ("user_id") WHERE "status" <> 'completed';
--> statement-breakpoint
CREATE INDEX "knowledge_forget_operations_due_idx" ON "knowledge_forget_operations" ("due_at", "id") WHERE "status" = 'pending';
--> statement-breakpoint
CREATE TABLE "knowledge_forget_targets" (
  "user_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "record_id" uuid NOT NULL,
  "erased" boolean DEFAULT false NOT NULL,
  PRIMARY KEY ("user_id", "record_id"),
  CONSTRAINT "knowledge_forget_targets_operation_fk" FOREIGN KEY ("user_id", "operation_id")
    REFERENCES "knowledge_forget_operations" ("user_id", "id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX "knowledge_forget_targets_work_idx" ON "knowledge_forget_targets" ("user_id", "operation_id", "erased", "record_id");
--> statement-breakpoint
CREATE TABLE "knowledge_forget_previews" (
  "id" uuid PRIMARY KEY,
  "user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
  "record_id" uuid NOT NULL,
  "epoch" bigint NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_forget_previews_owner_record_idx" ON "knowledge_forget_previews" ("user_id", "record_id");
--> statement-breakpoint
CREATE TABLE "knowledge_forget_suppressions" (
  "user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
  "fingerprint" text NOT NULL,
  "key_proof" text NOT NULL,
  PRIMARY KEY ("user_id", "fingerprint")
);
