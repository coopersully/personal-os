// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { MailMessage, MailThread, User } from "@personal-os/domain";
import { resolveWorkspaceSettings } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "@/api";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MailPage } from "./mail";

const account = "11111111-1111-4111-8111-111111111111";
const thread: MailThread = {
  accountId: account,
  bodyText: "Can you sign by Friday?",
  from: { address: "jacob@landlord.example", name: "Jacob" },
  id: "22222222-2222-4222-8222-222222222222",
  mailboxIds: [],
  messageCount: 1,
  provider: "google",
  receivedAt: "2026-12-07T10:00:00.000Z",
  remoteThreadId: "lease",
  snippet: "Can you sign by Friday?",
  starred: false,
  subject: "Lease renewal",
  to: [{ address: "person@example.com", name: null }],
  unread: false,
  updatedAt: "2026-12-07T10:00:00.000Z",
};
const message: MailMessage = {
  attachments: [],
  bodyText: "Can you sign by Friday?",
  cc: [],
  from: thread.from,
  id: "33333333-3333-4333-8333-333333333333",
  messageId: null,
  receivedAt: thread.receivedAt,
  references: [],
  replyTo: [{ address: "leasing@landlord.example", name: "Leasing" }],
  threadId: thread.id,
  to: thread.to,
};
const owner = { id: "owner", email: "person@example.com", planningTimezone: "UTC" } as User;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let search = "";
function Location() {
  search = useLocation().search;
  return null;
}

function mount(url: string, messages: () => Promise<MailMessage[]> = async () => [message]) {
  vi.spyOn(api, "listConnectors").mockResolvedValue([
    {
      id: account,
      label: "Personal Google",
      email: "person@example.com",
      provider: "google",
      mailEnabled: true,
      calendarEnabled: false,
      syncStatus: "idle",
      syncError: null,
      lastSyncedAt: null,
      lastSyncAttemptAt: null,
      nextSyncAt: null,
      health: { message: null, nextSyncAt: null, recovery: null, state: "ready" },
    },
  ]);
  vi.spyOn(api, "listMailboxes").mockResolvedValue([]);
  vi.spyOn(api, "listMailThreads").mockResolvedValue([thread]);
  vi.spyOn(api, "listMailMessages").mockImplementation(messages);
  vi.spyOn(api, "getMailSetupContext").mockResolvedValue({
    accounts: [
      {
        accountId: account,
        email: "person@example.com",
        label: "Personal",
        sendCapability: "available",
      },
    ],
  } as never);
  vi.spyOn(api, "getWorkspaceSettings").mockResolvedValue(resolveWorkspaceSettings("mail"));
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(["me"], owner);
  render(
    <QueryClientProvider client={cache}>
      <MemoryRouter initialEntries={[url]}>
        <TooltipProvider>
          <MailPage user={owner} />
          <Location />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("opens a reply to the latest message's Reply-To from a desktop widget's reply link", async () => {
  mount(`/mail?thread=${thread.id}&compose=reply`);
  const to = await screen.findByLabelText("To");
  expect(to).toHaveValue("leasing@landlord.example");
  expect(screen.getByLabelText("Subject")).toHaveValue("Re: Lease renewal");
  // The link is consumed, so a reload or Back does not open another reply.
  await waitFor(() => expect(search).toBe(`?thread=${thread.id}`));
});

it("opens only the conversation from an ordinary thread link", async () => {
  mount(`/mail?thread=${thread.id}`);
  expect(await screen.findAllByText("Can you sign by Friday?")).not.toHaveLength(0);
  await waitFor(() => expect(api.listMailMessages).toHaveBeenCalled());
  expect(screen.queryByLabelText("To")).toBeNull();
});

it("opens the conversation alone when its messages cannot be read", async () => {
  mount(`/mail?thread=${thread.id}&compose=reply`, async () => {
    throw new Error("Offline");
  });
  await waitFor(() => expect(search).toBe(`?thread=${thread.id}`));
  expect(screen.queryByLabelText("To")).toBeNull();
});

it("drops a reply link that names no conversation", async () => {
  mount("/mail?compose=reply");
  await waitFor(() => expect(search).toBe(""));
  expect(screen.queryByLabelText("To")).toBeNull();
});
