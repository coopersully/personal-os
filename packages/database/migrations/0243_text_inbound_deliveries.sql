CREATE TABLE "text_inbound_deliveries" (
	"provider_message_sid" text PRIMARY KEY NOT NULL,
	"phone_fingerprint" text NOT NULL,
	"connection_id" uuid,
	"user_id" uuid,
	"consent_epoch" integer,
	"reserved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "text_inbound_deliveries" ADD CONSTRAINT "text_inbound_deliveries_connection_id_texting_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."texting_connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_inbound_deliveries" ADD CONSTRAINT "text_inbound_deliveries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "text_inbound_deliveries_user_idx" ON "text_inbound_deliveries" USING btree ("user_id");