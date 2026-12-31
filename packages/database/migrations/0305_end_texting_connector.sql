-- The separate /mcp/texting address is gone, so its sign-ins reach nothing. End them, which also
-- keeps them from showing as connected. Texting now belongs to the ordinary nohmi connection.
UPDATE "oauth_refresh_tokens" SET "replaced_at" = now()
WHERE "replaced_at" IS NULL AND "access_token_id" IN (
  SELECT "id" FROM "access_tokens" WHERE "audience" LIKE '%/mcp/texting'
);
--> statement-breakpoint
UPDATE "access_tokens" SET "revoked_at" = now()
WHERE "revoked_at" IS NULL AND "audience" LIKE '%/mcp/texting';
