ALTER TABLE "finances_workspace_settings" ADD COLUMN IF NOT EXISTS "finance_category_appearance" jsonb DEFAULT '[]'::jsonb NOT NULL;
