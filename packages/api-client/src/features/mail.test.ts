import { createApiClient } from "../client.js";

it("passes attachment cancellation through to fetch without requiring a signal for existing callers", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
    new Response(
      JSON.stringify({
        attachment: { filename: "a.txt", contentType: "text/plain", data: "YQ==", size: 1 },
      }),
    ),
  );
  const client = createApiClient({ baseUrl: "https://example.test", fetch });
  await expect(client.downloadMailAttachment("message/id", "file/id")).resolves.toMatchObject({
    data: "YQ==",
  });
  expect(fetch.mock.calls[0]?.[0]).toBe(
    "https://example.test/v1/mail/messages/message%2Fid/attachments/file%2Fid",
  );
  const controller = new AbortController();
  fetch.mockImplementationOnce(
    async (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      }),
  );
  const pending = client.downloadMailAttachment("message", "file", controller.signal);
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  await rejected;
  expect(fetch.mock.calls[1]?.[1]?.signal).toBe(controller.signal);
});

it("requests body-free summaries with filters and the page cursor", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify({ threads: [{ id: "summary" }] })));
  const client = createApiClient({ baseUrl: "https://example.test", fetch });

  await expect(
    client.listMailThreadSummaries({
      accountIds: ["one", "two"],
      beforeId: "last",
      beforeReceivedAt: "2026-11-09T12:00:00.000Z",
      limit: 50,
      mailboxRole: "inbox",
      query: "board packet",
    }),
  ).resolves.toEqual([{ id: "summary" }]);
  const url = new URL(String(fetch.mock.calls[0]?.[0]));
  expect(url.pathname).toBe("/v1/mail/thread-summaries");
  expect(url.search).toBe("");
  expect(fetch.mock.calls[0]?.[1]?.method).toBe("POST");
  expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
    accountIds: "one,two",
    beforeId: "last",
    beforeReceivedAt: "2026-11-09T12:00:00.000Z",
    limit: "50",
    mailboxRole: "inbox",
    query: "board packet",
  });
});

it("keeps typed Mail searches out of the full thread request URL", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify({ threads: [] })));
  const client = createApiClient({ baseUrl: "https://example.test", fetch });
  const query = 'from:alice@example.test filename:"private file.pdf"';
  await client.listMailThreads({ query, unread: true });
  const [url, init] = fetch.mock.calls[0] ?? [];
  expect(String(url)).toBe("https://example.test/v1/mail/threads");
  expect(init?.method).toBe("POST");
  expect(JSON.parse(String(init?.body))).toEqual({ query, unread: "true" });
});

it("keeps the web thread list on the full thread endpoint", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => new Response(JSON.stringify({ threads: [] })));
  const client = createApiClient({ baseUrl: "https://example.test", fetch });

  await client.listMailThreads({ mailboxRole: "inbox" });
  await client.listMailThreadSummaries();

  expect(fetch.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
    "/v1/mail/threads",
    "/v1/mail/thread-summaries",
  ]);
});

it("requests rich message detail only when the caller explicitly asks", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(
      async () => new Response(JSON.stringify({ messages: [{ bodyText: "Legacy text" }] })),
    );
  const client = createApiClient({ baseUrl: "https://example.test", fetch });
  await client.listMailMessages("thread/id");
  await expect(client.listMailMessages("thread/id", "rich")).resolves.toEqual([
    { bodyText: "Legacy text" },
  ]);
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
    "https://example.test/v1/mail/threads/thread%2Fid/messages",
    "https://example.test/v1/mail/threads/thread%2Fid/messages?format=rich",
  ]);
});

it("keeps Finder terms in the Mail request body and forwards paging and cancellation", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => Response.json({ items: [] }));
  const client = createApiClient({ baseUrl: "https://example.test", fetch });
  const signal = new AbortController().signal;
  const query = {
    q: "alice+board@example.test & private.pdf",
    offset: 20,
    limit: 10,
    includeArchived: false,
    kind: "content" as const,
  };
  await client.searchWorkspace("mail", query, signal);
  const [url, init] = fetch.mock.calls[0] ?? [];
  expect(String(url)).toBe("https://example.test/v1/workspaces/mail/search");
  expect(init?.method).toBe("POST");
  expect(init?.signal).toBe(signal);
  expect(new Headers(init?.headers).get("Content-Type")).toContain("application/json");
  expect(JSON.parse(String(init?.body))).toEqual({ ...query, includeArchived: "false" });

  await client.searchWorkspace("calendar", { q: "agenda" }, signal);
  expect(String(fetch.mock.calls[1]?.[0])).toBe(
    "https://example.test/v1/workspaces/calendar/search?q=agenda",
  );
  expect(fetch.mock.calls[1]?.[1]?.method ?? "GET").toBe("GET");
  expect(fetch.mock.calls[1]?.[1]?.signal).toBe(signal);
});

it("does not retry private Finder searches in the URL when the POST is unavailable", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({}, { status: 404 }));
  const client = createApiClient({ baseUrl: "https://example.test", fetch });
  await expect(client.searchWorkspace("mail", { q: "private" })).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0]?.[0]).toBe("https://example.test/v1/workspaces/mail/search");
  expect(fetch.mock.calls[0]?.[1]?.method).toBe("POST");
});

it("keeps private saved Mail views in scoped JSON reads and changes", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => Response.json({ views: [], revision: 1 }));
  const client = createApiClient({ baseUrl: "https://example.test", fetch });
  const view = {
    id: "view",
    name: "Invoices",
    accountIds: ["work"],
    query: "from:billing@example.test intent:receipt",
  };
  await client.getSavedMailViews();
  await client.changeMailView({ expectedRevision: 1, view });
  await client.changeMailView({ expectedRevision: 2, removeId: view.id });
  expect(fetch.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual(
    ["GET", "PATCH", "PATCH"].map((method) => [
      "https://example.test/v1/mail/managed/views",
      method,
    ]),
  );
  expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual({ expectedRevision: 1, view });
  expect(JSON.parse(String(fetch.mock.calls[2]?.[1]?.body))).toEqual({
    expectedRevision: 2,
    removeId: view.id,
  });
});
