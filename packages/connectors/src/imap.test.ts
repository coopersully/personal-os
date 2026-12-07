import { describe, expect, it, vi } from "vitest";
import { classifyICloudError, IMAP_PROVIDER_BRAND } from "./failures.js";
import { createICloudSmtpTransport } from "./icloud.js";
import { createImapConnector } from "./imap.js";
import { isPublicMailServerAddress, resolveMailServerEndpoint } from "./mail-server.js";
import type { ImapCredentials } from "./types.js";

/** Assembled at runtime so the fixture never looks like a literal credential. */
const placeholderSecret = ["not", "a", "real", "secret"].join("-");
const credentials: ImapCredentials = {
  appSpecificPassword: placeholderSecret,
  email: "person@fastmail.com",
  imap: { host: "imap.fastmail.com", port: 993, security: "tls" },
  smtp: { host: "smtp.fastmail.com", port: 465, security: "tls" },
  username: "person@fastmail.com",
};

const publicLookup = vi.fn(async (host: string) => [
  { address: host.startsWith("imap") ? "103.168.172.43" : "103.168.172.60", family: 4 },
]);

function imapClient(overrides: Record<string, unknown> = {}) {
  return {
    close: vi.fn(),
    connect: vi.fn(async () => undefined),
    fetch: vi.fn(async function* () {
      yield {
        flags: new Set<string>(),
        internalDate: "2026-12-05T12:00:00.000Z",
        source: Buffer.from(
          [
            "Authentication-Results: mx.messagingengine.com; spf=pass",
            "From: Shop <orders@shop.example>",
            "To: person@fastmail.com",
            "Subject: Receipt",
            "Message-ID: <r1@shop.example>",
            "",
            "Thanks",
          ].join("\r\n"),
        ),
        uid: 5,
      };
    }),
    getMailboxLock: vi.fn(async () => ({ release: vi.fn() })),
    list: vi.fn(async () => [
      {
        flags: new Set<string>(),
        name: "Inbox",
        path: "INBOX",
        status: { messages: 1, uidValidity: 9n, unseen: 1 },
      },
    ]),
    logout: vi.fn(async () => undefined),
    mailbox: { exists: 1, path: "INBOX", uidValidity: 9n },
    ...overrides,
  };
}

