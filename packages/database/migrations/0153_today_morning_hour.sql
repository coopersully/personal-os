ALTER TABLE today_dashboard_settings ADD COLUMN morning_hour integer NOT NULL DEFAULT 8 CHECK (morning_hour BETWEEN 0 AND 23);
