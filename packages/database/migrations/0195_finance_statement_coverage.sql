ALTER TABLE "finance_transaction_coverage" ADD COLUMN "invalidated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "finance_transaction_coverage" ADD COLUMN "invalidation_reason" text;--> statement-breakpoint
CREATE VIEW "public"."finance_active_transaction_coverage" AS (select "id", "user_id", "account_id", "from_date", "through_date", "timezone", "currency_code", "evidence_ref", "recorded_at", "invalidated_at", "invalidation_reason" from "finance_transaction_coverage" where "finance_transaction_coverage"."invalidated_at" is null);--> statement-breakpoint
-- Statement completeness is a claim about posted bank evidence, independent of
-- when a specific provider sync last ran. Retain the original evidence on change.
CREATE FUNCTION finance_invalidate_statement_day(owner_id uuid, ledger_id uuid, posted text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  -- The human's final digest check takes the exclusive side under READ COMMITTED.
  -- Shared writers do not serialize unrelated imports with one another.
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('statement:' || ledger_id::text, 0));
  UPDATE finance_transaction_coverage c
  SET invalidated_at = clock_timestamp(), invalidation_reason = 'posting_changed'
  WHERE c.user_id = owner_id AND c.account_id = ledger_id AND c.invalidated_at IS NULL
    AND CASE WHEN posted ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          THEN posted BETWEEN c.from_date::text AND c.through_date::text
        WHEN posted ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
          THEN (posted::timestamptz AT TIME ZONE c.timezone)::date BETWEEN c.from_date AND c.through_date
        ELSE true END;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_parameter_value THEN
  -- Malformed legacy evidence must not strand a deletion or certify an unknown date.
  UPDATE finance_transaction_coverage c
  SET invalidated_at = clock_timestamp(), invalidation_reason = 'unresolved_posting_date'
  WHERE c.user_id = owner_id AND c.account_id = ledger_id AND c.invalidated_at IS NULL;
END $$;
--> statement-breakpoint
CREATE FUNCTION finance_invalidate_statement_postings() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND
    (OLD.user_id, OLD.account_id, OLD.transaction_date, OLD.pending, OLD.amount_cents, OLD.currency_code,
     OLD.direction, OLD.provider_direction, OLD.provider_transaction_id, OLD.pending_transaction_id, OLD.provider_removal)
    IS NOT DISTINCT FROM
    (NEW.user_id, NEW.account_id, NEW.transaction_date, NEW.pending, NEW.amount_cents, NEW.currency_code,
     NEW.direction, NEW.provider_direction, NEW.provider_transaction_id, NEW.pending_transaction_id, NEW.provider_removal)
  THEN RETURN NULL; END IF;
  IF TG_OP <> 'INSERT' AND OLD.provider_removal IS NULL AND NOT OLD.pending THEN
    PERFORM finance_invalidate_statement_day(OLD.user_id, OLD.account_id, OLD.transaction_date);
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.provider_removal IS NULL AND NOT NEW.pending THEN
    PERFORM finance_invalidate_statement_day(NEW.user_id, NEW.account_id, NEW.transaction_date);
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER finance_invalidate_statement_postings AFTER INSERT OR UPDATE OR DELETE ON finance_transactions
FOR EACH ROW EXECUTE FUNCTION finance_invalidate_statement_postings();
--> statement-breakpoint
CREATE FUNCTION finance_invalidate_statement_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'users' THEN
    UPDATE finance_transaction_coverage SET invalidated_at = clock_timestamp(), invalidation_reason = 'timezone_changed'
    WHERE user_id = OLD.id AND invalidated_at IS NULL;
  ELSIF TG_TABLE_NAME = 'finance_provider_items' THEN
    UPDATE finance_transaction_coverage c SET invalidated_at = clock_timestamp(), invalidation_reason = 'connection_changed'
    FROM finance_accounts a WHERE a.provider_item_record_id = OLD.id AND a.user_id = c.user_id
    AND c.account_id = a.id AND c.invalidated_at IS NULL;
  ELSE
    UPDATE finance_transaction_coverage SET invalidated_at = clock_timestamp(), invalidation_reason = 'account_changed'
    WHERE account_id = OLD.id AND user_id = OLD.user_id AND invalidated_at IS NULL;
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER finance_invalidate_statement_timezone AFTER UPDATE ON users
FOR EACH ROW WHEN (OLD.planning_timezone IS DISTINCT FROM NEW.planning_timezone)
EXECUTE FUNCTION finance_invalidate_statement_identity();
--> statement-breakpoint
CREATE TRIGGER finance_invalidate_statement_item AFTER UPDATE ON finance_provider_items
FOR EACH ROW WHEN ((OLD.provider, OLD.provider_item_id, OLD.user_id, OLD.encrypted_credentials)
IS DISTINCT FROM (NEW.provider, NEW.provider_item_id, NEW.user_id, NEW.encrypted_credentials))
EXECUTE FUNCTION finance_invalidate_statement_identity();
--> statement-breakpoint
CREATE TRIGGER finance_invalidate_statement_account AFTER UPDATE ON finance_accounts
FOR EACH ROW WHEN ((OLD.provider, OLD.provider_account_id, OLD.provider_persistent_account_id, OLD.provider_item_id,
 OLD.provider_item_record_id, OLD.encrypted_credentials, OLD.status, OLD.user_id, OLD.currency_code,
 OLD.include_in_planning, OLD.ownership_type, OLD.ownership_share_bps) IS DISTINCT FROM
 (NEW.provider, NEW.provider_account_id, NEW.provider_persistent_account_id, NEW.provider_item_id,
 NEW.provider_item_record_id, NEW.encrypted_credentials, NEW.status, NEW.user_id, NEW.currency_code,
 NEW.include_in_planning, NEW.ownership_type, NEW.ownership_share_bps))
EXECUTE FUNCTION finance_invalidate_statement_identity();
