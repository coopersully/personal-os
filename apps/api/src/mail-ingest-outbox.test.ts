import { mailMessageIngestedEventSchema } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import {
  buildMailMessageIngestedEvent,
  isInboundMailMessage,
  mailIngestDedupeKey,
  retryDelayMs,
} from "./mail-ingest-outbox.js";

const roles = new Map([
  ["INBOX", "inbox" as const],
  ["SENT", "sent" as const],
  ["SPAM", "spam" as const],
]);

describe("mail ingest outbox helpers", () => {
  it("classifies inbound mail by sender and mailbox membership", () => {
    const from = { address: "a@example.com", name: null };
    const inbound = (
      mailboxIds: string[] | undefined,
      accountAddress: string | null = "me@x.com",
    ) =>
      isInboundMailMessage({
        accountAddress,
        mailboxRoles: roles,
        message: mailboxIds ? { from, mailboxIds } : { from },
      });
    expect(inbound(["INBOX"])).toBe(true);
    expect(inbound(undefined)).toBe(true);
    expect(inbound(["Label_custom"])).toBe(true);
    expect(inbound(["SENT", "SPAM"])).toBe(false);
    expect(inbound(["INBOX", "SPAM"])).toBe(true);
    expect(inbound(["INBOX"], null)).toBe(true);
    expect(inbound(["INBOX"], " A@Example.com ")).toBe(false);
  });

  it("keys messages by RFC Message-ID, else the provider id", () => {
    expect(mailIngestDedupeKey({ messageId: " <A@B> ", remoteMessageId: "r" })).toBe(
      "rfc822:<a@b>",
    );
    expect(mailIngestDedupeKey({ messageId: null, remoteMessageId: "r" })).toBe("remote:r");
  });

  it("backs off one, five, fifteen then sixty minutes", () => {
    expect([1, 2, 3, 4, 9].map(retryDelayMs)).toEqual([
      60_000, 300_000, 900_000, 3_600_000, 3_600_000,
    ]);
    expect(retryDelayMs(0)).toBe(60_000);
  });

  it("uses connector-attested Gmail evidence and omits empty optional fields", () => {
    const event = buildMailMessageIngestedEvent({
      accountAddress: null,
      accountId: "00000000-0000-4000-8000-000000000001",
      message: {
        authenticationResults: ["mx.google.com; dkim=pass; spf=fail; dmarc=none"],
        authenticationEvidence: {
          source: "provider",
          authenticationResults: ["mx.google.com; dkim=pass; spf=fail; dmarc=none"],
        },
        bodyText: "Receipt",
        cc: [],
        from: { address: "Shop@Example.com", name: " " },
        receivedAt: new Date("2026-12-05T00:00:00.000Z"),
        remoteMessageId: "gmail-1",
        to: [],
      },
      messageId: "00000000-0000-4000-8000-000000000002",
      ownerId: "00000000-0000-4000-8000-000000000003",
      provider: "google",
      subject: "Receipt",
      threadId: "00000000-0000-4000-8000-000000000004",
    });
    expect(mailMessageIngestedEventSchema.parse({ ...event, schemaVersion: 1 })).toEqual({
      ...event,
      schemaVersion: 1,
      authentication: { dkim: "unknown", dmarc: "unknown", spf: "unknown" },
    });
    expect(mailMessageIngestedEventSchema.parse(event)).toEqual(event);
    expect(event).toEqual({
      accountId: "00000000-0000-4000-8000-000000000001",
      authentication: { dkim: "pass", dmarc: "none", spf: "fail" },
      from: { address: "shop@example.com" },
      messageId: "00000000-0000-4000-8000-000000000002",
      ownerId: "00000000-0000-4000-8000-000000000003",
      provider: "google",
      providerRevision: null,
      receivedAt: "2026-12-05T00:00:00.000Z",
      schemaVersion: 2,
      subject: "Receipt",
      textBody: "Receipt",
      threadId: "00000000-0000-4000-8000-000000000004",
      to: [],
    });
  });

  it("leaves raw generic IMAP unknown even when its authserv-id is configured", () => {
    const build = (authservIds?: string[]) =>
      buildMailMessageIngestedEvent({
        accountAddress: null,
        accountId: "00000000-0000-4000-8000-000000000001",
        ...(authservIds ? { authservIds } : {}),
        message: {
          authenticationResults: ["mx.fastmail.example; dkim=pass; spf=pass; dmarc=pass"],
          bodyText: "Hi",
          cc: [],
          from: { address: "a@example.com", name: null },
          receivedAt: new Date("2026-12-05T00:00:00.000Z"),
          remoteMessageId: "imap-1",
          to: [],
        },
        messageId: "00000000-0000-4000-8000-000000000002",
        ownerId: "00000000-0000-4000-8000-000000000003",
        provider: "imap",
        subject: "Hi",
        threadId: "00000000-0000-4000-8000-000000000004",
      }).authentication;
    expect(build()).toEqual({ dkim: "unknown", dmarc: "unknown", spf: "unknown" });
    expect(build(["fastmail.example"])).toEqual({
      dkim: "unknown",
      dmarc: "unknown",
      spf: "unknown",
    });
  });

  it("bounds provider values so a malformed message never blocks projection", () => {
    const event = buildMailMessageIngestedEvent({
      accountAddress: "me@example.com",
      accountId: "00000000-0000-4000-8000-000000000001",
      message: {
        bodyText: "",
        cc: [{ address: `${"x".repeat(600)}@example.com`, name: null }],
        from: { address: "a@example.com", name: null },
        receivedAt: new Date(Number.NaN),
        remoteMessageId: "r",
        to: [{ address: "", name: null }],
      },
      messageId: "00000000-0000-4000-8000-000000000002",
      ownerId: "00000000-0000-4000-8000-000000000003",
      provider: "imap",
      subject: "s".repeat(3_000),
      threadId: "00000000-0000-4000-8000-000000000004",
    });
    expect(event).toMatchObject({
      deliveredTo: "me@example.com",
      receivedAt: "1970-01-01T00:00:00.000Z",
      textBody: "",
      to: [],
    });
    expect(event.subject).toHaveLength(2_000);
  });
});
