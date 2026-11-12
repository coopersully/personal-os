ALTER TABLE "knowledge_context_uses"
  ALTER COLUMN "epoch" TYPE bigint,
  ADD COLUMN "selection_event_ids" uuid[],
  ADD CONSTRAINT "knowledge_context_uses_selection_refs_check"
    CHECK (cardinality("selection_event_ids") <= 2);
