import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const execute = promisify(execFile);

test("production nginx keeps public directory redirects on the visitor's HTTPS origin", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "nohmi-public-nginx-"));
  // The production nginx worker runs as an unprivileged container user.
  chmodSync(directory, 0o755);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const paths = [
    "about",
    "manifesto",
    "docs",
    "docs/guide",
    "docs/research/calm-technology",
    "privacy",
    "terms",
    "data-use",
    "sms",
    "support",
    ...["today", "mail", "tasks", "calendar", "finances", "agents"].map((slug) => `docs/${slug}`),
  ];
  writeFileSync(join(directory, "index.html"), "<h1>Product landing</h1>");
  for (const path of paths) {
    mkdirSync(join(directory, path), { recursive: true });
    writeFileSync(join(directory, path, "index.html"), `<h1>${path}</h1>`);
  }
  // The built web app carries the association file; nginx must serve it as JSON, unredirected.
  const association = readFileSync(
    new URL("../../apps/web/public/.well-known/apple-app-site-association", import.meta.url),
    "utf8",
  );
  mkdirSync(join(directory, ".well-known"));
  writeFileSync(join(directory, ".well-known/apple-app-site-association"), association);
  const dockerfile = readFileSync(new URL("../../Dockerfile", import.meta.url), "utf8");
  const image = dockerfile.match(/^FROM (\S+) AS web$/m)?.[1];
  assert.ok(image, "Use the same nginx image as the production web container");
  const { stdout } = await execute("docker", [
    "run",
    "--detach",
    "--read-only",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,size=64m",
    "--publish",
    "127.0.0.1::8080",
    "--volume",
    `${directory}:/usr/share/nginx/html:ro`,
    "--volume",
    `${new URL("../nginx.conf", import.meta.url).pathname}:/etc/nginx/conf.d/default.conf:ro`,
    image,
  ]);
  const container = stdout.trim();
  t.after(async () => {
    await execute("docker", ["rm", "--force", container]);
  });
  let origin;
  const request = (path) =>
    fetch(`${origin}${path}`, {
      redirect: "manual",
      headers: { Host: "nohmi.xyz", "X-Forwarded-Proto": "https" },
      signal: AbortSignal.timeout(2000),
    });
  let lastFailure;
  try {
    const { stdout: port } = await execute("docker", ["port", container, "8080/tcp"]);
    assert.ok(port.trim(), "Docker did not publish the nginx port");
    origin = `http://${port.trim()}`;
    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        const response = await request("/health/live");
        if (response.ok) {
          lastFailure = undefined;
          break;
        }
        lastFailure = `HTTP ${response.status}`;
      } catch (error) {
        lastFailure = String(error.cause ?? error);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } catch (error) {
    lastFailure = error.message;
  }
  if (lastFailure) {
    const diagnostic = async (args) => {
      try {
        const { stdout, stderr } = await execute("docker", [...args, container]);
        return (stdout + stderr).trim();
      } catch (error) {
        return error.message;
      }
    };
    const state = await diagnostic(["inspect", "--format", "{{json .State}}"]);
    const logs = await diagnostic(["logs", "--tail", "20"]);
    assert.fail(
      `nginx readiness failed: ${lastFailure}\nContainer state: ${state}\nRecent logs:\n${logs}`,
    );
  }
  const served = await request("/.well-known/apple-app-site-association");
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("content-type"), "application/json");
  assert.deepEqual(await served.json(), JSON.parse(association));
  // A missing association file is a 404, never the app shell: iOS must not parse HTML.
  rmSync(join(directory, ".well-known"), { recursive: true });
  assert.equal((await request("/.well-known/apple-app-site-association")).status, 404);
  for (const path of paths) {
    const response = await request(`/${path}?source=policy`);
    assert.equal(response.status, 301);
    const location = response.headers.get("location");
    assert.equal(location, `/${path}/?source=policy`);
    const publicDestination = new URL(location, "https://nohmi.xyz");
    assert.equal(publicDestination.origin, "https://nohmi.xyz");
    const document = await request(publicDestination.pathname + publicDestination.search);
    assert.equal(document.status, 200);
    assert.equal(await document.text(), `<h1>${path}</h1>`);
  }
});

test("the gateway sends people to the current site and keeps connected clients working", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "nohmi-gateway-"));
  chmodSync(directory, 0o755);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const gateway = readFileSync(new URL("./gateway.conf", import.meta.url), "utf8");
  assert.ok(gateway.includes("listen 172.30.253.2:8080;"));
  const configuration = join(directory, "gateway.conf");
  // Nothing listens on the discard port, so a request the gateway passes on answers 502 at once.
  writeFileSync(
    configuration,
    gateway
      .replace("listen 172.30.253.2:8080;", "listen 8080;")
      .replaceAll(/http:\/\/(?:web|api|mcp):\d+/g, "http://127.0.0.1:9"),
  );
  chmodSync(configuration, 0o444);
  const dockerfile = readFileSync(new URL("../../Dockerfile", import.meta.url), "utf8");
  const { stdout } = await execute("docker", [
    "run",
    "--detach",
    "--read-only",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,size=64m",
    "--publish",
    "127.0.0.1::8080",
    "--volume",
    `${configuration}:/etc/nginx/conf.d/default.conf:ro`,
    dockerfile.match(/^FROM (\S+) AS web$/m)[1],
  ]);
  const container = stdout.trim();
  t.after(() => execute("docker", ["rm", "--force", container]));
  const { stdout: port } = await execute("docker", ["port", container, "8080/tcp"]);
  // Node's fetch refuses to set Host, so ask with the plain HTTP client.
  const ask = (host, path) =>
    new Promise((resolve, reject) => {
      get(`http://${port.trim()}${path}`, { headers: { Host: host }, timeout: 10_000 }, (reply) => {
        reply.resume();
        resolve([reply.statusCode, reply.headers.location]);
      }).on("error", reject);
    });
  for (let attempt = 0; ; attempt++) {
    try {
      await ask("unknown.example.test", "/");
      break;
    } catch (error) {
      if (attempt === 50) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.deepEqual(await ask("unknown.example.test", "/"), [404, undefined]);
  for (const [host, path, status, location] of [
    ["nohmi.coopersully.me", "/", 308, "https://nohmi.xyz/"],
    ["nohmi.coopersully.me", "/mail?thread=a%2Fb", 308, "https://nohmi.xyz/mail?thread=a%2Fb"],
    ["www.nohmi.xyz", "/about/", 308, "https://nohmi.xyz/about/"],
    [
      "nohmi-api.coopersully.me",
      "/v1/connectors/google/callback?code=a&state=b",
      307,
      "https://api.nohmi.xyz/v1/connectors/google/callback?code=a&state=b",
    ],
    [
      "nohmi-api.coopersully.me",
      "/oauth/authorize?client_id=a",
      307,
      "https://api.nohmi.xyz/oauth/authorize?client_id=a",
    ],
  ])
    assert.deepEqual(await ask(host, path), [status, location], `${host}${path}`);
  for (const [host, path] of [
    ["nohmi.xyz", "/"],
    ["api.nohmi.xyz", "/oauth/authorize"],
    ["mcp.nohmi.xyz", "/mcp"],
    ["nohmi.coopersully.me", "/.well-known/apple-app-site-association"],
    ["nohmi.coopersully.me", "/sw.js"],
    ["nohmi-api.coopersully.me", "/v1/me"],
    ["nohmi-api.coopersully.me", "/oauth/token"],
    ["nohmi-mcp.coopersully.me", "/mcp"],
  ])
    assert.equal((await ask(host, path))[0], 502, `${host}${path}`);
});
