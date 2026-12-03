CREATE TABLE today_dashboard_settings (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 0,
  preferences jsonb NOT NULL DEFAULT '{}'
);
--> statement-breakpoint
CREATE TABLE today_dashboard_days (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  planning_date text NOT NULL,
  composition jsonb NOT NULL,
  PRIMARY KEY (user_id, planning_date)
);
