-- Isolated PostgreSQL fixture pending the shared migration slot.
CREATE TABLE task_import_runs (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  run_id uuid NOT NULL,
  provider text NOT NULL,
  account_id uuid NOT NULL,
  fingerprint text NOT NULL,
  item_count integer NOT NULL,
  ordered_keys jsonb NOT NULL CHECK (jsonb_array_length(ordered_keys) = item_count),
  cursor integer NOT NULL DEFAULT 0 CHECK (cursor BETWEEN 0 AND item_count),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, run_id)
);
CREATE TABLE task_import_sources (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  account_id uuid NOT NULL,
  external_id uuid NOT NULL,
  -- A verified legacy key can identify a task whose original version is unknown.
  source_version text,
  fingerprint text,
  CHECK ((source_version IS NULL) = (fingerprint IS NULL)),
  task_id uuid NOT NULL,
  task_revision integer NOT NULL,
  occurrence_id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, provider, account_id, external_id),
  UNIQUE (user_id, task_id),
  UNIQUE (user_id, occurrence_id)
);
CREATE TABLE task_import_items (
  user_id uuid NOT NULL,
  run_id uuid NOT NULL,
  position integer NOT NULL,
  external_id uuid NOT NULL,
  source_version text NOT NULL,
  fingerprint text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('created','unchanged','conflict','skipped')),
  task_id uuid,
  task_revision integer,
  occurrence_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, run_id, position),
  UNIQUE (user_id, run_id, external_id),
  FOREIGN KEY (user_id,run_id) REFERENCES task_import_runs(user_id,run_id) ON DELETE CASCADE,
  CHECK ((outcome = 'skipped' AND task_id IS NULL AND occurrence_id IS NULL) OR
         (outcome <> 'skipped' AND task_id IS NOT NULL AND occurrence_id IS NOT NULL))
);
