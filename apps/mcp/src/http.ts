import { hostHeaderValidation } from "@modelcontextprotocol/express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { type AuthInfo, createMcpHandler } from "@modelcontextprotocol/server";
import { ApiClientError, createApiClient } from "@personal-os/api-client";
import { type PersonalOsAgentContext, textingAgentScopes } from "@personal-os/domain";
import express, { type Request, type Response } from "express";
import { createPersonalOsAppLinks, resolveAppBaseUrl } from "./app-links.js";
import {
  createFixedWindowRateLimiter,
  createNewTokenLimiter,
  isAllowedOrigin,
  loadMcpSecurityConfig,
  requestIp,
  tokenFingerprint,
} from "./security.js";
import { createPersonalOsMcpServer } from "./server.js";

const apiUrl = process.env.PERSONAL_OS_API_URL ?? "http://127.0.0.1:8788";
const appBaseUrl = resolveAppBaseUrl(process.env, {
  production: process.env.NODE_ENV === "production",
});
const appLinks = createPersonalOsAppLinks(appBaseUrl, "assistant");
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 8789);
/** One public address of this server, with the resource and authorization server it advertises. */
function publicAddress(url: string, authorizationServerUrl: string) {
  const publicUrl = url.replace(/\/$/, "");
  return {
    authorizationServer: authorizationServerUrl.replace(/\/$/, ""),
    hostname: new URL(publicUrl).hostname,
    resourceMetadataUrl: `${publicUrl}/.well-known/oauth-protected-resource/mcp`,
    resourceUrl: new URL(`${publicUrl}/mcp`),
    textingResource: new URL(`${publicUrl}/mcp/texting`),
  };
}
const currentAddress = publicAddress(
  process.env.MCP_PUBLIC_URL ?? `http://${host}:${port}`,
  process.env.OAUTH_AUTHORIZATION_SERVER_URL ?? process.env.PERSONAL_OS_API_URL ?? apiUrl,
);
// Clients connected before a domain move keep the address their tokens were issued for.
const legacyAddress =
  process.env.LEGACY_MCP_PUBLIC_URL && process.env.LEGACY_OAUTH_AUTHORIZATION_SERVER_URL
    ? publicAddress(
        process.env.LEGACY_MCP_PUBLIC_URL,
        process.env.LEGACY_OAUTH_AUTHORIZATION_SERVER_URL,
      )
    : undefined;
const addressOf = (request: Request) =>
  legacyAddress && request.hostname === legacyAddress.hostname ? legacyAddress : currentAddress;
const security = loadMcpSecurityConfig(process.env);
const rateLimiter = createFixedWindowRateLimiter({
  maxRequests: security.rateLimitMaxRequests,
  windowMs: security.rateLimitWindowMs,
});
const newTokenLimiter = createNewTokenLimiter({
  maxRequests: security.rateLimitMaxRequests,
  windowMs: security.rateLimitWindowMs,
});

type PersonalOsAuthExtra = {
  context: PersonalOsAgentContext;
  resource: URL;
  readOnly: boolean;
  timeZone: string;
};

const handler = createMcpHandler(
  ({ authInfo }) => {
    if (!authInfo) throw new Error("Authenticated MCP context is required.");
    const extra = authInfo.extra as PersonalOsAuthExtra | undefined;
    if (!extra?.context) throw new Error("Validated Personal OS context is required.");
    return createPersonalOsMcpServer({
      api: apiClient(authInfo.token, extra.resource),
      appBaseUrl,
      includeCompatibilityTools: process.env.MCP_INCLUDE_COMPATIBILITY_TOOLS === "true",
      listing: "everyday",
      readOnly: extra.readOnly,
      scopes: new Set(extra.context.access.grantedScopes),
      timeZone: extra.timeZone,
    });
  },
  {
    legacy: "stateless",
    onerror(error) {
      process.stderr.write(`[personal-os-mcp] ${error.name}: ${error.message}\n`);
    },
  },
);
const nodeHandler = toNodeHandler(handler, {
  onerror(error) {
    process.stderr.write(`[personal-os-mcp] adapter ${error.name}: ${error.message}\n`);
  },
});

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "100kb" }));

app.get("/health/live", (_request, response) => response.json({ status: "ok" }));
app.use(
  hostHeaderValidation([
    currentAddress.hostname,
    ...(legacyAddress ? [legacyAddress.hostname] : []),
  ]),
);
const protectedResourceMetadata = (request: Request) => ({
  authorization_servers: [addressOf(request).authorizationServer],
  resource: addressOf(request).resourceUrl.href,
  resource_documentation: appLinks.agentAccess,
  resource_name: "nohmi",
  scopes_supported: [
    "knowledge:read",
    "knowledge:write",
    "tasks:read",
    "tasks:write",
    "tasks:execute",
    "reminders:read",
    "reminders:write",
    "calendar:read",
    "calendar:write",
    "calendar:execute",
    "mail:read",
    "mail:write",
    "mail:execute",
    "goals:read",
    "goals:write",
    "notes:read",
    "notes:write",
    "automations:read",
    "audit:read",
    "finances:read",
    "finances:write",
    "finances:execute",
    "finances:maintain",
    "bookmarks:read",
    "storage:read",
    "storage:write",
    "texting:read",
    "texting:write",
    "texting:execute",
  ],
});
app.get("/.well-known/oauth-protected-resource", (request, response) =>
  response.json(protectedResourceMetadata(request)),
);
app.get("/.well-known/oauth-protected-resource/mcp", (request, response) =>
  response.json(protectedResourceMetadata(request)),
);

