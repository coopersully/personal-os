ALTER TABLE "knowledge_receipts" ADD COLUMN "private_proposal" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE TABLE "knowledge_revision_metadata" (
  "user_id" uuid NOT NULL,
  "record_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "claim_key" text,
  "metadata" jsonb NOT NULL,
  PRIMARY KEY ("user_id", "record_id", "revision"),
  CONSTRAINT "knowledge_revision_metadata_revision_fk" FOREIGN KEY ("user_id", "record_id", "revision")
    REFERENCES "knowledge_revisions" ("user_id", "record_id", "revision") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX "knowledge_revision_metadata_owner_claim_idx" ON "knowledge_revision_metadata" ("user_id", md5("claim_key"));
--> statement-breakpoint
CREATE TABLE "knowledge_owner_epochs" (
  "user_id" uuid PRIMARY KEY REFERENCES "users" ("id") ON DELETE CASCADE,
  "epoch" bigint NOT NULL,
  CONSTRAINT "knowledge_owner_epochs_positive" CHECK ("epoch" > 0)
);
--> statement-breakpoint
CREATE TABLE "knowledge_derivations" (
  "user_id" uuid NOT NULL,
  "record_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "source_record_id" uuid NOT NULL,
  "source_revision" integer NOT NULL,
  "kind" text NOT NULL,
  PRIMARY KEY ("user_id", "record_id", "revision", "source_record_id", "source_revision", "kind"),
  CONSTRAINT "knowledge_derivations_revision_fk" FOREIGN KEY ("user_id", "record_id", "revision")
    REFERENCES "knowledge_revisions" ("user_id", "record_id", "revision") ON DELETE CASCADE,
  CONSTRAINT "knowledge_derivations_source_revision_fk" FOREIGN KEY ("user_id", "source_record_id", "source_revision")
    REFERENCES "knowledge_revisions" ("user_id", "record_id", "revision") ON DELETE CASCADE,
  CONSTRAINT "knowledge_derivations_kind_check" CHECK ("kind" IN ('source_record', 'entity_meaning', 'content_evidence', 'revision_proposal')),
  CONSTRAINT "knowledge_derivations_no_self" CHECK ("record_id" <> "source_record_id")
);
--> statement-breakpoint
CREATE INDEX "knowledge_derivations_owner_source_idx" ON "knowledge_derivations" ("user_id", "source_record_id");
--> statement-breakpoint
-- Source-domain deletions invalidate cursor epochs independently of the contributing credential.
CREATE FUNCTION knowledge_invalidate_external_source() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO public.knowledge_owner_epochs (user_id, epoch)
    SELECT owner.id, 1 FROM public.users owner WHERE owner.id = OLD.user_id
      AND EXISTS (SELECT 1 FROM public.knowledge_records r WHERE r.user_id = OLD.user_id)
    ON CONFLICT (user_id) DO UPDATE SET epoch = public.knowledge_owner_epochs.epoch + 1;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER knowledge_invalidate_signed_source AFTER DELETE ON "text_inbound_claims"
  FOR EACH ROW EXECUTE FUNCTION knowledge_invalidate_external_source();
--> statement-breakpoint
CREATE TRIGGER knowledge_invalidate_goal_source AFTER DELETE ON "goals"
  FOR EACH ROW EXECUTE FUNCTION knowledge_invalidate_external_source();
