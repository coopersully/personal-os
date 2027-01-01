import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { composeModel, environmentFiles, validateConfig } from "./compose.mjs";
import { bridgeModel, drainAndVerify, temporaryRoute } from "./rolling.mjs";
import { assertEmptyDatabase, validateRestoreReceipt, withLock } from "./safety.mjs";

function fixture(root = "/Users/nohmi-production/nohmi-production") {
  const image = `example.invalid/personal-os@sha256:${"a".repeat(64)}`;
  return {
    version: 1,
    root,
    dockerHost: "unix:///Users/nohmi-production/.colima/nohmi-production/docker.sock",
    revision: "b".repeat(40),
    images: Object.fromEntries(
      ["api", "mcp", "web", "postgres", "gateway", "tunnel"].map((k) => [k, image]),
    ),
    postgresMajor: 17,
    backupRecipient: "age1example",
  };
}

test("production has isolated storage, no published ports and explicit resource limits", () => {
  const model = composeModel(fixture());
  assert.equal(model.name, "nohmi-production");
  for (const service of Object.values(model.services)) {
    assert.equal(service.ports, undefined);
    assert.equal(service.build, undefined);
    assert.ok(service.mem_limit);
    assert.ok(service.cpus);
    assert.deepEqual(service.cap_drop, ["ALL"]);
    assert.ok(!JSON.stringify(service).includes("docker.sock"));
  }
  assert.equal(model.networks.database.internal, true);
  assert.deepEqual(Object.keys(model.services.tunnel.networks), ["edge"]);
  assert.deepEqual(model.services.web.networks, ["origin"]);
  assert.equal(model.services.api.stop_grace_period, "120s");
  assert.deepEqual(model.services.postgres.volumes, ["postgres-data:/var/lib/postgresql/data"]);
});

test("a dedicated Linux socket is portable and canonical", () => {
  const c = fixture();
  c.dockerHost = "unix:///run/nohmi-production/docker.sock";
  assert.doesNotThrow(() => validateConfig(c));
  c.dockerHost = "unix:///run/other/../nohmi-production/docker.sock";
  assert.throws(() => validateConfig(c));
});

test("refuses mutable images, unknown keys, shared runtime sockets and unsafe paths", () => {
  for (const mutate of [
    (c) => {
      c.images.api = "api:latest";
    },
    (c) => {
      c.dockerHost = "unix:///var/run/docker.sock";
    },
    (c) => {
      c.dockerHost = "unix:///Users/nohmi-production/.colima/previous-production/docker.sock";
    },
    (c) => {
      c.root = "/Users/nohmi-production/previous-production";
    },
    (c) => {
      c.root = "/";
    },
    (c) => {
      c.root = "relative";
    },
    (c) => {
      c.revision = "main";
    },
    (c) => {
      c.postgresMajor = 18;
    },
    (c) => {
      c.extra = "ignored?";
    },
  ]) {
    const config = fixture();
    mutate(config);
    assert.throws(() => validateConfig(config));
  }
});

