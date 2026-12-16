// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { tagDecision } from "../mail/decision-chat";
import { DemoConversation, isLocalChatDemo } from "./demo-conversation";

const h = vi.hoisted(() => ({
  glass: false,
  toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), dismiss: vi.fn(), loading: vi.fn() },
  api: {
    postManagerMessage: vi.fn(),
    getManagerConversation: vi.fn(),
    listDecisionDeferrals: vi.fn(),
    getManagedMailState: vi.fn(),
    getFinanceInbox: vi.fn(),
    getFinanceCategories: vi.fn(),
    listMailRules: vi.fn(),
    getAssistantSetupStatus: vi.fn(),
    getMailSetupContext: vi.fn(),
    listScheduleProposals: vi.fn(),
  },
}));
vi.mock("@/api", () => ({ api: h.api }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/features/desktop/glass", () => ({ hasGlass: () => h.glass }));

beforeEach(() => {
  vi.clearAllMocks();
  h.glass = false;
  h.api.postManagerMessage.mockResolvedValue({});
  h.api.getManagerConversation.mockResolvedValue({
    ready: true,
    messages: [],
    thinking: false,
    queued: 0,
  });
  h.api.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-06", deferred: [] });
  h.api.getManagedMailState.mockResolvedValue({ decisions: [] });
  h.api.getFinanceInbox.mockResolvedValue({ outcome: "completed", data: [] });
  h.api.getFinanceCategories.mockResolvedValue([]);
  h.api.listMailRules.mockResolvedValue([]);
  h.api.getAssistantSetupStatus.mockResolvedValue({ domains: [] });
  h.api.getMailSetupContext.mockResolvedValue({ accounts: [] });
  h.api.listScheduleProposals.mockResolvedValue([]);
});

function mount(ui: ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const draftInput = () => screen.getByRole("textbox", { name: "Reply to your agent" });
const send = (value: string) => {
  fireEvent.change(draftInput(), { target: { value } });
  fireEvent.keyDown(draftInput(), { key: "Enter" });
};

it("recognises only the local full demo account", () => {
  expect(isLocalChatDemo("demo+full@nohmi.test")).toBe(true);
  expect(isLocalChatDemo("someone@nohmi.test")).toBe(false);
});

it("reports an unsent demo message through Sonner and keeps the draft", async () => {
  h.api.postManagerMessage.mockRejectedValueOnce(new Error("offline"));
  mount(<DemoConversation userId="u" timeZone="UTC" />);
  await screen.findByText("Local demo · Claude");
  send("Plan my week");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t send the demo message."),
  );
  expect(draftInput()).toHaveValue("Plan my week");
  expect(screen.queryByText("Couldn’t send the demo message.")).toBeNull();
});

it("prefixes a reply with the tagged Mail decision and clears the tag after sending", async () => {
  mount(<DemoConversation userId="u" timeZone="UTC" embedded />);
  await screen.findByText("Local demo · Claude");
  act(() => tagDecision({ threadId: "thread", version: 2, title: "Reply to Sam" }));
  expect(await screen.findByRole("button", { name: "Unlink Reply to Sam" })).toBeVisible();
  send("Say yes");
  await waitFor(() =>
    expect(h.api.postManagerMessage).toHaveBeenCalledWith({
      id: expect.any(String),
      text: "Mail decision: Reply to Sam [mail-decision:thread@2]\n\nSay yes",
    }),
  );
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Unlink Reply to Sam" })).toBeNull(),
  );
});

it("removes a tagged Mail decision before sending a plain reply", async () => {
  h.glass = true;
  mount(<DemoConversation userId="u" timeZone="UTC" embedded />);
  await screen.findByText("Local demo · Claude");
  act(() => tagDecision({ threadId: "thread", version: 1, title: "Reply to Sam" }));
  fireEvent.click(await screen.findByRole("button", { name: "Unlink Reply to Sam" }));
  send("Just checking in");
  await waitFor(() =>
    expect(h.api.postManagerMessage).toHaveBeenCalledWith({
      id: expect.any(String),
      text: "Just checking in",
    }),
  );
});

it("ignores a blank submission", async () => {
  mount(<DemoConversation userId="u" timeZone="UTC" />);
  await screen.findByText("Local demo · Claude");
  send("   ");
  expect(h.api.postManagerMessage).not.toHaveBeenCalled();
});

it("drops conversation reads that finish after unmounting", async () => {
  const pending = Promise.withResolvers<never>();
  h.api.getManagerConversation.mockReturnValueOnce(pending.promise);
  const view = mount(<DemoConversation userId="u" timeZone="UTC" />);
  view.unmount();
  await act(async () => {
    pending.reject(new Error("late"));
    await pending.promise.catch(() => {});
  });
  expect(h.api.getManagerConversation).toHaveBeenCalledOnce();
});

it("ignores a successful read that arrives after unmounting", async () => {
  const pending = Promise.withResolvers<unknown>();
  h.api.getManagerConversation.mockReturnValueOnce(pending.promise);
  const view = mount(<DemoConversation userId="u" timeZone="UTC" />);
  view.unmount();
  await act(async () => {
    pending.resolve({ ready: true, messages: [], thinking: false, queued: 0 });
    await pending.promise;
  });
  expect(h.api.getManagerConversation).toHaveBeenCalledOnce();
});
