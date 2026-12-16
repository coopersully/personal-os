import { createApiClient } from "../client.js";

it("keeps host setup and continuation identifiers exact at the authenticated API boundary", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => Response.json({}));
  const api = createApiClient({ baseUrl: "https://example.test", fetch });
  await api.getFinanceContinuations("host/id");
  expect(fetch.mock.calls[0]?.[0]).toBe(
    "https://example.test/v1/automation-hosts/host%2Fid/continuations",
  );
  const binding = {
    scheduleId: "host/id",
    expectedScheduleId: null,
    expectedUpdatedAt: "2026-10-01T12:00:00Z",
    expectedFireState: "pending",
  } as const;
  await api.bindFinanceAnswerContinuation("answer/id", binding);
  expect(fetch.mock.calls[1]?.[0]).toBe(
    "https://example.test/v1/automation-hosts/answers/answer%2Fid/bind",
  );
  expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual(binding);
  await api.cancelAutomationHostSchedule("host/id", {
    expectedVersion: 7,
    expectedState: "setup_pending",
  });
  expect(JSON.parse(String(fetch.mock.calls[2]?.[1]?.body))).toEqual({
    expectedVersion: 7,
    expectedState: "setup_pending",
  });
  fetch.mockResolvedValueOnce(
    Response.json(
      { error: { code: "conflict", message: "The host schedule changed." } },
      { status: 409 },
    ),
  );
  await expect(
    api.updateAutomationHostSchedule("host/id", { expectedVersion: 7, label: "New name" }),
  ).rejects.toMatchObject({ code: "conflict" });
});

it("loads every owner-bound answer page and fails if a cursor repeats", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      Response.json({ continuations: [{ id: "first" }], nextCursor: "next/id" }),
    )
    .mockResolvedValueOnce(Response.json({ continuations: [{ id: "last" }], nextCursor: null }));
  const api = createApiClient({ baseUrl: "https://example.test", fetch });
  await expect(api.listFinanceAnswerContinuations()).resolves.toEqual([
    { id: "first" },
    { id: "last" },
  ]);
  expect(fetch.mock.calls[1]?.[0]).toBe(
    "https://example.test/v1/automation-hosts/answers?cursor=next%2Fid",
  );
  fetch.mockImplementation(async () => Response.json({ continuations: [], nextCursor: "repeat" }));
  await expect(api.listFinanceAnswerContinuations()).rejects.toThrow("cursor did not advance");
});

it("retrieves exact issued prompt versions and sends replay identity without regenerating text", async () => {
  const issue = {
    scheduleId: "host/id",
    templateVersion: 2,
    scheduleVersionAtIssue: 4,
    text: "Stored exact text",
    issuedAt: "2026-10-18T15:00:00.000Z",
  };
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => Response.json(issue));
  const api = createApiClient({ baseUrl: "https://example.test", fetch });
  expect(await api.getAutomationHostPrompt("host/id", 2)).toEqual(issue);
  expect(fetch.mock.calls[0]?.[0]).toBe(
    "https://example.test/v1/automation-hosts/host%2Fid/prompts/2",
  );
  await api.getAutomationHostPromptHistory("host/id", { beforeVersion: 2, limit: 1 });
  expect(fetch.mock.calls[1]?.[0]).toBe(
    "https://example.test/v1/automation-hosts/host%2Fid/prompts?beforeVersion=2&limit=1",
  );
  expect(await api.issueAutomationHostPrompt("host/id", 2, { expectedScheduleVersion: 4 })).toEqual(
    issue,
  );
  expect(fetch.mock.calls[2]?.[1]).toMatchObject({
    method: "PUT",
    body: JSON.stringify({ expectedScheduleVersion: 4 }),
  });
  await api.getAutomationHostPromptHistory("host/id");
  expect(fetch.mock.calls[3]?.[0]).toBe(
    "https://example.test/v1/automation-hosts/host%2Fid/prompts",
  );
});

it("uses exact instruction operation, receipt and version identities through authenticated transport", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => Response.json({}));
  const api = createApiClient({ baseUrl: "https://example.test", fetch });
  await api.loadFinanceHostInstructions("host/id", { operationId: "operation" });
  await api.acknowledgeFinanceHostInstructions("host/id", {
    receiptId: "receipt",
    instructionVersion: 2,
  });
  await api.getFinanceHostInstructionHistory("host/id", { before: "receipt/id", limit: 1 });
  expect(fetch.mock.calls.map((call) => call[0])).toEqual([
    "https://example.test/v1/automation-hosts/host%2Fid/instructions",
    "https://example.test/v1/automation-hosts/host%2Fid/instructions/acknowledgments",
    "https://example.test/v1/automation-hosts/host%2Fid/instructions/history?before=receipt%2Fid&limit=1",
  ]);
  expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual({
    receiptId: "receipt",
    instructionVersion: 2,
  });
});

it("forwards history and continuation cursors only when the caller supplies them", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => Response.json({}));
  const api = createApiClient({ baseUrl: "https://example.test", fetch });
  await api.getFinanceHostInstructionHistory("host/id");
  await api.getFinanceHostInstructionHistory("host/id", { before: "receipt/9", limit: 5 });
  await api.getFinanceAnswerContinuationPage("page/2");
  await api.getFinanceContinuations("host/id", "page/3");
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
    "https://example.test/v1/automation-hosts/host%2Fid/instructions/history",
    "https://example.test/v1/automation-hosts/host%2Fid/instructions/history?before=receipt%2F9&limit=5",
    "https://example.test/v1/automation-hosts/answers?cursor=page%2F2",
    "https://example.test/v1/automation-hosts/host%2Fid/continuations?cursor=page%2F3",
  ]);
});
