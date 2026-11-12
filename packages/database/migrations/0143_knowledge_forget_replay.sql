ALTER TABLE "knowledge_receipts" ADD COLUMN "replay_verifier" text;
--> statement-breakpoint
CREATE TABLE "knowledge_forget_replay_bindings" (
  "user_id" uuid NOT NULL,
  "mutation_key" uuid NOT NULL,
  "preview_id" uuid NOT NULL,
  "owner_epoch" bigint NOT NULL,
  "operation_id" uuid NOT NULL,
  "record_id" uuid NOT NULL,
  PRIMARY KEY ("user_id", "mutation_key"),
  CONSTRAINT "knowledge_forget_replay_bindings_operation_fk" FOREIGN KEY ("user_id", "operation_id")
    REFERENCES "knowledge_forget_operations" ("user_id", "id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX "knowledge_forget_replay_bindings_operation_idx"
  ON "knowledge_forget_replay_bindings" ("user_id", "operation_id");
