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
    "home-screen",
    "open/mail",
    ...["today", "mail", "tasks", "calendar", "finances", "agents"].map((slug) => `docs/${slug}`),
  ];
  writeFileSync(join(directory, "index.html"), "app shell");
  mkdirSync(join(directory, "welcome"));
  writeFileSync(join(directory, "welcome/index.html"), "landing");
  writeFileSync(join(directory, "sw.js"), "retire");
  writeFileSync(join(directory, "expo-sw.js"), "app worker");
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
  // The two public names: the site at nohmi.xyz and the app at app.nohmi.xyz.
  const site = "https://nohmi.xyz";
  const app = "https://app.nohmi.xyz";
  const finish = "/settings/connections/finish";
  const answer = (host, path) =>
    new Promise((resolve, reject) => {
      // Node's fetch refuses to set Host, so ask with the plain HTTP client.
      get(`${origin}${path}`, { headers: { Host: host }, timeout: 10_000 }, (reply) => {
        let body = "";
        reply.on("data", (chunk) => {
          body += chunk;
        });
        reply.on("end", () =>
          resolve([
            reply.statusCode === 200 ? body : `${reply.statusCode} ${reply.headers.location ?? ""}`,
            reply.headers["x-robots-tag"],
          ]),
        );
      }).on("error", reject);
    });
  for (const [host, path, expected] of [
    ["nohmi.xyz", "/", "landing"],
    ["nohmi.xyz", "/?utm_source=a", "landing"],
    ["nohmi.xyz", "/?verifyEmail=a%2Fb", `302 ${app}/?verifyEmail=a%2Fb`],
    ["nohmi.xyz", "/?a=1&resetPassword=b", `302 ${app}/?a=1&resetPassword=b`],
    ["nohmi.xyz", "/welcome/", `302 ${site}/`],
    ["nohmi.xyz", "/docs/", "<h1>docs</h1>"],
    ["nohmi.xyz", "/open/mail/", "<h1>open/mail</h1>"],
    ["nohmi.xyz", "/open/mail/?add", "<h1>open/mail</h1>"],
    ["nohmi.xyz", "/mail", `302 ${app}/mail`],
    ["nohmi.xyz", "/login", `302 ${app}/login`],
    ["nohmi.xyz", "/mail?thread=a%2Fb", `302 ${app}/mail?thread=a%2Fb`],
    ["nohmi.xyz", "/settings/security", `302 ${app}/settings/security`],
    ["nohmi.xyz", `${finish}?code=a`, `302 ${app}${finish}?code=a`],
    ["nohmi.xyz", "/missing.png", "404 "],
    ["nohmi.xyz", "/expo-sw.js", "retire"],
    ["nohmi.xyz", "/sw.js", "retire"],
    ["nohmi.coopersully.me", "/expo-sw.js", "retire"],
    ["app.nohmi.xyz", "/", "app shell"],
    ["app.nohmi.xyz", `${finish}?code=a`, "app shell"],
    ["app.nohmi.xyz", "/?verifyEmail=a", "app shell"],
    ["app.nohmi.xyz", "/mail?thread=a", "app shell"],
    ["app.nohmi.xyz", "/welcome/", `302 ${site}/`],
    ["app.nohmi.xyz", "/docs/guide/?a=b", `302 ${site}/docs/guide/?a=b`],
    ["app.nohmi.xyz", "/home-screen/", `302 ${site}/home-screen/`],
    ["app.nohmi.xyz", "/open/mail/", `302 ${site}/open/mail/`],
    ["app.nohmi.xyz", "/privacy", `302 ${site}/privacy`],
    ["app.nohmi.xyz", "/expo-sw.js", "app worker"],
    ["app.nohmi.xyz", "/sw.js", "retire"],
    ["app.nohmi.xyz", "/missing.png", "404 "],
    ["localhost", "/", "app shell"],
    ["localhost", "/welcome/", "landing"],
    ["localhost", "/docs/", "<h1>docs</h1>"],
    ["localhost", "/login", "app shell"],
  ])
    assert.deepEqual(
      await answer(host, path),
      [expected, host === "app.nohmi.xyz" ? "noindex" : undefined],
      `${host}${path}`,
    );
  // Every other request is logged, but not the one address that carries a provider's answer.
  const { stdout: log } = await execute("docker", ["logs", container]);
  assert.match(log, /GET \/mail\?thread=a /);
  assert.ok(!log.includes(finish));
  for (const host of ["nohmi.xyz", "app.nohmi.xyz"])
    assert.deepEqual(
      JSON.parse((await answer(host, "/.well-known/apple-app-site-association"))[0]),
      JSON.parse(association),
    );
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
    ["nohmi.coopersully.me", "/", 302, "https://app.nohmi.xyz/"],
    ["nohmi.coopersully.me", "/mail?thread=a%2Fb", 302, "https://app.nohmi.xyz/mail?thread=a%2Fb"],
    ["www.nohmi.xyz", "/about/", 302, "https://nohmi.xyz/about/"],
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
    ["app.nohmi.xyz", "/"],
    ["api.nohmi.xyz", "/oauth/authorize"],
    ["mcp.nohmi.xyz", "/mcp"],
    ["nohmi.coopersully.me", "/.well-known/apple-app-site-association"],
    ["nohmi.coopersully.me", "/sw.js"],
    ["nohmi-api.coopersully.me", "/v1/me"],
    ["nohmi-api.coopersully.me", "/v1/connectors/google/callback"],
    ["nohmi-api.coopersully.me", "/v1/x-bookmarks/callback"],
    ["nohmi-api.coopersully.me", "/oauth/token"],
    ["nohmi-mcp.coopersully.me", "/mcp"],
  ])
    assert.equal((await ask(host, path))[0], 502, `${host}${path}`);
});
