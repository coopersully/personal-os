// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import {
  type KnowledgeRecord,
  knowledgePreferenceClaimKey,
  knowledgePreferenceContent,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { api } from "@/api";
import { renderWithFeedback } from "@/test-utils/feedback";
import { MemoryPage } from "./page";

vi.mock("@/api", () => ({
  api: {
    searchKnowledge: vi.fn(),
    getKnowledge: vi.fn(),
    getKnowledgeHistory: vi.fn(),
    issueKnowledgeSelectionInteraction: vi.fn(),
    recordKnowledgeSelection: vi.fn(),
    updateKnowledge: vi.fn(),
    getKnowledgeSettings: vi.fn(),
    listActiveKnowledgeForgetOperations: vi.fn(),
    previewKnowledgeForget: vi.fn(),
    forgetKnowledge: vi.fn(),
    getKnowledgeForgetStatus: vi.fn(),
  },
}));

const owner = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";
const operationId = "33333333-3333-4333-8333-333333333333";
const now = "2026-11-12T12:00:00.000Z";
const record: KnowledgeRecord = {
  id,
  author: { actorId: owner, actorType: "user" },
  requiredReadScopes: [],
  validFrom: null,
  validUntil: null,
  reviewAt: null,
  schemaVersion: 1,
  content: knowledgePreferenceContent({ key: "presentation.detail", value: "concise" }),
  scope: { workspace: null },
  sensitivity: "standard",
  purposes: ["planning"],
  confidence: 0,
  status: "active",
  revision: 3,
  sources: [],
  relatedRecordIds: [],
  createdAt: now,
  origin: "inferred",
  acceptance: {
    kind: "evidence_rule",
    ruleVersion: "1",
    acceptedAt: now,
    evidenceIds: [id, owner, operationId],
  },
  claimKey: knowledgePreferenceClaimKey("presentation.detail"),
  conflictRecordIds: [],
  evidenceAvailable: true,
  stale: false,
  supersededBy: null,
};

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["me"], { id: owner });
  const view = renderWithFeedback(<MemoryPage ownerId={owner} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { client, view };
}

async function openEditor() {
  fireEvent.click(await screen.findByRole("button", { name: /Response detail.*Concise/i }));
  fireEvent.click(await screen.findByRole("button", { name: "Edit memory" }));
  fireEvent.change(screen.getByLabelText("Value", { exact: true }), {
    target: { value: "detailed" },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.listActiveKnowledgeForgetOperations).mockResolvedValue([]);
  vi.mocked(api.searchKnowledge).mockResolvedValue({
    schemaVersion: 1,
    state: "available",
    epoch: 3,
    items: [record],
    nextCursor: null,
  });
  vi.mocked(api.getKnowledgeSettings).mockResolvedValue({
    automaticPreferenceAcceptance: true,
    revision: 2,
  });
  vi.mocked(api.getKnowledge).mockResolvedValue(record);
});

