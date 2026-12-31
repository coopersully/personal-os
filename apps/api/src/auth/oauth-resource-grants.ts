import { randomUUID } from "node:crypto";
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
  const createGrants = (general: string) => ({
    service: createOAuthService({
      db,
      now,
      onConnectionEnded: oauthConnectionEnded,
      resource: general,
    }),
    resource: general,
  });
  const currentGrants = createGrants(resource);
  // A grant belongs to the exact resource it was issued for, so clients connected before a domain
  // move keep working against their own resource until they reconnect at the current one.
  const { legacyMcpResourceUrl } = config;
  const all =
    legacyMcpResourceUrl && legacyMcpResourceUrl !== resource
      ? [currentGrants, createGrants(legacyMcpResourceUrl)]
      : [currentGrants];
  function oauthForResource(requested: unknown) {
    for (const grants of all) {
      if (requested === grants.resource) return grants.service;
    }
    throw new AppError(
      "invalid_request",
      "This authorization server only issues tokens for the nohmi MCP resource.",
    );
  }
  return { all, current: currentGrants, oauthForResource };
}
