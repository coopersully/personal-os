CREATE UNIQUE INDEX "task_projects_ownership_idx" ON "task_projects" USING btree ("id","user_id");--> statement-breakpoint
CREATE TABLE "friendships" (
	"user_low_id" uuid NOT NULL,
	"user_high_id" uuid NOT NULL,
	"state" text DEFAULT 'active' NOT NULL,
	"blocked_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "friendships_user_low_id_user_high_id_pk" PRIMARY KEY("user_low_id","user_high_id"),
	CONSTRAINT "friendships_order_check" CHECK ("friendships"."user_low_id" < "friendships"."user_high_id"),
	CONSTRAINT "friendships_state_check" CHECK ("friendships"."state" IN ('active', 'blocked')),
	CONSTRAINT "friendships_block_check" CHECK (
        ("friendships"."state" = 'active' AND "friendships"."blocked_by_user_id" IS NULL)
        OR (
          "friendships"."state" = 'blocked'
          AND "friendships"."blocked_by_user_id" IN ("friendships"."user_low_id", "friendships"."user_high_id")
        )
      )
);
--> statement-breakpoint
CREATE TABLE "project_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"invited_by_user_id" uuid NOT NULL,
	"invitee_user_id" uuid,
	"token_hash" text,
	"expires_at" timestamp with time zone NOT NULL,
	"max_uses" integer DEFAULT 1 NOT NULL,
	"used_count" integer DEFAULT 0 NOT NULL,
	"declined_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_invites_kind_check" CHECK (("project_invites"."token_hash" IS NULL) <> ("project_invites"."invitee_user_id" IS NULL)),
	CONSTRAINT "project_invites_token_check" CHECK ("project_invites"."token_hash" IS NULL OR "project_invites"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "project_invites_uses_check" CHECK ("project_invites"."max_uses" BETWEEN 1 AND 8 AND "project_invites"."used_count" BETWEEN 0 AND "project_invites"."max_uses")
);
--> statement-breakpoint
CREATE TABLE "project_members" (
	"project_id" uuid NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"member_user_id" uuid NOT NULL,
	"state" text DEFAULT 'active' NOT NULL,
	"joined_at" timestamp with time zone NOT NULL,
	"left_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_members_project_id_member_user_id_pk" PRIMARY KEY("project_id","member_user_id"),
	CONSTRAINT "project_members_state_check" CHECK ("project_members"."state" IN ('active', 'left', 'removed')),
	CONSTRAINT "project_members_not_owner_check" CHECK ("project_members"."member_user_id" <> "project_members"."owner_user_id"),
	CONSTRAINT "project_members_left_check" CHECK (("project_members"."state" = 'active') = ("project_members"."left_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "created_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "completed_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "assignee_user_id" uuid;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_user_low_id_users_id_fk" FOREIGN KEY ("user_low_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_user_high_id_users_id_fk" FOREIGN KEY ("user_high_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_blocked_by_user_id_users_id_fk" FOREIGN KEY ("blocked_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_invites" ADD CONSTRAINT "project_invites_invited_by_user_id_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_invites" ADD CONSTRAINT "project_invites_invitee_user_id_users_id_fk" FOREIGN KEY ("invitee_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_invites" ADD CONSTRAINT "project_invites_project_fk" FOREIGN KEY ("project_id","owner_user_id") REFERENCES "public"."task_projects"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_member_user_id_users_id_fk" FOREIGN KEY ("member_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_project_fk" FOREIGN KEY ("project_id","owner_user_id") REFERENCES "public"."task_projects"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "friendships_high_idx" ON "friendships" USING btree ("user_high_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_invites_token_idx" ON "project_invites" USING btree ("token_hash") WHERE "project_invites"."token_hash" is not null;--> statement-breakpoint
CREATE INDEX "project_invites_invitee_idx" ON "project_invites" USING btree ("invitee_user_id","expires_at") WHERE "project_invites"."invitee_user_id" is not null;--> statement-breakpoint
CREATE INDEX "project_invites_project_idx" ON "project_invites" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_members_member_idx" ON "project_members" USING btree ("member_user_id","state");--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_completed_by_user_id_users_id_fk" FOREIGN KEY ("completed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_assignee_user_id_users_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminders_task_assignee_idx" ON "reminders" USING btree ("assignee_user_id","task_lifecycle") WHERE "reminders"."assignee_user_id" is not null;