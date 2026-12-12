import type { FinanceBudgetVersion } from "@personal-os/domain";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";

export type SetupVersion = Pick<FinanceBudgetVersion, "id" | "version" | "profileVersionId">;
type Intent = { create: string; approve: string; proposal?: SetupVersion };

/** Store only opaque IDs. A lost response can occur either side of saving the
 * proposal, so write both retry keys before sending the first request. */
export async function setupBudgetIntent(owner: string, request: unknown) {
  const digest = await digestStringAsync(
    CryptoDigestAlgorithm.SHA256,
    JSON.stringify([owner, request]),
  );
  const key = `finance-setup-v1.${digest}`;
  const save = (value: Intent) =>
    SecureStore.setItemAsync(key, JSON.stringify(value), {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  const raw = await SecureStore.getItemAsync(key);
  const intent: Intent = raw ? JSON.parse(raw) : { create: randomUUID(), approve: randomUUID() };
  if (!raw) await save(intent);
  return {
    ...intent,
    remember: ({ id, version, profileVersionId }: SetupVersion) =>
      save({ ...intent, proposal: { id, version, profileVersionId } }),
    finish: () => SecureStore.deleteItemAsync(key).catch(() => undefined),
  };
}
