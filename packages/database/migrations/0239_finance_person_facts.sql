CREATE TABLE "finance_person_facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"fact" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"source" text NOT NULL,
	"basis" text NOT NULL,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"recorded_by" text NOT NULL,
	"recorded_by_id" text NOT NULL,
	"stated_at" timestamp with time zone,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finance_person_facts_fact_check" CHECK ("finance_person_facts"."fact" IN ('commitments','protection_policy')),
	CONSTRAINT "finance_person_facts_source_check" CHECK ("finance_person_facts"."source" IN ('person','agent','inferred') AND "finance_person_facts"."recorded_by" IN ('user','agent','system') AND ("finance_person_facts"."source" = 'inferred') = ("finance_person_facts"."recorded_by" = 'system') AND ("finance_person_facts"."stated_at" IS NULL OR "finance_person_facts"."source" = 'person')),
	CONSTRAINT "finance_person_facts_amount_check" CHECK ("finance_person_facts"."amount_cents" BETWEEN 0 AND 100000000000 AND "finance_person_facts"."revision" > 0 AND char_length("finance_person_facts"."basis") BETWEEN 1 AND 2000 AND char_length("finance_person_facts"."recorded_by_id") BETWEEN 1 AND 240)
);
--> statement-breakpoint
ALTER TABLE "finance_person_facts" ADD CONSTRAINT "finance_person_facts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_person_facts_user_fact_idx" ON "finance_person_facts" USING btree ("user_id","fact");