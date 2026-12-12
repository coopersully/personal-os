import { describe, expect, it } from "vitest";
import {
  MAIL_MESSAGE_INGESTED_TEXT_BODY_MAX_CHARS,
  mailIngestTextBody,
  mailMessageIngestedEventSchema,
  parseMailAuthenticationResults,
} from "./mail-ingest.js";

describe("parseMailAuthenticationResults", () => {
  it("reads Gmail verdicts and the aligned DMARC domain", () => {
    expect(
      parseMailAuthenticationResults(
        [
          "mx.google.com; dkim=pass header.i=@bank.example header.s=s1 header.b=abc; spf=pass (google.com: domain of a@bank.example designates 1.2.3.4) smtp.mailfrom=a@bank.example; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=Bank.Example",
        ],
        { authservIds: ["mx.google.com"] },
      ),
    ).toEqual({ alignedDomain: "bank.example", dkim: "pass", dmarc: "pass", spf: "pass" });
  });

  it("combines iCloud's per-method headers and maps failures", () => {
    expect(
      parseMailAuthenticationResults(
        [
          "dmarc.icloud.com; dmarc=fail header.from=bank.example",
          "dkim-verifier.icloud.com; dkim=pass header.d=bank.example",
          "spf.icloud.com; spf=softfail smtp.mailfrom=bank.example",
        ],
        { authservIds: ["icloud.com"] },
      ),
    ).toEqual({ dkim: "pass", dmarc: "fail", spf: "fail" });
  });

  it("keeps the topmost trusted verdict and never lets a lower header upgrade it", () => {
    // A sender can plant a header with the provider's own authserv-id below the real one.
    expect(
      parseMailAuthenticationResults(
        [
          "mx.google.com; dkim=fail header.d=bank.example; spf=fail; dmarc=fail header.from=bank.example",
          "mx.google.com; dkim=pass; spf=pass; dmarc=pass header.from=bank.example",
        ],
        { authservIds: ["mx.google.com"] },
      ),
    ).toEqual({ dkim: "fail", dmarc: "fail", spf: "fail" });
    expect(
      parseMailAuthenticationResults(
        [
          "dkim-verifier.icloud.com; dkim=neutral (no signatures)",
          "dkim-verifier.icloud.com; dkim=pass header.d=bank.example",
        ],
        { authservIds: ["icloud.com"] },
      ).dkim,
    ).toBe("fail");
    // Several signatures checked in one header: any pass counts.
    expect(
      parseMailAuthenticationResults(
        ["mx.google.com; dkim=fail header.d=relay.example; dkim=pass header.d=bank.example"],
        { authservIds: ["mx.google.com"] },
      ).dkim,
    ).toBe("pass");
  });

  it("ignores forged headers from other authentication services", () => {
    expect(
      parseMailAuthenticationResults(
        ["attacker.example; dkim=pass; spf=pass; dmarc=pass header.from=bank.example"],
        { authservIds: ["mx.google.com"] },
      ),
    ).toEqual({ dkim: "unknown", dmarc: "unknown", spf: "unknown" });
  });

  it("trusts nothing when no authserv-id is configured", () => {
    const unknown = { dkim: "unknown", dmarc: "unknown", spf: "unknown" };
    expect(
      parseMailAuthenticationResults([
        "mx.fastmail.example; dkim=pass; spf=pass; dmarc=pass header.from=a.example",
      ]),
    ).toEqual(unknown);
    expect(
      parseMailAuthenticationResults(["mx.fastmail.example; dkim=pass"], { authservIds: [" "] }),
    ).toEqual(unknown);
  });

  it("returns unknown without headers and none for an empty result", () => {
    const mx = { authservIds: ["mx.example"] };
    expect(parseMailAuthenticationResults([], mx)).toEqual({
      dkim: "unknown",
      dmarc: "unknown",
      spf: "unknown",
    });
    expect(parseMailAuthenticationResults(["mx.example; none"], mx)).toEqual({
      dkim: "none",
      dmarc: "none",
      spf: "none",
    });
    expect(parseMailAuthenticationResults(["mx.example"], mx)).toEqual({
      dkim: "none",
      dmarc: "none",
      spf: "none",
    });
    expect(parseMailAuthenticationResults(["mx.example; dkim=temperror"], mx).dkim).toBe("unknown");
  });
});

describe("mailIngestTextBody", () => {
  it("prefers the text part and caps it", () => {
    expect(mailIngestTextBody({ bodyHtml: "<p>html</p>", bodyText: " plain " })).toBe("plain");
    expect(
      mailIngestTextBody({ bodyText: "a".repeat(MAIL_MESSAGE_INGESTED_TEXT_BODY_MAX_CHARS + 5) }),
    ).toHaveLength(MAIL_MESSAGE_INGESTED_TEXT_BODY_MAX_CHARS);
  });

  it("derives readable text from HTML-only mail", () => {
    expect(
      mailIngestTextBody({
        bodyHtml:
          "<html><head><style>p{}</style></head><body><p>Total:&nbsp;$12.50</p><!-- x --><div>Thanks &amp; bye&#33; &#x263A; &bogus; &#0;</div><script>alert(1)</script></body></html>",
        bodyText: "",
      }),
    ).toBe("Total: $12.50\nThanks & bye! ☺ &bogus; &#0;");
    expect(mailIngestTextBody({ bodyText: "<div>Gmail fallback</div>" })).toBe("Gmail fallback");
  });
});

describe("mailMessageIngestedEventSchema", () => {
  it("accepts a complete version 1 payload and rejects unknown fields", () => {
    const event = {
      accountId: "00000000-0000-4000-8000-000000000001",
      authentication: { dkim: "pass", dmarc: "unknown", spf: "none" },
      from: { address: "billing@bank.example", name: "Bank" },
      messageId: "00000000-0000-4000-8000-000000000002",
      ownerId: "00000000-0000-4000-8000-000000000003",
      provider: "imap",
      providerRevision: null,
      receivedAt: "2026-12-05T12:00:00.000Z",
      schemaVersion: 1,
      subject: "Statement",
      textBody: "Your statement is ready.",
      threadId: "00000000-0000-4000-8000-000000000004",
      to: ["me@example.com"],
    };
    expect(mailMessageIngestedEventSchema.parse(event)).toEqual(event);
    expect(() => mailMessageIngestedEventSchema.parse({ ...event, extra: true })).toThrow();
  });
});
