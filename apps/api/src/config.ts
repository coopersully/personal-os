import { createPrivateKey } from "node:crypto";
import { semanticVersionSchema } from "@personal-os/domain";
import { personalOsSetupRelease } from "@personal-os/domain/setup-release";
import { z } from "zod";

export const officialAgentSkill = personalOsSetupRelease;

const configSchema = z
  .object({
    APP_BASE_URL: z.url().transform((value, context) => {
      const url = new URL(value);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.href.includes("?") ||
        url.href.includes("#")
      ) {
        context.addIssue({
          code: "custom",
          message:
            "APP_BASE_URL must be an absolute HTTP(S) origin without credentials, path, query, or fragment.",
        });
        return z.NEVER;
      }
      return url.origin;
    }),
    ALLOWED_ORIGINS: z.string().optional(),
    AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).max(1_000).default(20),
    AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).max(3_600).default(300),
    API_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(110_000).default(105_000),
    API_BASE_URL: z.url(),
    AGENT_SKILL_REVISION: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/)
      .default(officialAgentSkill.revision),
    AGENT_SKILL_SOURCE_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url().optional(),
    ),
    AGENT_SKILL_VERSION: semanticVersionSchema.default(officialAgentSkill.version),
    APP_ENCRYPTION_KEY: z.string().min(1),
    DATABASE_URL: z.string().min(1),
    EMAIL_FROM: z.string().default(""),
    GOOGLE_CLIENT_ID: z.string().default(""),
    GOOGLE_CLIENT_SECRET: z.string().default(""),
    GOOGLE_AGENT_ACCESS_WITHHELD: z.enum(["true", "false"]).default("false"),
    GOOGLE_CALENDAR_PUSH_ENABLED: z.enum(["true", "false"]).default("false"),
    GOOGLE_CALENDAR_WEBHOOK_URL: z.string().default(""),
    GOOGLE_GMAIL_PUBSUB_SUBSCRIPTION: z.string().default(""),
    GOOGLE_GMAIL_PUBSUB_TOPIC: z.string().default(""),
    GOOGLE_GMAIL_PUSH_AUDIENCE: z.string().default(""),
    GOOGLE_GMAIL_PUSH_ENABLED: z.enum(["true", "false"]).default("false"),
    GOOGLE_GMAIL_PUSH_SERVICE_ACCOUNT: z.string().default(""),
    GOOGLE_REDIRECT_URI: z.url(),
    ICLOUD_MAIL_IDLE_CONCURRENCY: z.coerce.number().int().min(1).max(25).default(5),
    ICLOUD_MAIL_IDLE_ENABLED: z.enum(["true", "false"]).default("false"),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    LEGACY_API_BASE_URL: z.url().optional(),
    LEGACY_APP_BASE_URL: z.url().optional(),
    LEGACY_MCP_RESOURCE_URL: z.url().optional(),
    MCP_RESOURCE_URL: z.url().optional(),
    MCP_INTERNAL_SECRET: z.string().min(32).optional(),
    NATIVE_PUSH_ENABLED: z.enum(["true", "false"]).default("false"),
    APNS_TEAM_ID: z.string().default(""),
    APNS_KEY_ID: z.string().default(""),
    APNS_PRIVATE_KEY_BASE64: z.string().default(""),
    APNS_TOPIC: z.string().default("app.personal-os.mobile"),
    APNS_ENVIRONMENT: z.enum(["sandbox", "production"]).default("production"),
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    OWNER_EMAILS: z.string().default(""),
    PORT: z.coerce.number().int().min(1).max(65_535).default(8788),
    PLAID_CLIENT_ID: z.string().default(""),
    PLAID_ENV: z.enum(["sandbox", "development", "production"]).default("sandbox"),
    PLAID_SECRET: z.string().default(""),
    PLAID_IOS_REDIRECT_URI: z.string().default(""),
    PLAID_WEBHOOK_URL: z.string().default(""),
    RESEND_API_KEY: z.string().default(""),
    REGISTRATION_MODE: z.enum(["invite", "open"]).default("invite"),
    SESSION_COOKIE_NAME: z.string().min(1).default("personal_os_session"),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    FINANCE_SMS_ENABLED: z.enum(["true", "false"]).default("false"),
    TEXTING_ENABLED: z.enum(["true", "false"]).default("false"),
    TRUST_PROXY: z.enum(["true", "false"]).default("false"),
    TWILIO_ACCOUNT_SID: z.string().default(""),
    TWILIO_AUTH_TOKEN: z.string().default(""),
    TWILIO_MESSAGING_SERVICE_SID: z.string().default(""),
    TWILIO_PHONE_NUMBER: z.string().default(""),
    TWILIO_VERIFY_SERVICE_SID: z.string().default(""),
    X_CLIENT_ID: z.string().default(""),
    X_CLIENT_SECRET: z.string().default(""),
    X_REDIRECT_URI: z.url(),
    DROPBOX_CLIENT_ID: z.string().default(""),
    DROPBOX_CLIENT_SECRET: z.string().default(""),
  })
  .superRefine((value, context) => {
    const sourceUrl =
      value.AGENT_SKILL_SOURCE_URL ??
      new URL(officialAgentSkill.sourcePath, value.APP_BASE_URL).href;
    if (!sourceIdentifiesRevision(sourceUrl, value.AGENT_SKILL_REVISION)) {
      context.addIssue({
        code: "custom",
        message:
          "AGENT_SKILL_SOURCE_URL must include AGENT_SKILL_REVISION so the guide identifies a release instead of a generic latest endpoint.",
        path: ["AGENT_SKILL_SOURCE_URL"],
      });
    }
    if (value.PLAID_IOS_REDIRECT_URI.trim()) {
      try {
        const url = new URL(value.PLAID_IOS_REDIRECT_URI.trim());
        // Plaid accepts only an HTTPS universal link as an iOS OAuth return address.
        if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
          throw new Error();
      } catch {
        context.addIssue({
          code: "custom",
          message:
            "PLAID_IOS_REDIRECT_URI must be an HTTPS URL without credentials, query or fragment.",
          path: ["PLAID_IOS_REDIRECT_URI"],
        });
      }
    }
    if (value.PLAID_WEBHOOK_URL.trim()) {
      try {
        const url = new URL(value.PLAID_WEBHOOK_URL.trim());
        const api = new URL(value.API_BASE_URL);
        if (
          url.protocol !== "https:" ||
          url.origin !== api.origin ||
          url.pathname !== "/v1/webhooks/plaid" ||
          url.username ||
          url.password ||
          url.search ||
          url.hash
        )
          throw new Error();
      } catch {
        context.addIssue({
          code: "custom",
          message: "PLAID_WEBHOOK_URL must be the exact HTTPS Plaid webhook route on API_BASE_URL.",
          path: ["PLAID_WEBHOOK_URL"],
        });
      }
    }
    if (value.GOOGLE_GMAIL_PUSH_ENABLED === "true") {
      for (const key of [
        "GOOGLE_GMAIL_PUBSUB_SUBSCRIPTION",
        "GOOGLE_GMAIL_PUBSUB_TOPIC",
        "GOOGLE_GMAIL_PUSH_AUDIENCE",
        "GOOGLE_GMAIL_PUSH_SERVICE_ACCOUNT",
      ] as const) {
        if (!value[key].trim()) {
          context.addIssue({
            code: "custom",
            message: `${key} is required when Gmail push is enabled.`,
            path: [key],
          });
        }
      }
      try {
        const url = new URL(value.GOOGLE_GMAIL_PUSH_AUDIENCE);
        const api = new URL(value.API_BASE_URL);
        if (
          url.protocol !== "https:" ||
          url.origin !== api.origin ||
          url.pathname !== "/v1/connectors/google/gmail/notifications" ||
          url.search ||
          url.hash
        ) {
          throw new Error();
        }
      } catch {
        context.addIssue({
          code: "custom",
          message:
            "GOOGLE_GMAIL_PUSH_AUDIENCE must be the exact HTTPS Gmail notification route on API_BASE_URL.",
          path: ["GOOGLE_GMAIL_PUSH_AUDIENCE"],
        });
      }
    }
    if (value.GOOGLE_CALENDAR_PUSH_ENABLED === "true") {
      try {
        const url = new URL(value.GOOGLE_CALENDAR_WEBHOOK_URL);
        const api = new URL(value.API_BASE_URL);
        if (
          url.protocol !== "https:" ||
          url.origin !== api.origin ||
          url.pathname !== "/v1/connectors/google/calendar/notifications" ||
          url.search ||
          url.hash
        ) {
          throw new Error();
        }
      } catch {
        context.addIssue({
          code: "custom",
          message:
            "GOOGLE_CALENDAR_WEBHOOK_URL must be the exact HTTPS Calendar notification route on API_BASE_URL.",
          path: ["GOOGLE_CALENDAR_WEBHOOK_URL"],
        });
      }
    }
    if (value.TEXTING_ENABLED === "true") {
      for (const name of [
        "TWILIO_ACCOUNT_SID",
        "TWILIO_AUTH_TOKEN",
        "TWILIO_MESSAGING_SERVICE_SID",
        "TWILIO_VERIFY_SERVICE_SID",
        "TWILIO_PHONE_NUMBER",
      ] as const) {
        if (!value[name].trim()) {
          context.addIssue({
            code: "custom",
            message: `${name} is required when texting is enabled.`,
            path: [name],
          });
        }
      }
    }
    if (value.NODE_ENV !== "production") return;
    for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] as const) {
      if (!value[key].trim()) {
        context.addIssue({
          code: "custom",
          message: `Production requires ${key}.`,
          path: [key],
        });
      }
    }
    if (!value.EMAIL_FROM) {
      context.addIssue({
        code: "custom",
        message: "EMAIL_FROM is required in production for account verification and recovery.",
        path: ["EMAIL_FROM"],
      });
    }
    if (!value.RESEND_API_KEY) {
      context.addIssue({
        code: "custom",
        message: "RESEND_API_KEY is required in production for account verification and recovery.",
        path: ["RESEND_API_KEY"],
      });
    }
    if (!value.OWNER_EMAILS.trim()) {
      context.addIssue({
        code: "custom",
        message: "OWNER_EMAILS is required in production to control invitations.",
        path: ["OWNER_EMAILS"],
      });
    }
    if (!value.MCP_INTERNAL_SECRET) {
      context.addIssue({
        code: "custom",
        message:
          "MCP_INTERNAL_SECRET is required in production to protect the MCP-to-API boundary.",
        path: ["MCP_INTERNAL_SECRET"],
      });
    }
    if (value.REGISTRATION_MODE !== "invite") {
      context.addIssue({
        code: "custom",
        message: "Production registration must remain invite-only.",
        path: ["REGISTRATION_MODE"],
      });
    }
  });

