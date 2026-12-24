import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createApiClient } from "@personal-os/api-client";
import {
  type AccessScope,
  mailAccountCapabilities,
  mailMessageSchema,
  mailSetupAccountSchema,
  mailThreadSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { createPersonalOsMcpServer } from "../server.js";

it("follows a private Mail search through partial history to the older invoice and attachment", async () => {
  const baseUrl = "https://api.example.test";
  const accountId = "11111111-1111-4111-8111-111111111111";
  const account = {
    accountId,
    historyCoverage: "partial",
    capabilities: mailAccountCapabilities("google", [], {
      read: "available",
      attachments: "available",
      manage: "unavailable",
      send: "reconnect",
    }),
  };
  const from = { address: "billing@example.test", name: "Billing office" };
  const file = {
    id: "part/1+2",
    filename: "April 100%.pdf",
    contentType: "application/pdf",
    size: 4,
  };
  const invoice = {
    accountId,
    id: "22222222-2222-4222-8222-222222222222",
    provider: "google",
    receivedAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
    remoteThreadId: "older-invoice",
    from,
    to: [],
    bodyText: "Berlin invoice",
    subject: "April invoice",
    snippet: "Berlin",
    mailboxIds: [],
    messageCount: 1,
    starred: false,
    unread: true,
  };
  const newer = {
    ...invoice,
    id: "33333333-3333-4333-8333-333333333333",
    remoteThreadId: "newer-invoice",
    receivedAt: "2026-04-25T00:00:00.000Z",
  };
  const message = {
    id: "44444444-4444-4444-8444-444444444444",
    threadId: invoice.id,
    messageId: null,
    receivedAt: invoice.receivedAt,
    from,
    to: [],
    cc: [],
    replyTo: [],
    references: [],
    bodyText: invoice.bodyText,
    attachments: [file],
  };
  const brief = {
    threadId: invoice.id,
    messageId: message.id,
    summary: null,
    opening: invoice.bodyText,
    event: null,
    next: "done",
  };
  const threads = "/v1/mail/threads";
  const download = `/v1/mail/messages/${message.id}/attachments/part%2F1%2B2`;
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
    switch (new URL(String(url)).pathname) {
      case "/v1/mail/setup-context":
        return Response.json({ setup: { accounts: [account] } });
      case threads:
        return Response.json({
          threads: JSON.parse(String(init?.body)).beforeId ? [invoice] : [newer],
        });
      case `${threads}/${invoice.id}`:
        return Response.json({ thread: invoice });
      case `${threads}/${invoice.id}/messages`:
        return Response.json({ messages: [message] });
      case `${threads}/${invoice.id}/brief`:
        return Response.json({ brief });
      case download:
        return Response.json({ attachment: { ...file, data: "JVBERg==" } });
      default:
        throw new Error("Unexpected Mail request");
    }
  });
  const api = createApiClient({ baseUrl, fetch, token: "fixture-read-only" });
  const server = createPersonalOsMcpServer({
    api,
    readOnly: true,
    scopes: new Set<AccessScope>(["mail:read"]),
    timeZone: "UTC",
  });
  const client = new Client({ name: "mail-search-test", version: "1" });
  const [local, remote] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(remote), client.connect(local)]);
  try {
    const call = async (name: string, input: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: input });
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({
        _nohmi: { domain: "mail", readOnly: true },
      });
      return z.object({ result: z.unknown() }).parse(result.structuredContent).result;
    };
    const setup = await call("get_mail_setup_context", {});
    const selected = z
      .object({
        accounts: z.array(
          mailSetupAccountSchema.pick({
            accountId: true,
            historyCoverage: true,
            capabilities: true,
          }),
        ),
      })
      .parse(setup).accounts[0];
    if (!selected) throw new Error("Missing Mail account");
    expect(selected).toMatchObject({
      accountId,
      historyCoverage: "partial",
      capabilities: { read: "available", attachments: "available", send: "reconnect" },
    });
    const query = `Berlin from:billing@example.test filename:"April 100%.pdf" after:2026-04-01 account:${selected.accountId} has:attachment`;
    const input = { accountIds: [selected.accountId], query, limit: 1 };
    const page = mailThreadSchema.array();
    const last = page.parse(await call("list_mail", input)).at(-1);
    if (!last) throw new Error("Missing first page");
    const cursor = { beforeId: last.id, beforeReceivedAt: last.receivedAt };
    const [older] = page.parse(await call("list_mail", { ...input, ...cursor }));
    if (!older) throw new Error("Missing older invoice");
    expect(older).toMatchObject({ accountId, id: invoice.id });
    const wire = { accountIds: accountId, query, limit: "1" };
    expect(
      fetch.mock.calls.slice(1, 3).map(([url, init]) => ({
        url: String(url),
        method: init?.method,
        body: JSON.parse(String(init?.body)),
      })),
    ).toEqual([
      { url: baseUrl + threads, method: "POST", body: wire },
      {
        url: baseUrl + threads,
        method: "POST",
        body: { ...wire, beforeId: newer.id, beforeReceivedAt: newer.receivedAt },
      },
    ]);
    const read = mailThreadSchema
      .extend({ messages: mailMessageSchema.array() })
      .parse(await call("read_mail", { id: older.id }));
    expect(read).toMatchObject({ accountId, id: older.id, messages: [message] });
    const source = read.messages[0];
    const attachment = source?.attachments[0];
    if (!source || !attachment) throw new Error("Missing invoice attachment");
    const args = { messageId: source.id, attachmentId: attachment.id };
    expect(await call("download_mail_attachment", args)).toMatchObject({
      filename: file.filename,
      data: "JVBERg==",
    });
    fetch.mockResolvedValueOnce(
      Response.json({ error: { code: "forbidden", message: "Access revoked" } }, { status: 403 }),
    );
    const denied = await client.callTool({ name: "download_mail_attachment", arguments: args });
    expect(denied.isError).toBe(true);
    expect(denied.structuredContent).toMatchObject({ error: { code: "forbidden", status: 403 } });
    expect(fetch).toHaveBeenCalledTimes(8);
    for (const [url, init] of fetch.mock.calls) {
      expect(new URL(String(url)).search).toBe("");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fixture-read-only");
    }
  } finally {
    await client.close();
    await server.close();
  }
});
