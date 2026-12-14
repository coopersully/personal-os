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
  expect(await screen.findByText(/Queued for your Mail agent’s next check/)).toBeTruthy();
  expect(h.history).toHaveBeenCalledWith("UTC", undefined, "mail");
});

it("retries history, pages to an older reply and reuses the message ID after unconfirmed delivery", async () => {
  const first = {
    messages: [
      {
        id: "recent",
        text: "Schedule ready",
        direction: "outbound",
      },
    ],
    queued: 1,
    before: "previous",
    upkeepConnected: false,
  };
  h.history.mockRejectedValueOnce(new Error("offline")).mockImplementation(async (_zone, before) =>
    before
      ? {
          messages: [
            {
              id: "old",
              text: "First review",
              direction: "outbound",
            },
          ],
          before: null,
        }
      : first,
  );
  h.post.mockClear().mockRejectedValueOnce(new Error("unconfirmed")).mockResolvedValueOnce({});
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MailChatPane ownerId="owner" timeZone="UTC" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Retry conversation" }));
  expect(await screen.findByText(/Add an agent to get replies/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Earlier messages" }));
  expect(await screen.findByText("First review")).toBeVisible();
  expect(document.querySelector(".chat-history time")).toBeNull();
  const input = screen.getByRole("textbox", { name: "Message Mail" });
  fireEvent.change(input, { target: { value: " Check Tuesday " } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(h.post).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeEnabled());
  expect(input).toHaveValue(" Check Tuesday ");
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(input).toHaveValue(""));
  expect(h.post.mock.calls[1]).toEqual(h.post.mock.calls[0]);
  expect(h.post).toHaveBeenCalledWith({
    workspace: "mail",
    id: expect.any(String),
    text: "Check Tuesday",
  });
});

it("uses the common composer with one trailing Send button", async () => {
  h.history.mockResolvedValue({ messages: [], queued: 0, before: null });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MailChatPane ownerId="owner" timeZone="UTC" />
    </QueryClientProvider>,
  );
  const field = await screen.findByRole("textbox", { name: "Message Mail" });
  const group = field.closest('[data-slot="input-group"]') as HTMLElement;
  expect(group).toHaveClass("chat-composer");
  expect(group.closest(".chat-dock")).toBeVisible();
  expect(group.querySelector('[data-align="block-end"]')).toContainElement(
    screen.getByRole("button", { name: "Send" }),
  );
  expect(field.className).toContain("w-full");
});
