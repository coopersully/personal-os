CREATE TABLE today_weekly_reviews (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period_start text NOT NULL,
  snapshot jsonb NOT NULL,
  PRIMARY KEY (user_id, period_start)
);
