-- The first default check-in steps were plain ticks for things nohmi can do. Steps that still say the
-- same thing now do it, and keep their days. The definition gets a new revision, so settings that were
-- open before this can't save the old steps back.
WITH "upgraded" AS (
	SELECT "id", (
		SELECT jsonb_agg(
			CASE
				WHEN step->>'kind' <> 'checkbox' OR step ?| array['type', 'source', 'timerMinutes', 'trackerId', 'suggest'] THEN step
				WHEN step->>'label' = 'Glance at today''s briefing' THEN step || '{"type":"show","source":"today.glance"}'
				WHEN step->>'label' = 'Pick the one thing that matters most' THEN step || '{"kind":"short_text","suggest":"today.tasks"}'
				WHEN step->>'label' = 'Check off what got done' THEN step || '{"kind":"short_text","suggest":"today.sort"}'
				WHEN step->>'label' = 'Glance at tomorrow' THEN step || '{"suggest":"tomorrow"}'
				ELSE step
			END ORDER BY position
		) FROM jsonb_array_elements("data"->'steps') WITH ORDINALITY AS listed(step, position)
	) AS "steps"
	FROM "ritual_definitions"
	WHERE "data"->'steps' @> '[{"kind":"checkbox"}]'
), "changed" AS (
	UPDATE "ritual_definitions" AS "definition"
	SET "data" = "definition"."data" || jsonb_build_object(
		'steps', "upgraded"."steps",
		'revision', ("definition"."data"->>'revision')::int + 1
	)
	FROM "upgraded"
	WHERE "definition"."id" = "upgraded"."id" AND "definition"."data"->'steps' <> "upgraded"."steps"
	RETURNING "definition"."id", "definition"."user_id", "definition"."data"
)
INSERT INTO "ritual_definition_revisions" ("user_id", "ritual_id", "revision", "data")
SELECT "user_id", "id", ("data"->>'revision')::int, "data" FROM "changed";
