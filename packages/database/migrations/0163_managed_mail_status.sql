CREATE TABLE "managed_mail_statuses" (
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "written_at" timestamp with time zone NOT NULL,
  "message" text NOT NULL,
  PRIMARY KEY ("user_id", "written_at")
);
