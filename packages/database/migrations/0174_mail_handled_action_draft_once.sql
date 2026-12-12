-- A draft appears in the recap once; keep the first record of any draft recorded twice.
DELETE FROM "mail_handled_actions" AS "duplicate" USING "mail_handled_actions" AS "first" WHERE "duplicate"."draft_id" IS NOT NULL AND "duplicate"."draft_id" = "first"."draft_id" AND ("duplicate"."handled_at", "duplicate"."id") > ("first"."handled_at", "first"."id");--> statement-breakpoint
CREATE UNIQUE INDEX "mail_handled_actions_draft_idx" ON "mail_handled_actions" USING btree ("draft_id") WHERE "mail_handled_actions"."draft_id" is not null;
