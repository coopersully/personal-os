import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  confirmMailDelivery,
  type MailDeliveryDraft,
  type MailDeliveryPort,
  type MailDeliveryRecord,
  pickupMailDelivery,
  prepareMailDeliveryFiles,
} from "../apps/api/src/mail/delivery-confirmation.js";
import type { SendRemoteMailInput } from "../packages/connectors/src/index.js";
import {
  createICloudConnector,
  DISABLED_EXTENDED_MAIL_MIME,
  mailDeliveryMime,
  renderMailMime,
} from "../packages/connectors/src/index.js";
import { simpleParser } from "../packages/connectors/test-support/mail-parser.js";

const capability = { html: true, attachments: true, bccEnvelope: true, maxBytes: 100_000 };
const input = (): SendRemoteMailInput => ({
  from: "owner@example.com",
  to: [{ address: "to@example.com", name: null }],
  cc: [{ address: "cc@example.com", name: null }],
  bcc: [{ address: "private@example.com", name: null }],
  subject: "Exact reply",
  body: "Plain fallback",
  html: "<p>Plain <strong>fallback</strong></p>",
});

describe("confirmed Mail MIME boundary", () => {
  it("round-trips each account's confirmed bytes and same filename with private SMTP envelope", async () => {
    for (const accountId of ["personal", "work"]) {
      const bytes = Buffer.from(`${accountId}: exact bytes\0☃`);
      const source = input();
      const draft: MailDeliveryDraft = {
        ownerId: "owner",
        accountId,
        draftId: accountId,
        revision: "d1",
        aliasId: accountId,
        aliasRevision: "a1",
        parent: null,
        to: source.to.map((value) => value.address),
        cc: source.cc.map((value) => value.address),
        bcc: (source.bcc ?? []).map((value) => value.address),
        subject: source.subject,
        bodyText: source.body,
        bodyHtml: source.html ?? null,
        files: [
          {
            id: `${accountId}/file`,
            ownerId: "owner",
            objectRevision: "v1",
            filename: "receipt-☃.bin",
            contentType: "application/octet-stream",
            uploadComplete: true,
            size: bytes.length,
            contentHash: createHash("sha256").update(bytes).digest("hex"),
          },
        ],
      };
      const identity = {
        state: "verified" as const,
        ownerId: "owner",
        accountId,
        aliasId: accountId,
        aliasRevision: "a1",
        address: `${accountId}@example.com`,
        authorityRevision: "g1",
        sendingSupported: true,
      };
      const confirmed = confirmMailDelivery({
        id: accountId,
        draft,
        identity,
        now: 100,
        holdUntil: 100,
        expiresAt: 200,
      });
      if (confirmed.state !== "confirmed") throw new Error("Missing confirmation");
      let record: MailDeliveryRecord | null = {
        confirmation: confirmed.confirmation,
        state: "confirmed",
      };
      const port: MailDeliveryPort = {
        transact: async (_owner, _id, operation) => {
          const next = operation(record, { draft, identity, now: 100, parentAccessible: true });
          record = next.record;
          return next.result;
        },
      };
      const picked = await pickupMailDelivery(port, {
        ownerId: "owner",
        confirmationId: accountId,
        claimId: "claim",
      });
      if (picked.state !== "submitted") throw new Error("Missing pickup");
      const prepared = await prepareMailDeliveryFiles(picked, async (descriptor) => {
        expect(descriptor.id).toBe(`${accountId}/file`);
        return { objectRevision: "v1", bytes };
      });
      if (prepared.state !== "ready") throw new Error("File changed");
      const envelope = prepared.envelope;
      const rendered = await renderMailMime(
        {
          from: envelope.identity.address,
          to: envelope.to.map((address) => ({ address, name: null })),
          cc: envelope.cc.map((address) => ({ address, name: null })),
          bcc: envelope.bcc.map((address) => ({ address, name: null })),
          body: envelope.bodyText,
          html: envelope.bodyHtml ?? "",
          subject: envelope.subject,
          files: [...envelope.files],
        },
        capability,
      );
      const parsed = await simpleParser(rendered.raw);
      expect(parsed.attachments).toHaveLength(1);
      expect(parsed.attachments[0]).toMatchObject({
        filename: "receipt-☃.bin",
        contentType: "application/octet-stream",
      });
      expect(parsed.attachments[0]?.content.equals(bytes)).toBe(true);
      expect(parsed.text?.trim()).toBe("Plain fallback");
      expect(parsed.html).toContain("<strong>fallback</strong>");
      expect(parsed.bcc).toBeUndefined();
      expect(rendered.raw.toString()).not.toContain("private@example.com");
      expect(rendered.envelope.to).toEqual([
        "to@example.com",
        "cc@example.com",
        "private@example.com",
      ]);
      expect(rendered.envelope.from).toBe(`${accountId}@example.com`);
      const wrong = await prepareMailDeliveryFiles(picked, async () => ({
        objectRevision: "v2",
        bytes: Buffer.from("other account"),
      }));
      expect(wrong).toEqual({ state: "blocked", reason: "changed_file" });
    }
  });

  it("guards raw MIME without a blind envelope and defaults all extended delivery off", async () => {
    expect(() => mailDeliveryMime(input(), { ...capability, bccEnvelope: false })).toThrow(
      "separate supported envelope",
    );
    expect(() => mailDeliveryMime(input(), DISABLED_EXTENDED_MAIL_MIME)).toThrow("unsupported");
    const smtp = createICloudConnector({
      createSmtpTransport: () => {
        throw new Error("Transport must never be constructed");
      },
    });
    await expect(
      smtp.sendMail?.({ email: "owner@example.com", appSpecificPassword: "fixture" }, input()),
    ).rejects.toMatchObject({ name: "MailSendPreAcceptanceError" });
  });

  it("rejects changed bytes, aggregate/encoded limits and external file descriptors before composition", () => {
    const bytes = Buffer.from("approved");
    const file = {
      id: "file",
      ownerId: "owner",
      objectRevision: "v1",
      filename: "same.txt",
      contentType: "text/plain",
      size: bytes.length,
      contentHash: createHash("sha256").update(bytes).digest("hex"),
      bytesBase64: bytes.toString("base64"),
    };
    expect(() =>
      mailDeliveryMime(
        {
          ...input(),
          files: [{ ...file, bytesBase64: Buffer.from("modified").toString("base64") }],
        },
        capability,
      ),
    ).toThrow("changed");
    expect(() =>
      mailDeliveryMime({ ...input(), files: [file, file] }, { ...capability, maxBytes: 8 }),
    ).toThrow("limit");
    expect(() =>
      mailDeliveryMime(
        { ...input(), body: "a".repeat(20_000), files: [] },
        { ...capability, maxBytes: 25_000 },
      ),
    ).toThrow("limit");
    expect(() =>
      mailDeliveryMime(
        { ...input(), files: [{ ...file, ...{ path: "https://example.invalid/private" } }] },
        capability,
      ),
    ).toThrow();
    expect(() =>
      mailDeliveryMime(
        { ...input(), files: [{ ...file, filename: "unsafe\r\nBcc: other" }] },
        capability,
      ),
    ).toThrow();
  });
});
