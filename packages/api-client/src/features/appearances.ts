import type { Appearance, AppearanceKind, SetAppearanceInput } from "@personal-os/domain";

export function createAppearancesApiClient(
  request: <T>(path: string, init?: RequestInit) => Promise<T>,
) {
  return {
    listAppearances: async () =>
      (await request<{ appearances: Appearance[] }>("/v1/appearances")).appearances,
    setAppearance: async (kind: AppearanceKind, id: string, input: SetAppearanceInput) =>
      (
        await request<{ appearance: Appearance }>(
          `/v1/appearances/${kind}/${encodeURIComponent(id)}`,
          { method: "PATCH", body: JSON.stringify(input) },
        )
      ).appearance,
  };
}
