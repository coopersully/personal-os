import { type FinanceSetupBudgetIntent, financeSetupBudgetIntentSchema } from "@personal-os/domain";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import * as storage from "./setup-budget-storage";

/** Reconfirming bills changes the review revision. Find unfinished work by
 * owner before setup can send that confirmation again. */
async function ownerKey(owner: string) {
  return `finance-setup-v2.${await digestStringAsync(CryptoDigestAlgorithm.SHA256, owner)}`;
}
export async function readSetupBudgetIntent(owner: string) {
  const key = await ownerKey(owner);
  const raw = await storage.read(key);
  if (!raw) return null;
  try {
    return financeSetupBudgetIntentSchema.parse(JSON.parse(raw));
  } catch {
    // A malformed local marker cannot select or approve any server budget.
    // Fall back to the normal existing-budget check in setup.
    await storage.remove(key);
    return null;
  }
}

/** Persist before the first network call. Device storage cannot authorize a
 * write. A prior attempt must be resolved against the server before a new one. */
export async function beginSetupBudgetIntent(
  owner: string,
  agentVersionId?: string,
): Promise<FinanceSetupBudgetIntent> {
  const key = await ownerKey(owner);
  if (await storage.read(key)) throw new Error("Review the previous budget attempt first.");
  const intent = agentVersionId
    ? { agentVersionId, approve: randomUUID() }
    : { create: randomUUID(), approve: randomUUID() };
  await storage.write(key, JSON.stringify(intent));
  return intent;
}
export async function finishSetupBudgetIntent(owner: string, intent: FinanceSetupBudgetIntent) {
  try {
    const key = await ownerKey(owner);
    const raw = await storage.read(key);
    if (raw && JSON.parse(raw).approve === intent.approve) await storage.remove(key);
  } catch {
    // A terminal response remains authoritative. Reconcile again on restart.
  }
}
