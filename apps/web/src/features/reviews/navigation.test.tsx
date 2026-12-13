// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ChatReviews } from "./chat-reviews";
import { ReviewNavigation, ReviewsInChat } from "./navigation.js";

const mocks = vi.hoisted(() => ({
  listAgentAccessWorkItems: vi.fn(),
  getTodayGlance: vi.fn().mockResolvedValue({ agentConnected: false }),
}));
vi.mock("../../api.js", () => ({ api: mocks }));
function renderEntry(
  workspace: "calendar" | "tasks" | "mail" | "finances" = "calendar",
  footer = false,
) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={["/calendar/decisions"]}>
        <ReviewNavigation workspace={workspace} footer={footer} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
it.each([
  [1, "1 item needs review"],
  [3, "3 items need review"],
  [1200, "1,200 items need review"],
  [1300, "1,300 items need review"],
  [12000, "12,000 items need review"],
])("shows an honest count of %s", async (count, label) => {
  mocks.listAgentAccessWorkItems.mockResolvedValue({
    summary: { byDomain: { calendar: count } },
    unavailableDomains: [],
  });
  renderEntry();
  const link = await screen.findByRole("button", { name: label as string });
  expect(link.querySelector(".review-navigation__count")).toHaveTextContent(
    count === 1200 ? "1.2k" : count === 1300 ? "1.3k" : count === 12000 ? "12k" : String(count),
  );
  expect(link.querySelector(".review-navigation__label")).toBeNull();
  if (count) expect(link).toHaveAttribute("data-attention", "true");
  else expect(link).not.toHaveAttribute("data-attention");
});
it("surfaces failed counts instead of claiming there is no work", async () => {
  mocks.listAgentAccessWorkItems.mockRejectedValue(new Error("Unavailable"));
  renderEntry();
  const button = await screen.findByRole("button", { name: "Check review status" });
  expect(button).toHaveAttribute("data-attention", "true");
  expect(button.querySelector(".review-navigation__count")).toHaveTextContent("!");
});

it.each([
  "calendar",
  "tasks",
  "mail",
  "finances",
] as const)("hides zero-count entry points for %s", async (workspace) => {
  mocks.listAgentAccessWorkItems.mockResolvedValue({
    summary: { byDomain: { [workspace]: 0 } },
    unavailableDomains: [],
  });
  renderEntry(workspace);
  await waitFor(() => expect(screen.queryByRole("button")).not.toBeInTheDocument());
});
function LocationProbe() {
  return <output aria-label="Review location">{useLocation().search}</output>;
}
it("opens footer reviews without losing the active calendar filters", async () => {
  mocks.listAgentAccessWorkItems.mockResolvedValue({
    summary: { byDomain: { calendar: 2 } },
    unavailableDomains: [],
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={["/calendar?view=week&calendar=chosen&review=attention:one"]}>
        <TooltipProvider>
          <SidebarProvider>
            <ReviewNavigation workspace="calendar" footer />
          </SidebarProvider>
        </TooltipProvider>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "2 items need review" }));
  expect(screen.getByLabelText("Review location")).toHaveTextContent(
    "?view=week&calendar=chosen&review=open",
  );
});
it("marks an unavailable domain honestly even when a stale count remains", async () => {
  mocks.listAgentAccessWorkItems.mockResolvedValue({
    summary: { byDomain: { calendar: 3 } },
    unavailableDomains: ["calendar"],
  });
  renderEntry();
  const button = await screen.findByRole("button", { name: "Check review status" });
  expect(button).toHaveAttribute("data-attention", "true");
  expect(button.querySelector(".review-navigation__count")).toHaveTextContent("!");
  expect(screen.queryByRole("button", { name: "3 items need review" })).not.toBeInTheDocument();
});

it("moves workspace decisions into chat without duplicating the header or opening a dialog", async () => {
  mocks.listAgentAccessWorkItems.mockResolvedValue({
    summary: { byDomain: { calendar: 1, mail: 1 } },
    unavailableDomains: [],
    items: [
      {
        domain: "calendar",
        id: "calendar:1",
        title: "Confirm a new time",
        summary: "Thursday morning",
      },
      { domain: "mail", id: "mail:2", title: " ", summary: "" },
    ],
  });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ReviewsInChat.Provider value>
          <ReviewNavigation workspace="calendar" />
        </ReviewsInChat.Provider>
        <ChatReviews userId="owner" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole("button", { name: /Calendar.*1 decision/ }));
  expect(screen.queryByRole("button", { name: "1 item needs review" })).toBeNull();
  expect(await screen.findByText("Confirm a new time")).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: /Mail.*decision/ })).toBeNull();
  expect(screen.getByRole("button", { name: /Calendar.*1 decision/ })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await user.click(screen.getByRole("button", { name: /Calendar.*1 decision/ }));
  expect(screen.getByRole("button", { name: /Calendar.*1 decision/ })).toBeVisible();
});

it("leaves the displayed card usable on cursor expiry and refreshes only the first page", async () => {
  const user = userEvent.setup();
  const item = { domain: "tasks", id: "task:one", title: "Earlier item", summary: "Due tomorrow" };
  const page = {
    filteredTotal: null,
    items: [item],
    nextCursor: "expired",
    unavailableDomains: ["calendar"],
  };
  mocks.listAgentAccessWorkItems
    .mockReset()
    .mockResolvedValueOnce(page)
    .mockRejectedValueOnce(new Error("expired"))
    .mockResolvedValueOnce({
      ...page,
      filteredTotal: 1,
      nextCursor: null,
      unavailableDomains: [],
      items: [{ ...item, title: "Fresh item" }],
    });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <ChatReviews userId="owner" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole("button", { name: /Check reviews/ }));
  const refresh = await screen.findByRole("button", { name: "Refresh" });
  expect(screen.getByText("Earlier item")).toBeVisible();
  await user.click(refresh);
  expect(await screen.findByText("Fresh item")).toBeVisible();
  expect(mocks.listAgentAccessWorkItems.mock.calls).toEqual([
    [{ limit: 10 }],
    [{ limit: 10, cursor: "expired" }],
    [{ limit: 10 }],
  ]);
});

it("includes the phone's yes/no schedule proposal when there are no review rows", async () => {
  const user = userEvent.setup();
  mocks.listAgentAccessWorkItems.mockResolvedValue({
    items: [],
    filteredTotal: 0,
    nextCursor: null,
    unavailableDomains: [],
  });
  mocks.getTodayGlance.mockResolvedValueOnce({
    agentConnected: true,
    needsYou: [
      {
        kind: "decision",
        workspace: "calendar",
        recordId: "proposal",
        id: "proposal:1",
        title: "Lunch",
        context: "Move to noon?",
        action: "yes_no",
      },
    ],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ChatReviews userId="owner" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole("button", { name: /Calendar.*1 decision/ }));
  expect(screen.getByText("Move to noon?")).toBeVisible();
  expect(screen.getByRole("button", { name: "Yes" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "No" })).toBeEnabled();
});
