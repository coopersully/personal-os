ALTER TABLE texting_connections
  ALTER COLUMN encrypted_phone_number DROP NOT NULL,
  ALTER COLUMN phone_fingerprint DROP NOT NULL,
  ALTER COLUMN phone_last_four DROP NOT NULL,
  ALTER COLUMN country DROP NOT NULL,
  ALTER COLUMN consent_version DROP NOT NULL,
  ALTER COLUMN verified_at DROP NOT NULL,
  ADD CONSTRAINT texting_connections_verified_phone_check
    CHECK (
      num_nonnulls(
        encrypted_phone_number, phone_fingerprint, phone_last_four, country, consent_version, verified_at
      ) = 6
      OR (
        state = 'disconnected'
        AND num_nonnulls(
          encrypted_phone_number, phone_fingerprint, phone_last_four, country, consent_version, verified_at
        ) = 0
      )
    );
