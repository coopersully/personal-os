// Static host for the Expo web export in browser acceptance (PERSONAL_OS_E2E_RENDERER=expo-export).
// It reproduces the response rules of the production web container (deploy/nginx.conf behind
// deploy/mac-mini/gateway.conf) and adds the same-origin API proxy the Vite suite uses.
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
import { extname, join, resolve, sep } from "node:path";

// Subset of /etc/nginx/mime.types in nginxinc/nginx-unprivileged:1.29-alpine. Anything else is
// nginx's default_type, application/octet-stream (including .webmanifest, .ttf and .map).
const nginxMimeTypes: Record<string, string> = {
  ".css": "text/css",
  ".gif": "image/gif",
  ".htm": "text/html",
  ".html": "text/html",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "application/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xml": "text/xml",
};

export const immutableCacheControl = "public, max-age=31536000, immutable";

// nginx's `add_header` in a location replaces the server-level list, so the web container's own
// security headers never reach the browser. The gateway adds these two to every response.
const gatewayHeaders = {
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

// /assets/ and /skills/ are the production immutable locations. /_expo/ holds Metro's
// content-hashed bundles; production nginx has no such location yet, so it must be added
// before the export ships (it would otherwise fall back to index.html).
const immutablePrefixes = ["/_expo/", "/assets/", "/skills/"];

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

async function file(root: string, pathname: string): Promise<string | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const candidate = resolve(root, `.${decoded}`);
  if (candidate !== root && !candidate.startsWith(root + sep)) return null;
  const found = await stat(candidate).catch(() => null);
  if (found?.isFile()) return candidate;
  // nginx `try_files $uri $uri/` serves a directory's index file.
  if (found?.isDirectory()) {
    const index = join(candidate, "index.html");
    if ((await stat(index).catch(() => null))?.isFile()) return index;
  }
  return null;
}

function send(
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
  headers: Record<string, string>,
  contentType = nginxMimeTypes[extname(path)] ?? "application/octet-stream",
): void {
  response.writeHead(200, { ...gatewayHeaders, ...headers, "Content-Type": contentType });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  createReadStream(path)
    .on("error", () => response.destroy())
    .pipe(response);
}

function notFound(response: ServerResponse): void {
  response.writeHead(404, { ...gatewayHeaders, "Content-Type": "text/html" });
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
    response.writeHead(200, { ...gatewayHeaders, "Content-Type": "text/plain" });
    response.end("ok\n");
    return;
  }
  // Production serves the API from its own origin; the harness keeps it same-origin like Vite.
  if (apiPath(pathname)) {
    proxy(request, response, apiTarget);
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { ...gatewayHeaders, Allow: "GET, HEAD" });
    response.end();
    return;
  }
  if (pathname === "/.well-known/apple-app-site-association") {
    const found = await file(root, pathname);
    if (!found) return notFound(response);
    return send(request, response, found, { "Cache-Control": "no-cache" }, "application/json");
  }
  if (immutablePrefixes.some((prefix) => pathname.startsWith(prefix))) {
    const found = await file(root, pathname);
    if (!found) return notFound(response);
    return send(request, response, found, { "Cache-Control": immutableCacheControl });
  }
  // `try_files $uri $uri/ /index.html`: unknown paths, including extensioned ones, get the shell.
  const found = (await file(root, pathname)) ?? join(root, "index.html");
  send(request, response, found, { "Cache-Control": "no-cache" });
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
