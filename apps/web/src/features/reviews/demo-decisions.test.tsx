// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DemoConversation } from "../texting/demo-conversation";
import { DemoDecisions } from "./demo-decisions";

const { postManagerMessage } = vi.hoisted(() => ({
  postManagerMessage: vi.fn().mockResolvedValue({}),
}));
vi.mock("@/api", () => ({
  api: {
    postManagerMessage,
    getManagerConversation: async () => ({ ready: true, messages: [], thinking: false, queued: 0 }),
    listAgentAccessWorkItems: async () => ({ items: [], nextCursor: null, unavailableDomains: [] }),
  },
}));
it("browses without writing, snoozes through local midnight and keeps answers across views", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-26T05:59:59Z"));
  const key = "personal-os:demo:decisions:demo-test";
  const client = new QueryClient();
  const view = (stack: boolean) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DemoDecisions userId="demo-test" timeZone="America/Chicago" stack={stack} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const ui = render(view(true));
  try {
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(localStorage.getItem(key)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remind me tomorrow" }));
    ui.rerender(view(false));
    expect(screen.queryByRole("button", { name: "Highlight" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    act(() => vi.advanceTimersByTime(1100));
    expect(screen.getByRole("button", { name: "Highlight" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Move" })).toBeNull();
  } finally {
    ui.unmount();
    localStorage.removeItem(key);
    client.clear();
    vi.useRealTimers();
  }
});

it("clears a chat answer from mounted Today and workspace views immediately", async () => {
  const userId = "demo-chat-sync";
  postManagerMessage.mockClear();
  const client = new QueryClient();
  const props = { userId, timeZone: "UTC" };
  const ui = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DemoConversation {...props} />
        <DemoDecisions {...props} stack />
        <DemoDecisions {...props} workspace="calendar" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  try {
    const regions = ["Manager decision request", "Decision stack", "Decision list"].map((name) =>
      within(screen.getByRole("region", { name })),
    );
    for (const region of regions)
      expect(region.getByRole("button", { name: "Move" })).toBeVisible();
    await screen.findByText("Local demo · Claude");
    const composer = screen.getByRole("textbox", { name: "Reply to your agent" });
    fireEvent.change(composer, { target: { value: "Could you move it to 4 instead?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(composer).toHaveValue(""));
    expect(regions[0]!.getByRole("button", { name: "Move" })).toBeVisible();
    expect(postManagerMessage).toHaveBeenLastCalledWith({
      id: expect.any(String),
      text: "Could you move it to 4 instead?",
    });
    fireEvent.change(composer, { target: { value: "yeah, move it" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(postManagerMessage).toHaveBeenLastCalledWith({
      id: expect.any(String),
      text: "yeah, move it",
      recordOnly: true,
    });
    await waitFor(() => {
      for (const region of regions)
        expect(region.queryByRole("button", { name: "Move" })).toBeNull();
    });
  } finally {
    ui.unmount();
    client.clear();
    localStorage.removeItem("personal-os:demo:decisions:" + userId);
  }
});