it("owner_can_correct_inferred_memory_and_forget_dependents", async () => {
  const latest = { ...record, revision: 4 };
  const corrected: KnowledgeRecord = {
    ...latest,
    revision: 5,
    origin: "stated",
    content: knowledgePreferenceContent({ key: "presentation.detail", value: "detailed" }),
    acceptance: { kind: "owner", actorId: owner, acceptedAt: now, evidenceIds: [] },
  };
  vi.mocked(api.updateKnowledge)
    .mockRejectedValueOnce(
      new ApiClientError({ status: 409, code: "conflict", message: "Changed" }),
    )
    .mockResolvedValue({ receiptId: id, recordId: id, outcome: "readable", record: corrected });
  vi.mocked(api.getKnowledge)
    .mockResolvedValueOnce(record)
    .mockResolvedValueOnce(latest)
    .mockResolvedValue(corrected);
  vi.mocked(api.getKnowledgeHistory).mockResolvedValue({
    schemaVersion: 1,
    state: "available",
    epoch: 5,
    items: [corrected, latest],
    nextCursor: null,
  });
  vi.mocked(api.previewKnowledgeForget).mockResolvedValue({
    previewId: id,
    ownerEpoch: 5,
    recordId: id,
    affected: [{ recordId: id, revision: 5 }],
    dependentCopyCount: 2,
    historyCount: 5,
    nextCursor: null,
  });
  vi.mocked(api.forgetKnowledge).mockResolvedValue({
    receiptId: operationId,
    recordId: id,
    outcome: "pending_erasure",
    operationId,
  });
  vi.mocked(api.getKnowledgeForgetStatus).mockResolvedValue({ operationId, status: "completed" });
  mount();
  expect(await screen.findByText("Inferred")).toBeVisible();
  expect(await screen.findByText("Accepted from 3 selections")).toBeVisible();
  await openEditor();
  fireEvent.click(screen.getByRole("button", { name: "Save memory" }));
  fireEvent.click(await screen.findByRole("button", { name: "Review latest memory" }));
  expect(await screen.findByRole("button", { name: "Keep editing" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  expect(screen.getByLabelText("Value", { exact: true })).toHaveValue("detailed");
  fireEvent.click(screen.getByRole("button", { name: "Save memory" }));
  const forget = await screen.findByRole("button", { name: "Preview forgetting" });
  expect(api.updateKnowledge).toHaveBeenLastCalledWith(
    expect.objectContaining({ expectedRevision: 4 }),
  );
  const saved = await screen.findByText("Memory saved.");
  expect(saved.closest("[data-sonner-toast]")).not.toBeNull();
  expect(screen.getAllByText("Memory saved.")).toEqual([saved]);
  const detail = screen.getByRole("dialog", { name: "Response detail" });
  expect(within(detail).getByText("Stated", { exact: true })).toBeVisible();
  fireEvent.click(within(detail).getByRole("button", { name: "Show history" }));
  const history = await within(detail).findByRole("region", { name: "Revision history" });
  expect(await within(history).findByText("Inferred", { exact: true })).toBeVisible();
  expect(within(history).getByText("Accepted from 3 selections")).toBeVisible();
  fireEvent.click(forget);
  expect(await screen.findByText("2 dependent copies")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Forget permanently" }));
  const forgotten = await screen.findByText("Memory forgotten.");
  expect(forgotten.closest("[data-sonner-toast]")).not.toBeNull();
  expect(screen.getAllByText("Memory forgotten.")).toEqual([forgotten]);
});

it("late_save_after_logout_cannot_restore_memory", async () => {
  let finish!: () => void;
  vi.mocked(api.updateKnowledge).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ receiptId: id, recordId: id, outcome: "readable", record });
      }),
  );
  const { client, view } = mount();
  await openEditor();
  fireEvent.click(screen.getByRole("button", { name: "Save memory" }));
  await waitFor(() => expect(api.updateKnowledge).toHaveBeenCalledOnce());
  vi.mocked(api.searchKnowledge).mockResolvedValue({
    schemaVersion: 1,
    state: "available",
    epoch: 0,
    items: [],
    nextCursor: null,
  });
  await act(async () => {
    client.clear();
    client.setQueryData(["me"], { id: id });
    view.rerender(<MemoryPage ownerId={id} />);
    finish();
  });
  expect(await screen.findByText("No matching memory")).toBeVisible();
  expect(screen.queryByText("Memory saved.")).not.toBeInTheDocument();
  expect(screen.queryByText("Inferred")).not.toBeInTheDocument();
  expect(client.getQueryCache().findAll({ queryKey: ["memory", owner] })).toHaveLength(0);
});

it("replays a temporary selection with its original server-issued ID after uncertainty", async () => {
  vi.mocked(api.issueKnowledgeSelectionInteraction).mockResolvedValue({
    sourceEventId: id,
    expiresAt: now,
  });
  vi.mocked(api.recordKnowledgeSelection)
    .mockRejectedValueOnce(new Error("Connection interrupted"))
    .mockResolvedValue({ outcome: "recorded" });
  mount();
  const useThisTime = await screen.findByRole("button", { name: "Use this time" });
  fireEvent.click(useThisTime);
  const retry = await screen.findByText(
    "Couldn’t confirm this choice. You can retry the same selection.",
  );
  expect(retry.closest("[data-sonner-toast]")).not.toBeNull();
  fireEvent.click(useThisTime);
  expect(await screen.findByText("Choice available for 24 hours.")).toBeVisible();
  expect(api.issueKnowledgeSelectionInteraction).toHaveBeenCalledTimes(1);
  expect(vi.mocked(api.recordKnowledgeSelection).mock.calls).toEqual([
    [{ key: "presentation.detail", value: "concise", sourceEventId: id }],
    [{ key: "presentation.detail", value: "concise", sourceEventId: id }],
  ]);
});

it("drops a late save and its toast after leaving Memory", async () => {
  let finish!: () => void;
  vi.mocked(api.updateKnowledge).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ receiptId: id, recordId: id, outcome: "readable", record });
      }),
  );
  const { client, view } = mount();
  await openEditor();
  fireEvent.click(screen.getByRole("button", { name: "Save memory" }));
  await waitFor(() => expect(api.updateKnowledge).toHaveBeenCalledOnce());
  view.rerender(<p>Other settings</p>);
  await act(async () => finish());
  expect(screen.getByText("Other settings")).toBeVisible();
  expect(screen.queryByText("Memory saved.")).not.toBeInTheDocument();
  expect(client.getQueryCache().findAll({ queryKey: ["memory", owner] })).toHaveLength(0);
});
