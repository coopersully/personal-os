import {
  connectImapInputSchema,
  createMailDraftInputSchema,
  formatMailSearch,
  MAIL_SERVER_PRESETS,
  mailAccountCapabilities,
  mailDraftSchema,
  mailSearchDateError,
  mailServerPreset,
  mailSetupAccountSchema,
  mailSummaryQuerySchema,
  mailThreadSchema,
  mailThreadSummarySchema,
  parseMailSearch,
  savedMailViewSchema,
  sendMailDraftInputSchema,
} from "./mail.js";

const accountId = "22222222-2222-4222-8222-222222222222";
/** Assembled at runtime so the fixture never looks like a literal credential. */
const placeholderSecret = ["not", "a", "real", "secret"].join("-");
const draftId = "11111111-1111-4111-8111-111111111111";
const now = "2026-08-28T12:00:00.000Z";

describe("Mail thread summaries", () => {
  const thread = {
    accountId,
    bodyText: "private body",
    from: { address: "maya@example.com", name: "Maya" },
    id: draftId,
    mailboxIds: [accountId],
    messageCount: 2,
    provider: "google",
    receivedAt: now,
    remoteThreadId: "provider-thread",
    snippet: "Preview",
    starred: false,
    subject: "Board packet",
    to: [{ address: "me@example.com", name: null }],
    unread: true,
    updatedAt: now,
  };

  it("strips body text, recipients and the provider thread identifier", () => {
    const summary = mailThreadSummarySchema.parse(thread);

    expect(summary).toEqual({
      accountId,
      from: thread.from,
      id: draftId,
      mailboxIds: [accountId],
      messageCount: 2,
      provider: "google",
      receivedAt: now,
      snippet: "Preview",
      starred: false,
      subject: "Board packet",
      unread: true,
      updatedAt: now,
    });
  });

  it("round-trips quoted Mail search filters and preserves unknown operators", () => {
    const input =
      'Berlin from:"Ada Smith" filename:"April 100%.pdf" after:2026-04-01 before:2026-05-01 account:Work has:attachment';
    const search = parseMailSearch(input);
    expect(search).toEqual({
      text: "Berlin",
      from: "Ada Smith",
      filename: "April 100%.pdf",
      after: "2026-04-01",
      before: "2026-05-01",
      account: "Work",
      attachment: true,
    });
    expect(formatMailSearch(search)).toBe(input);
    const duplicates = parseMailSearch("account:work from:ada account:home from:bob");
    expect(parseMailSearch(formatMailSearch(duplicates))).toEqual(duplicates);
    expect(parseMailSearch("FROM:ada from:bob has:unknown before:2026-02-30")).toMatchObject({
      from: "ada",
      text: "from:bob has:unknown before:2026-02-30",
    });
    expect(parseMailSearch('from:"unfinished')).toMatchObject({
      from: "",
      text: 'from:"unfinished',
    });
    expect(mailSearchDateError(search)).toBeNull();
    expect(mailSearchDateError({ after: "2026-02-30", before: "" })).toBeTruthy();
    expect(mailSearchDateError({ after: "2026-05-01", before: "2026-05-01" })).toBeTruthy();
    const match = { from: thread.from, receivedAt: now, filename: "April.pdf" };
    expect(
      mailThreadSummarySchema.parse({
        ...thread,
        match: { ...match, bodyText: "private", to: thread.to },
      }).match,
    ).toEqual(match);
  });

  it("keeps operator-shaped keywords literal after editing or clearing Mail search filters", () => {
    const parsed = parseMailSearch(
      'account:work account:home from:alice from:bob filename:a.txt filename:"b 2.txt" after:2026-04-01 after:2026-04-02 before:2026-06-01 before:2026-06-02 has:attachment has:attachment',
    );
    expect(parsed.text).toBe(
      'account:home from:bob filename:"b 2.txt" after:2026-04-02 before:2026-06-02 has:attachment',
    );
    for (const edited of [
      parsed,
      { ...parsed, account: "other", from: "Claire" },
      { ...parseMailSearch(""), text: parsed.text },
      { ...parseMailSearch(""), text: 'keywords:"from:test" account:home has:attachment' },
    ]) {
      const formatted = formatMailSearch(edited);
      expect(parseMailSearch(formatted)).toEqual(edited);
      expect(formatMailSearch(parseMailSearch(formatted))).toBe(formatted);
    }
  });

  it("round-trips saved Mail views and keeps duplicate or unsupported filters literal", () => {
    const search = parseMailSearch(
      "intent:receipt intent:delivery reply:needed reply:waiting reply:unknown",
    );
    expect(search).toMatchObject({
      intent: "receipt",
      reply: "needed",
      text: "intent:delivery reply:waiting reply:unknown",
    });
    expect(parseMailSearch(formatMailSearch(search))).toEqual(search);
    const view = {
      id: draftId,
      name: "Bills",
      accountIds: [accountId],
      query: "intent:receipt reply:needed",
    };
    expect(savedMailViewSchema.parse(view)).toEqual(view);
    for (const invalid of [
      { accountIds: [] },
      { accountIds: [accountId, accountId] },
      { query: "account:home" },
      { query: `account:${draftId}` },
      { query: "a".repeat(201) },
      { name: " " },
      { query: "after:2026-05-01 before:2026-04-01" },
    ])
      expect(savedMailViewSchema.safeParse({ ...view, ...invalid }).success).toBe(false);
  });

  it("leaves the full thread contract used by the web client unchanged", () => {
    expect(mailThreadSchema.parse(thread)).toEqual(thread);
    for (const field of ["bodyText", "remoteThreadId", "to"]) {
      const { [field]: _omitted, ...partial } = thread as Record<string, unknown>;
      expect(mailThreadSchema.safeParse(partial).success).toBe(false);
    }
  });

  it("requires both cursor fields together and keeps the list filters", () => {
    expect(mailSummaryQuerySchema.parse({ mailboxRole: "inbox", unread: "true" })).toEqual({
      limit: 100,
      mailboxRole: "inbox",
      unread: true,
    });
    expect(
      mailSummaryQuerySchema.parse({ beforeId: draftId, beforeReceivedAt: now, limit: "50" }),
    ).toEqual({ beforeId: draftId, beforeReceivedAt: now, limit: 50 });
    expect(mailSummaryQuerySchema.safeParse({ beforeId: draftId }).success).toBe(false);
    expect(mailSummaryQuerySchema.safeParse({ beforeReceivedAt: now }).success).toBe(false);
  });
});

