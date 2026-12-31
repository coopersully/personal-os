-- Bank codes such as FOOD_AND_DRINK were stored as categories beside the person's own ones.
-- Move everything filed under one to the category it means. The old rows stay, hidden, because
-- saved budgets and approvals can still name them.
-- Mirrors financeCategoryForProvider in packages/domain/src/finance/provider-categories.ts.
CREATE FUNCTION pg_temp.plain_category(code text, detail text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN detail = 'FOOD_AND_DRINK_GROCERIES' AND code = 'FOOD_AND_DRINK' THEN 'groceries'
    WHEN detail = 'GENERAL_SERVICES_AUTOMOTIVE' AND code = 'GENERAL_SERVICES' THEN 'transport'
    WHEN detail = 'GENERAL_SERVICES_EDUCATION' AND code = 'GENERAL_SERVICES' THEN 'education'
    WHEN detail = 'GENERAL_SERVICES_INSURANCE' AND code = 'GENERAL_SERVICES' THEN 'insurance'
    WHEN detail = 'GENERAL_SERVICES_STORAGE' AND code = 'GENERAL_SERVICES' THEN 'bills'
    WHEN detail = 'GOVERNMENT_AND_NON_PROFIT_DONATIONS' AND code = 'GOVERNMENT_AND_NON_PROFIT' THEN 'gifts'
    WHEN detail = 'GOVERNMENT_AND_NON_PROFIT_TAX_PAYMENT' AND code = 'GOVERNMENT_AND_NON_PROFIT' THEN 'taxes'
    WHEN detail = 'LOAN_PAYMENTS_CAR_PAYMENT' AND code = 'LOAN_PAYMENTS' THEN 'transport'
    WHEN detail = 'LOAN_PAYMENTS_MORTGAGE_PAYMENT' AND code = 'LOAN_PAYMENTS' THEN 'housing'
    WHEN detail = 'RENT_AND_UTILITIES_RENT' AND code = 'RENT_AND_UTILITIES' THEN 'housing'
    ELSE CASE code
      WHEN 'BANK_FEES' THEN 'fees'
      WHEN 'ENTERTAINMENT' THEN 'entertainment'
      WHEN 'FOOD_AND_DRINK' THEN 'dining'
      WHEN 'GENERAL_MERCHANDISE' THEN 'shopping'
      WHEN 'GENERAL_SERVICES' THEN 'services'
      WHEN 'GOVERNMENT_AND_NON_PROFIT' THEN 'fees'
      WHEN 'HOME_IMPROVEMENT' THEN 'shopping'
      WHEN 'INCOME' THEN 'income'
      WHEN 'LOAN_PAYMENTS' THEN 'debt-payments'
      WHEN 'MEDICAL' THEN 'health'
      WHEN 'PERSONAL_CARE' THEN 'personal-care'
      WHEN 'RENT_AND_UTILITIES' THEN 'bills'
      WHEN 'TRANSFER_IN' THEN 'transfers'
      WHEN 'TRANSFER_OUT' THEN 'transfers'
      WHEN 'TRANSPORTATION' THEN 'transport'
      WHEN 'TRAVEL' THEN 'travel'
    END
  END
$$;--> statement-breakpoint
CREATE TEMP TABLE plain_categories (slug text PRIMARY KEY, name text NOT NULL, "group" text NOT NULL) ON COMMIT DROP;--> statement-breakpoint
INSERT INTO plain_categories VALUES
  ('transport', 'Auto & Transport', 'Spending'), ('bills', 'Bills & Utilities', 'Essential'),
  ('debt-payments', 'Debt Payments', 'Essential'), ('dining', 'Dining', 'Spending'),
  ('education', 'Education', 'Spending'), ('entertainment', 'Entertainment', 'Spending'),
  ('fees', 'Fees', 'Spending'), ('gifts', 'Gifts & Donations', 'Spending'),
  ('groceries', 'Groceries', 'Spending'), ('health', 'Health', 'Spending'),
  ('housing', 'Housing', 'Essential'), ('income', 'Income', 'Financial'),
  ('insurance', 'Insurance', 'Essential'), ('personal-care', 'Personal Care', 'Spending'),
  ('services', 'Services', 'Spending'), ('shopping', 'Shopping', 'Spending'),
  ('taxes', 'Taxes', 'Essential'), ('transfers', 'Transfers', 'Financial'),
  ('travel', 'Travel', 'Spending');--> statement-breakpoint
-- Some codes took the slug of nohmi's own category, which then showed under the code.
UPDATE "finance_categories" c SET "name" = p.name, "group" = p."group", "is_system" = true, "updated_at" = now()
FROM plain_categories p
WHERE c."slug" = p.slug AND c."name" <> p.name
  AND (pg_temp.plain_category(c."name", NULL) = p.slug);--> statement-breakpoint
CREATE TEMP TABLE coded_owners ON COMMIT DROP AS
  SELECT "user_id" FROM "finance_categories" WHERE pg_temp.plain_category("name", NULL) IS NOT NULL
  UNION SELECT "user_id" FROM "finance_transactions" WHERE pg_temp.plain_category("category", NULL) IS NOT NULL
  UNION SELECT "user_id" FROM "finance_category_rules" WHERE pg_temp.plain_category("category", NULL) IS NOT NULL;--> statement-breakpoint
-- The same stable id the API derives for a default category.
INSERT INTO "finance_categories" ("id", "user_id", "name", "slug", "group", "is_system")
SELECT (substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-8' || substr(h, 14, 3) || '-8' || substr(h, 18, 3) || '-' || substr(h, 21, 12))::uuid,
  o."user_id", p.name, p.slug, p."group", true
FROM coded_owners o CROSS JOIN plain_categories p
CROSS JOIN LATERAL (SELECT encode(sha256(convert_to('finance-category:' || o."user_id" || ':' || p.slug, 'UTF8')), 'hex') AS h) d
ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE TEMP TABLE coded_categories ON COMMIT DROP AS
  SELECT "id", "user_id", "name" AS code FROM "finance_categories"
  WHERE pg_temp.plain_category("name", NULL) IS NOT NULL
    AND "slug" NOT IN (SELECT slug FROM plain_categories);--> statement-breakpoint
WITH filed AS (
  SELECT t."id", t."user_id",
    pg_temp.plain_category(coalesce(c.code, t."category"),
      CASE WHEN t."provider_category" = coalesce(c.code, t."category") THEN t."provider_category_detailed" END) AS slug
  FROM "finance_transactions" t
  LEFT JOIN coded_categories c ON c."id" = t."category_id"
  WHERE c."id" IS NOT NULL OR (t."category_id" IS NULL AND pg_temp.plain_category(t."category", NULL) IS NOT NULL)
)
UPDATE "finance_transactions" t SET "category" = p."name", "category_id" = p."id"
FROM filed f JOIN "finance_categories" p ON p."user_id" = f."user_id" AND p."slug" = f.slug
WHERE t."id" = f."id";--> statement-breakpoint
-- A renamed category keeps its id, so its entries only need the new words.
UPDATE "finance_transactions" t SET "category" = c."name"
FROM "finance_categories" c JOIN plain_categories p ON p.slug = c."slug"
WHERE t."category_id" = c."id" AND t."category" <> c."name"
  AND pg_temp.plain_category(t."category", NULL) IS NOT NULL;--> statement-breakpoint
-- "Other" from a bank means it doesn't know, which is what having no category says.
UPDATE "finance_transactions" SET "category" = NULL, "category_id" = NULL, "category_source" = NULL
WHERE "category" = 'OTHER' AND "category_source" = 'provider';--> statement-breakpoint
UPDATE "finance_transaction_allocations" a SET "category_id" = p."id"
FROM coded_categories c, "finance_transactions" t, "finance_categories" p
WHERE a."category_id" = c."id" AND t."id" = a."transaction_id" AND p."user_id" = c."user_id"
  AND p."slug" = pg_temp.plain_category(c.code, CASE WHEN t."provider_category" = c.code THEN t."provider_category_detailed" END);--> statement-breakpoint
-- A bucket that held a code holds what the code meant, unless another bucket already does.
INSERT INTO "finance_budget_bucket_categories" ("taxonomy_id", "bucket_id", "user_id", "category_id")
SELECT b."taxonomy_id", b."bucket_id", b."user_id", p."id"
FROM "finance_budget_bucket_categories" b JOIN coded_categories c ON c."id" = b."category_id"
JOIN "finance_categories" p ON p."user_id" = c."user_id" AND (
  p."slug" = pg_temp.plain_category(c.code, NULL)
  OR (c.code = 'FOOD_AND_DRINK' AND p."slug" = 'groceries')
  OR (c.code = 'RENT_AND_UTILITIES' AND p."slug" = 'housing'))
ON CONFLICT DO NOTHING;--> statement-breakpoint
DELETE FROM "finance_budget_bucket_categories" b USING coded_categories c WHERE b."category_id" = c."id";--> statement-breakpoint
UPDATE "finance_budgets" b SET "category" = p."name", "category_id" = p."id"
FROM "finance_categories" p
WHERE p."user_id" = b."user_id" AND p."slug" = pg_temp.plain_category(b."category", NULL)
  AND b."category" <> p."name"
  AND NOT EXISTS (SELECT 1 FROM "finance_budgets" o WHERE o."user_id" = b."user_id" AND o."month" = b."month"
    AND o."id" <> b."id" AND (o."category" = p."name"
      OR (pg_temp.plain_category(o."category", NULL) = p."slug" AND o."id" < b."id")));--> statement-breakpoint
UPDATE "finance_budget_allocations" a SET "category_id" = p."id"
FROM coded_categories c JOIN "finance_categories" p ON p."user_id" = c."user_id"
WHERE a."category_id" = c."id" AND p."slug" = pg_temp.plain_category(c.code, NULL);--> statement-breakpoint
UPDATE "finance_category_rules" r SET "category" = p."name", "updated_at" = now()
FROM "finance_categories" p
WHERE p."user_id" = r."user_id" AND p."slug" = pg_temp.plain_category(r."category", NULL)
  AND r."category" <> p."name";--> statement-breakpoint
UPDATE "finance_classification_decisions" d SET "category_name" = p."name", "category_id" = p."id"
FROM "finance_categories" p
WHERE p."user_id" = d."user_id" AND p."slug" = pg_temp.plain_category(d."category_name", NULL)
  AND d."category_name" <> p."name";--> statement-breakpoint
UPDATE "finance_review_cases" r SET "suggested_category_id" = p."id"
FROM coded_categories c JOIN "finance_categories" p ON p."user_id" = c."user_id"
WHERE r."suggested_category_id" = c."id" AND p."slug" = pg_temp.plain_category(c.code, NULL);--> statement-breakpoint
UPDATE "finance_accounts" a SET "purpose_category_id" = p."id"
FROM coded_categories c JOIN "finance_categories" p ON p."user_id" = c."user_id"
WHERE a."purpose_category_id" = c."id" AND p."slug" = pg_temp.plain_category(c.code, NULL);
