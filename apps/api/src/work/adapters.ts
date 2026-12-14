import type { Database } from "@personal-os/database";
import type { AccessScope, WorkRef, WorkResult, WorkSnapshot } from "@personal-os/domain";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";

export type WorkTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export interface WorkAdapter {
  domain: WorkRef["domain"];
  kinds: readonly string[];
  readScope: AccessScope;
  writeScope: AccessScope;
  /** Acquire existing owner/domain admission lock before any coordination lock. */
  admit(tx: WorkTransaction, principal: Principal): Promise<void>;
  /** Recheck native authority (including Finance maintenance/host fences) in this transaction. */
  authorize(tx: WorkTransaction, principal: Principal): Promise<void>;
  inspect(principal: Principal, ref: WorkRef, tx: WorkTransaction): Promise<WorkSnapshot>;
  /** Resolve native receipts under this owner; never accept caller-asserted success. */
  validateDisposition(
    tx: WorkTransaction,
    principal: Principal,
    input: WorkResult,
  ): Promise<WorkResult>;
}
export function createWorkAdapterRegistry(adapters: readonly WorkAdapter[]) {
  const entries = new Map<string, WorkAdapter>();
  for (const adapter of adapters)
    for (const kind of adapter.kinds) {
      const key = `${adapter.domain}:${kind}`;
      if (entries.has(key)) throw new Error(`Duplicate work adapter: ${key}`);
      entries.set(key, adapter);
    }
  return (ref: WorkRef): WorkAdapter => {
    const adapter = entries.get(`${ref.domain}:${ref.kind}`);
    if (!adapter)
      throw new AppError("feature_unavailable", "This native work kind is unavailable.");
    return adapter;
  };
}
