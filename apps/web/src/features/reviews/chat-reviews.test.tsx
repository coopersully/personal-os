// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { ChatReviews } from "./chat-reviews";

const mocks = vi.hoisted(() => ({
  listAgentAccessWorkItems: vi.fn(),
  getTodayGlance: vi.fn(),
  listAttentionItems: vi.fn(),
  updateAttentionItem: vi.fn(),
  getFinanceReviewQueue: vi.fn(),
  listFinanceAccounts: vi.fn(),
  getFinanceCategories: vi.fn(),
  getFinanceTransaction: vi.fn(),
  readFinanceProviderTransactionEvidence: vi.fn(),
  resolveFinanceReview: vi.fn(),
  getFinanceInbox: vi.fn(),
}));
vi.mock("@/api", () => ({ api: mocks }));
vi.mock("../../api.js", () => ({ api: mocks }));

const now = "2026-12-01T00:00:00.000Z";
const page = (items: unknown[], extra: Record<string, unknown> = {}) => ({
  items,
  filteredTotal: null,
  nextCursor: null,
  unavailableDomains: [],
  snapshotAt: now,
  ...extra,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getTodayGlance.mockResolvedValue({ agentConnected: false, needsYou: [] });
  mocks.listAttentionItems.mockResolvedValue([{ id: "a1", version: 2 }]);
  mocks.updateAttentionItem.mockResolvedValue({});
  mocks.getFinanceReviewQueue.mockReturnValue(new Promise(() => {}));
  mocks.getFinanceInbox.mockReturnValue(new Promise(() => {}));
  mocks.listFinanceAccounts.mockResolvedValue({ accounts: [] });
  mocks.getFinanceCategories.mockResolvedValue([]);
});

function mount(path = "/tasks") {
  const user = userEvent.setup();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <ChatReviews userId="owner" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return user;
}

it("pages through link, attention, and finance decisions and wraps to the first", async () => {
  mocks.listAgentAccessWorkItems.mockResolvedValue(
    page([
      {
        id: "task-review:one",
        domain: "tasks",
        title: "Tidy inbox",
        summary: " ",
        preview: [{ label: "Due", value: "Friday" }],
        updatedAt: now,
        action: { to: "/tasks?task=one", label: "Open task" },
      },
      { id: "hidden:x", domain: null, title: "No workspace", summary: "", updatedAt: now },
      {
        id: "attention:a1",
        domain: "mail",
        title: "Unusual sender",
        summary: "Check this sender",
        updatedAt: now,
      },
      {
        id: "finance-review:r",
        domain: "finances",
        title: "Check transfer",
        summary: "",
        updatedAt: now,
        action: { to: "/finances/review?item=r" },
      },
    ]),
  );
  const user = mount();
  await user.click(await screen.findByRole("button", { name: /3 decisions/ }));
  expect(screen.getByText("Friday")).toBeVisible();
  expect(screen.getByRole("link", { name: "Open task" })).toHaveAttribute(
    "href",
    "/tasks?task=one",
  );
  expect(screen.queryByText("No workspace")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Next decision" }));
  expect(await screen.findByText("Check this sender")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Next decision" }));
  expect(await screen.findByRole("region", { name: "Finances decisions" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Next decision" }));
  expect(await screen.findByText("Friday")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Next decision" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Resolved" })).toBeEnabled());
  await user.click(screen.getByRole("button", { name: "Resolved" }));
  await waitFor(() =>
    expect(mocks.updateAttentionItem).toHaveBeenCalledWith("mail", "a1", {
      expectedVersion: 2,
      status: "resolved",
    }),
  );
});

it("offers a refresh when every workspace was unavailable", async () => {
  mocks.listAgentAccessWorkItems
    .mockResolvedValueOnce(page([], { unavailableDomains: ["mail"] }))
    .mockResolvedValue(page([]));
  const user = mount();
  await user.click(await screen.findByRole("button", { name: /Check reviews/ }));
  expect(screen.queryByRole("region")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(mocks.listAgentAccessWorkItems).toHaveBeenCalledTimes(2));
});

it("retries a failed review read", async () => {
  mocks.listAgentAccessWorkItems
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(page([]));
  const user = mount();
  await user.click(await screen.findByRole("button", { name: "Retry reviews" }));
  await waitFor(() => expect(mocks.listAgentAccessWorkItems).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("button", { name: "Retry reviews" })).toBeNull();
});

it("stays hidden while a review is open in the page", () => {
  mount("/tasks?review=task:one");
  expect(mocks.listAgentAccessWorkItems).not.toHaveBeenCalled();
});

it("skips incomplete or unsupported schedule entries and pages long context", async () => {
  mocks.listAgentAccessWorkItems.mockResolvedValue(page([]));
  const base = {
    kind: "decision",
    workspace: "calendar",
    recordId: "p",
    action: "yes_no",
    title: "Lunch",
    context: "Move to noon?",
  };
  mocks.getTodayGlance.mockResolvedValue({
    agentConnected: true,
    needsYou: [
      { ...base, id: "p:1", reason: "Keeps your afternoon clear" },
      { ...base, id: "p:2", action: "open" },
      { ...base, id: "p:3", kind: "attention" },
      { ...base, id: "p:4", title: " " },
      { ...base, id: "p:5", context: " " },
      { ...base, id: "p:6", workspace: "mail" },
    ],
  });
  const heights = vi
    .spyOn(HTMLElement.prototype, "clientHeight", "get")
    .mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("chat-decision-text") ? 20 : 0;
    });
  const scroll = vi
    .spyOn(HTMLElement.prototype, "scrollHeight", "get")
    .mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("chat-decision-text") ? 50 : 0;
    });
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = observe;
      disconnect = disconnect;
    },
  );
  try {
    const user = mount();
    await user.click(await screen.findByRole("button", { name: /Calendar · 1 decision/ }));
    expect(screen.getByText("Move to noon? · Keeps your afternoon clear")).toBeVisible();
    expect(observe).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "More context, page 1 of 3" }));
    await user.click(screen.getByRole("button", { name: "More context, page 2 of 3" }));
    await user.click(screen.getByRole("button", { name: "More context, page 3 of 3" }));
    expect(screen.getByRole("button", { name: "More context, page 1 of 3" })).toBeVisible();
  } finally {
    heights.mockRestore();
    scroll.mockRestore();
    vi.unstubAllGlobals();
  }
});
