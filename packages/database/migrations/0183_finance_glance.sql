CREATE TABLE "finance_glance_verdicts" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"previous_state" text,
	"changed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "finance_glance_verdicts_state_check" CHECK ("finance_glance_verdicts"."state" IN ('okay', 'heads_up', 'cant_tell', 'not_set_up')),
	CONSTRAINT "finance_glance_verdicts_previous_state_check" CHECK ("finance_glance_verdicts"."previous_state" IS NULL OR ("finance_glance_verdicts"."previous_state" IN ('okay', 'heads_up', 'cant_tell', 'not_set_up') AND "finance_glance_verdicts"."previous_state" <> "finance_glance_verdicts"."state"))
);
--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD COLUMN "finance_glance_category_ids" uuid[];--> statement-breakpoint
ALTER TABLE "finance_glance_verdicts" ADD CONSTRAINT "finance_glance_verdicts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD CONSTRAINT "finances_glance_category_ids_check" CHECK ("finances_workspace_settings"."finance_glance_category_ids" IS NULL OR cardinality("finances_workspace_settings"."finance_glance_category_ids") <= 4);