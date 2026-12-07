ALTER TABLE "finance_budget_allocations" ADD COLUMN "set_aside" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD COLUMN "finance_rollover_flexible" text DEFAULT 'reset' NOT NULL;--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD COLUMN "finance_rollover_goals" text DEFAULT 'carry_over' NOT NULL;--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD COLUMN "finance_rollover_set_asides" text DEFAULT 'carry_over' NOT NULL;--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD COLUMN "finance_rollover_leftover" text DEFAULT 'savings' NOT NULL;--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD COLUMN "finance_rollover_leftover_goal_id" uuid;--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD COLUMN "finance_rollover_overrun" text DEFAULT 'lowest_priority_first' NOT NULL;--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD COLUMN "finance_check_in_day" text DEFAULT 'sunday' NOT NULL;--> statement-breakpoint
ALTER TABLE "finance_budget_allocations" ADD CONSTRAINT "finance_budget_allocations_set_aside_check" CHECK (NOT "finance_budget_allocations"."set_aside" OR "finance_budget_allocations"."kind" = 'spending');--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD CONSTRAINT "finances_rollover_modes_check" CHECK ("finances_workspace_settings"."finance_rollover_flexible" IN ('reset','carry_over') AND "finances_workspace_settings"."finance_rollover_goals" IN ('reset','carry_over') AND "finances_workspace_settings"."finance_rollover_set_asides" IN ('reset','carry_over'));--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD CONSTRAINT "finances_rollover_leftover_check" CHECK ("finances_workspace_settings"."finance_rollover_leftover" IN ('savings','goal'));--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD CONSTRAINT "finances_rollover_overrun_check" CHECK ("finances_workspace_settings"."finance_rollover_overrun" IN ('lowest_priority_first','protect_goals'));--> statement-breakpoint
ALTER TABLE "finances_workspace_settings" ADD CONSTRAINT "finances_check_in_day_check" CHECK ("finances_workspace_settings"."finance_check_in_day" IN ('sunday','monday','tuesday','wednesday','thursday','friday','saturday'));