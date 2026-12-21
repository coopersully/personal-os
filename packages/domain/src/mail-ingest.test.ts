import { describe, expect, it } from "vitest";
import {
  MAIL_MESSAGE_INGESTED_TEXT_BODY_MAX_CHARS,
  mailIngestTextBody,
  mailMessageIngestedEventSchema,
  mailProviderAuthentication,
  parseMailAuthenticationResults,
} from "./mail-ingest.js";

function parseAttestedResults(
  headers: readonly string[],
  options: { authservIds?: readonly string[] } = {},
) {
  return parseMailAuthenticationResults(
    { source: "provider", authenticationResults: headers },
    options,
  );
}

describe("parseMailAuthenticationResults", () => {
  it("never trusts raw provider-looking headers, even after an incomplete stamp", () => {
    const raw = [
      "mx.google.com; dkim=pass header.d=bank.example",
      "mx.google.com; dmarc=pass header.from=bank.example",
    ];
    const unknown = { dkim: "unknown", dmarc: "unknown", spf: "unknown" };
    // @ts-expect-error Raw headers cannot satisfy the connector evidence contract.
    expect(mailProviderAuthentication("google", raw)).toEqual(unknown);
    // @ts-expect-error Raw headers are not connector evidence.
    expect(parseMailAuthenticationResults(raw, { authservIds: ["mx.google.com"] })).toEqual(
      unknown,
    );
    // Only the first result was attested. The sender's later DMARC claim is irrelevant.
    expect(
      mailProviderAuthentication("google", {
        source: "provider",
        authenticationResults: raw.slice(0, 1),
      }),
    ).toEqual({ dkim: "pass", dmarc: "none", spf: "none" });
  });

  it("rejects conflicting DMARC claims and keeps a consistent split iCloud result", () => {
    const authenticate = (authenticationResults: string[]) =>
      mailProviderAuthentication("icloud", {
        source: "provider",
        authenticationResults,
      });
    expect(
      authenticate([
        "dmarc.icloud.com; dmarc=pass header.from=bank.example",
        "dmarc.icloud.com; dmarc=fail header.from=bank.example",
      ]),
    ).toEqual({ dkim: "none", dmarc: "fail", spf: "none" });
    expect(
      authenticate([
        "dmarc.icloud.com; dmarc=pass header.from=bank.example; dmarc=pass header.from=evil.example",
      ]).dmarc,
    ).toBe("fail");
    expect(
      authenticate([
        "dmarc.icloud.com; dmarc=pass header.from=bank.example",
        "dkim-verifier.icloud.com; dkim=pass header.d=bank.example",
        "spf.icloud.com; spf=pass smtp.mailfrom=bank.example",
      ]),
    ).toEqual({ alignedDomain: "bank.example", dkim: "pass", dmarc: "pass", spf: "pass" });
  });

  it.each([
    "mx.google.com; dmarc=pass header.from=bank.example header.from=evil.example",
    "mx.google.com; dmarc=pass xheader.from=bank.example",
    'mx.google.com; dmarc=pass reason="header.from=bank.example"',
    'mx.google.com; dmarc=pass reason="oops; dmarc=pass header.from=bank.example"',
    "mx.google.com; dmarc=pass header.from=bank.example header.from=",
    'mx.google.com; dmarc=pass header.from=bank.example header.from=""',

    "mx.google.com; dmarc=pass header.from=bank.example header.from=bank.example",
    "mx.google.com; dmarc=pass-foo header.from=bank.example; dmarc=pass header.from=bank.example",
    "mx.google.com; dmarc=pass.foo header.from=bank.example",
  ])("rejects malformed or duplicate identity claims: %s", (result) => {
    expect(
      mailProviderAuthentication("google", { source: "provider", authenticationResults: [result] })
        .dmarc,
    ).toBe("fail");
  });

  it("ignores quoted reason properties without losing the real aligned domain", () => {
    expect(
      mailProviderAuthentication("google", {
        source: "provider",
        authenticationResults: [
          'mx.google.com; dmarc=pass reason="header.from=evil.example; dmarc=fail" header.from=bank.example',
        ],
      }),
    ).toMatchObject({ dmarc: "pass", alignedDomain: "bank.example" });
  });

  it("cannot inject methods through balanced nested comments", () => {
    expect(
      mailProviderAuthentication("google", {
        source: "provider",
        authenticationResults: [
          "mx.google.com; spf=pass (outer (inner); dmarc=pass header.from=bank.example ; tail)",
        ],
      }),
    ).toMatchObject({ spf: "pass", dmarc: "none" });
    expect(
      mailProviderAuthentication("google", {
        source: "provider",
        authenticationResults: [
          'mx.google.com; spf=pass (outer (inner\\) still inner) tail); dmarc=pass reason="ok" header.from=bank.example',
        ],
      }),
    ).toMatchObject({ spf: "pass", dmarc: "pass", alignedDomain: "bank.example" });
  });

  it.each([
    'mx.google.com; dmarc=pass header.from=bank.example reason="unterminated; dmarc=fail',
    "mx.google.com; dmarc=pass header.from=bank.example (unclosed",
    "mx.google.com; dmarc=pass header.from=bank.example )",
    `mx.google.com; ${"(".repeat(17)}hidden${")".repeat(17)} dmarc=pass header.from=bank.example`,
    `mx.google.com; dmarc=pass header.from=bank.example ${"x".repeat(65_536)}`,
  ])("rejects malformed trusted syntax even with another passing stamp", (malformed) => {
    expect(
      mailProviderAuthentication("google", {
        source: "provider",
        authenticationResults: [malformed, "mx.google.com; dmarc=pass header.from=bank.example"],
      }).dmarc,
    ).toBe("fail");
  });

  it("caps result count and aggregate size before any passing result can be used", () => {
    const pass = "mx.google.com; dmarc=pass header.from=bank.example";
    const authenticate = (authenticationResults: string[]) =>
      mailProviderAuthentication("google", { source: "provider", authenticationResults });
    expect(authenticate([...Array(63).fill(""), pass]).dmarc).toBe("pass");
    expect(authenticate([...Array(64).fill(""), pass]).dmarc).toBe("unknown");
    const padding = "x".repeat(65_536);
    expect(authenticate([padding, "x".repeat(65_536 - pass.length), pass]).dmarc).toBe("pass");
    expect(authenticate([padding, "x".repeat(65_537 - pass.length), pass]).dmarc).toBe("unknown");
  });

  it("reads Gmail verdicts and the aligned DMARC domain", () => {
    expect(
      parseAttestedResults(
        [
          "mx.google.com; dkim=pass header.i=@bank.example header.s=s1 header.b=abc; spf=pass (google.com: domain of a@bank.example designates 1.2.3.4) smtp.mailfrom=a@bank.example; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=Bank.Example",
        ],
        { authservIds: ["mx.google.com"] },
      ),
    ).toEqual({ alignedDomain: "bank.example", dkim: "pass", dmarc: "pass", spf: "pass" });
  });

  it("combines iCloud's per-method headers and maps failures", () => {
    expect(
      parseAttestedResults(
        [
          "dmarc.icloud.com; dmarc=fail header.from=bank.example",
          "dkim-verifier.icloud.com; dkim=pass header.d=bank.example",
          "spf.icloud.com; spf=softfail smtp.mailfrom=bank.example",
        ],
        { authservIds: ["icloud.com"] },
      ),
    ).toEqual({ dkim: "pass", dmarc: "fail", spf: "fail" });
  });

  it("fails closed on contradictory attested stamps", () => {
    // Contradictory attested results cannot establish a passing identity.
    expect(
      parseAttestedResults(
        [
          "mx.google.com; dkim=fail header.d=bank.example; spf=fail; dmarc=fail header.from=bank.example",
          "mx.google.com; dkim=pass; spf=pass; dmarc=pass header.from=bank.example",
        ],
        { authservIds: ["mx.google.com"] },
      ),
    ).toEqual({ dkim: "fail", dmarc: "fail", spf: "fail" });
    expect(
      parseAttestedResults(
        [
          "dkim-verifier.icloud.com; dkim=neutral (no signatures)",
          "dkim-verifier.icloud.com; dkim=pass header.d=bank.example",
        ],
        { authservIds: ["icloud.com"] },
      ).dkim,
    ).toBe("fail");
    // Several signatures checked in one header: any pass counts.
    expect(
      parseAttestedResults(
        ["mx.google.com; dkim=fail header.d=relay.example; dkim=pass header.d=bank.example"],
        { authservIds: ["mx.google.com"] },
      ).dkim,
    ).toBe("pass");
  });

  it("ignores forged headers from other authentication services", () => {
    expect(
      parseAttestedResults(
        ["attacker.example; dkim=pass; spf=pass; dmarc=pass header.from=bank.example"],
        { authservIds: ["mx.google.com"] },
      ),
    ).toEqual({ dkim: "unknown", dmarc: "unknown", spf: "unknown" });
  });

  it("trusts nothing when no authserv-id is configured", () => {
    const unknown = { dkim: "unknown", dmarc: "unknown", spf: "unknown" };
    expect(
      parseAttestedResults([
        "mx.fastmail.example; dkim=pass; spf=pass; dmarc=pass header.from=a.example",
      ]),
    ).toEqual(unknown);
    expect(
      parseAttestedResults(["mx.fastmail.example; dkim=pass"], {
        authservIds: [" "],
      }),
    ).toEqual(unknown);
  });

  it("returns unknown without headers and none for an empty result", () => {
    const mx = { authservIds: ["mx.example"] };
    expect(parseAttestedResults([], mx)).toEqual({
      dkim: "unknown",
      dmarc: "unknown",
      spf: "unknown",
    });
    expect(parseAttestedResults(["mx.example; none"], mx)).toEqual({
      dkim: "none",
      dmarc: "none",
      spf: "none",
    });
    expect(parseAttestedResults(["mx.example"], mx)).toEqual({
      dkim: "none",
      dmarc: "none",
      spf: "none",
    });
    expect(parseAttestedResults(["mx.example; dkim=temperror"], mx).dkim).toBe("unknown");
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
    expect(mailMessageIngestedEventSchema.parse(event)).toEqual({
      ...event,
      authentication: { dkim: "unknown", dmarc: "unknown", spf: "unknown" },
    });
    expect(() => mailMessageIngestedEventSchema.parse({ ...event, extra: true })).toThrow();
  });
});
