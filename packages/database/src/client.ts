import { existsSync } from "node:fs";
import { join } from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool, type PoolClient, type PoolConfig } from "pg";
import { migrateFromBaseline } from "./baseline-migrations.js";
import * as schema from "./runtime-schema.js";

export type Database = NodePgDatabase<typeof schema>;

export type DatabaseClient = {
  /** Idempotent; resolves after pool shutdown AND every observed client end event. */
  close: () => Promise<void>;
  db: Database;
  pool: Pool;
};

export type DatabaseClientOptions = {
  /**
   * Told when PostgreSQL ends a connection, such as during a restart; one connection can report it
   * twice. The pool replaces it when it needs one, and a transaction that held it fails for its own
   * caller. A long-lived process must pass this: without it the error stops the process.
   */
  onConnectionLost?: () => void;
};

export function createDatabaseClient(
  config: string | PoolConfig,
  options: DatabaseClientOptions = {},
): DatabaseClient {
  const pool = new Pool({
    // Compiling a query to machine code costs these short reads far more than it saves: PostgreSQL
    // spent 0.5 s compiling a Mail read that then ran in 0.04 s.
    options: "-c jit=off",
    ...(typeof config === "string" ? { connectionString: config } : config),
  });
  return createDatabaseClientFromPool(pool, options);
}

/**
 * Takes ownership of a fresh pool, before any connection is opened or requested.
 * Prior connection events cannot be recovered through Pool's public API. Live or
 * closing pools are rejected; callers must also avoid supplying a previously used
 * pool that happens to be empty. The repository factory above always supplies a
 * newly constructed pool. Once wrapped, shut it down through this client's close.
 */
export function createDatabaseClientFromPool(
  pool: Pool,
  { onConnectionLost }: DatabaseClientOptions = {},
): DatabaseClient {
  if (pool.totalCount !== 0 || pool.waitingCount !== 0 || pool.ending || pool.ended) {
    throw new Error("Database clients require a fresh pool before any connections are requested.");
  }
  const pendingEnds = new Set<Promise<void>>();
  const borrowed = new Set<PoolClient>();
  const trackClient = (client: PoolClient) => {
    const ended = new Promise<void>((resolve) => {
      client.once("end", () => {
        pendingEnds.delete(ended);
        resolve();
      });
    });
    pendingEnds.add(ended);
    // While a transaction holds a connection, the pool does not listen for its errors.
    if (onConnectionLost)
      client.on("error", (error) => {
        onConnectionLost();
        if (!borrowed.has(client)) return;
        // Drizzle releases a connection only once BEGIN has succeeded. One that ends during BEGIN
        // would keep its place for good, and a full pool of those stops every later query.
        client.release(error);
        // Whoever holds it may still release it, and the pool refuses a second release.
        client.release = () => undefined;
      });
  };
  pool.on("connect", trackClient);
  if (onConnectionLost) {
    pool.on("acquire", (client) => borrowed.add(client));
    pool.on("release", (_error, client) => borrowed.delete(client));
    // The pool repeats an idle connection's error here; the client listener already reported it.
    pool.on("error", () => undefined);
  }
  let closing: Promise<void> | undefined;
  return {
    close: () => {
      closing ??= (async () => {
        await pool.end();
        // pg-pool removes idle clients from its count before their end callbacks.
        // Keep removed-but-still-closing clients in this independent end barrier.
        await Promise.all(pendingEnds);
        pool.removeListener("connect", trackClient);
      })();
      return closing;
    },
    db: drizzle(pool, { schema }),
    pool,
  };
}

export async function migrateDatabase(db: Database, migrationsFolder: string): Promise<void> {
  const archivePath = "previous-ledger.json";
  if (existsSync(join(migrationsFolder, archivePath))) {
    await migrateFromBaseline(db, migrationsFolder, archivePath);
  } else {
    await migrate(db, { migrationsFolder });
  }
}
