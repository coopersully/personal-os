-- One interrupt setting replaces the Quiet/Balanced/Proactive profile and its three levels.
-- The alert level was the only one that changed delivery, so it maps one to one.
UPDATE "managed_mail_profiles"
SET "profile" = ("profile" - 'preset' - 'flag' - 'alerts' - 'followUp')
  || jsonb_build_object(
    'interrupt',
    CASE COALESCE("profile"->>'alerts', "profile"->>'preset')
      WHEN 'quiet' THEN 'daily'
      WHEN 'proactive' THEN 'as_it_happens'
      ELSE 'when_it_cant_wait'
    END
  )
WHERE NOT ("profile" ? 'interrupt');
