import { randomUUID } from "node:crypto";
import { textingAgentScopes } from "@personal-os/domain";
import { AppError } from "../errors.js";
import type { AppDependencies } from "../types.js";
import { createOAuthService } from "./oauth-service.js";

/** One authorization service for each resource an agent can connect to, old addresses included. */
export function createResourceGrants(
  { config, db, log }: Pick<AppDependencies, "config" | "db" | "log">,
  now: () => Date,
) {
  const resource = config.mcpResourceUrl ?? `${config.apiBaseUrl}/mcp`;
  const oauthConnectionEnded = () =>
    log?.({
      durationMs: 0,
      event: "oauth_connection_ended_on_reuse",
      method: "POST",
      path: "/oauth/token",
      requestId: randomUUID(),
      status: 400,
    });
  // Preserve the exact stored audience of existing grants. Canonicalize the texting URL for discovery.
  const createGrants = (general: string) => {
    const texting = new URL(`${general.replace(/\/$/, "")}/texting`).href;
    return {
      general: createOAuthService({
        db,
        now,
        onConnectionEnded: oauthConnectionEnded,
        resource: general,
      }),
      generalResource: general,
      texting: createOAuthService({
        db,
        now,
        onConnectionEnded: oauthConnectionEnded,
        resource: texting,
        supportedScopes: textingAgentScopes,
        tokenName: "nohmi Texting",
      }),
      textingResource: texting,
    };
  };
  const currentGrants = createGrants(resource);
  // A grant belongs to the exact resource it was issued for, so clients connected before a domain
  // move keep working against their own resource until they reconnect at the current one.
  const { legacyMcpResourceUrl } = config;
  const all =
    legacyMcpResourceUrl && legacyMcpResourceUrl !== resource
      ? [currentGrants, createGrants(legacyMcpResourceUrl)]
      : [currentGrants];
  const isTextingResource = (value: string | undefined) =>
    all.some((grants) => grants.textingResource === value);
  function oauthForResource(requested: unknown) {
    for (const grants of all) {
      if (requested === grants.generalResource) return grants.general;
      if (requested === grants.textingResource) return grants.texting;
    }
    throw new AppError(
      "invalid_request",
      "This authorization server only issues tokens for the nohmi MCP resource.",
    );
  }
  const isTextingGrant = (grant: ReturnType<typeof createOAuthService>) =>
    all.some((grants) => grants.texting === grant);
  return { all, current: currentGrants, isTextingGrant, isTextingResource, oauthForResource };
}