test("configuration preserves provider values without interpolation or cross-service leakage", () => {
  const source = {
    APP_BASE_URL: "https://app.nohmi.xyz",
    API_BASE_URL: "https://api.nohmi.xyz",
    APP_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
    MCP_INTERNAL_SECRET: "x".repeat(32),
    GOOGLE_CLIENT_ID: "google",
    GOOGLE_CLIENT_SECRET: "literal$secret#value",
    GOOGLE_REDIRECT_URI: "https://api.nohmi.xyz/v1/connectors/google/callback",
    X_REDIRECT_URI: "https://api.nohmi.xyz/v1/x-bookmarks/callback",
    EMAIL_FROM: "nohmi <no@example.com>",
    RESEND_API_KEY: "resend",
    OWNER_EMAILS: "owner@example.com",
    DATABASE_URL: "postgres://old:old@retired-db/db",
    REGISTRATION_MODE: "invite",
    TEXTING_ENABLED: "true",
    TWILIO_AUTH_TOKEN: "preserve-me",
    ALLOWED_ORIGINS: "https://app.nohmi.xyz,tauri://localhost",
    GOOGLE_CALENDAR_WEBHOOK_URL:
      "https://api.nohmi.xyz/v1/connectors/google/calendar/notifications",
    GOOGLE_GMAIL_PUSH_AUDIENCE: "https://api.nohmi.xyz/v1/connectors/google/gmail/notifications",
    MCP_RESOURCE_URL: "https://mcp.nohmi.xyz/mcp",
  };
  const files = environmentFiles(source, "a".repeat(64));
  assert.ok(files.api.includes("APP_BASE_URL=https://app.nohmi.xyz\n"));
  assert.ok(files.api.includes("API_BASE_URL=https://api.nohmi.xyz\n"));
  assert.ok(files.api.includes("ALLOWED_ORIGINS=https://app.nohmi.xyz,tauri://localhost\n"));
  assert.ok(
    files.api.includes("GOOGLE_REDIRECT_URI=https://api.nohmi.xyz/v1/connectors/google/callback\n"),
  );
  assert.ok(files.api.includes("X_REDIRECT_URI=https://api.nohmi.xyz/v1/x-bookmarks/callback\n"));
  assert.ok(
    files.api.includes(
      "GOOGLE_CALENDAR_WEBHOOK_URL=https://api.nohmi.xyz/v1/connectors/google/calendar/notifications\n",
    ),
  );
  assert.ok(
    files.api.includes(
      "GOOGLE_GMAIL_PUSH_AUDIENCE=https://api.nohmi.xyz/v1/connectors/google/gmail/notifications\n",
    ),
  );
  assert.ok(files.api.includes("EMAIL_FROM=nohmi <no@example.com>\n"));
  assert.ok(files.api.includes("MCP_RESOURCE_URL=https://mcp.nohmi.xyz/mcp\n"));
  assert.ok(files.mcp.includes("OAUTH_AUTHORIZATION_SERVER_URL=https://api.nohmi.xyz\n"));
  assert.ok(files.mcp.includes("MCP_PUBLIC_URL=https://mcp.nohmi.xyz\n"));
  assert.equal(source.APP_BASE_URL, "https://app.nohmi.xyz");
  assert.ok(files.api.includes("LEGACY_API_BASE_URL=https://nohmi-api.coopersully.me\n"));
  assert.ok(files.api.includes("LEGACY_APP_BASE_URL=https://nohmi.coopersully.me\n"));
  assert.ok(files.api.includes("LEGACY_MCP_RESOURCE_URL=https://nohmi-mcp.coopersully.me/mcp\n"));
  assert.ok(files.mcp.includes("LEGACY_MCP_PUBLIC_URL=https://nohmi-mcp.coopersully.me\n"));
  assert.ok(
    files.mcp.includes("LEGACY_OAUTH_AUTHORIZATION_SERVER_URL=https://nohmi-api.coopersully.me\n"),
  );
  assert.ok(files.api.includes("GOOGLE_CLIENT_SECRET=literal$secret#value\n"));
  assert.ok(files.api.includes("TWILIO_AUTH_TOKEN=preserve-me\n"));
  assert.ok(!files.mcp.includes("TWILIO_AUTH_TOKEN"));
  assert.ok(!files.postgres.includes("APP_ENCRYPTION_KEY"));
  assert.ok(
    files.api.includes(
      `DATABASE_URL=postgres://personal_os:${"a".repeat(64)}@postgres:5432/personal_os\n`,
    ),
  );
  assert.throws(() =>
    environmentFiles({ ...source, RESEND_API_KEY: "bad\nINJECT=yes" }, "a".repeat(64)),
  );
  assert.throws(() =>
    environmentFiles({ ...source, APP_ENCRYPTION_KEY: "missing" }, "a".repeat(64)),
  );
});

test("restore requires an empty database and a matching completed restore receipt", () => {
  assertEmptyDatabase("0\n");
  for (const value of ["1", "", "error", "0\n1"]) assert.throws(() => assertEmptyDatabase(value));
  const config = fixture();
  assert.throws(() => validateRestoreReceipt({ status: "restoring" }, config));
  assert.throws(() =>
    validateRestoreReceipt({ status: "restored", revision: "c".repeat(40) }, config),
  );
  validateRestoreReceipt(
    {
      status: "restored",
      mode: "final-frozen",
      revision: config.revision,
      postgresImage: config.images.postgres,
      dumpSha256: "d".repeat(64),
    },
    config,
  );
  assert.throws(() =>
    validateRestoreReceipt(
      {
        status: "restored",
        mode: "rehearsal",
        revision: config.revision,
        postgresImage: config.images.postgres,
        dumpSha256: "d".repeat(64),
      },
      config,
    ),
  );
  const recovery = {
    status: "restored",
    mode: "recovery",
    revision: config.revision,
    postgresImage: config.images.postgres,
    dumpSha256: "d".repeat(64),
  };
  assert.throws(() => validateRestoreReceipt(recovery, config));
  validateRestoreReceipt(recovery, config, "recovery");
});

