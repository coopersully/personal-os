-- The first default check-in steps were plain ticks for things nohmi can do. Untouched ones now do them.
UPDATE "ritual_definitions" SET "data" = jsonb_set("data", '{steps}', (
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
))
WHERE "data"->'steps' @> '[{"kind":"checkbox"}]';
