// Serves a web output with deploy/nginx.conf in the production nginx image and checks every
// route and file in its /static-output.json (written by the public site generator from
// apps/web/src/features/public-site/static-output.ts) against what nginx actually answers.
//
//   node deploy/check-static-output.mjs <output-dir>
//
// Requires Docker. Fails when the manifest still lists production gaps, when a response
// differs in status, type, cache policy, redirect target or bytes, or when a security header
// is missing from any response, error responses included.
import { execFile } from "node:child_process";
import { chmodSync, existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);
const repository = resolve(fileURLToPath(new URL("..", import.meta.url)));

/** Requests checked on every output in addition to the manifest's own routes. */
export const extraProbes = [
  // The worker scripts: NOH-160 ships a retiring /sw.js indefinitely beside /expo-sw.js and
  // /register-pwa.js. Each is JavaScript that revalidates on every request, and a missing one
  // is a 404, never the HTML shell a browser would try to install as a worker.
  "/sw.js",
  "/expo-sw.js",
  "/register-pwa.js",
  "/.well-known/missing.json",
  "/unknown-asset.css",
  "/settings/security",
];

/** The production web image, read from the Dockerfile's `web` stage. */
export function webImage(dockerfile = readFileSync(join(repository, "Dockerfile"), "utf8")) {
  const image = dockerfile.match(/^FROM (\S+) AS web$/m)?.[1];
  if (!image) throw new Error("The Dockerfile has no `FROM <image> AS web` stage.");
  return image;
}

/** The contract's answer for a probe that the manifest does not list. */
export function expectedProbe(path, present) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const hasExtension = name.lastIndexOf(".") > 0;
  if (present.has(path)) {
    const immutable = /^\/(?:_expo|assets|skills)\//.test(path);
    return {
      status: 200,
      file: path,
      ...(path.endsWith(".js") ? { contentType: "application/javascript" } : {}),
      cacheControl: immutable ? "public, max-age=31536000, immutable" : "no-cache",
    };
  }
  if (path.startsWith("/.well-known/") || hasExtension) return { status: 404 };
  return { status: 200, file: "/index.html", cacheControl: "no-cache", shell: true };
}

/**
 * Compares one observed response with the contract. Returns the list of differences; empty
 * means the response conforms.
 */
export function compareResponse(path, expected, actual, headers, readFile) {
  const problems = [];
  // Clearing site storage would wipe queued mail sends and edit recovery in the app.
  if (actual.headers["clear-site-data"] !== undefined)
    problems.push(`${path}: sends Clear-Site-Data ${actual.headers["clear-site-data"]}`);
  for (const [name, value] of Object.entries(headers)) {
    if (actual.headers[name.toLowerCase()] !== value)
      problems.push(`${path}: ${name} is ${actual.headers[name.toLowerCase()] ?? "missing"}`);
  }
  if (actual.status !== expected.status) {
    problems.push(`${path}: status ${actual.status}, expected ${expected.status}`);
    return problems;
  }
  if (expected.status === 301) {
    if (actual.headers.location !== expected.location)
      problems.push(`${path}: Location ${actual.headers.location}, expected ${expected.location}`);
    return problems;
  }
  if (expected.status === 404) {
    if (actual.headers["cache-control"]?.includes("immutable"))
      problems.push(`${path}: a 404 must not be cached as immutable`);
    return problems;
  }
  if (expected.contentType !== undefined && actual.headers["content-type"] !== expected.contentType)
    problems.push(
      `${path}: Content-Type ${actual.headers["content-type"]}, expected ${expected.contentType}`,
    );
  if (actual.headers["cache-control"] !== expected.cacheControl)
    problems.push(
      `${path}: Cache-Control ${actual.headers["cache-control"]}, expected ${expected.cacheControl}`,
    );
  if (!actual.body.equals(readFile(expected.file)))
    problems.push(`${path}: body differs from ${expected.file}`);
  return problems;
}

function encodePath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function observe(origin, path) {
  const response = await fetch(`${origin}${encodePath(path)}`, {
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: Buffer.from(await response.arrayBuffer()),
  };
}

async function startNginx(root, config, image) {
  // The production nginx worker runs as an unprivileged container user.
  chmodSync(root, statSync(root).mode | 0o755);
  const { stdout } = await execute("docker", [
    "run",
    "--detach",
    "--rm",
    "--read-only",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,size=64m",
    "--publish",
    "127.0.0.1::8080",
    "--volume",
    `${root}:/usr/share/nginx/html:ro`,
    "--volume",
    `${config}:/etc/nginx/conf.d/default.conf:ro`,
    image,
  ]);
  const container = stdout.trim();
  const stop = () => execute("docker", ["rm", "--force", container]).catch(() => {});
  try {
    const { stdout: port } = await execute("docker", ["port", container, "8080/tcp"]);
    const origin = `http://${port.trim().split("\n")[0]}`;
    for (let attempt = 0; attempt < 100; attempt++) {
      const ready = await fetch(`${origin}/health/live`).then(
        (response) => response.ok,
        () => false,
      );
      if (ready) return { origin, stop };
      await new Promise((done) => setTimeout(done, 100));
    }
    const { stdout: logs, stderr } = await execute("docker", ["logs", container]).catch(
      (error) => ({ stdout: "", stderr: error.message }),
    );
    throw new Error(`nginx did not become ready:\n${logs}${stderr}`);
  } catch (error) {
    await stop();
    throw error;
  }
}

/** Checks an output directory; resolves to the list of problems found. */
export async function checkStaticOutput(
  directory,
  { config = join(repository, "deploy/nginx.conf"), image = webImage() } = {},
) {
  const root = resolve(directory);
  const manifestPath = join(root, "static-output.json");
  if (!existsSync(manifestPath)) return [`${manifestPath} is missing`];
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const problems = manifest.productionGaps.map((gap) => `production gap still listed: ${gap}`);
  const readFile = (path) => readFileSync(join(root, `.${path}`));
  const present = new Set(manifest.files.map((file) => file.path));
  const { origin, stop } = await startNginx(root, resolve(config), image);
  try {
    for (const file of manifest.files) {
      // The manifest describes itself before it is written; its own bytes are not listed.
      if (file.path === "/static-output.json") continue;
      const expected = {
        status: 200,
        file: file.path,
        contentType: file.contentType,
        cacheControl: file.cacheControl,
      };
      problems.push(
        ...compareResponse(
          file.path,
          expected,
          await observe(origin, file.path),
          manifest.headers,
          readFile,
        ),
      );
    }
    for (const { path, expect } of manifest.routes) {
      problems.push(
        ...compareResponse(path, expect, await observe(origin, path), manifest.headers, readFile),
      );
    }
    for (const path of extraProbes) {
      problems.push(
        ...compareResponse(
          path,
          expectedProbe(path, present),
          await observe(origin, path),
          manifest.headers,
          readFile,
        ),
      );
    }
  } finally {
    await stop();
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = process.argv[2];
  if (!directory) {
    console.error("Usage: node deploy/check-static-output.mjs <output-dir>");
    process.exit(2);
  }
  const problems = await checkStaticOutput(directory);
  if (problems.length) {
    console.error(`${problems.length} static delivery problem(s):\n${problems.join("\n")}`);
    process.exit(1);
  }
  console.log(`nginx serves ${directory} as its static-output.json describes.`);
}
