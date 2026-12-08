-- 0170 accepted formatted numbers. Preserve every entry; ambiguous or colliding
-- legacy contacts must be corrected before this transaction can commit.
WITH contacts AS (
  SELECT email, regexp_replace(phone, '[ ().-]', '', 'g') AS digits
  FROM waitlist_entries
)
UPDATE waitlist_entries w
SET phone = CASE
  WHEN c.digits ~ '^[0-9]{10}$' THEN '+1' || c.digits
  WHEN c.digits ~ '^1[0-9]{10}$' THEN '+' || c.digits
  WHEN c.digits ~ '^[+][1-9][0-9]{1,14}$' THEN c.digits
  ELSE w.phone
END
FROM contacts c WHERE w.email = c.email AND w.phone !~ '^[+][1-9][0-9]{1,14}$';
--> statement-breakpoint
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_phone_unique" UNIQUE("phone");--> statement-breakpoint
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_phone_e164" CHECK ("waitlist_entries"."phone" ~ '^[+][1-9][0-9]{1,14}$');--> statement-breakpoint
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_email_normalized" CHECK ("waitlist_entries"."email" = lower(btrim("waitlist_entries"."email")));