app.get("/.well-known/oauth-protected-resource/mcp/texting", (request, response) =>
  response.json({
    ...protectedResourceMetadata(request),
    resource: addressOf(request).textingResource.href,
    resource_name: "nohmi Texting",
    scopes_supported: textingAgentScopes,
  }),
);

for (const path of ["/mcp", "/mcp/readonly", "/mcp/texting"]) {
  app.get(path, methodNotAllowed);
  app.delete(path, methodNotAllowed);
}
app.post("/mcp", (request, response) => serveMcp(request, response, false));
app.post("/mcp/texting", (request, response) => serveMcp(request, response, false, true));
app.post("/mcp/readonly", (request, response) => serveMcp(request, response, true));

const listener = app.listen(port, host, () => {
  process.stderr.write(`Personal OS MCP listening at http://${host}:${port}/mcp\n`);
});

async function serveMcp(
  request: Request,
  response: Response,
  readOnly: boolean,
  texting = false,
): Promise<void> {
  const address = addressOf(request);
  const resource = texting ? address.textingResource : address.resourceUrl;
  const metadata = texting ? `${address.resourceMetadataUrl}/texting` : address.resourceMetadataUrl;
  if (!isAllowedOrigin(request.header("origin"), security.allowedOrigins)) {
    response.status(403).json({
      error: { code: -32_001, message: "This browser origin is not allowed." },
      id: null,
      jsonrpc: "2.0",
    });
    return;
  }

  const token = bearerToken(request);
  if (!token) {
    response.setHeader("www-authenticate", `Bearer resource_metadata="${metadata}"`);
    response.status(401).json({
      error: "A nohmi bearer token is required.",
      id: null,
      jsonrpc: "2.0",
    });
    return;
  }

  const fingerprint = tokenFingerprint(token);
  const source = requestIp(request, security.trustProxy);
  const newToken = newTokenLimiter.check(fingerprint, source);
  const rateLimit = newToken.allowed ? rateLimiter.check(`${fingerprint}:${source}`) : newToken;
  if (!rateLimit.allowed) {
    response.setHeader("retry-after", String(rateLimit.retryAfterSeconds));
    response.status(429).json({
      error: { code: -32_002, message: "Too many MCP requests. Please retry shortly." },
      id: null,
      jsonrpc: "2.0",
    });
    return;
  }

  let context: PersonalOsAgentContext;
  try {
    context = await apiClient(token, resource).getPersonalOsContext({ omitMemory: true });
    newTokenLimiter.accept(fingerprint);
  } catch (error) {
    if (isRefusedCredential(error)) newTokenLimiter.refuse(fingerprint);
    refuseContext(response, error, metadata);
    return;
  }

  try {
    const timeZone = request.header("x-personal-os-timezone") ?? context.time.timezone ?? "UTC";
    const auth: AuthInfo = {
      clientId: "personal-os-mcp-client",
      extra: { context, readOnly, resource, timeZone } satisfies PersonalOsAuthExtra,
      resource,
      scopes: context.access.grantedScopes,
      token,
    };
    (request as Request & { auth?: AuthInfo }).auth = auth;
    await nodeHandler(request, response, request.body);
  } catch (error) {
    process.stderr.write(
      `[personal-os-mcp] request failed: ${error instanceof Error ? error.name : "unknown error"}\n`,
    );
    if (!response.headersSent) {
      response.status(500).json({
        error: { code: -32603, message: "Internal server error" },
        id: null,
        jsonrpc: "2.0",
      });
    }
  }
}

const isRefusedCredential = (error: unknown) =>
  error instanceof ApiClientError && (error.status === 401 || error.status === 403);

/**
 * Only a rejected credential may answer 401: clients treat it as a lost login and drop the
 * connection. An API that is down, busy or restarting is temporary, so the client keeps its token.
 */
function refuseContext(response: Response, error: unknown, metadata: string): void {
  const status = error instanceof ApiClientError ? error.status : undefined;
  if (status === 401 || status === 403) {
    response.setHeader("www-authenticate", `Bearer resource_metadata="${metadata}"`);
    response.status(status).json({
      error: "The nohmi bearer token could not be authorized.",
      id: null,
      jsonrpc: "2.0",
    });
    return;
  }
  process.stderr.write(
    `[personal-os-mcp] context unavailable: ${status ?? (error instanceof Error ? error.name : "unknown error")}\n`,
  );
  response.setHeader("retry-after", "5");
  response.status(status === 429 ? 429 : 503).json({
    error: {
      code: -32_003,
      message: "nohmi is temporarily unavailable. The connection is still valid; retry shortly.",
    },
    id: null,
    jsonrpc: "2.0",
  });
}

function apiClient(token: string, resource: URL) {
  return createApiClient({
    baseUrl: apiUrl,
    headers: {
      "x-personal-os-mcp-key": process.env.MCP_INTERNAL_SECRET ?? "",
      "x-personal-os-mcp-resource": resource.href,
    },
    token,
  });
}

function bearerToken(request: Request): string | null {
  const authorization = request.header("authorization");
  return authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
}

function methodNotAllowed(_request: Request, response: Response): void {
  response.status(405).json({
    error: { code: -32_000, message: "Method not allowed." },
    id: null,
    jsonrpc: "2.0",
  });
}

async function shutdown(): Promise<void> {
  await handler.close();
  listener.close(() => process.exit(0));
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
