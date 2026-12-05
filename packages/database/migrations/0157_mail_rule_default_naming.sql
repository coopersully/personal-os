-- Existing legacy queries remain intact. Only the default for newly created rules changes.
ALTER TABLE "mail_rules" ALTER COLUMN "query" SET DEFAULT '__personal_os_rule_v2__';
