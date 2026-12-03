import { generateKeyPairSync } from "node:crypto";
import { loadConfig, officialAgentSkill } from "./config.js";

const required = {
  APP_BASE_URL: "https://app.example.com",
  API_BASE_URL: "https://api.example.com",
  APP_ENCRYPTION_KEY: "secret",
  DATABASE_URL: "postgres://localhost/personal_os",
  GOOGLE_REDIRECT_URI: "https://api.example.com/v1/connectors/google/callback",
  X_REDIRECT_URI: "https://api.example.com/v1/x-bookmarks/callback",
};

describe("API configuration", () => {
  it.each([
    "not a URL",
    "/relative",
    "ftp://app.example.com",
    "https://person@app.example.com",
    "https://:password@app.example.com",
    "https://app.example.com/base",
    "https://app.example.com?mode=1",
    "https://app.example.com#section",
    "https://app.example.com?",
    "https://app.example.com#",
  ])("rejects a non-origin APP_BASE_URL: %s", (appBaseUrl) => {
    expect(() => loadConfig({ ...required, APP_BASE_URL: appBaseUrl })).toThrow();
  });

  it.each([
    ["https://app.example.com", "https://app.example.com"],
    ["https://APP.example.com:443/", "https://app.example.com"],
    ["http://localhost:8081/", "http://localhost:8081"],
  ])("normalizes the browser origin %s", (input, origin) => {
    expect(loadConfig({ ...required, APP_BASE_URL: input })).toMatchObject({
      appBaseUrl: origin,
      allowedOrigins: [origin],
      agentSkillSourceUrl: `${origin}${officialAgentSkill.sourcePath}`,
    });
  });

  it("applies development defaults", () => {
    expect(loadConfig(required)).toEqual({
      agentSkillRevision: officialAgentSkill.revision,
      agentSkillSourceUrl: `https://app.example.com${officialAgentSkill.sourcePath}`,
      agentSkillVersion: officialAgentSkill.version,
      allowedOrigins: ["https://app.example.com"],
      authRateLimitMaxRequests: 20,
      authRateLimitWindowSeconds: 300,
      apiBaseUrl: "https://api.example.com",
      apiShutdownTimeoutMs: 105_000,
      appBaseUrl: "https://app.example.com",
      databaseUrl: "postgres://localhost/personal_os",
      emailFrom: "",
      encryptionKey: "secret",
      googleClientId: "",
      googleClientSecret: "",
      googleCalendarPushEnabled: false,
      googleCalendarWebhookUrl: "",
      googleGmailPubsubSubscription: "",
      googleGmailPubsubTopic: "",
      googleGmailPushAudience: "",
      googleGmailPushEnabled: false,
      googleGmailPushServiceAccount: "",
      googleRedirectUri: "https://api.example.com/v1/connectors/google/callback",
      icloudMailIdleConcurrency: 5,
      icloudMailIdleEnabled: false,
      logLevel: "info",
      nativePush: {
        enabled: false,
        teamId: "",
        keyId: "",
        privateKey: "",
        topic: "app.personal-os.mobile",
        environment: "production",
      },
      mcpResourceUrl: "https://api.example.com/mcp",
      port: 8788,
      plaidClientId: "",
      plaidEnvironment: "sandbox",
      plaidSecret: "",
      production: false,
      ownerEmails: [],
      registrationMode: "invite",
      resendApiKey: "",
      sessionCookieName: "personal_os_session",
      sessionTtlDays: 30,
      texting: {
        accountSid: "",
        authToken: "",
        enabled: false,
        financeSmsEnabled: false,
        messagingServiceSid: "",
        senderPhoneNumber: "",
        verifyServiceSid: "",
      },
      trustProxy: false,
      xClientId: "",
      xClientSecret: "",
      xRedirectUri: "https://api.example.com/v1/x-bookmarks/callback",
    });

    expect(loadConfig({ ...required, AGENT_SKILL_SOURCE_URL: "" }).agentSkillSourceUrl).toBe(
      `https://app.example.com${officialAgentSkill.sourcePath}`,
    );
  });

  it("allows an explicitly empty local email sender outside production", () => {
    expect(loadConfig({ ...required, EMAIL_FROM: "" }).emailFrom).toBe("");
    expect(() => loadConfig({ ...required, TEXTING_ENABLED: "true" })).toThrow();
  });

  it("fails closed unless enabled Gmail push configuration is complete", () => {
    expect(() => loadConfig({ ...required, GOOGLE_GMAIL_PUSH_ENABLED: "true" })).toThrow(
      "GOOGLE_GMAIL_PUBSUB_SUBSCRIPTION is required",
    );
    expect(
      loadConfig({
        ...required,
        GOOGLE_GMAIL_PUBSUB_SUBSCRIPTION: "projects/personal-os/subscriptions/gmail-push",
        GOOGLE_GMAIL_PUBSUB_TOPIC: "projects/personal-os/topics/gmail-push",
        GOOGLE_GMAIL_PUSH_AUDIENCE:
          "https://api.example.com/v1/connectors/google/gmail/notifications",
        GOOGLE_GMAIL_PUSH_ENABLED: "true",
        GOOGLE_GMAIL_PUSH_SERVICE_ACCOUNT: "pubsub@example.iam.gserviceaccount.com",
      }),
    ).toMatchObject({
      googleGmailPushEnabled: true,
      googleGmailPushServiceAccount: "pubsub@example.iam.gserviceaccount.com",
    });
    expect(() =>
      loadConfig({
        ...required,
        GOOGLE_GMAIL_PUBSUB_SUBSCRIPTION: "projects/personal-os/subscriptions/gmail-push",
        GOOGLE_GMAIL_PUBSUB_TOPIC: "projects/personal-os/topics/gmail-push",
        GOOGLE_GMAIL_PUSH_AUDIENCE: "https://attacker.example.com/gmail",
        GOOGLE_GMAIL_PUSH_ENABLED: "true",
        GOOGLE_GMAIL_PUSH_SERVICE_ACCOUNT: "pubsub@example.iam.gserviceaccount.com",
      }),
    ).toThrow("exact HTTPS Gmail notification route");
  });

  it("requires the exact public Calendar webhook URL when Calendar push is enabled", () => {
    expect(() =>
      loadConfig({
        ...required,
        GOOGLE_CALENDAR_PUSH_ENABLED: "true",
        GOOGLE_CALENDAR_WEBHOOK_URL: "https://attacker.example.com/calendar",
      }),
    ).toThrow("exact HTTPS Calendar notification route");
    expect(
      loadConfig({
        ...required,
        GOOGLE_CALENDAR_PUSH_ENABLED: "true",
        GOOGLE_CALENDAR_WEBHOOK_URL:
          "https://api.example.com/v1/connectors/google/calendar/notifications",
      }),
    ).toMatchObject({
      googleCalendarPushEnabled: true,
      googleCalendarWebhookUrl:
        "https://api.example.com/v1/connectors/google/calendar/notifications",
    });
  });

  it("requires a custom skill source to carry the advertised immutable revision", () => {
    expect(
      loadConfig({
        ...required,
        AGENT_SKILL_REVISION: "release-2.1.0",
        AGENT_SKILL_SOURCE_URL: "https://skills.example.com/nohmi-setup/release-2.1.0",
        AGENT_SKILL_VERSION: "2.1.0",
      }),
    ).toMatchObject({
      agentSkillRevision: "release-2.1.0",
      agentSkillSourceUrl: "https://skills.example.com/nohmi-setup/release-2.1.0",
      agentSkillVersion: "2.1.0",
    });
    expect(() =>
      loadConfig({
        ...required,
        AGENT_SKILL_SOURCE_URL: "https://skills.example.com/nohmi-setup/latest",
      }),
    ).toThrow("AGENT_SKILL_SOURCE_URL must include AGENT_SKILL_REVISION");
    expect(() =>
      loadConfig({
        ...required,
        AGENT_SKILL_REVISION: "release-2.1.0",
        AGENT_SKILL_SOURCE_URL: "https://skills.example.com/nohmi-setup/release-2.1.0",
        AGENT_SKILL_VERSION: "latest",
      }),
    ).toThrow();
    expect(
      loadConfig({
        ...required,
        AGENT_SKILL_REVISION: "release-2.1.0",
        AGENT_SKILL_SOURCE_URL: "https://skills.example.com/nohmi-setup/release-2.1.0",
        AGENT_SKILL_VERSION: "2.1.0-rc.1+build.7",
      }).agentSkillVersion,
    ).toBe("2.1.0-rc.1+build.7");
    expect(() =>
      loadConfig({
        ...required,
        AGENT_SKILL_REVISION: "release-2.1.0",
        AGENT_SKILL_SOURCE_URL: "https://skills.example.com/nohmi-setup/release-2.1.0",
        AGENT_SKILL_VERSION: "2.1.0-01",
      }),
    ).toThrow("Use a valid semantic version");
  });

  it("migrates only the former official full environment to the immutable release", () => {
    const formerOfficialEnvironment = {
      ...required,
      AGENT_SKILL_SOURCE_URL: officialAgentSkill.legacySourceUrls[0],
      ALLOWED_ORIGINS: "https://app.example.com",
      AUTH_RATE_LIMIT_MAX_REQUESTS: "20",
      AUTH_RATE_LIMIT_WINDOW_SECONDS: "300",
      EMAIL_FROM: "",
      LOG_LEVEL: "info",
      MCP_RESOURCE_URL: "https://api.example.com/mcp",
      OWNER_EMAILS: "",
      PLAID_ENV: "sandbox",
      PORT: "8788",
      REGISTRATION_MODE: "invite",
      SESSION_COOKIE_NAME: "personal_os_session",
      SESSION_TTL_DAYS: "30",
      TRUST_PROXY: "false",
    };
    expect(loadConfig(formerOfficialEnvironment)).toMatchObject({
      agentSkillRevision: officialAgentSkill.revision,
      agentSkillSourceUrl: `https://app.example.com${officialAgentSkill.sourcePath}`,
      agentSkillVersion: officialAgentSkill.version,
    });
    expect(
      loadConfig({
        ...formerOfficialEnvironment,
        AGENT_SKILL_REVISION: officialAgentSkill.legacyRevisions.at(-1),
        AGENT_SKILL_SOURCE_URL: `https://app.example.com${officialAgentSkill.legacySourcePaths[0]}`,
        AGENT_SKILL_VERSION: officialAgentSkill.legacyVersions[0],
      }),
    ).toMatchObject({
      agentSkillRevision: officialAgentSkill.revision,
      agentSkillSourceUrl: `https://app.example.com${officialAgentSkill.sourcePath}`,
      agentSkillVersion: officialAgentSkill.version,
    });
    expect(
      loadConfig({
        ...formerOfficialEnvironment,
        AGENT_SKILL_REVISION: officialAgentSkill.legacyRevisions.at(-1),
        AGENT_SKILL_SOURCE_URL: "",
        AGENT_SKILL_VERSION: officialAgentSkill.legacyVersions[0],
      }),
    ).toMatchObject({
      agentSkillRevision: officialAgentSkill.revision,
      agentSkillSourceUrl: `https://app.example.com${officialAgentSkill.sourcePath}`,
      agentSkillVersion: officialAgentSkill.version,
    });
    expect(
      loadConfig({
        ...formerOfficialEnvironment,
        AGENT_SKILL_REVISION: officialAgentSkill.legacyRevisions.at(-1),
        AGENT_SKILL_SOURCE_URL: undefined,
        AGENT_SKILL_VERSION: officialAgentSkill.legacyVersions[0],
      }),
    ).toMatchObject({
      agentSkillRevision: officialAgentSkill.revision,
      agentSkillSourceUrl: `https://app.example.com${officialAgentSkill.sourcePath}`,
      agentSkillVersion: officialAgentSkill.version,
    });
    expect(
      loadConfig({
        ...formerOfficialEnvironment,
        AGENT_SKILL_REVISION: officialAgentSkill.legacyRevisions[0],
        AGENT_SKILL_SOURCE_URL: officialAgentSkill.legacySourceUrls[1],
        AGENT_SKILL_VERSION: officialAgentSkill.version,
      }),
    ).toMatchObject({
      agentSkillRevision: officialAgentSkill.revision,
      agentSkillSourceUrl: `https://app.example.com${officialAgentSkill.sourcePath}`,
      agentSkillVersion: officialAgentSkill.version,
    });
    expect(() =>
      loadConfig({
        ...formerOfficialEnvironment,
        AGENT_SKILL_SOURCE_URL: "https://skills.example.com/nohmi-setup/main",
      }),
    ).toThrow("AGENT_SKILL_SOURCE_URL must include AGENT_SKILL_REVISION");
    expect(() =>
      loadConfig({
        ...formerOfficialEnvironment,
        AGENT_SKILL_VERSION: "9.0.0",
      }),
    ).toThrow("AGENT_SKILL_SOURCE_URL must include AGENT_SKILL_REVISION");
    expect(() =>
      loadConfig({
        ...formerOfficialEnvironment,
        AGENT_SKILL_REVISION: "release-explicitly-pinned",
      }),
    ).toThrow("AGENT_SKILL_SOURCE_URL must include AGENT_SKILL_REVISION");
    expect(() =>
      loadConfig({
        ...formerOfficialEnvironment,
        AGENT_SKILL_SOURCE_URL: "not a URL",
      }),
    ).toThrow();
  });

  it("keeps the iPhone Plaid redirect unset unless it is a plain HTTPS URL", () => {
    expect(loadConfig(required)).not.toHaveProperty("plaidIosRedirectUri");
    expect(loadConfig({ ...required, PLAID_IOS_REDIRECT_URI: "  " })).not.toHaveProperty(
      "plaidIosRedirectUri",
    );
    expect(
      loadConfig({ ...required, PLAID_IOS_REDIRECT_URI: " https://app.example.com/plaid/return " }),
    ).toMatchObject({ plaidIosRedirectUri: "https://app.example.com/plaid/return" });
    for (const invalid of [
      "http://app.example.com/plaid/return",
      "personal-os://plaid/return",
      "https://user:pass@app.example.com/plaid/return",
      "https://app.example.com/plaid/return?state=1",
      "https://app.example.com/plaid/return#return",
      "not a URL",
    ])
      expect(() => loadConfig({ ...required, PLAID_IOS_REDIRECT_URI: invalid })).toThrow(
        "PLAID_IOS_REDIRECT_URI must be an HTTPS URL",
      );
  });

  it("normalizes production overrides and de-duplicates origins", () => {
    expect(
      loadConfig({
        ...required,
        ALLOWED_ORIGINS:
          " https://mobile.example.com,https://app.example.com,https://desktop.example.com ",
        API_SHUTDOWN_TIMEOUT_MS: "100000",
        EMAIL_FROM: "nohmi <noreply@example.com>",
        GOOGLE_CLIENT_ID: "client",
        GOOGLE_CLIENT_SECRET: "secret",
        LOG_LEVEL: "warn",
        MCP_INTERNAL_SECRET: "mcp-internal-secret-that-is-long-enough",
        NODE_ENV: "production",
        OWNER_EMAILS: "owner@example.com",
        PORT: "9000",
        AUTH_RATE_LIMIT_MAX_REQUESTS: "10",
        AUTH_RATE_LIMIT_WINDOW_SECONDS: "60",
        PLAID_CLIENT_ID: "plaid-client",
        PLAID_ENV: "development",
        PLAID_SECRET: "plaid-secret",
        RESEND_API_KEY: "resend-key",
        SESSION_COOKIE_NAME: "session",
        SESSION_TTL_DAYS: "7",
      }),
    ).toMatchObject({
      allowedOrigins: [
        "https://app.example.com",
        "https://mobile.example.com",
        "https://desktop.example.com",
      ],
      apiShutdownTimeoutMs: 100_000,
      googleClientId: "client",
      googleClientSecret: "secret",
      authRateLimitMaxRequests: 10,
      authRateLimitWindowSeconds: 60,
      logLevel: "warn",
      port: 9000,
      plaidClientId: "plaid-client",
      plaidEnvironment: "development",
      plaidSecret: "plaid-secret",
      production: true,
      ownerEmails: ["owner@example.com"],
      registrationMode: "invite",
      resendApiKey: "resend-key",
      sessionCookieName: "session",
      sessionTtlDays: 7,
      trustProxy: false,
    });
  });

  it("rejects incomplete or invalid deployment configuration", () => {
    expect(() => loadConfig({ ...required, PORT: "0" })).toThrow();
    expect(() => loadConfig({ ...required, NODE_ENV: "production" })).toThrow();
    expect(() =>
      loadConfig({
        ...required,
        EMAIL_FROM: "nohmi <noreply@example.com>",
        MCP_INTERNAL_SECRET: "mcp-internal-secret-that-is-long-enough",
        NODE_ENV: "production",
        OWNER_EMAILS: "owner@example.com",
        REGISTRATION_MODE: "open",
        RESEND_API_KEY: "resend-key",
      }),
    ).toThrow("Production registration must remain invite-only.");
    expect(() => loadConfig({})).toThrow();
  });

  it("fails production startup when either Google credential is empty", () => {
    const production = {
      ...required,
      EMAIL_FROM: "nohmi <noreply@example.com>",
      GOOGLE_CLIENT_ID: "client",
      GOOGLE_CLIENT_SECRET: "secret",
      MCP_INTERNAL_SECRET: "mcp-internal-secret-that-is-long-enough",
      NODE_ENV: "production",
      OWNER_EMAILS: "owner@example.com",
      RESEND_API_KEY: "resend-key",
    };
    expect(() => loadConfig({ ...production, GOOGLE_CLIENT_ID: "" })).toThrow("GOOGLE_CLIENT_ID");
    expect(() => loadConfig({ ...production, GOOGLE_CLIENT_SECRET: "" })).toThrow(
      "GOOGLE_CLIENT_SECRET",
    );
  });
});

describe("APNs configuration", () => {
  const pem = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
    .privateKey.export({ type: "pkcs8", format: "pem" })
    .toString();
  const valid = {
    ...required,
    NATIVE_PUSH_ENABLED: "true",
    APNS_TEAM_ID: "TESTTEAM00",
    APNS_KEY_ID: "TESTKEY000",
    APNS_PRIVATE_KEY_BASE64: Buffer.from(pem).toString("base64"),
  };
  it("accepts encoded P-256 PEM and keeps the flag fail-closed", () => {
    expect(loadConfig(valid).nativePush).toMatchObject({
      enabled: true,
      privateKey: pem,
      environment: "production",
    });
    expect(() => loadConfig({ ...valid, NATIVE_PUSH_ENABLED: "yes" })).toThrow();
  });
  it.each([
    { APNS_PRIVATE_KEY_BASE64: "bad" },
    { APNS_TOPIC: "wrong.topic" },
    { APNS_TEAM_ID: "bad" },
    { NODE_ENV: "production", APNS_ENVIRONMENT: "sandbox" },
  ])("rejects unsafe configuration %o", (change) => {
    expect(() => loadConfig({ ...valid, ...change })).toThrow();
  });
});
