import {
  agentAccessLevels,
  agentAccessOptions,
  chosenAccessScopes,
  type OAuthApproval,
  type OAuthAuthorizeRequest,
  oauthApprovalInputSchema,
  oauthAuthorizeRequestSchema,
  packAuthorizeRequest,
  workspaceScopes,
} from "@personal-os/domain";
import type { Hono } from "hono";
import { z } from "zod";
import { getAccountEntitlements } from "../auth/account-entitlements.js";
import { findReturningConnection } from "../auth/connection-access-service.js";
import type { createResourceGrants } from "../auth/oauth-resource-grants.js";
import {
  type OAuthTokenError,
  oauthTokenError,
  readOAuthTokenForm,
} from "../auth/oauth-token-error.js";
import { AppError } from "../errors.js";
import type { AppDependencies, AppEnv } from "../types.js";
import { parseBody } from "./support.js";

type ResourceGrants = ReturnType<typeof createResourceGrants>;
type OAuthGrant = ReturnType<ResourceGrants["oauthForResource"]>;

const oauthRegisterSchema = z.object({
  client_name: z.string().trim().min(1).max(120),
  redirect_uris: z.array(z.url().max(2_048)).min(1).max(20),
});

/** The addresses an agent's own client calls: discovery, registration and tokens. No sign-in. */
export function registerOAuthRoutes({
  app,
  config,
  grants,
}: {
  app: Hono<AppEnv>;
  config: AppDependencies["config"];
  grants: ResourceGrants;
}) {
  app.get("/.well-known/oauth-authorization-server", (context) => {
    // Discovery requires the issuer to match the origin it was read from. The endpoints are the
    // current ones, where the person's browser session lives.
    const { apiBaseUrl, legacyApiBaseUrl } = config;
    const legacy =
      legacyApiBaseUrl !== undefined &&
      new URL(context.req.url).host === new URL(legacyApiBaseUrl).host;
    return context.json({
      authorization_endpoint: `${apiBaseUrl}/oauth/authorize`,
      code_challenge_methods_supported: ["S256"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      issuer: legacy ? legacyApiBaseUrl : apiBaseUrl,
      registration_endpoint: `${apiBaseUrl}/oauth/register`,
      response_types_supported: ["code"],
      token_endpoint: `${apiBaseUrl}/oauth/token`,
    });
  });
  app.post("/oauth/register", async (context) => {
    const input = await parseBody(context, oauthRegisterSchema);
    return context.json(
      await grants.current.general.registerClient(input.client_name, input.redirect_uris),
      201,
    );
  });
  // The app's own page asks for approval, so its sign-in works for a person who is signed out.
  app.get("/oauth/authorize", async (context) => {
    const query = oauthAuthorizeRequestSchema.parse(context.req.query());
    const grant = grants.oauthForResource(query.resource);
    await grant.getAuthorizationClient(query.client_id, query.redirect_uri);
    try {
      grant.parseScopes(query.scope);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return context.redirect(oauthReturnUrl(query, "error", "invalid_scope"));
    }
    const approval = new URL("/connect", config.appBaseUrl);
    approval.searchParams.set("request", packAuthorizeRequest(query));
    return context.redirect(approval.href);
  });
  app.post("/oauth/token", async (context) => {
    context.header("Cache-Control", "no-store");
    try {
      const field = await readOAuthTokenForm(context.req);
      const grantType = field("grant_type");
      if (grantType !== "authorization_code" && grantType !== "refresh_token")
        return context.json(
          {
            error: "unsupported_grant_type",
            error_description: "Unsupported OAuth grant type.",
          } satisfies OAuthTokenError,
          400,
        );
      const target = field("resource");
      const grant = grants.oauthForResource(target);
      return context.json(
        grantType === "authorization_code"
          ? await grant.exchangeCode({
              clientId: field("client_id"),
              code: field("code"),
              codeVerifier: field("code_verifier"),
              redirectUri: field("redirect_uri"),
              resource: target,
            })
          : await grant.refresh({
              clientId: field("client_id"),
              refreshToken: field("refresh_token"),
              resource: target,
            }),
      );
    } catch (error) {
      const refusal = oauthTokenError(error);
      if (!refusal) throw error;
      return context.json(refusal, 400);
    }
  });
}

/** What a signed-in person approves, and the clients they have approved. */
export function registerOAuthApprovalRoutes({
  app,
  db,
  grants,
}: {
  app: Hono<AppEnv>;
  db: AppDependencies["db"];
  grants: ResourceGrants;
}) {
  /** What this account can grant of what the client asked for; the approval page shows the same. */
  const grantableScopes = async (
    grant: OAuthGrant,
    userId: string,
    requested: string | undefined,
  ) => {
    const scopes = grant.parseScopes(requested);
    const granted = workspaceScopes(
      scopes,
      (await getAccountEntitlements(db, userId))?.workspaces ?? [],
    );
    // The texting connector works only with its exact scope set.
    return grants.isTextingGrant(grant) && granted.length !== scopes.length ? [] : granted;
  };
  /** Either address of the same connector counts, so a move to a new domain keeps the agent. */
  const earlierConnection = (grant: OAuthGrant, userId: string, request: OAuthAuthorizeRequest) =>
    findReturningConnection(db, {
      userId,
      clientId: request.client_id,
      redirectUri: request.redirect_uri,
      resources: grants.all.map((each) =>
        grants.isTextingGrant(grant) ? each.textingResource : each.generalResource,
      ),
    });
  app.get("/v1/oauth/approval", async (context) => {
    const request = oauthAuthorizeRequestSchema.parse(context.req.query());
    const { userId } = context.get("principal");
    const grant = grants.oauthForResource(request.resource);
    const client = await grant.getAuthorizationClient(request.client_id, request.redirect_uri);
    const [scopes, earlier] = await Promise.all([
      grantableScopes(grant, userId, request.scope),
      earlierConnection(grant, userId, request),
    ]);
    return context.json({
      approval: {
        clientName: client.name,
        returnsTo: new URL(request.redirect_uri).host,
        cancelUrl: oauthReturnUrl(request, "error", "access_denied"),
        options: agentAccessOptions(scopes),
        allOrNothing: grants.isTextingGrant(grant),
        earlier: earlier && {
          connectionId: earlier.connectionId,
          lastUsedAt: earlier.lastUsedAt,
          access: agentAccessLevels(earlier.scopes),
        },
      } satisfies OAuthApproval,
    });
  });
  app.post("/v1/oauth/approval", async (context) => {
    const { request, access, account, sameAs } = await parseBody(context, oauthApprovalInputSchema);
    const { userId } = context.get("principal");
    // Another tab can sign in as someone else while this page still shows the first account.
    if (account !== userId)
      throw new AppError("forbidden", "Your account changed. Reload this page and try again.");
    const grant = grants.oauthForResource(request.resource);
    const requested = await grantableScopes(grant, userId, request.scope);
    if (!requested.length)
      throw new AppError("forbidden", "This account cannot grant the requested access.");
    const scopes = chosenAccessScopes(requested, access);
    if (!scopes.length)
      throw new AppError("invalid_request", "Choose at least one thing this app can read.");
    if (grants.isTextingGrant(grant) && scopes.length !== requested.length)
      throw new AppError("invalid_request", "Texting needs all of its access to work.");
    if (
      sameAs !== undefined &&
      (await earlierConnection(grant, userId, request))?.connectionId !== sameAs
    )
      throw new AppError("invalid_request", "That earlier connection changed. Reload this page.");
    const code = await grant.authorize({
      clientId: request.client_id,
      codeChallenge: request.code_challenge,
      redirectUri: request.redirect_uri,
      sameAs,
      scopes,
      sessionId: context.get("principal").sessionId,
      userId,
    });
    return context.json({ redirectTo: oauthReturnUrl(request, "code", code) });
  });
  app.get("/v1/oauth/clients", async (context) => {
    const owner = context.get("principal").userId;
    const [general, texting] = await Promise.all([
      grants.current.general.listAuthorizedClients(
        owner,
        grants.all.map((each) => each.generalResource),
      ),
      grants.current.texting.listAuthorizedClients(
        owner,
        grants.all.map((each) => each.textingResource),
      ),
    ]);
    return context.json({
      clients: [
        ...general,
        ...texting.map((client) => ({
          ...client,
          id: `texting:${client.id}`,
          name: `${client.name} · nohmi Texting`,
        })),
      ],
    });
  });
  app.delete("/v1/oauth/clients/:id", async (context) => {
    const id = context.req.param("id");
    const dedicated = id.startsWith("texting:");
    for (const each of grants.all) {
      await (dedicated ? each.texting : each.general).revokeAuthorizedClient(
        context.get("principal").userId,
        dedicated ? id.slice("texting:".length) : id,
      );
    }
    return context.body(null, 204);
  });
}

/** The app's own return address, with the answer to its sign-in request. */
function oauthReturnUrl(request: OAuthAuthorizeRequest, key: "code" | "error", value: string) {
  const url = new URL(request.redirect_uri);
  url.searchParams.set(key, value);
  if (request.state) url.searchParams.set("state", request.state);
  return url.href;
}