function sourceIdentifiesRevision(sourceUrl: string, revision: string): boolean {
  const url = new URL(sourceUrl);
  const pathSegments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  return (
    pathSegments.includes(revision) ||
    [...url.searchParams.values()].includes(revision) ||
    url.hash.slice(1).split(/[/:]/).filter(Boolean).map(decodeURIComponent).includes(revision)
  );
}

export type AppConfig = {
  nativePush?: import("./notifications/native-push-transport.js").ApnsConfig;
  agentSkillRevision?: string;
  agentSkillSourceUrl?: string;
  agentSkillVersion?: string;
  allowedOrigins: string[];
  authRateLimitMaxRequests?: number;
  authRateLimitWindowSeconds?: number;
  apiBaseUrl: string;
  apiShutdownTimeoutMs: number;
  appBaseUrl: string;
  databaseUrl: string;
  emailFrom: string;
  encryptionKey: string;
  googleClientId: string;
  googleClientSecret: string;
  /** Close Mail and Calendar to agents on accounts where they hold Google data. */
  googleAgentAccessWithheld?: boolean;
  googleCalendarPushEnabled?: boolean;
  googleCalendarWebhookUrl?: string;
  googleGmailPubsubSubscription?: string;
  googleGmailPubsubTopic?: string;
  googleGmailPushAudience?: string;
  googleGmailPushEnabled?: boolean;
  googleGmailPushServiceAccount?: string;
  googleRedirectUri: string;
  icloudMailIdleConcurrency?: number;
  icloudMailIdleEnabled?: boolean;
  logLevel: "debug" | "info" | "warn" | "error";
  /** The API origin and MCP resource that connections made before a domain move still use. */
  legacyApiBaseUrl?: string;
  legacyAppBaseUrl?: string;
  legacyMcpResourceUrl?: string;
  mcpResourceUrl?: string;
  mcpInternalSecret?: string;
  port: number;
  plaidClientId: string;
  plaidEnvironment: "sandbox" | "development" | "production";
  /** The universal link Plaid returns to after bank sign-in in the iPhone app; unset by default. */
  plaidIosRedirectUri?: string;
  plaidSecret: string;
  /** Public Plaid webhook destination; unset, the route is absent and Items are not registered. */
  plaidWebhookUrl?: string;
  production: boolean;
  ownerEmails?: string[];
  registrationMode?: "invite" | "open";
  resendApiKey: string;
  sessionCookieName: string;
  sessionTtlDays: number;
  trustProxy?: boolean;
  /** Accept public waitlist requests; only a release with the confirmation page sets this. */
  waitlistRequests?: boolean;
  texting?: {
    accountSid: string;
    authToken: string;
    enabled: boolean;
    financeSmsEnabled?: boolean;
    messagingServiceSid: string;
    senderPhoneNumber: string;
    verifyServiceSid: string;
  };
  xClientId: string;
  xClientSecret: string;
  xRedirectUri: string;
  /** Cloud storage offers Dropbox only when both are set. */
  dropboxClientId?: string;
  dropboxClientSecret?: string;
};

