import {
  chmodSync,
  closeSync,
  fsyncSync,
  ftruncateSync,
  openSync,
  readFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { composeModel } from "./compose.mjs";
import { writePrivate } from "./safety.mjs";

const names = ["api", "mcp", "web"];
const gateway = "nohmi-production-gateway-1";
const original = readFileSync(new URL("./gateway.conf", import.meta.url), "utf8");
export const temporaryRoute = original.replace(/http:\/\/(api|mcp|web):/g, "http://$1next:");

export function bridgeModel(config) {
  const { services } = composeModel(config);
  const copies = {};
  const networks = {};
  for (const name of names) {
    const service = services[name];
    delete service.depends_on;
    for (const network of service.networks)
      networks[network] = { external: true, name: `nohmi-production_${network}` };
    copies[`${name}next`] = service;
  }
  copies.apinext.environment = { NOHMI_HTTP_ONLY: "1" };
  copies.mcpnext.environment = { PERSONAL_OS_API_URL: "http://apinext:8787" };
  copies.mcpnext.depends_on = { apinext: { condition: "service_healthy" } };
  return { name: "nohmi-handoff", services: copies, networks };
}

function bridge(runtime, args) {
  return runtime.docker(
    [
      "compose",
      "--project-name",
      "nohmi-handoff",
      "--project-directory",
      runtime.root,
      "--env-file",
      "/dev/null",
      "-f",
      join(runtime.root, "handoff.json"),
      ...args,
    ],
    { timeout: 300000 },
  );
}

async function probe(runtime, suffix) {
  for (const [name, path] of [
    ["api", "8787/health/ready"],
    ["mcp", "8788/health/live"],
    ["web", "8080/"],
  ])
    await runtime.docker([
      "exec",
      gateway,
      "wget",
      "-T",
      "8",
      "-qO",
      "/dev/null",
      `http://${name}${suffix}:${path}`,
    ]);
}

export async function warm(runtime, next) {
  const role = await runtime.docker([
    "image",
    "inspect",
    next.images.api,
    "--format",
    '{{index .Config.Labels "org.nohmi.http-only"}}',
  ]);
  if (
    role !== "1" ||
    (await runtime.docker([
      "ps",
      "-aq",
      "--filter",
      "label=com.docker.compose.project=nohmi-handoff",
    ]))
  )
    throw new Error("Check request-only support and any previous handoff.");
  writePrivate(join(runtime.root, "handoff.json"), JSON.stringify(bridgeModel(next)));
  await bridge(runtime, ["up", "-d", "--wait", "--wait-timeout", "150"]);
  await probe(runtime, "next");
}

export async function retire(runtime) {
  await bridge(runtime, ["down", "--timeout", "120"]);
}

async function workers(runtime, timeout) {
  const ps = await runtime.docker(["exec", gateway, "ps", "-o", "pid,args"], { timeout });
  return [...ps.matchAll(/^[ \t]*(\d+) nginx: worker process([^\r\n]*)/gm)].map(
    ([, pid, status]) => ({ pid, status: status.trim() }),
  );
}

// The gateway bind mount follows an inode. Rename would leave Nginx reading the old file.
function overwrite(path, text) {
  const data = Buffer.from(text);
  const fd = openSync(path, "r+");
  try {
    if (writeSync(fd, data, 0, data.length, 0) !== data.length)
      throw new Error("Short gateway write");
    ftruncateSync(fd, data.length);

    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export async function route(runtime, temporary) {
  const path = join(runtime.root, "gateway.conf");
  const before = temporary ? original : temporaryRoute;
  const after = temporary ? temporaryRoute : original;
  if (readFileSync(path, "utf8") !== before || before === after)
    throw new Error("Unexpected gateway state");
  const old = (await workers(runtime)).map(({ pid }) => pid);
  if (!old.length) throw new Error("No active workers");

  function write(text) {
    chmodSync(path, 0o600);
    try {
      overwrite(path, text);
    } finally {
      chmodSync(path, 0o444);
    }
  }
  try {
    write(after);
    const mounted = await runtime.docker([
      "exec",
      gateway,
      "cat",
      "/etc/nginx/conf.d/default.conf",
    ]);
    if (mounted !== after.trim()) throw new Error("Gateway mount did not update");
    await runtime.docker(["exec", gateway, "nginx", "-t"]);
  } catch (error) {
    write(before);
    throw error;
  }
  // A lost reload response is ambiguous. Never remove either origin on that path.
  await runtime.docker(["exec", gateway, "nginx", "-s", "reload"]);
  await drainAndVerify(runtime, old);
}

// Stateless MCP responses may stream for minutes. A worker serving one is
// still using the old origin even when new requests already reach the next.
export async function drainAndVerify(runtime, old, sleep = delay, now = () => performance.now()) {
  const start = now();
  const normalDeadline = start + 15 * 60_000;
  const drainDeadline = start + 30 * 60_000;
  let deadline = normalDeadline;
  while (now() < deadline) {
    await sleep(Math.min(now() - start < 10_000 ? 500 : 2500, deadline - now()));
    const remaining = Math.floor(deadline - now());
    if (remaining < 1) break;
    const current = await workers(runtime, Math.min(remaining, 120_000));
    if (now() >= deadline) break;
    const previous = current.filter(({ pid }) => old.includes(pid));
    const replacement = current.some(({ pid, status }) => !old.includes(pid) && status === "");
    if (replacement && previous.length === 0) {
      for (const [host, path] of [
        ["api.nohmi.xyz", "/health/ready"],
        ["mcp.nohmi.xyz", "/health/live"],
        ["app.nohmi.xyz", "/"],
      ])
        await runtime.docker([
          "exec",
          gateway,
          "wget",
          "-T",
          "8",
          "-qO",
          "/dev/null",
          "--header",
          `Host: ${host}`,
          `http://172.30.253.2:8080${path}`,
        ]);
      return;
    }
    // A long request can outlive the normal wait. Recheck both generations
    // on every sample. No observation may move the absolute deadline.
    deadline =
      replacement &&
      previous.length > 0 &&
      previous.every(({ status }) => status === "is shutting down")
        ? drainDeadline
        : normalDeadline;
  }
  throw new Error("Gateway still draining");
}

export async function replaceApps(runtime) {
  await runtime.compose(["stop", "--timeout", "120", ...names], { timeout: 300000 });
  await runtime.compose(["up", "--no-deps", "-d", "--wait", "--wait-timeout", "150", ...names], {
    timeout: 300000,
  });
  for (const name of names) {
    const id = await runtime.docker([
      "inspect",
      "--format",
      "{{.Image}}",
      `nohmi-production-${name}-1`,
    ]);
    if (id !== runtime.config.images[name]) throw new Error("Unexpected running image");
  }
  await probe(runtime, "");
}