describe("Mail domain", () => {
  it("accepts incomplete durable drafts without inventing unsupported fields", () => {
    const input = createMailDraftInputSchema.parse({
      accountId,
      attachments: [{ name: "unsafe.txt" }],
      bcc: [{ address: "hidden@example.com", name: null }],
      body: "",
      cc: [],
      subject: "",
      to: [],
    });

    expect(input).toEqual({ accountId, body: "", cc: [], subject: "", to: [] });
    expect(input).not.toHaveProperty("attachments");
    expect(input).not.toHaveProperty("bcc");
  });

  it("requires an exact saved revision to send a draft", () => {
    expect(
      sendMailDraftInputSchema.parse({
        confirmedUpdatedAt: now,
        draftId,
      }),
    ).toEqual({ confirmedUpdatedAt: now, draftId });
  });

  it("exposes editable and uncertain draft states without claim authority", () => {
    const draft = mailDraftSchema.parse({
      accountId,
      body: "Prepared response",
      cc: [],
      createdAt: now,
      id: draftId,
      reconciliationState: "sent_mail_review_required",
      sendClaimId: "33333333-3333-4333-8333-333333333333",
      sendClaimedAt: now,
      sendStatus: "reconcile",
      sentAt: null,
      subject: "Follow up",
      threadId: null,
      to: [{ address: "person@example.com", name: null }],
      updatedAt: now,
    });

    expect(draft).not.toHaveProperty("sendClaimId");
    expect(draft.reconciliationState).toBe("sent_mail_review_required");
  });

  it("keeps local drafts separate from per-account grants and mailbox roles", () => {
    const access = {
      read: "available",
      manage: "available",
      attachments: "available",
      send: "reconnect",
    } as const;
    const folders = [{ role: "inbox" }, { role: "spam" }] as const;
    const gmail = mailAccountCapabilities("google", folders, access);
    expect(gmail).toEqual({
      read: "available",
      markRead: "available",
      archive: "available",
      labels: "available",
      move: "available",
      star: "available",
      spamReversal: "available",
      snooze: "local",
      unsubscribe: "unavailable",
      attachments: "available",
      drafts: "local",
      send: "reconnect",
      providerFilters: "unavailable",
    });
    expect(mailAccountCapabilities("imap", [{ role: "inbox" }], access)).toMatchObject({
      archive: "unavailable",
      move: "unavailable",
      spamReversal: "unavailable",
      labels: "unavailable",
      star: "available",
    });
    expect(
      mailAccountCapabilities("icloud", [...folders, { role: "archive" }], {
        ...access,
        manage: "reconnect",
      }),
    ).toMatchObject({
      read: "available",
      markRead: "reconnect",
      archive: "reconnect",
      move: "reconnect",
      labels: "unavailable",
      attachments: "available",
      drafts: "local",
    });
  });

  it("projects provider delivery capability separately from Mail health", () => {
    const account = mailSetupAccountSchema.parse({
      accountId,
      automation: {
        failedCount: 0,
        inProgressCount: 0,
        lastCompletedAt: null,
        pendingCount: 0,
        reconciliationCount: 0,
      },
      automaticRuleExecution: true,
      email: "person@example.com",
      health: {
        message: null,
        nextSyncAt: now,
        recovery: null,
        state: "ready",
      },
      label: "Personal",
      lastSyncAttemptAt: now,
      lastSyncedAt: now,
      mailboxes: [],
      nextSyncAt: now,
      provider: "google",
      sendCapability: "reconnect",
      syncError: null,
      syncStatus: "idle",
    });

    expect(account.health.state).toBe("ready");
    expect(account.sendCapability).toBe("reconnect");
  });
});

