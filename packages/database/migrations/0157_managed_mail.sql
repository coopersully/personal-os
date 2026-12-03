CREATE TABLE managed_mail_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  profile jsonb NOT NULL, muted_categories jsonb NOT NULL DEFAULT '[]'
);
CREATE TABLE managed_mail_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL, title text NOT NULL, description text NOT NULL, enabled boolean NOT NULL,
  retention text NOT NULL, quiet_category text, expires_at timestamptz, read boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT managed_mail_list_expiry CHECK ((retention='permanent' AND expires_at IS NULL) OR (kind='custom' AND retention='30_days' AND expires_at IS NOT NULL))
);
CREATE INDEX managed_mail_lists_owner_idx ON managed_mail_lists(user_id);
CREATE UNIQUE INDEX managed_mail_builtin_idx ON managed_mail_lists(user_id, kind) WHERE kind <> 'custom';
CREATE TABLE managed_mail_links (
  list_id uuid NOT NULL REFERENCES managed_mail_lists(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES mail_messages(id) ON DELETE CASCADE,
  PRIMARY KEY(list_id,message_id)
);
CREATE INDEX managed_mail_links_message_idx ON managed_mail_links(message_id);
CREATE TABLE managed_mail_decisions (
  thread_id uuid PRIMARY KEY REFERENCES mail_threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card jsonb NOT NULL, draft_id uuid UNIQUE REFERENCES mail_drafts(id) ON DELETE RESTRICT,
  draft_revision timestamptz, send_version integer, edited_candidates jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX managed_mail_decisions_owner_idx ON managed_mail_decisions(user_id);
CREATE TABLE managed_mail_send_receipts (
  thread_id uuid NOT NULL REFERENCES mail_threads(id) ON DELETE CASCADE,
  version integer NOT NULL, draft_id uuid NOT NULL REFERENCES mail_drafts(id) ON DELETE CASCADE,
  PRIMARY KEY(thread_id,version)
);
CREATE TABLE managed_mail_dismissals (
 thread_id uuid NOT NULL REFERENCES mail_threads(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, obligation_key text NOT NULL,
 category text NOT NULL, sender text NOT NULL,
 PRIMARY KEY(thread_id,obligation_key)
);
CREATE INDEX managed_mail_dismissals_owner_idx ON managed_mail_dismissals(user_id);
