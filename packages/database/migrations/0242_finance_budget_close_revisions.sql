CREATE TABLE "finance_budget_close_revisions" (
	"user_id" uuid NOT NULL,
	"period_month" text NOT NULL,
	"revision" integer NOT NULL,
	"cutoff" timestamp with time zone NOT NULL,
	"snapshot" jsonb NOT NULL,
	CONSTRAINT "finance_budget_close_revisions_user_id_period_month_revision_pk" PRIMARY KEY("user_id","period_month","revision"),
	CONSTRAINT "finance_budget_close_revisions_revision_check" CHECK ("finance_budget_close_revisions"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "finance_budget_close_revisions" ADD CONSTRAINT "finance_budget_close_revisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;