test("operation lock excludes concurrent work and releases after failure", async () => {
  const root = mkdtempSync(join(tmpdir(), "personal-os-lock-test-"));
  try {
    await assert.rejects(
      withLock(root, async () => {
        await assert.rejects(
          withLock(root, async () => {}),
          /locked/,
        );
        throw new Error("interrupted");
      }),
      /interrupted/,
    );
    await withLock(root, async () => {});
    mkdirSync(join(root, "operation.lock"));
    await assert.rejects(
      withLock(root, async () => {}),
      /locked/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("edge services have distinct fixed addresses regardless of restart order", () => {
  const { services } = composeModel(fixture());
  assert.equal(services.gateway.networks.edge.ipv4_address, "172.30.253.2");
  assert.equal(services.tunnel.networks.edge.ipv4_address, "172.30.253.3");
  assert.notEqual(
    services.gateway.networks.edge.ipv4_address,
    services.tunnel.networks.edge.ipv4_address,
  );
});

test("production Plaid accepts only an explicit production credential pair and keeps values intact", () => {
  const source = {
    APP_BASE_URL: "https://app.nohmi.xyz",
    API_BASE_URL: "https://api.nohmi.xyz",
    APP_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
    MCP_INTERNAL_SECRET: "x".repeat(32),
    GOOGLE_CLIENT_ID: "google",
    GOOGLE_CLIENT_SECRET: "google-secret",
    GOOGLE_REDIRECT_URI: "https://api.nohmi.xyz/v1/connectors/google/callback",
    X_REDIRECT_URI: "https://api.nohmi.xyz/v1/x-bookmarks/callback",
    EMAIL_FROM: "nohmi <no@example.com>",
    RESEND_API_KEY: "resend",
    OWNER_EMAILS: "owner@example.com",
    REGISTRATION_MODE: "invite",
  };
  const password = "a".repeat(64);
  const disabled = environmentFiles(source, password);
  assert.ok(!disabled.api.includes("PLAID_CLIENT_ID="));
  assert.ok(!disabled.api.includes("PLAID_SECRET="));
  const credentials = {
    PLAID_CLIENT_ID: "fictional-client",
    PLAID_SECRET: "literal$fictional#secret",
  };
  const configured = { ...credentials, PLAID_ENV: "production" };
  const enabled = environmentFiles({ ...source, ...configured }, password);
  for (const [key, value] of Object.entries(configured)) {
    assert.ok(enabled.api.includes(`${key}=${value}\n`));
    assert.ok(!enabled.mcp.includes(key));
    assert.ok(!enabled.postgres.includes(key));
  }
  assert.ok(!enabled.api.includes("PLAID_IOS_REDIRECT_URI"));
  const redirect = environmentFiles(
    { ...source, ...configured, PLAID_IOS_REDIRECT_URI: "https://nohmi.example/plaid/return" },
    password,
  );
  assert.ok(redirect.api.includes("PLAID_IOS_REDIRECT_URI=https://nohmi.example/plaid/return\n"));
  assert.ok(!redirect.mcp.includes("PLAID_IOS_REDIRECT_URI"));
  assert.ok(!enabled.api.includes("PLAID_WEBHOOK_URL"));
  const webhook = environmentFiles(
    { ...source, ...configured, PLAID_WEBHOOK_URL: "https://api.nohmi.example/v1/webhooks/plaid" },
    password,
  );
  assert.ok(
    webhook.api.includes("PLAID_WEBHOOK_URL=https://api.nohmi.example/v1/webhooks/plaid\n"),
  );
  assert.ok(!webhook.mcp.includes("PLAID_WEBHOOK_URL"));
  for (const invalid of [
    { ...credentials, PLAID_ENV: "sandbox" },
    { ...credentials, PLAID_ENV: "development" },
    credentials,
    { ...credentials, PLAID_ENV: "" },
    { PLAID_CLIENT_ID: credentials.PLAID_CLIENT_ID, PLAID_ENV: "production" },
    { PLAID_SECRET: credentials.PLAID_SECRET, PLAID_ENV: "production" },
    { ...configured, PLAID_CLIENT_ID: "" },
    { ...configured, PLAID_SECRET: "   " },
    { PLAID_CLIENT_ID: "", PLAID_SECRET: "", PLAID_ENV: "production" },
  ]) {
    assert.throws(
      () => environmentFiles({ ...source, ...invalid }, password),
      (error) => {
        assert.equal(
          error.message,
          "Production Plaid requires nonblank PLAID_CLIENT_ID and PLAID_SECRET with explicit PLAID_ENV=production. Use sandbox credentials only in an isolated local runtime.",
        );
        assert.ok(!error.message.includes(credentials.PLAID_CLIENT_ID));
        assert.ok(!error.message.includes(credentials.PLAID_SECRET));
        return true;
      },
    );
  }
});

test("handoff has independent origins, no background scheduler and no new database or tunnel", () => {
  const model = bridgeModel(fixture());
  assert.deepEqual(Object.keys(model.services).sort(), ["apinext", "mcpnext", "webnext"]);
  assert.equal(model.services.apinext.environment.NOHMI_HTTP_ONLY, "1");
  assert.equal(model.services.mcpnext.environment.PERSONAL_OS_API_URL, "http://apinext:8787");
  assert.deepEqual(model.networks.database, { external: true, name: "nohmi-production_database" });
  assert.equal(model.networks.edge, undefined);
  assert.doesNotMatch(temporaryRoute, /http:\/\/(api|web|mcp):/);
  for (const name of Object.keys(model.services))
    assert.ok(temporaryRoute.includes(`http://${name}:`));
});

test("waits for long MCP requests and verifies all routes after the last old worker exits", async () => {
  let elapsed = 0;
  let probes = 0;
  const sleep = async (ms) => {
    elapsed += ms;
  };
  const runtime = {
    docker: async (args) => {
      if (args.includes("ps"))
        return (
          (elapsed < 240_000 ? "  21 nginx: worker process is shutting down\n" : "") +
          "  33 nginx: worker process"
        );
      assert.ok(elapsed >= 240_000);
      assert.ok(args.includes("wget"));
      probes++;
    },
  };
  await drainAndVerify(runtime, ["21", "22"], sleep, () => elapsed);
  assert.equal(probes, 3);
  elapsed = 0;
  await assert.rejects(
    drainAndVerify(runtime, ["33"], sleep, () => elapsed),
    /still draining/,
  );
  assert.equal(elapsed, 900_000);
  assert.equal(probes, 3);
});

test("a slow final Docker response cannot extend the worker deadline", async () => {
  let clock = 0;
  const runtime = {
    docker: async (args, { timeout }) => {
      assert.ok(args.includes("ps"));
      assert.ok(timeout > 0 && timeout <= 900_000 - clock);
      clock += 1000;
      return clock >= 900_000 ? "  33 nginx: worker process" : "  21 nginx: worker process";
    },
  };
  await assert.rejects(
    drainAndVerify(
      runtime,
      ["21"],
      async (ms) => {
        clock += ms;
      },
      () => clock,
    ),
    /still draining/,
  );
});

test("finishes the observed 16-minute drain only after the retiring worker disappears", async () => {
  let elapsed = 0;
  let probes = 0;
  const runtime = {
    docker: async (args) => {
      if (args.includes("ps"))
        return (
          (elapsed < 982_000 ? "  21 nginx: worker process is shutting down\n" : "") +
          "  31 nginx: worker process\n  32 nginx: worker process"
        );
      assert.ok(args.includes("wget"));
      assert.ok(elapsed >= 982_000);
      probes++;
    },
  };
  await drainAndVerify(
    runtime,
    ["21", "22"],
    async (ms) => {
      elapsed += ms;
    },
    () => elapsed,
  );
  assert.equal(probes, 3);
  assert.ok(elapsed < 985_000);
});

test("limits extra time to observed drains with an active replacement", async () => {
  const retiring = "  21 nginx: worker process is shutting down\n";
  const replacement = "  31 nginx: worker process";
  for (const [listing, limit] of [
    [retiring + replacement, 1_800_000],
    [retiring, 900_000],
    [`${retiring}  22 nginx: worker process\n${replacement}`, 900_000],
    [`${retiring + replacement} is shutting down`, 900_000],
    [`${replacement} is shutting down`, 900_000],
    ["", 900_000],
  ]) {
    let elapsed = 0;
    const runtime = {
      docker: async (args, { timeout }) => {
        assert.ok(args.includes("ps"));
        assert.ok(timeout > 0 && timeout <= Math.min(120_000, limit - elapsed));
        return listing;
      },
    };
    await assert.rejects(
      drainAndVerify(
        runtime,
        ["21", "22"],
        async (ms) => {
          elapsed += ms;
        },
        () => elapsed,
      ),
      /still draining/,
    );
    assert.equal(elapsed, limit);
  }
});

test("withdraws the drain extension if the replacement stops serving", async () => {
  let elapsed = 0;
  const runtime = {
    docker: async (args) => {
      assert.ok(args.includes("ps"));
      return (
        "   21 nginx: worker process is shutting down\n" +
        (elapsed < 915_000 ? "  31 nginx: worker process" : "")
      );
    },
  };
  await assert.rejects(
    drainAndVerify(
      runtime,
      ["21"],
      async (ms) => {
        elapsed += ms;
      },
      () => elapsed,
    ),
    /still draining/,
  );
  assert.equal(elapsed, 915_000);
});
