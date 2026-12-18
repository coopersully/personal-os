// @vitest-environment jsdom
import { mailDecisionChatGlobal } from "@personal-os/client-features/navigation";
import type { ManagedMailDecision, ManagedMailState } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "@/api";
import { AddMessageToList } from "./managed-lists";
import { managedMailKey } from "./managed-navigation";
import { ManagedMailPage } from "./managed-page";

const when = "2026-10-01T09:00:00.000Z";
const decision: ManagedMailDecision = {
  threadId: "thread",
  sourceMessageId: "message",
  sourceThreadRevision: when,
  sourceSender: "casey@example.org",
  obligationKey: "room-reservation",
  title: "Confirm a meeting",
  recipients: ["casey@example.org"],
  summary: "Casey asked which date works.",
  evidence: "The room reservation expires tomorrow.",
  category: "reply",
  urgency: "digest",
  deadlineAt: null,
  state: "open",
  snoozedUntil: null,
  version: 3,
  expectedReplyAt: null,
  consequential: true,
  candidates: [
    {
      id: "yes",
      label: "Yes",
      segments: [
        { kind: "text", value: "I can meet on " },
        { kind: "date", value: "", label: "Meeting date" },
      ],
    },
    { id: "no", label: "No", segments: [{ kind: "text", value: "I cannot make it." }] },
  ],
};
const state: ManagedMailState = {
  profile: {
    interrupt: "when_it_cant_wait",
    goal: "",
    instructions: "",
    setupComplete: false,
    calibration: [],
  },
  lists: [],
  decisions: [decision, { ...decision, threadId: "second", title: "Another meeting" }],
  suggestions: [],
  appliedPreferences: [],
};
const workshop: ManagedMailState["lists"][number] = {
  id: "custom",
  kind: "custom",
  title: "Workshop",
  description: "Workshop replies",
  read: false,
  enabled: true,
  updatedAt: when,
  expiresAt: "2026-11-01T09:00:00.000Z",
  retention: "30_days",
  messages: [
    {
      messageId: "message",
      threadId: "thread",
      subject: "Reserve the room",
      sender: "casey@example.org",
      receivedAt: when,
    },
  ],
};
function mount(view: "setup" | "decisions" | "lists", data = state, path = "/mail") {
  vi.spyOn(api, "getManagedMailState").mockResolvedValue(data);
  if (view === "decisions")
    vi.spyOn(api, "getManagedMailHostSetup").mockResolvedValue({
      bootstrap: "",
      schedules: [
        { state: "active" } as Awaited<
          ReturnType<typeof api.getManagedMailHostSetup>
        >["schedules"][number],
      ],
    });
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const viewResult = render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={cache}>
        <ManagedMailPage view={view} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...viewResult, cache };
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete window[mailDecisionChatGlobal];
});
it("sends the edited candidate at its saved revision and retains edits while switching replies and cards", async () => {
  const update = vi
    .spyOn(api, "updateManagedMailDecision")
    .mockResolvedValue({ ...decision, version: 4 });
  const send = vi
    .spyOn(api, "sendManagedMailDecision")
    .mockResolvedValue({ ...decision, state: "resolved" });
  mount("decisions");
  const user = userEvent.setup();
  expect(await screen.findByText("Reply to")).toHaveTextContent("Reply to");
  expect(screen.getByText("Reply to").parentElement).toHaveTextContent("casey@example.org");
  expect(screen.getByRole("button", { name: "Send reply" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Meeting date"), { target: { value: "2026-12-04" } });
  await user.click(screen.getByRole("button", { name: "Write my own" }));
  await user.type(screen.getByRole("textbox", { name: "Your reply" }), "Let me check.");
  await user.click(screen.getByRole("button", { name: "Next decision" }));
  await user.click(screen.getByRole("button", { name: "Next decision" }));
  expect(screen.getByRole("textbox", { name: "Your reply" })).toHaveValue("Let me check.");
  await user.click(screen.getByRole("button", { name: "Yes" }));
  expect(screen.getByLabelText("Meeting date")).toHaveValue("2026-12-04");
  const preview = screen.getByText("Reply preview").nextElementSibling?.textContent;
  expect(preview).toContain("I can meet on ");
  expect(preview).not.toContain("2026-12-04");
  await user.click(screen.getByRole("button", { name: "Send reply" }));
  await waitFor(() =>
    expect(send).toHaveBeenCalledWith("thread", {
      body: preview,
      candidateId: "yes",
      expectedVersion: 4,
    }),
  );
  expect(update).toHaveBeenCalledWith(
    "thread",
    expect.objectContaining({ action: "edit", expectedVersion: 3 }),
  );
});
it("opens chat with the precise decision and snoozes without sending", async () => {
  const update = vi.spyOn(api, "updateManagedMailDecision").mockResolvedValue(decision);
  const send = vi.spyOn(api, "sendManagedMailDecision");
  mount("decisions");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Revise in agent chat" }));
  await waitFor(() =>
    expect(window[mailDecisionChatGlobal]).toEqual({
      threadId: "thread",
      version: 3,
      title: "Confirm a meeting",
    }),
  );
  await user.click(screen.getByRole("button", { name: "Tomorrow" }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith("thread", { action: "snooze", expectedVersion: 3 }),
  );
  expect(send).not.toHaveBeenCalled();
});
it("saves enabled lists, the interrupt setting and instructions together", async () => {
  vi.spyOn(api, "getManagedMailHostSetup").mockResolvedValue({
    bootstrap: "Install the routine",
    schedules: [],
  });
  const success = vi.spyOn(toast, "success");
  const update = vi.spyOn(api, "updateManagedMailProfile").mockResolvedValue(state.profile);
  mount("setup", {
    ...state,
    lists: [
      {
        id: "waiting",
        title: "Waiting for follow-up",
        kind: "waiting",
        enabled: true,
        description: "",
        read: true,
        messages: [],
        updatedAt: when,
        retention: "permanent",
        expiresAt: null,
      },
    ],
  });
  const user = userEvent.setup();
  await user.selectOptions(
    await screen.findByLabelText("How often should I interrupt you?"),
    "as_it_happens",
  );
  await user.type(screen.getByLabelText("Instructions"), "Prefer a short reply.");
  await user.click(screen.getByRole("checkbox", { name: "Waiting for follow-up" }));
  await user.click(screen.getByRole("button", { name: "Save settings" }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith({
      interrupt: "as_it_happens",
      goal: "",
      setupComplete: true,
      enabledListIds: [],
      instructions: "Prefer a short reply.",
    }),
  );
  await waitFor(() =>
    expect(success).toHaveBeenCalledWith("Mail settings saved.", expect.any(Object)),
  );
  expect(screen.queryByText("Mail settings saved.")).toBeNull();
});

it("retains a custom draft after an agent revision, then saves it before snoozing", async () => {
  const newer = { ...decision, version: 4, title: "Changed meeting details" };
  const update = vi
    .spyOn(api, "updateManagedMailDecision")
    .mockImplementation(async (_id, input) => ({
      ...newer,
      version: 5,
      ...(input.action === "edit" ? { candidates: input.candidates } : { state: "snoozed" }),
    }));
  const { cache } = mount("decisions");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Write my own" }));
  await user.type(screen.getByLabelText("Your reply"), "Can we meet later?");
  act(() => {
    cache.setQueryData(managedMailKey, { ...state, decisions: [newer] });
  });
  expect(await screen.findByRole("button", { name: "Send reply" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Keep my edited replies" }));
  expect(screen.getByLabelText("Your reply")).toHaveValue("Can we meet later?");
  await user.click(screen.getByRole("button", { name: "Tomorrow" }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith("thread", { action: "snooze", expectedVersion: 5 }),
  );
  expect(update.mock.calls[0]?.[1]).toMatchObject({
    action: "edit",
    expectedVersion: 4,
    candidates: expect.arrayContaining([
      expect.objectContaining({
        id: "write_my_own",
        segments: [{ kind: "freeform", label: "Your reply", value: "Can we meet later?" }],
      }),
    ]),
  });
});
it("opens a linked message, shows expiry, and updates list read state independently", async () => {
  const list = workshop;
  const read = vi.spyOn(api, "markManagedMailListRead").mockResolvedValue({ ...list, read: true });
  mount("lists", { ...state, lists: [list] });
  const user = userEvent.setup();
  await user.click(await screen.findByRole("link", { name: /Workshop/ }));
  expect(screen.getByText(/Expires/)).toBeVisible();
  expect(screen.getByRole("link", { name: /Reserve the room/ })).toHaveAttribute(
    "href",
    "/mail?layout=desktop&thread=thread#message-message",
  );
  await waitFor(() => expect(read).toHaveBeenCalledWith("custom", true, when));
});

it("requires reviewing the current decision before acting on a stale chat link", async () => {
  mount("decisions", state, "/mail?managed=decisions&decision=mail-decision%3Athread%402");
  const user = userEvent.setup();
  expect(await screen.findByText("This decision changed since it was shared.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Send reply" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Review the current decision" }));
  expect(screen.getByText("Confirm a meeting")).toBeVisible();
});

it("disconnects the selected registration at its observed version and confirms with Sonner", async () => {
  const schedule = {
    id: "host",
    tenantAuthorizationConnectionId: "connection",
    label: "Mail agent",
    hostAutomationId: "routine",
    hostSurface: "codex_desktop",
    trigger: {
      type: "recurring",
      recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
    },
    state: "active",
    effectiveScopes: ["mail:read", "mail:write"],
    version: 3,
    lastObservedAt: null,
    nextExpectedAt: when,
    createdAt: when,
    updatedAt: when,
  } satisfies import("@personal-os/domain").AutomationHostSchedule;
  const revoked = { ...schedule, state: "revoked", version: 4, nextExpectedAt: null } as const;
  vi.spyOn(api, "getManagedMailHostSetup")
    .mockResolvedValueOnce({ bootstrap: "Install", schedules: [schedule] })
    .mockResolvedValue({ bootstrap: "Install", schedules: [revoked] });
  const disconnect = vi
    .spyOn(api, "cancelManagedMailHost")
    .mockResolvedValue({ schedule: revoked, retiredRunId: null });
  const success = vi.spyOn(toast, "success");
  mount("setup");
  const user = userEvent.setup();
  await user.click(await screen.findByText("Disconnect agent"));
  await user.click(screen.getByRole("button", { name: "Disconnect from nohmi" }));
  await waitFor(() => expect(disconnect).toHaveBeenCalledWith("host", 3));
  await waitFor(() =>
    expect(success).toHaveBeenCalledWith("Mail agent disconnected.", expect.any(Object)),
  );
  expect(screen.queryByText("Mail agent disconnected.")).toBeNull();
  expect(screen.queryByText(/\bhost\b/i)).toBeNull();
});

it("creates a permanent owner-managed list and saves edits without changing its message links", async () => {
  const create = vi.spyOn(api, "createManagedMailList").mockResolvedValue(workshop);
  const update = vi.spyOn(api, "updateManagedMailList").mockResolvedValue(workshop);
  const existing = { ...workshop, read: true };
  mount("lists", { ...state, lists: [existing] });
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Create a list" }));
  expect(screen.getByRole("button", { name: "Save list" })).toBeDisabled();
  await user.type(screen.getByLabelText("List name"), " Receipts ");
  await user.type(screen.getByLabelText("What belongs here?"), "Renewals");
  await user.click(screen.getByLabelText("Allow agent management"));
  await user.selectOptions(screen.getByLabelText("Retention"), "permanent");
  await user.click(screen.getByRole("button", { name: "Save list" }));
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith({
      title: "Receipts",
      description: "Renewals",
      enabled: true,
      agentManaged: false,
      retention: "permanent",
    }),
  );
  await user.click(screen.getByRole("link", { name: /Workshop/ }));
  await user.click(screen.getByRole("button", { name: "Manage list" }));
  await user.clear(screen.getByLabelText("List name"));
  await user.type(screen.getByLabelText("List name"), "Spring workshop");
  await user.click(screen.getByLabelText("Enable list"));
  await user.click(screen.getByRole("button", { name: "Save list" }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith(existing.id, {
      title: "Spring workshop",
      description: existing.description,
      enabled: false,
      agentManaged: true,
      retention: "30_days",
    }),
  );
  expect(screen.getByRole("link", { name: /Reserve the room/ })).toBeVisible();
});

it("marks a list unread, unlinks a message and requires confirmation before deleting a custom list", async () => {
  const list = { ...workshop, read: true };
  const mark = vi.spyOn(api, "markManagedMailListRead").mockResolvedValue(list);
  const remove = vi.spyOn(api, "removeManagedMailListMessage").mockResolvedValue(list);
  const erase = vi.spyOn(api, "deleteManagedMailList").mockResolvedValue();
  mount("lists", { ...state, lists: [list] }, "/mail?managed=lists&list=custom");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Mark unread" }));
  await waitFor(() => expect(mark).toHaveBeenCalledWith(list.id, false));
  await user.click(screen.getByRole("button", { name: "Remove from list" }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith(list.id, "message"));
  await user.click(screen.getByRole("button", { name: "Manage list" }));
  await user.click(screen.getByRole("button", { name: "Delete list" }));
  expect(erase).not.toHaveBeenCalled();
  await user.click(
    within(screen.getByRole("dialog", { name: "Delete Workshop?" })).getByRole("button", {
      name: "Delete list",
    }),
  );
  await waitFor(() => expect(erase).toHaveBeenCalledWith(list.id));
  expect(await screen.findByRole("button", { name: "Create a list" })).toBeVisible();
});

it("lets the owner replace a date with text and save the complete draft without sending", async () => {
  const user = userEvent.setup();
  const update = vi
    .spyOn(api, "updateManagedMailDecision")
    .mockResolvedValue({ ...decision, version: 4 });
  const send = vi.spyOn(api, "sendManagedMailDecision");
  mount("decisions");
  await user.click(await screen.findByRole("button", { name: "Write instead" }));
  await user.type(screen.getByRole("textbox", { name: "Meeting date" }), "Wednesday");
  await user.click(screen.getByRole("button", { name: "Edit entire reply" }));
  expect(screen.getByRole("textbox", { name: "Reply text" })).toHaveValue(
    "I can meet on Wednesday",
  );
  await user.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith(
      "thread",
      expect.objectContaining({
        action: "edit",
        expectedVersion: 3,
        candidates: expect.arrayContaining([
          expect.objectContaining({
            segments: [{ kind: "freeform", label: "Reply text", value: "I can meet on Wednesday" }],
          }),
        ]),
      }),
    ),
  );
  expect(send).not.toHaveBeenCalled();
});

it("requires confirmation to dismiss and can mark a decision handled without sending", async () => {
  const user = userEvent.setup();
  const update = vi.spyOn(api, "updateManagedMailDecision").mockResolvedValue(decision);
  mount("decisions");
  await user.click(await screen.findByRole("button", { name: "More actions" }));
  await user.click(screen.getByRole("menuitem", { name: "Dismiss permanently" }));
  expect(update).not.toHaveBeenCalled();
  await user.click(
    within(screen.getByRole("dialog", { name: "Dismiss this decision?" })).getByRole("button", {
      name: "Dismiss permanently",
    }),
  );
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith("thread", { expectedVersion: 3, action: "dismiss" }),
  );
  await user.click(screen.getByRole("button", { name: "More actions" }));
  await user.click(screen.getByRole("menuitem", { name: "Already handled" }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith("thread", { expectedVersion: 3, action: "resolve" }),
  );
});

it("offers eligible lists for a message and prevents adding an existing link twice", async () => {
  const user = userEvent.setup();
  const manual = { ...workshop, id: "manual", title: "Manual", messages: [] };
  vi.spyOn(api, "getManagedMailState").mockResolvedValue({
    ...state,
    lists: [workshop, manual, { ...manual, id: "paused", title: "Paused", enabled: false }],
  });
  const add = vi.spyOn(api, "addManagedMailListMessage").mockResolvedValue(workshop);
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <AddMessageToList messageId="message" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Add to managed list" }));
  expect(await screen.findByRole("button", { name: "Workshop" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Paused" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Manual" }));
  await waitFor(() => expect(add).toHaveBeenCalledWith("manual", "message"));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Add to managed list" })).toHaveAttribute(
      "aria-expanded",
      "false",
    ),
  );
});

it("returns from an expired decision link to a due review without offering a send to an empty recipient", async () => {
  const user = userEvent.setup();
  const update = vi.spyOn(api, "updateManagedMailDecision").mockResolvedValue(decision);
  mount(
    "decisions",
    {
      ...state,
      decisions: [
        { ...decision, state: "resolved" },
        { ...decision, threadId: "later", state: "snoozed", snoozedUntil: "2099-01-01T00:00:00Z" },
        {
          ...decision,
          title: "Review statement",
          threadId: "due",
          state: "snoozed",
          snoozedUntil: "2020-01-01T00:00:00Z",
          recipients: [],
          candidates: [],
          deadlineAt: when,
          expectedReplyAt: when,
        },
      ],
    },
    "/mail?managed=decisions&decision=gone",
  );
  await user.click(await screen.findByRole("button", { name: "View Mail decisions" }));
  expect(screen.getByText("Review statement")).toBeVisible();
  expect(screen.getByText(/No recipient available/)).toBeVisible();
  expect(screen.getByText(/^Due /)).toBeVisible();
  expect(screen.getByText(/^Reply expected /)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Next decision" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Mark reviewed" }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith("due", { action: "resolve", expectedVersion: 3 }),
  );
});

it("keeps a paused custom list accessible and hides a disabled starter list", async () => {
  const user = userEvent.setup();
  const paused = {
    ...workshop,
    enabled: false,
    read: true,
    retention: "permanent" as const,
    expiresAt: null,
    messages: [],
  };
  mount("lists", {
    ...state,
    lists: [paused, { ...paused, id: "starter", title: "Needs action", kind: "needs_action" }],
  });
  const choice = await screen.findByRole("link", { name: /Workshop/ });
  expect(choice).toHaveTextContent("0 messages · Permanent");
  expect(choice).toHaveTextContent("Paused");
  expect(screen.queryByRole("link", { name: /Needs action/ })).toBeNull();
  await user.click(choice);
  expect(await screen.findByText(/Permanent · Updated/)).toBeVisible();
  expect(screen.queryByRole("link", { name: /Reserve the room/ })).toBeNull();
});
it("returns to the list index after opening a removed list", async () => {
  const user = userEvent.setup();
  mount("lists", { ...state, lists: [workshop] }, "/mail?managed=lists&list=removed");
  expect(await screen.findByText("This list is no longer available.")).toBeVisible();
  await user.click(screen.getByRole("link", { name: "All managed lists" }));
  expect(await screen.findByRole("link", { name: /Workshop/ })).toBeVisible();
});

it("restores a disabled starter list and lets the owner forget a learned preference", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "getManagedMailHostSetup").mockResolvedValue({ bootstrap: "", schedules: [] });
  const forget = vi.spyOn(api, "removeManagedMailPreference").mockResolvedValue(state.profile);
  const save = vi.spyOn(api, "updateManagedMailProfile").mockResolvedValue(state.profile);
  const preference = {
    id: "promotions",
    category: "promotion" as const,
    summary: "Mute weekly offers",
  };
  mount("setup", {
    ...state,
    lists: [
      {
        ...workshop,
        id: "waiting",
        kind: "waiting",
        title: "Waiting for follow-up",
        enabled: false,
      },
    ],
    appliedPreferences: [preference],
  });
  expect(await screen.findByText(preference.summary)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(forget).toHaveBeenCalledWith(preference.id, expect.anything()));
  await user.click(screen.getByRole("checkbox", { name: "Waiting for follow-up" }));
  await user.click(screen.getByRole("button", { name: "Save settings" }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ enabledListIds: ["waiting"] })),
  );
});

it("falls back from decisions when no Mail agent schedule is active", async () => {
  vi.spyOn(api, "getManagedMailState").mockResolvedValue(state);
  vi.spyOn(api, "getManagedMailHostSetup").mockResolvedValue({ bootstrap: "", schedules: [] });
  render(
    <MemoryRouter initialEntries={["/mail?managed=decisions"]}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ManagedMailPage view="decisions" inactiveFallback={<p>Mail agent inactive</p>} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(screen.getByText("Checking your Mail agent")).toBeInTheDocument();
  expect(await screen.findByText("Mail agent inactive")).toBeVisible();
  expect(screen.queryByText("Confirm a meeting")).toBeNull();
});

it("describes an observed Claude registration", async () => {
  vi.spyOn(api, "getManagedMailHostSetup").mockResolvedValue({
    bootstrap: "Install",
    schedules: [
      {
        id: "claude-host",
        label: "Claude agent",
        hostAutomationId: "routine-2",
        hostSurface: "claude_code_routine",
        state: "setup_pending",
        version: 1,
        lastObservedAt: when,
      } as unknown as Awaited<ReturnType<typeof api.getManagedMailHostSetup>>["schedules"][number],
    ],
  });
  mount("setup");
  expect(await screen.findByText(/Claude ·/)).toBeVisible();
  expect(screen.getByText(/setup pending/)).toBeVisible();
  expect(screen.getByText(/^Last check /)).toBeVisible();
  expect(screen.queryByText("Disconnect agent")).toBeNull();
});

it("names an untitled message in a list that was already read", async () => {
  const read = vi.spyOn(api, "markManagedMailListRead");
  mount("lists", {
    ...state,
    lists: [
      {
        ...workshop,
        read: true,
        messages: workshop.messages.map((message) => ({ ...message, subject: "" })),
      },
    ],
  });
  const user = userEvent.setup();
  await user.click(await screen.findByRole("link", { name: /Workshop/ }));
  expect(screen.getByRole("link", { name: /Untitled message/ })).toBeVisible();
  expect(read).not.toHaveBeenCalled();
});
