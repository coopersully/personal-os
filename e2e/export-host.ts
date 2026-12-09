// Static host for the web export in browser acceptance (PERSONAL_OS_E2E_RENDERER=expo-export).
// It answers requests by the static delivery contract in
// apps/web/src/features/public-site/static-output.ts, which models deploy/nginx.conf behind
// deploy/mac-mini/gateway.conf (deploy/check-static-output.mjs checks nginx against it), and
// adds the same-origin API proxy the Vite suite uses.
//
// Deliberate differences from production are listed in docs/engineering/expo-web-migration.md
// ("Export host for browser acceptance"). Update both together.
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  request as proxyRequest,
  type Server,
  type ServerResponse,
} from "node:http";
import { join, resolve, sep } from "node:path";
import {
  immutableCacheControl,
  resolveStaticResponse,
  type StaticEntry,
  securityHeaders,
} from "../apps/web/src/features/public-site/static-output.js";

export { immutableCacheControl };

function apiPath(pathname: string): boolean {
  return (
    pathname === "/v1" ||
    pathname.startsWith("/v1/") ||
    pathname === "/health" ||
    pathname.startsWith("/health/")
  );
}

function proxy(request: IncomingMessage, response: ServerResponse, apiTarget: URL): void {
  const upstream = proxyRequest(
    {
      headers: { ...request.headers, host: apiTarget.host },
      hostname: apiTarget.hostname,
      method: request.method,
      path: request.url,
      port: apiTarget.port,
    },
    (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
      upstreamResponse.pipe(response);
    },
  );
  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  request.pipe(upstream);
}

async function lookup(root: string, decoded: string): Promise<StaticEntry> {
  const candidate = resolve(root, `.${decoded}`);
  if (candidate !== root && !candidate.startsWith(root + sep)) return null;
  const found = await stat(candidate).catch(() => null);
  if (found?.isFile()) return "file";
  // nginx `try_files $uri $uri/` serves a directory's index file.
  if (
    found?.isDirectory() &&
    (await stat(join(candidate, "index.html")).catch(() => null))?.isFile()
  )
    return "directory";
  return null;
}

function notFound(response: ServerResponse): void {
  response.writeHead(404, { ...securityHeaders, "Content-Type": "text/html" });
  response.end("<html><body><h1>404 Not Found</h1></body></html>\n");
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  root: string,
  apiTarget: URL,
): Promise<void> {
  const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
  if (pathname === "/health/live") {
    response.writeHead(200, { ...securityHeaders, "Content-Type": "text/plain" });
    response.end("ok\n");
    return;
  }
  // Production serves the API from its own origin; the harness keeps it same-origin like Vite.
  if (apiPath(pathname)) {
    proxy(request, response, apiTarget);
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { ...securityHeaders, Allow: "GET, HEAD" });
    response.end();
    return;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return notFound(response);
  }
  const entries = new Map<string, StaticEntry>();
  for (const path of [decoded, decoded.endsWith("/") ? decoded : `${decoded}/`]) {
    entries.set(path, await lookup(root, path));
  }
  const answer = resolveStaticResponse(decoded, (path) => entries.get(path) ?? null);
  if (answer.status === 404) return notFound(response);
  if (answer.status === 301) {
    response.writeHead(301, { ...securityHeaders, Location: answer.location });
    response.end();
    return;
  }
  response.writeHead(200, {
    ...securityHeaders,
    "Cache-Control": answer.cacheControl,
    "Content-Type": answer.contentType,
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  createReadStream(join(root, `.${answer.file}`))
    .on("error", () => response.destroy())
    .pipe(response);
}

export async function startExportHost(options: {
  root: string;
  host: string;
  port: number;
  apiTarget: string;
}): Promise<Server> {
  const root = resolve(options.root);
  if (!(await stat(join(root, "index.html")).catch(() => null))?.isFile()) {
    throw new Error(`No Expo web export at ${root}; run the mobile export:web script first.`);
  }
  const apiTarget = new URL(options.apiTarget);
  const server = createServer((request, response) => {
    handle(request, response, root, apiTarget).catch((error: unknown) => {
      process.stderr.write(`export host: ${String(error)}\n`);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(options.port, options.host, done);
  });
  return server;
}