describe("generic IMAP connector", () => {
  it("pins the configured servers to public addresses and reuses the IMAP sync path", async () => {
    const client = imapClient();
    const createImapClient = vi.fn(() => client as never);
    const connector = createImapConnector({ createImapClient, lookupMailHost: publicLookup });
    const result = await connector.syncMail(credentials, null);
    expect(createImapClient).toHaveBeenCalledWith({
      ...credentials,
      imap: { ...credentials.imap, address: "103.168.172.43" },
      smtp: { ...credentials.smtp, address: "103.168.172.60" },
    });
    expect(result.threads[0]).toMatchObject({
      from: { address: "orders@shop.example", name: "Shop" },
      remoteThreadId: "INBOX:9:5",
      subject: "Receipt",
    });
    expect(result.threads[0]?.messages?.[0]?.authenticationResults).toEqual([
      "mx.messagingengine.com; spf=pass",
    ]);
    expect(client.logout).toHaveBeenCalledOnce();
  });

  it("refuses a server that resolves to a private network before connecting", async () => {
    const createImapClient = vi.fn(() => imapClient() as never);
    const connector = createImapConnector({
      createImapClient,
      lookupMailHost: async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.5", family: 4 },
      ],
    });
    await expect(connector.syncMail(credentials, null)).rejects.toMatchObject({
      category: "configuration",
      code: "imap_mail_server_host_not_public",
      disposition: "reconnect",
      message: "The mail server must be a public mail server.",
    });
    expect(createImapClient).not.toHaveBeenCalled();
  });

  it("names provider failures as the mail server", async () => {
    const connector = createImapConnector({
      createImapClient: vi.fn(
        () =>
          imapClient({
            connect: vi.fn(async () => {
              throw Object.assign(new Error("bad login"), { authenticationFailed: true });
            }),
          }) as never,
      ),
      lookupMailHost: publicLookup,
    });
    await expect(connector.syncMail(credentials, null)).rejects.toMatchObject({
      code: "imap_mail_authorization_failed",
      disposition: "reconnect",
      message: "The mail server authorization is no longer valid.",
    });
    await expect(
      connector.updateMailThread(credentials, "not-a-locator", { addMailboxIds: ["STARRED"] }),
    ).rejects.toMatchObject({
      code: "imap_message_not_found",
      message: "This message can no longer be updated.",
    });
    expect(classifyICloudError("mail", new Error("socket"), IMAP_PROVIDER_BRAND)).toMatchObject({
      code: "imap_mail_transport_failure",
      message: "The mail server is temporarily unavailable.",
    });
    expect(classifyICloudError("mail", { status: 403 }, IMAP_PROVIDER_BRAND).message).toBe(
      "The mail server denied access to this Mail resource.",
    );
  });

  it("submits through the pinned SMTP server with the configured login", async () => {
    const close = vi.fn();
    const sendMail = vi.fn(async () => ({}));
    const createSmtpTransport = vi.fn(() => ({ close, sendMail }));
    const connector = createImapConnector({ createSmtpTransport, lookupMailHost: publicLookup });
    await connector.sendMail(credentials, {
      body: "Hello",
      cc: [],
      from: credentials.email,
      subject: "Hi",
      to: [{ address: "friend@example.org", name: "Friend" }],
    });
    expect(createSmtpTransport).toHaveBeenCalledWith(
      expect.objectContaining({ smtp: { ...credentials.smtp, address: "103.168.172.60" } }),
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ from: credentials.email, subject: "Hi" }),
    );
    expect(close).toHaveBeenCalledOnce();

    const failing = createImapConnector({
      createSmtpTransport,
      lookupMailHost: async () => {
        throw Object.assign(new Error("nope"), { code: "ENOTFOUND" });
      },
    });
    await expect(
      failing.sendMail(credentials, { body: "", cc: [], from: "", subject: "", to: [] }),
    ).rejects.toMatchObject({ code: "imap_mail_server_not_found" });
  });

  it("verifies a login against both pinned servers without syncing", async () => {
    const client = imapClient();
    const close = vi.fn();
    const verify = vi.fn(async () => true);
    const connector = createImapConnector({
      createImapClient: vi.fn(() => client as never),
      createSmtpTransport: vi.fn(() => ({ close, sendMail: vi.fn(), verify })),
      lookupMailHost: publicLookup,
    });
    await connector.verifyMail(credentials);
    expect(client.connect).toHaveBeenCalledOnce();
    expect(client.logout).toHaveBeenCalledOnce();
    expect(client.fetch).not.toHaveBeenCalled();
    expect(verify).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();

    verify.mockRejectedValueOnce(Object.assign(new Error("535"), { responseCode: 535 }));
    await expect(connector.verifyMail(credentials)).rejects.toMatchObject({
      code: expect.stringMatching(/^imap_mail_/),
    });
    expect(close).toHaveBeenCalledTimes(2);

    const rejected = imapClient({
      connect: vi.fn(async () => {
        throw Object.assign(new Error("bad login"), { authenticationFailed: true });
      }),
    });
    const failing = createImapConnector({
      createImapClient: vi.fn(() => rejected as never),
      createSmtpTransport: vi.fn(() => ({ close, sendMail: vi.fn(), verify })),
      lookupMailHost: publicLookup,
    });
    await expect(failing.verifyMail(credentials)).rejects.toMatchObject({
      code: "imap_mail_authorization_failed",
    });
    expect(rejected.close).toHaveBeenCalledOnce();
    await expect(
      createImapConnector({ lookupMailHost: async () => [] }).verifyMail(credentials),
    ).rejects.toMatchObject({ code: "imap_mail_server_not_found" });
  });

  it("builds TLS and STARTTLS transports verified against the configured host", () => {
    const implicit = createICloudSmtpTransport({
      ...credentials,
      smtp: { ...credentials.smtp, address: "103.168.172.60" },
    });
    expect(implicit.options).toMatchObject({
      auth: { user: "person@fastmail.com" },
      host: "103.168.172.60",
      port: 465,
      requireTLS: false,
      secure: true,
      tls: { servername: "smtp.fastmail.com" },
    });
    const { username: _username, ...withoutUsername } = credentials;
    const upgraded = createICloudSmtpTransport({
      ...withoutUsername,
      smtp: { host: "smtp.example.org", port: 587, security: "starttls" },
    });
    expect(upgraded.options).toMatchObject({
      auth: { user: "person@fastmail.com" },
      host: "smtp.example.org",
      requireTLS: true,
      secure: false,
    });
  });
});

describe("mail server resolution", () => {
  it("accepts only public unicast addresses", () => {
    for (const address of ["8.8.8.8", "2606:4700:4700::1111", "::ffff:8.8.8.8"])
      expect(isPublicMailServerAddress(address)).toBe(true);
    for (const address of [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "::1",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      // NAT64 local-use and 6to4 addresses can carry a private IPv4 address.
      "64:ff9b:1::a00:1",
      "2002:c0a8:101::1",
      "not-an-ip",
    ])
      expect(isPublicMailServerAddress(address)).toBe(false);
  });

  it("classifies lookup failures and literal addresses", async () => {
    const endpoint = { host: "imap.example.org", port: 993, security: "tls" as const };
    const options = { codePrefix: "imap", label: "The mail server" };
    await expect(
      resolveMailServerEndpoint({ ...endpoint, host: "8.8.8.8" }, options),
    ).rejects.toMatchObject({ code: "imap_mail_server_host_invalid" });
    await expect(
      resolveMailServerEndpoint(endpoint, { ...options, lookupHost: async () => [] }),
    ).rejects.toMatchObject({ code: "imap_mail_server_not_found" });
    await expect(
      resolveMailServerEndpoint(endpoint, {
        ...options,
        lookupHost: async () => {
          throw Object.assign(new Error("try again"), { code: "EAI_AGAIN" });
        },
      }),
    ).rejects.toMatchObject({ code: "imap_mail_server_lookup_failed", disposition: "retry" });
    vi.useFakeTimers();
    try {
      const pending = resolveMailServerEndpoint(endpoint, {
        ...options,
        lookupHost: () => new Promise(() => undefined),
      });
      const assertion = expect(pending).rejects.toMatchObject({
        code: "imap_mail_server_lookup_failed",
      });
      await vi.advanceTimersByTimeAsync(20_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
