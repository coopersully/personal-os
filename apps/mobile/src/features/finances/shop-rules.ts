import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { PreviewFinanceRuleInput } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";

type Api = Pick<PersonalOsApiClient, "previewFinanceRule" | "manageFinanceRule">;
export type ShopRules = { undo: () => Promise<void> };

const change = async (api: Api, input: PreviewFinanceRuleInput, revision: string) => {
  const result = await api.manageFinanceRule({
    ...input,
    rulePreviewRevision: revision,
    idempotencyKey: randomUUID(),
  });
  if (result.outcome === "failed") throw new Error(result.communication.headline);
  return result.data;
};

/**
 * Remembers a shop's category, so its next charge is filed without asking. Banks write one shop in
 * several ways, and each way needs its own rule.
 */
export async function saveShopRules(
  api: Api,
  merchants: readonly string[],
  category: string,
): Promise<ShopRules> {
  const undos: (() => Promise<unknown>)[] = [];
  const undo = async () => {
    let failed: unknown;
    // One way of writing the shop that can't be forgotten doesn't keep the others.
    for (const step of [...undos].reverse())
      await step().catch((error: unknown) => {
        failed ??= error;
      });
    if (failed) throw failed;
  };
  try {
    for (const merchant of new Set(merchants)) {
      const input = { operation: "create", merchant, category } as const;
      const { prior, revision } = await api.previewFinanceRule(input);
      if (prior?.category === category) continue;
      const rule = await change(api, input, revision);
      const back: PreviewFinanceRuleInput = prior
        ? { operation: "create", merchant, category: prior.category }
        : { operation: "remove", ruleId: (rule as { id: string }).id };
      undos.push(async () => change(api, back, (await api.previewFinanceRule(back)).revision));
    }
  } catch (error) {
    // A shop is remembered whole or not at all.
    await undo();
    throw error;
  }
  return { undo };
}
