CREATE TABLE "task_template_copies" (
	"id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"list_id" uuid NOT NULL,
	"name" text NOT NULL,
	"date" date,
	"task_ids" jsonb NOT NULL,
	"undo" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_template_copies_user_id_id_pk" PRIMARY KEY("user_id","id")
);
--> statement-breakpoint
CREATE TABLE "task_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"notes" text,
	"why" text,
	"anchor" text,
	"tasks" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_templates_user_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "task_templates_anchor_check" CHECK ("task_templates"."anchor" is null or "task_templates"."anchor" in ('start', 'end')),
	CONSTRAINT "task_templates_tasks_check" CHECK (jsonb_typeof("task_templates"."tasks") = 'array'),
	CONSTRAINT "task_templates_revision_check" CHECK ("task_templates"."revision" >= 1)
);
--> statement-breakpoint
ALTER TABLE "task_template_copies" ADD CONSTRAINT "task_template_copies_template_fk" FOREIGN KEY ("user_id","template_id") REFERENCES "public"."task_templates"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_template_copies" ADD CONSTRAINT "task_template_copies_project_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "public"."task_projects"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_templates" ADD CONSTRAINT "task_templates_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;