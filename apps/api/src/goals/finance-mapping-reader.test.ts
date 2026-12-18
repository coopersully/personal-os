import {
  type Database,
  financeBudgetAllocations,
  financeGoals,
  goals,
} from "@personal-os/database";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { expect, it } from "vitest";
import { readFinanceGoalMapping } from "./finance-mapping-reader.js";

it("reads each existing table for only the selected owner in a coherent read-only transaction", async () => {
  const queries: { table: unknown; where: SQL }[] = [];
  let options: unknown;
  const tx = {
    select: () => ({
      from: (table: unknown) => ({
        where: async (where: SQL) => {
          queries.push({ table, where });
          return [];
        },
      }),
    }),
  };
  const db = {
    transaction: async (read: (db: typeof tx) => Promise<unknown>, config: unknown) => {
      options = config;
      return read(tx);
    },
  } as unknown as Database;
  const result = await readFinanceGoalMapping(db, "selected-owner");
  expect(options).toEqual({ isolationLevel: "repeatable read", accessMode: "read only" });
  expect(queries.map((query) => query.table)).toEqual([
    goals,
    financeGoals,
    financeBudgetAllocations,
  ]);
  for (const query of queries)
    expect(new PgDialect().sqlToQuery(query.where).params).toEqual(["selected-owner"]);
  expect(result).toEqual({
    ownerId: "selected-owner",
    creates: [],
    links: [],
    allocationLinks: [],
    sameNameGroups: [],
  });
});
