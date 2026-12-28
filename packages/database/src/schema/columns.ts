import type { AccountSetupWorkspace } from "@personal-os/domain";
import { sql } from "drizzle-orm";
import { jsonb, timestamp } from "drizzle-orm/pg-core";

export const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

// Existing accounts and outstanding invitations retain the four original workspaces.
// Visibility choices never define these grants.
export const workspaceGrants = () =>
  jsonb("workspace_grants")
    .$type<AccountSetupWorkspace[]>()
    .notNull()
    .default(sql`'["calendar","tasks","mail","finances"]'::jsonb`);

export type MaintenanceSafeError = { code: string; message: string };

export type EncryptedCredentials = {
  ciphertext: string;
  iv: string;
  tag: string;
  version: 1;
};
