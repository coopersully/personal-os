-- Integration proposal only; S1 allocates the migration and mirrors Drizzle schema.
CREATE TABLE work_coordination (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  domain text NOT NULL CHECK (domain IN ('finances','texting','mail','tasks','calendar')),
  kind text NOT NULL,
  native_id uuid NOT NULL,
  fence bigint NOT NULL DEFAULT 0 CHECK (fence >= 0 AND fence <= 9007199254740991),
  claim jsonb,
  result jsonb,
  PRIMARY KEY (user_id, domain, kind, native_id)
);
CREATE TABLE work_claim_mutations (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mutation_key uuid NOT NULL,
  request_hash text NOT NULL,
  response jsonb NOT NULL,
  PRIMARY KEY (user_id, mutation_key)
);
