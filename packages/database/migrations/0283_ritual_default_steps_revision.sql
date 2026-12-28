-- 0282 changed steps without a new revision, so settings that were open before it could save the old
-- steps back. A definition whose steps no longer match its own recorded revision gets the next one.
WITH "changed" AS (
	UPDATE "ritual_definitions" AS "definition"
	SET "data" = jsonb_set("definition"."data", '{revision}', to_jsonb("recorded"."revision" + 1))
	FROM "ritual_definition_revisions" AS "recorded"
	WHERE "recorded"."ritual_id" = "definition"."id"
		AND "recorded"."revision" = ("definition"."data"->>'revision')::int
		AND "recorded"."data"->'steps' <> "definition"."data"->'steps'
	RETURNING "definition"."id", "definition"."user_id", "definition"."data"
)
INSERT INTO "ritual_definition_revisions" ("user_id", "ritual_id", "revision", "data")
SELECT "user_id", "id", ("data"->>'revision')::int, "data" FROM "changed";
