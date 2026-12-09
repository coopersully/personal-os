import { type ServerCapabilities, serverCapabilitiesSchema } from "@personal-os/domain";

/** What a server that predates the capabilities read can do: none of the gated features. */
export const legacyServerCapabilities: ServerCapabilities = {
  release: { sha: null },
  features: [],
};

export function createCapabilitiesApiClient(request: <T>(path: string) => Promise<T>) {
  return {
    /**
     * The deployed release and its feature keys. This is the one read where a missing route is a
     * settled answer: a server without it predates every gated feature.
     */
    async getServerCapabilities(): Promise<ServerCapabilities> {
      try {
        return serverCapabilitiesSchema.parse(await request("/v1/capabilities"));
      } catch (error) {
        if ((error as { status?: unknown } | null)?.status === 404) return legacyServerCapabilities;
        throw error;
      }
    },
  };
}
