CREATE TABLE "week_plans" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"week_of" date NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"prepared_at" timestamp with time zone,
	"prepared_by" text,
	"skipped_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "week_plans_user_id_week_of_pk" PRIMARY KEY("user_id","week_of"),
	CONSTRAINT "week_plans_monday_check" CHECK (extract(isodow from "week_plans"."week_of") = 1),
	CONSTRAINT "week_plans_revision_check" CHECK ("week_plans"."revision" >= 1),
	CONSTRAINT "week_plans_prepared_check" CHECK (("week_plans"."prepared_at" is null) = ("week_plans"."prepared_by" is null) and ("week_plans"."prepared_by" is null or "week_plans"."prepared_by" in ('person','agent')))
);
--> statement-breakpoint
ALTER TABLE "today_dashboard_settings" ADD COLUMN "week_plan_automatic" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "week_plans" ADD CONSTRAINT "week_plans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;