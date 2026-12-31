ALTER TABLE "native_push_devices" ADD COLUMN "tasks_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "native_push_devices" ADD COLUMN "app" text DEFAULT 'nohmi' NOT NULL;--> statement-breakpoint
ALTER TABLE "native_push_devices" ADD COLUMN "phone_id" uuid;--> statement-breakpoint
ALTER TABLE "native_push_devices" ADD CONSTRAINT "native_push_devices_app_check" CHECK ("native_push_devices"."app" IN ('nohmi','mail','tasks','calendar','finances','notes') AND ("native_push_devices"."app" = 'nohmi') = ("native_push_devices"."phone_id" IS NULL));