describe("IMAP connection input", () => {
  const valid = {
    appPassword: placeholderSecret,
    email: "Alex@Fastmail.com",
    imap: { host: "IMAP.fastmail.com", port: 993, security: "tls" },
    smtp: { host: "smtp.fastmail.com", port: 587, security: "starttls" },
  };

  it("normalizes addresses and hosts and defaults to a custom preset", () => {
    expect(connectImapInputSchema.parse(valid)).toMatchObject({
      email: "alex@fastmail.com",
      imap: { host: "imap.fastmail.com" },
      preset: "custom",
    });
    expect(mailServerPreset("yahoo")?.imap.host).toBe("imap.mail.yahoo.com");
    expect(mailServerPreset("custom")).toBeNull();
    for (const preset of MAIL_SERVER_PRESETS)
      expect(
        connectImapInputSchema.safeParse({ ...valid, imap: preset.imap, smtp: preset.smtp })
          .success,
      ).toBe(true);
  });

  it("refuses non-mail ports, IP literals and private names", () => {
    const issues = (input: unknown) =>
      connectImapInputSchema.safeParse(input).error?.issues.map((issue) => issue.path.join("."));
    expect(issues({ ...valid, imap: { ...valid.imap, port: 22 } })).toEqual(["imap.port"]);
    expect(issues({ ...valid, smtp: { ...valid.smtp, port: 25 } })).toEqual(["smtp.port"]);
    for (const host of [
      "10.0.0.1",
      "localhost",
      "mail.local",
      "nas.internal",
      "-bad.com",
      "single",
    ])
      expect(issues({ ...valid, imap: { ...valid.imap, host } })).toEqual(["imap.host"]);
  });
});
