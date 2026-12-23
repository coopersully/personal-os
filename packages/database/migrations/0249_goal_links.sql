CREATE TABLE "goal_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"goal_id" uuid NOT NULL,
	"parent_goal_id" uuid,
	"project_id" uuid,
	"task_id" uuid,
	"habit_id" uuid,
	"motive_id" uuid,
	"finance_goal_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goal_links_project_unique" UNIQUE("goal_id","project_id"),
	CONSTRAINT "goal_links_task_unique" UNIQUE("goal_id","task_id"),
	CONSTRAINT "goal_links_habit_unique" UNIQUE("goal_id","habit_id"),
	CONSTRAINT "goal_links_motive_unique" UNIQUE("goal_id","motive_id"),
	CONSTRAINT "goal_links_finance_goal_unique" UNIQUE("goal_id","finance_goal_id"),
	CONSTRAINT "goal_links_one_target_check" CHECK (num_nonnulls("goal_links"."parent_goal_id", "goal_links"."project_id", "goal_links"."task_id", "goal_links"."habit_id", "goal_links"."motive_id", "goal_links"."finance_goal_id") = 1),
	CONSTRAINT "goal_links_not_self_check" CHECK ("goal_links"."parent_goal_id" is null or "goal_links"."parent_goal_id" <> "goal_links"."goal_id")
);
--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_unique" UNIQUE("user_id","id");--> statement-breakpoint
ALTER TABLE "motives" ADD CONSTRAINT "motives_user_id_unique" UNIQUE("user_id","id");--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_user_id_unique" UNIQUE("user_id","id");--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "horizon" text;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "priority" text DEFAULT 'medium' NOT NULL;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "review_cadence" text;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "measure" jsonb;--> statement-breakpoint
ALTER TABLE "goal_links" ADD CONSTRAINT "goal_links_goal_fk" FOREIGN KEY ("user_id","goal_id") REFERENCES "public"."goals"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_links" ADD CONSTRAINT "goal_links_parent_fk" FOREIGN KEY ("user_id","parent_goal_id") REFERENCES "public"."goals"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_links" ADD CONSTRAINT "goal_links_project_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "public"."task_projects"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_links" ADD CONSTRAINT "goal_links_task_fk" FOREIGN KEY ("user_id","task_id") REFERENCES "public"."reminders"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_links" ADD CONSTRAINT "goal_links_habit_fk" FOREIGN KEY ("user_id","habit_id") REFERENCES "public"."habits"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_links" ADD CONSTRAINT "goal_links_motive_fk" FOREIGN KEY ("user_id","motive_id") REFERENCES "public"."motives"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_links" ADD CONSTRAINT "goal_links_finance_goal_fk" FOREIGN KEY ("user_id","finance_goal_id") REFERENCES "public"."finance_goals"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "goal_links_parent_unique" ON "goal_links" USING btree ("goal_id") WHERE "goal_links"."parent_goal_id" is not null;--> statement-breakpoint
CREATE INDEX "goal_links_user_goal_idx" ON "goal_links" USING btree ("user_id","goal_id");--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_horizon_check" CHECK ("goals"."horizon" is null or "goals"."horizon" in ('month', 'quarter', 'year', 'longer'));--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_priority_check" CHECK ("goals"."priority" in ('low', 'medium', 'high'));--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_review_cadence_check" CHECK ("goals"."review_cadence" is null or "goals"."review_cadence" in ('weekly', 'monthly', 'quarterly'));--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_measure_check" CHECK ("goals"."measure" is null or jsonb_typeof("goals"."measure") = 'object');