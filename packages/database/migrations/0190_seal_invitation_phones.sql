ALTER TABLE "users" ADD COLUMN "encrypted_verified_phone" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "verified_phone_fingerprint" text;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_verified_phone_fingerprint_unique" UNIQUE("verified_phone_fingerprint");