export function loadConfig(environment: NodeJS.ProcessEnv): AppConfig {
  const value = configSchema.parse(environment);
  if (value.NATIVE_PUSH_ENABLED === "true") {
    if (
      !/^[A-Z0-9]{10}$/.test(value.APNS_TEAM_ID) ||
      !/^[A-Z0-9]{10}$/.test(value.APNS_KEY_ID) ||
      value.APNS_TOPIC !== "app.personal-os.mobile" ||
      (value.NODE_ENV === "production" && value.APNS_ENVIRONMENT !== "production")
    )
      throw new Error("Native push configuration is invalid.");
    try {
      const encoded = value.APNS_PRIVATE_KEY_BASE64;
      if (!encoded || Buffer.from(encoded, "base64").toString("base64") !== encoded)
        throw new Error();
      const key = createPrivateKey(Buffer.from(encoded, "base64").toString("utf8"));
      if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1")
        throw new Error();
    } catch {
      throw new Error("Native push requires a valid base64-encoded APNs P-256 private key.");
    }
  }
  return {
    agentSkillRevision: value.AGENT_SKILL_REVISION,
    agentSkillSourceUrl:
      value.AGENT_SKILL_SOURCE_URL ??
      new URL(officialAgentSkill.sourcePath, value.APP_BASE_URL).href,
    agentSkillVersion: value.AGENT_SKILL_VERSION,
    allowedOrigins: value.ALLOWED_ORIGINS
      ? [
          ...new Set([
            value.APP_BASE_URL,
            ...value.ALLOWED_ORIGINS.split(",").map((item) => item.trim()),
          ]),
        ]
      : [value.APP_BASE_URL],
    nativePush: {
      enabled: value.NATIVE_PUSH_ENABLED === "true",
      teamId: value.APNS_TEAM_ID,
      keyId: value.APNS_KEY_ID,
      privateKey: Buffer.from(value.APNS_PRIVATE_KEY_BASE64, "base64").toString("utf8"),
      topic: value.APNS_TOPIC,
      environment: value.APNS_ENVIRONMENT,
    },
    authRateLimitMaxRequests: value.AUTH_RATE_LIMIT_MAX_REQUESTS,
    authRateLimitWindowSeconds: value.AUTH_RATE_LIMIT_WINDOW_SECONDS,
    apiBaseUrl: value.API_BASE_URL,
    apiShutdownTimeoutMs: value.API_SHUTDOWN_TIMEOUT_MS,
    appBaseUrl: value.APP_BASE_URL,
    databaseUrl: value.DATABASE_URL,
    emailFrom: value.EMAIL_FROM,
    encryptionKey: value.APP_ENCRYPTION_KEY,
    googleClientId: value.GOOGLE_CLIENT_ID,
    googleClientSecret: value.GOOGLE_CLIENT_SECRET,
    googleAgentAccessWithheld: value.GOOGLE_AGENT_ACCESS_WITHHELD === "true",
    googleCalendarPushEnabled: value.GOOGLE_CALENDAR_PUSH_ENABLED === "true",
    googleCalendarWebhookUrl: value.GOOGLE_CALENDAR_WEBHOOK_URL,
    googleGmailPubsubSubscription: value.GOOGLE_GMAIL_PUBSUB_SUBSCRIPTION,
    googleGmailPubsubTopic: value.GOOGLE_GMAIL_PUBSUB_TOPIC,
    googleGmailPushAudience: value.GOOGLE_GMAIL_PUSH_AUDIENCE,
    googleGmailPushEnabled: value.GOOGLE_GMAIL_PUSH_ENABLED === "true",
    googleGmailPushServiceAccount: value.GOOGLE_GMAIL_PUSH_SERVICE_ACCOUNT,
    googleRedirectUri: value.GOOGLE_REDIRECT_URI,
    icloudMailIdleConcurrency: value.ICLOUD_MAIL_IDLE_CONCURRENCY,
    icloudMailIdleEnabled: value.ICLOUD_MAIL_IDLE_ENABLED === "true",
    ...(value.LEGACY_API_BASE_URL ? { legacyApiBaseUrl: value.LEGACY_API_BASE_URL } : {}),
    ...(value.LEGACY_APP_BASE_URL ? { legacyAppBaseUrl: value.LEGACY_APP_BASE_URL } : {}),
    ...(value.LEGACY_MCP_RESOURCE_URL
      ? { legacyMcpResourceUrl: value.LEGACY_MCP_RESOURCE_URL }
      : {}),
    logLevel: value.LOG_LEVEL,
    mcpResourceUrl: value.MCP_RESOURCE_URL ?? `${value.API_BASE_URL}/mcp`,
    ...(value.MCP_INTERNAL_SECRET ? { mcpInternalSecret: value.MCP_INTERNAL_SECRET } : {}),
    port: value.PORT,
    plaidClientId: value.PLAID_CLIENT_ID,
    plaidEnvironment: value.PLAID_ENV,
    ...(value.PLAID_IOS_REDIRECT_URI.trim()
      ? { plaidIosRedirectUri: value.PLAID_IOS_REDIRECT_URI.trim() }
      : {}),
    plaidSecret: value.PLAID_SECRET,
    ...(value.PLAID_WEBHOOK_URL.trim() ? { plaidWebhookUrl: value.PLAID_WEBHOOK_URL.trim() } : {}),
    production: value.NODE_ENV === "production",
    ownerEmails: value.OWNER_EMAILS.split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
    registrationMode: value.REGISTRATION_MODE,
    resendApiKey: value.RESEND_API_KEY,
    sessionCookieName: value.SESSION_COOKIE_NAME,
    sessionTtlDays: value.SESSION_TTL_DAYS,
    trustProxy: value.TRUST_PROXY === "true",
    // This release ships the browser page that opens emailed confirmation links.
    waitlistRequests: true,
    texting: {
      accountSid: value.TWILIO_ACCOUNT_SID,
      authToken: value.TWILIO_AUTH_TOKEN,
      enabled: value.TEXTING_ENABLED === "true",
      financeSmsEnabled: value.FINANCE_SMS_ENABLED === "true",
      messagingServiceSid: value.TWILIO_MESSAGING_SERVICE_SID,
      senderPhoneNumber: value.TWILIO_PHONE_NUMBER,
      verifyServiceSid: value.TWILIO_VERIFY_SERVICE_SID,
    },
    xClientId: value.X_CLIENT_ID,
    xClientSecret: value.X_CLIENT_SECRET,
    xRedirectUri: value.X_REDIRECT_URI,
    dropboxClientId: value.DROPBOX_CLIENT_ID,
    dropboxClientSecret: value.DROPBOX_CLIENT_SECRET,
  };
}
