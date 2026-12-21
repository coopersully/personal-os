// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import type { MailMessage, MailThread, User } from "@personal-os/domain";
import { resolveWorkspaceSettings } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, type NavigateFunction, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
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
let navigate: NavigateFunction = () => {};
function Location() {
  search = useLocation().search;
  navigate = useNavigate();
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

it("rejects expired Mail search references before loading a linked reply", async () => {
  mount(`/mail?account=${account}&q=~mail-search-${account}&thread=${thread.id}&compose=reply`);
  expect(screen.getByText("Search expired. Enter your search again.")).toBeVisible();
  expect(api.listMailThreads).not.toHaveBeenCalled();
  expect(api.listMailMessages).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  await waitFor(() => expect(search).toBe(`?account=${account}`));
  await waitFor(() =>
    expect(api.listMailThreads).toHaveBeenCalledWith({
      accountIds: [account],
      mailboxRole: "inbox",
    }),
  );
  expect(screen.queryByLabelText("To")).toBeNull();
});

it("honors typed legacy Mail search links", async () => {
  mount("/mail?q=from%3Aada");
  await waitFor(() =>
    expect(api.listMailThreads).toHaveBeenCalledWith({
      query: "from:ada",
      mailboxRole: "inbox",
    }),
  );
});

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

it("saves an open message before a reply link replaces it, and keeps it when saving fails", async () => {
  const error = vi.spyOn(toast, "error");
  // A definite refusal: nothing was saved, so the open message is still only on this page.
  const create = vi
    .spyOn(api, "createMailDraft")
    .mockRejectedValue(
      new ApiClientError({ code: "rate_limited", message: "Slow down", status: 429 }),
    );
  mount(`/mail?thread=${thread.id}`);
  fireEvent.click(await screen.findByRole("button", { name: "Compose a message" }));
  fireEvent.change(await screen.findByLabelText("Message"), {
    target: { value: "Half-written note" },
  });
  act(() => navigate(`/mail?thread=${thread.id}&compose=reply`));
  await waitFor(() =>
    expect(error).toHaveBeenCalledWith(
      "Couldn’t save the open draft, so it’s still open. Save it, then try again.",
    ),
  );
  // The open message and its edits stay; the failure is reported only through Sonner.
  expect(screen.getByLabelText("Message")).toHaveValue("Half-written note");
  expect(screen.getByLabelText("To")).toHaveValue("");
  expect(screen.queryByText(/Couldn’t save the open draft/)).toBeNull();

  create.mockImplementation(
    async (input) =>
      ({
        ...input,
        createdAt: thread.receivedAt,
        id: "44444444-4444-4444-8444-444444444444",
        reconciliationState: "none",
        sendClaimedAt: null,
        sendStatus: "draft",
        sentAt: null,
        updatedAt: thread.receivedAt,
      }) as never,
  );
  vi.spyOn(api, "listMailDrafts").mockResolvedValue([]);
  act(() => navigate(`/mail?thread=${thread.id}&compose=reply`));
  // Saved first, then the linked reply replaces it.
  await waitFor(() => expect(screen.getByLabelText("To")).toHaveValue("leasing@landlord.example"));
  expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ body: "Half-written note" }));
  expect(screen.getByLabelText("Message")).toHaveValue("");
});

it("keeps what was typed while the open message saved before a reply link replaced it", async () => {
  const error = vi.spyOn(toast, "error");
  vi.spyOn(api, "listMailDrafts").mockResolvedValue([]);
  const saved = (input: Record<string, unknown>, id: string) =>
    ({
      ...input,
      createdAt: thread.receivedAt,
      id,
      reconciliationState: "none",
      sendClaimedAt: null,
      sendStatus: "draft",
      sentAt: null,
      updatedAt: thread.receivedAt,
    }) as never;
  let release: () => void = () => {};
  const create = vi.spyOn(api, "createMailDraft").mockImplementation(
    (input) =>
      new Promise((resolve) => {
        release = () => resolve(saved(input, "55555555-5555-4555-8555-555555555555"));
      }),
  );
  const update = vi
    .spyOn(api, "updateMailDraft")
    .mockImplementation(async (id, input) => saved(input, id));
  mount(`/mail?thread=${thread.id}`);
  fireEvent.click(await screen.findByRole("button", { name: "Compose a message" }));
  fireEvent.change(await screen.findByLabelText("Message"), { target: { value: "First part" } });
  act(() => navigate(`/mail?thread=${thread.id}&compose=reply`));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  // Typed while that save is still running.
  fireEvent.change(screen.getByLabelText("Message"), {
    target: { value: "First part, and more" },
  });
  await act(async () => release());
  // The later text is saved before the reply replaces the message, so nothing typed is lost.
  await waitFor(() => expect(screen.getByLabelText("To")).toHaveValue("leasing@landlord.example"));
  expect(update).toHaveBeenLastCalledWith(
    "55555555-5555-4555-8555-555555555555",
    expect.objectContaining({ body: "First part, and more" }),
  );
  expect(error).not.toHaveBeenCalled();
  expect(screen.queryByText(/Couldn’t/)).toBeNull();
});

it("keeps the composer open with one Sonner error when typing keeps changing it while closing", async () => {
  const error = vi.spyOn(toast, "error");
  vi.spyOn(api, "listMailDrafts").mockResolvedValue([]);
  let typed = 0;
  // Every save sees another edit land while it runs.
  const typeMore = () => {
    typed += 1;
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: `Still typing ${typed}` },
    });
  };
  const saved = (input: Record<string, unknown>, id: string) =>
    ({
      ...input,
      createdAt: thread.receivedAt,
      id,
      reconciliationState: "none",
      sendClaimedAt: null,
      sendStatus: "draft",
      sentAt: null,
      updatedAt: thread.receivedAt,
    }) as never;
  vi.spyOn(api, "createMailDraft").mockImplementation(async (input) => {
    typeMore();
    return saved(input, "66666666-6666-4666-8666-666666666666");
  });
  const update = vi.spyOn(api, "updateMailDraft").mockImplementation(async (id, input) => {
    typeMore();
    return saved(input, id);
  });
  mount(`/mail?thread=${thread.id}`);
  fireEvent.click(await screen.findByRole("button", { name: "Compose a message" }));
  fireEvent.change(await screen.findByLabelText("Message"), { target: { value: "Started" } });
  fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Escape" });
  await waitFor(() =>
    expect(error).toHaveBeenCalledWith(
      "You’re still editing the open draft, so it’s still open. Try again.",
    ),
  );
  expect(error).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledTimes(2);
  // The composer and the latest text stay; no inline copy repeats the error.
  expect(screen.getByLabelText("Message")).toHaveValue("Still typing 3");
  expect(screen.queryByText(/still editing/)).toBeNull();
});
