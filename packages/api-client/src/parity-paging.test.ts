import { createApiClient } from "./client.js";

function harness(body: unknown) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => new Response(JSON.stringify(body)));
  const client = createApiClient({ baseUrl: "https://example.test", fetch });
  const calls = () =>
    fetch.mock.calls.map(([url, init]) => {
      const parsed = new URL(String(url));
      return {
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
        method: init?.method ?? "GET",
        path: parsed.pathname,
        query: Object.fromEntries(parsed.searchParams),
      };
    });
  return { calls, client };
}

it("pages activity to the oldest event", async () => {
  const { calls, client } = harness({ events: [{ id: "event" }], nextCursor: "older" });
  await expect(client.listActivityPage({ cursor: "start", limit: 10 })).resolves.toEqual({
    events: [{ id: "event" }],
    nextCursor: "older",
  });
  await client.listActivityPage();
  await client.listActivityPage({ changes: true, actor: "user", limit: 5 });
  expect(calls().map(({ path, query }) => ({ path, query }))).toEqual([
    { path: "/v1/audit", query: { cursor: "start", limit: "10" } },
    { path: "/v1/audit", query: { limit: "50" } },
    { path: "/v1/audit", query: { actor: "user", changes: "true", limit: "5" } },
  ]);
});

it("reads pending Finance questions and reviews with their totals", async () => {
  const { calls, client } = harness({ questions: [], reviews: [], total: 4 });
  await expect(client.listFinanceQuestionsPage({ after: "last", limit: 5 })).resolves.toMatchObject(
    { total: 4 },
  );
  await expect(client.listFinanceActionReviewsPage()).resolves.toMatchObject({ total: 4 });
  expect(calls().map(({ path, query }) => ({ path, query }))).toEqual([
    { path: "/v1/finances/questions", query: { after: "last", limit: "5" } },
    { path: "/v1/finances/action-reviews", query: { limit: "50" } },
  ]);
});

it("lists Mail questions and obligations by status and cursor", async () => {
  const { calls, client } = harness({ items: [], nextCursor: null, total: 0 });
  await client.listMailQuestions();
  await client.listMailQuestions({ cursor: "next", limit: 20, status: "answered" });
  await client.listMailObligations();
  await client.listMailObligations({ cursor: "next", limit: 20, states: ["open", "resolved"] });
  expect(calls().map(({ path, query }) => ({ path, query }))).toEqual([
    { path: "/v1/mail/questions", query: { status: "open" } },
    { path: "/v1/mail/questions", query: { cursor: "next", limit: "20", status: "answered" } },
    { path: "/v1/mail/obligations", query: {} },
    {
      path: "/v1/mail/obligations",
      query: { cursor: "next", limit: "20", states: "open,resolved" },
    },
  ]);
});

it("lists every waiting sender and answers several at once", async () => {
  const { calls, client } = harness({
    result: { items: [{ address: "pat@new.example", decision: "allowed" }] },
    senders: [],
    total: 0,
  });
  await expect(client.listWaitingMailSenders()).resolves.toMatchObject({ total: 0 });
  await client.listWaitingMailSenders({ cursor: "next", limit: 20 });
  const items = [{ address: "pat@new.example", decision: "allowed" as const }];
  await expect(client.screenMailSenders(items)).resolves.toEqual({ items });
  expect(calls()).toEqual([
    { body: undefined, method: "GET", path: "/v1/mail/senders/waiting", query: {} },
    {
      body: undefined,
      method: "GET",
      path: "/v1/mail/senders/waiting",
      query: { cursor: "next", limit: "20" },
    },
    { body: { items }, method: "PUT", path: "/v1/mail/senders/screen-batch", query: {} },
  ]);
});
