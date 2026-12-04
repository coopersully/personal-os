// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MailChatPane } from "./chat-pane";
import { tagDecision } from "./decision-chat";

const h = vi.hoisted(() => ({ history: vi.fn(), post: vi.fn() }));
vi.mock("@/api", () => ({
  api: { getManagerConversation: h.history, postManagerMessage: h.post },
}));
it("queues an attached decision only in Mail and displays the saved delivery state", async () => {
  h.history.mockResolvedValue({ messages: [], queued: 0, before: null });
  h.post.mockImplementation(async () => {
    h.history.mockResolvedValue({
      messages: [{ id: "one", text: "Saved", direction: "inbound" }],
      queued: 1,
      upkeepConnected: true,
      before: null,
    });
  });
  tagDecision({ threadId: "thread", version: 2, title: "Receipt" });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MailChatPane ownerId="owner" timeZone="UTC" />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: "Remove Receipt" });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() =>
    expect(h.post).toHaveBeenCalledWith({
      id: expect.any(String),
      workspace: "mail",
      text: "Mail decision: Receipt [mail-decision:thread@2]",
    }),
  );
  expect(await screen.findByText(/Queued for the next upkeep/)).toBeTruthy();
  expect(h.history).toHaveBeenCalledWith("UTC", undefined, "mail");
});
