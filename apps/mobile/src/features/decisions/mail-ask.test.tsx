// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { updateManagedMailDecisionSchema } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkspaceDecisions } from "./finance-decisions";

const h = vi.hoisted(() => ({
  epoch: 0,
  listDecisionDeferrals: vi.fn(),
  listMailRules: vi.fn(),
  getManagedMailState: vi.fn(),
  updateManagedMailDecision: vi.fn(),
  listMailDrafts: vi.fn(),
  push: vi.fn(),
  readThread: vi.fn(),
  leaving: new Set<(state: string) => void>(),
  toast: Object.assign(
    vi.fn((_title: string, _options?: unknown) => "held"),
    {
      loading: vi.fn(() => "toast"),
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      dismiss: vi.fn(),
    },
  ),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  AppState: {
    currentState: "active",
    addEventListener: (_: string, listener: (state: string) => void) => {
      h.leaving.add(listener);
      return { remove: () => h.leaving.delete(listener) };
    },
  },
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/editor-header", () => ({ editorActionsOptions: () => ({}) }));
vi.mock("./inbox-review", () => ({ InboxReview: () => null }));
vi.mock("expo-router", () => ({
  router: { push: h.push },
  useFocusEffect: vi.fn(),
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../finances/ui", () => ({ ReadState: ({ children }: PropsWithChildren) => children }));
vi.mock("../finances/data", () => ({
  useFinance: () => ({ api: h, owner: "demo", currentSession: () => true }),
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    session: { epoch: () => h.epoch, api: () => h },
    state: { user: { id: "demo" } },
  }),
}));
vi.mock("../mail/data", () => ({
  managedMailKey: (owner: string) => ["mail", owner, "managed"],
  useMail: () => ({ api: h, owner: "demo", timeZone: "UTC" }),
  useMailThreadRead: () => h.readThread,
}));
vi.mock("../calendar/event-editor", () => ({
  FoundEventSheet: (props: { found: { title: string }; close: () => void; saved: () => void }) => (
    <div>
      <p>Check {props.found.title}</p>
      <button type="button" onClick={props.close}>
        Close event
      </button>
      <button type="button" onClick={props.saved}>
        Save event
      </button>
    </div>
  ),
}));
vi.mock("../mail/reader", () => ({
  MailReader: ({ close }: { close: () => void }) => (
    <button type="button" onClick={close}>
      Close conversation
    </button>
  ),
}));
vi.mock("../mail/sender-avatar", () => ({ SenderAvatar: () => null }));
vi.mock("../mail/send-storage", () => ({
  getItemAsync: vi.fn(async (key: string) => localStorage.getItem(key)),
  setItemAsync: vi.fn(async (key: string, value: string) => localStorage.setItem(key, value)),
  deleteItemAsync: vi.fn(async (key: string) => localStorage.removeItem(key)),
}));

const form = {
  threadId: "thread",
  sourceMessageId: "message",
  sourceSender: "no-reply@clinic.example.test",
  sourceThreadRevision: "2026-12-30T07:00:00.000Z",
  version: 1,
  state: "open",
  category: "decision",
  urgency: "digest",
  consequential: false,
  title: "Fill out the visit form",
  summary: "The clinic needs it before your visit.",
  evidence: "Form requested",
  recipients: [],
  deadlineAt: "2099-01-28T14:30:00.000Z",
  expectedReplyAt: null,
  candidates: [],
};
const reminder = {
  ...form,
  offer: { kind: "reminder", title: "Fill out the visit form", at: "2099-01-27T18:00:00.000Z" },
};
const task = { ...form, offer: { kind: "task", title: "Renew the passport", dueAt: null } };
const event = {
  ...form,
  offer: {
    kind: "event",
    event: {
      title: "Studio tour",
      startsAt: "2099-01-20T15:00:00.000Z",
      endsAt: "2099-01-20T16:00:00.000Z",
      allDay: false,
      location: null,
      url: null,
      timezone: "UTC",
    },
  },
};

function serve(decision: object) {
  h.getManagedMailState.mockResolvedValue({ decisions: [decision] });
  h.updateManagedMailDecision.mockImplementation(async (_id, patch) => {
    updateManagedMailDecisionSchema.parse(patch);
    const open = patch.action === "reopen";
    const next = {
      ...decision,
      version: patch.expectedVersion + 1,
      state: open ? "open" : "resolved",
    };
    h.getManagedMailState.mockResolvedValue({ decisions: open ? [next] : [] });
    return next;
  });
}
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WorkspaceDecisions workspace="mail" />
    </QueryClientProvider>,
  );
}
const asks = (name: string | RegExp) => screen.findByRole("heading", { name });
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole("button", { name }));
const menu = async (label: string) => {
  await press("More decision actions");
  await press(label);
};
const sent = (patch: object) =>
  waitFor(() =>
    expect(h.updateManagedMailDecision).toHaveBeenLastCalledWith("thread", {
      expectedVersion: 1,
      ...patch,
    }),
  );
type Toast = [string, { action?: { onClick: () => void } }];
const lastToast = () => h.toast.success.mock.lastCall as unknown as Toast;
const said = (title: string) => waitFor(() => expect(lastToast()?.[0]).toBe(title));

beforeEach(() => {
  h.epoch = 0;
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-31", deferred: [] });
  h.listMailRules.mockResolvedValue([]);
  h.listMailDrafts.mockResolvedValue([]);
  h.readThread.mockResolvedValue({ id: "thread" });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  h.toast.loading.mockReturnValue("toast");
});

it("offers a reminder ahead of the deadline instead of asking for a reply", async () => {
  serve(reminder);
  mount();
  expect(await asks("Set a reminder for Tuesday, January 27 at 6:00 PM?")).toBeVisible();
  expect(screen.queryByText(/Finish this reply/)).toBeNull();
  expect(screen.getByText("The clinic needs it before your visit.")).toBeVisible();
  await press(/^Set reminder/);
  await sent({ action: "accept" });
  await said("Reminder set");
  // Undo takes the reminder back and asks again.
  await act(async () => lastToast()[1].action?.onClick());
  expect(h.updateManagedMailDecision).toHaveBeenLastCalledWith("thread", {
    action: "reopen",
    expectedVersion: 2,
  });
  expect(await asks(/^Set a reminder for/)).toBeVisible();
});

it("turns a reminder down for good", async () => {
  serve(reminder);
  mount();
  await press(/^No reminder/);
  await sent({ action: "dismiss" });
  await said("No reminder set");
});

it("offers a task with its due date", async () => {
  serve({ ...task, offer: { ...task.offer, dueAt: "2099-02-01T17:00:00.000Z" } });
  mount();
  expect(await asks("Add “Renew the passport” to your tasks?")).toBeVisible();
  expect(screen.getAllByText(/Due Feb 1, 5:00 PM/).length).toBeGreaterThan(0);
  await press(/^Add task/);
  await sent({ action: "accept" });
  await said("Task added");
});

it("opens an event to be checked, and settles the decision only once it is saved", async () => {
  serve(event);
  mount();
  expect(await asks("Add “Studio tour” to your calendar?")).toBeVisible();
  await press(/^Add event/);
  expect(await screen.findByText("Check Studio tour")).toBeVisible();
  await press("Close event");
  expect(h.updateManagedMailDecision).not.toHaveBeenCalled();
  expect(await asks("Add “Studio tour” to your calendar?")).toBeVisible();
  await press(/^Add event/);
  await press("Save event");
  await sent({ action: "resolve" });
  // The event has its own Undo in Calendar, so this one can't be taken back from here.
  expect(h.toast.success.mock.calls.some((call) => (call as unknown as Toast)[1]?.action)).toBe(
    false,
  );
});

it("shows an all-day event on its own day", async () => {
  serve({
    ...event,
    offer: {
      kind: "event",
      event: {
        ...event.offer.event,
        startsAt: "2099-01-20T00:00:00.000Z",
        endsAt: "2099-01-21T00:00:00.000Z",
        allDay: true,
      },
    },
  });
  mount();
  await asks("Add “Studio tour” to your calendar?");
  expect(screen.getAllByText(/Tuesday, January 20/).length).toBeGreaterThan(0);
});

it("asks whether it is done when there is nothing to offer", async () => {
  serve(form);
  mount();
  expect(await asks("Fill out the visit form")).toBeVisible();
  await press(/^Mark done/);
  await sent({ action: "resolve" });
  await said("Marked done");
});

it("hides a plain decision until tomorrow", async () => {
  serve(form);
  mount();
  await press(/^Hide until tomorrow/);
  await sent({ action: "snooze" });
  await said("Hidden until tomorrow");
});

it("stops offering a reminder whose time has passed", async () => {
  serve({ ...reminder, offer: { ...reminder.offer, at: "2020-01-01T00:00:00.000Z" } });
  mount();
  expect(await asks("Fill out the visit form")).toBeVisible();
  expect(screen.queryByText(/Set a reminder/)).toBeNull();
});

it.each([
  ["Tomorrow", { action: "snooze" }],
  ["In a week", { action: "snooze", days: 7 }],
  ["Already handled", { action: "resolve" }],
  ["Not this kind", { action: "not_this_kind" }],
])("answers %s from the menu", async (label, patch) => {
  serve(reminder);
  mount();
  await asks(/^Set a reminder/);
  await menu(label);
  await sent(patch);
});

it("never offers to mute an important kind", async () => {
  serve({ ...reminder, urgency: "urgent" });
  mount();
  await asks(/^Set a reminder/);
  await press("More decision actions");
  expect(screen.queryByRole("button", { name: "Not this kind" })).toBeNull();
});

it.each([
  [409, "The decision changed. Check the latest proposal.", "info"],
  [400, "The time for this reminder has passed.", "info"],
  [403, "Decision access required", "error"],
  [500, "Couldn’t confirm this decision. You can retry.", "error"],
] as const)("keeps the card and says why after a %i", async (status, title, kind) => {
  serve(reminder);
  h.updateManagedMailDecision.mockRejectedValue(
    new ApiClientError({
      code: "refused",
      message: "The time for this reminder has passed.",
      status,
    }),
  );
  mount();
  await press(/^Set reminder/);
  await waitFor(() => expect(h.toast[kind]).toHaveBeenCalledWith(title, expect.anything()));
  expect(await asks(/^Set a reminder/)).toBeVisible();
});

it("says so when a menu answer isn’t saved", async () => {
  serve(form);
  h.updateManagedMailDecision.mockRejectedValue(new Error("offline"));
  mount();
  await asks("Fill out the visit form");
  await menu("Dismiss");
  await waitFor(() =>
    expect(h.toast.error.mock.lastCall?.[0 as never]).toBe(
      "Couldn’t save this decision. Check for updated mail.",
    ),
  );
});

it("opens the email and asks the agent about it", async () => {
  serve(form);
  mount();
  await press(/Read the email/);
  await press("Close conversation");
  expect(h.readThread).toHaveBeenCalledWith("thread");
  await menu("Ask about this");
  expect(h.push).toHaveBeenCalledWith("/mail/chat");
});
