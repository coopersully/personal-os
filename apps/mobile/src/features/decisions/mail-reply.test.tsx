// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { updateManagedMailDecisionSchema } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, type PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as storage from "../mail/send-storage";
import { type FinanceDecisionReply, WorkspaceDecisions } from "./finance-decisions";
import { replyDelivery } from "./managed-reply-delivery";

const h = vi.hoisted(() => ({
  epoch: 0,
  listDecisionDeferrals: vi.fn(),
  listMailRules: vi.fn(),
  getManagedMailState: vi.fn(),
  updateManagedMailDecision: vi.fn(),
  sendManagedMailDecision: vi.fn(),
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
vi.mock("../calendar/event-editor", () => ({ FoundEventSheet: () => null }));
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

const repair = {
  threadId: "thread",
  sourceMessageId: "message",
  sourceThreadRevision: "2026-12-18T07:00:00.000Z",
  version: 1,
  state: "open",
  title: "Schedule the repair",
  summary: "The technician needs your availability.",
  evidence: "Requested by email today",
  recipients: ["office@example.test"],
  candidates: [
    {
      id: "time",
      label: "Offer a time",
      segments: [
        { kind: "text", value: "I can do " },
        { kind: "freeform", label: "Availability", value: "" },
      ],
    },
  ],
};
const jo = {
  ...repair,
  recipients: ["jo@example.test"],
  deadlineAt: "2026-12-18T09:00:00.000Z",
  candidates: [{ id: "lease", label: "Accept", segments: [{ kind: "text", value: "I agree." }] }],
};
const own = (value: string) => ({
  id: "write_my_own",
  label: "Write my own",
  segments: [{ kind: "freeform", value, label: "Your reply" }],
});
/** Jo's reply after the person's words were saved. */
const marked = { ...jo, candidates: [own("I agree."), ...jo.candidates] };
const managedKey = ["mail", "demo", "managed"];
const ask = "Send this reply to jo@example.test?";
const letter = "To jo@example.test. I agree.. Read or edit it";

/** The server keeps what is saved and resolves what is sent. */
function serve(...decisions: object[]) {
  h.getManagedMailState.mockResolvedValue({ decisions });
  const [first] = decisions as (typeof jo)[];
  let latest = first as typeof jo;
  h.updateManagedMailDecision.mockImplementation(async (_id, patch) => {
    updateManagedMailDecisionSchema.parse(patch);
    latest = {
      ...latest,
      version: patch.expectedVersion + 1,
      candidates: patch.candidates ?? latest.candidates,
      state: patch.action === "edit" ? "open" : "resolved",
    };
    h.getManagedMailState.mockResolvedValue({ decisions: [latest, ...decisions.slice(1)] });
    return latest;
  });
  h.sendManagedMailDecision.mockImplementation(async (_id, { expectedVersion }) => {
    latest = { ...latest, version: expectedVersion + 1, state: "resolved" };
    h.getManagedMailState.mockResolvedValue({ decisions: decisions.slice(1) });
    return latest;
  });
}
type Props = Parameters<typeof WorkspaceDecisions>[0];
function mount(props: Props = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <WorkspaceDecisions workspace="mail" {...props} />
    </QueryClientProvider>,
  );
  return { client, ...view };
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const found = (name: string | RegExp) => screen.findByRole("button", { name });
const press = async (name: string | RegExp) => {
  const target = await found(name);
  await waitFor(() => expect(target).toBeEnabled());
  fireEvent.click(target);
};
const menu = async (label: string) => {
  await press("More decision actions");
  fireEvent.click(screen.getByRole("button", { name: label }));
};
/** Leaving the app sends what is held at once, without the ten seconds. */
const goesOut = () =>
  act(async () => {
    for (const leave of [...h.leaving]) leave("background");
  });
const held = () =>
  waitFor(() =>
    expect(h.toast).toHaveBeenLastCalledWith(
      expect.stringMatching(/^Sending to /),
      expect.objectContaining({ description: "It goes out in 10 seconds." }),
    ),
  );
const undo = () =>
  act(async () => {
    const [, options] = h.toast.mock.calls.at(-1) as [string, { action: { onClick: () => void } }];
    options.action.onClick();
  });
/** Presses Send and lets the ten seconds pass. */
async function sendNow() {
  await press(/^Send: /);
  await held();
  await goesOut();
}

beforeEach(() => {
  h.epoch = 0;
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-11-25", deferred: [] });
  h.listMailRules.mockResolvedValue([]);
  h.listMailDrafts.mockResolvedValue([]);
  h.readThread.mockResolvedValue({ id: "thread" });
});
afterEach(async () => {
  // A send still held belongs to the test that started it.
  h.epoch++;
  await goesOut();
  cleanup();
  localStorage.clear();
  vi.resetAllMocks();
  h.toast.mockReturnValue("held");
  h.toast.loading.mockReturnValue("toast");
  vi.mocked(storage.getItemAsync).mockImplementation(async (key) => localStorage.getItem(key));
  vi.mocked(storage.setItemAsync).mockImplementation(async (key, value) =>
    localStorage.setItem(key, value),
  );
  vi.mocked(storage.deleteItemAsync).mockImplementation(async (key) =>
    localStorage.removeItem(key),
  );
});

it("saves the exact words, holds them for ten seconds and sends that revision", async () => {
  serve(jo, { ...repair, threadId: "second" });
  mount();
  await screen.findByRole("heading", { name: ask });
  expect(screen.getByText("1 of 2")).toBeVisible();
  expect(screen.getByText(/needs your availability\. Reply by Dec 18.*9:00 AM/)).toBeVisible();
  expect(button(letter)).toBeEnabled();
  await press(/^Send: /);
  await held();
  expect(h.updateManagedMailDecision).toHaveBeenCalledExactlyOnceWith("thread", {
    action: "edit",
    expectedVersion: 1,
    candidates: marked.candidates,
  });
  // The next question takes its place while it waits.
  expect(await screen.findByText("Finish this reply to office@example.test?")).toBeVisible();
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  await goesOut();
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Reply sent", { id: "toast" }));
  expect(h.sendManagedMailDecision).toHaveBeenCalledExactlyOnceWith("thread", {
    candidateId: "write_my_own",
    expectedVersion: 2,
    body: "I agree.",
  });
  expect(screen.queryByText(ask)).toBeNull();
  expect(localStorage.length).toBe(0);
});

it("brings the card back with the saved words after Undo, and sends nothing", async () => {
  serve(jo);
  mount();
  await press(/^Send: /);
  await held();
  await undo();
  expect(await screen.findByRole("heading", { name: ask })).toBeVisible();
  expect(h.toast.success).toHaveBeenCalledWith("Not sent", {
    id: "held",
    action: undefined,
    description: "Your reply is still in Decisions.",
  });
  await goesOut();
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  // The words are saved already, so sending again writes nothing new.
  await sendNow();
  await waitFor(() => expect(h.sendManagedMailDecision).toHaveBeenCalledOnce());
  expect(h.updateManagedMailDecision).toHaveBeenCalledOnce();
});

it("holds a reply once however often Send is pressed", async () => {
  serve(jo);
  mount();
  const send = await found(/^Send: /);
  fireEvent.click(send);
  fireEvent.click(send);
  await held();
  await goesOut();
  await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
  expect(h.updateManagedMailDecision).toHaveBeenCalledOnce();
  expect(h.sendManagedMailDecision).toHaveBeenCalledOnce();
});

it("opens the whole reply to be read and changed, and keeps changed words when saving fails", async () => {
  serve(marked);
  mount();
  await press(letter);
  const words = await screen.findByLabelText("Your reply");
  expect(words).toHaveValue("I agree.");
  expect(screen.getAllByText("To jo@example.test")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
  fireEvent.change(words, { target: { value: "I have questions." } });
  h.updateManagedMailDecision.mockRejectedValueOnce(new Error("offline"));
  await press("Save draft");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t save this decision. Check for updated mail.",
      { id: "toast" },
    ),
  );
  expect(screen.getByLabelText("Your reply")).toHaveValue("I have questions.");
  await press("Save draft");
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Draft saved", { id: "toast" }));
  await press("Send");
  await held();
  // The sheet closes with the send.
  expect(screen.queryByLabelText("Your reply")).toBeNull();
  await goesOut();
  await waitFor(() =>
    expect(h.sendManagedMailDecision).toHaveBeenCalledWith("thread", {
      candidateId: "write_my_own",
      expectedVersion: 2,
      body: "I have questions.",
    }),
  );
});

it("asks for only the blanks, keeps each draft and sends the filled one", async () => {
  serve(repair, { ...repair, threadId: "second", title: "Confirm pickup" });
  mount();
  expect(
    await screen.findByRole("heading", { name: "Finish this reply to office@example.test?" }),
  ).toBeVisible();
  // A blank is named where it goes, and the card opens instead of sending.
  expect(button(/^To office@example\.test\. I can do \[Availability\]/)).toBeVisible();
  await press(/^Finish: /);
  const send = await found("Send");
  expect(send).toBeDisabled();
  expect(screen.queryByLabelText("Reply text")).toBeNull();
  // On the card, on the next one lying under it, and in the sheet.
  expect(screen.getAllByText("I can do [Availability]")).toHaveLength(3);
  fireEvent.change(screen.getByLabelText("Availability"), { target: { value: "Friday." } });
  const offered = screen.getByRole("radio", { name: "Offer a time" });
  const custom = screen.getByRole("radio", { name: "Write my own" });
  expect(offered).toBeChecked();
  fireEvent.click(custom);
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "Saturday?" } });
  fireEvent.click(offered);
  expect(screen.getByLabelText("Availability")).toHaveValue("Friday.");
  fireEvent.click(button("Edit the words"));
  fireEvent.change(screen.getByLabelText("Reply text"), { target: { value: "I am free " } });
  fireEvent.click(button("Close"));
  // Another card and back: the unsent words stay.
  await menu("Next one");
  expect(await screen.findByText(/Confirm pickup/)).toBeVisible();
  expect(screen.getByText("2 of 2")).toBeVisible();
  await menu("Next one");
  expect(await screen.findByRole("heading", { name: /^Send this reply to office/ })).toBeVisible();
  expect(h.updateManagedMailDecision).not.toHaveBeenCalled();
  await sendNow();
  await waitFor(() =>
    expect(h.sendManagedMailDecision).toHaveBeenCalledWith(
      "thread",
      expect.objectContaining({ body: "I am free Friday." }),
    ),
  );
});

it("labels unnamed fields by kind and lets a date be written instead", async () => {
  serve({
    ...repair,
    candidates: [
      {
        id: "when",
        label: "Offer a slot",
        segments: [
          { kind: "text", value: "How about " },
          { kind: "date", value: "" },
          { kind: "text", value: " at " },
          { kind: "time", value: "" },
          { kind: "freeform", value: "" },
        ],
      },
    ],
  });
  mount();
  await press(/^Finish: /);
  expect(await screen.findByText("How about [Date] at [Time][Your reply]")).toBeVisible();
  expect(screen.getAllByText("Date").length).toBeGreaterThan(0);
  expect(screen.getByLabelText("Your reply")).toBeVisible();
  fireEvent.click(screen.getAllByRole("button", { name: "Write instead" })[0] as HTMLElement);
  // The date is now typed like any other free answer.
  expect(screen.getAllByLabelText("Your reply")).toHaveLength(2);
  expect(button("Send")).toBeDisabled();
});

it("starts without suggestions on the person's own reply", async () => {
  serve({ ...repair, category: "reply", candidates: [] });
  const ref = createRef<FinanceDecisionReply>();
  mount({ replyRef: ref });
  await press(/^Finish: /);
  expect(await screen.findByLabelText("Your reply")).toHaveValue("");
  expect(screen.queryByRole("radio")).toBeNull();
  expect(button("Send")).toBeDisabled();
  expect(ref.current?.id).toBe("managed-mail:demo:thread:1");
  expect(await ref.current?.run("accept")).toBe("unconfirmed");
});

it("never sends to nobody", async () => {
  serve({ ...marked, recipients: [] });
  mount();
  await press(/Read or edit it$/);
  expect(await screen.findByText("No recipient")).toBeVisible();
  expect(button("Send")).toBeDisabled();
});

it("reads the conversation from the menu and from the sheet", async () => {
  serve(jo);
  mount();
  await menu("Conversation");
  await press("Close conversation");
  await press(letter);
  await press("Read the conversation");
  expect(await found("Close conversation")).toBeVisible();
  expect(h.readThread).toHaveBeenCalledTimes(2);
});

it("asks about a reply in Mail's chat", async () => {
  serve(jo);
  mount();
  await menu("Ask about this");
  expect(h.push).toHaveBeenCalledWith("/mail/chat");
});

it.each(["fails", "hangs"] as const)("reports a sent reply when refresh %s", async (refresh) => {
  serve(jo);
  const { client } = mount();
  await screen.findByText(ask);
  const invalidate = vi.spyOn(client, "invalidateQueries");
  if (refresh === "hangs") invalidate.mockReturnValue(new Promise(() => {}));
  else invalidate.mockRejectedValue(Error("offline"));
  await sendNow();
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Reply sent", { id: "toast" }));
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(screen.queryByText(ask)).toBeNull();
});

it("sends nothing when the words couldn't be saved as they are", async () => {
  serve(jo);
  h.updateManagedMailDecision
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ ...marked, version: 2, recipients: ["other@example.test"] });
  mount();
  for (const time of [1, 2]) {
    await press(/^Send: /);
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(time));
  }
  expect(h.toast.error).toHaveBeenLastCalledWith("Couldn’t save this reply", {
    description: "Nothing was sent. Try again.",
  });
  expect(screen.getByRole("heading", { name: ask })).toBeVisible();
  expect(h.toast).not.toHaveBeenCalled();
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it("stops when another device changes the reply during the ten seconds", async () => {
  serve(jo);
  const { client } = mount();
  await press(/^Send: /);
  await held();
  const newer = { decisions: [{ ...marked, version: 3 }] };
  h.getManagedMailState.mockResolvedValue(newer);
  client.setQueryData(managedKey, newer);
  await goesOut();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Mail changed", {
      description: "Review the latest reply before sending.",
    }),
  );
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
  expect(await screen.findByRole("heading", { name: ask })).toBeVisible();
});

it("sends nothing when this device can't note that it is sending", async () => {
  serve(jo);
  mount();
  await press(/^Send: /);
  await held();
  vi.mocked(storage.setItemAsync).mockRejectedValueOnce(Error("full"));
  await goesOut();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Reply not sent", {
      description: "Couldn’t save the delivery check on this device.",
    }),
  );
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it("clears an unused send marker on session loss before dispatch", async () => {
  serve(jo);
  mount();
  await press(/^Send: /);
  await held();
  vi.mocked(storage.setItemAsync).mockImplementationOnce(async (key, value) => {
    localStorage.setItem(key, value);
    h.epoch++;
  });
  await goesOut();
  await waitFor(() => expect(storage.deleteItemAsync).toHaveBeenCalled());
  expect(localStorage.length).toBe(0);
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

const sending = {
  id: "draft-id",
  threadId: "thread",
  managedDecision: true,
  sendStatus: "sending",
  reconciliationState: "in_progress",
  to: [{ address: "jo@example.test" }],
  cc: [],
  body: "I agree.",
};
const lost = "Did this reply go out?";

it.each([
  { state: "open" },
  { version: 5 },
  { threadId: "other" },
  { sourceMessageId: "other" },
  { recipients: ["other@example.test"] },
  { candidates: jo.candidates },
])("never claims a mismatched send receipt or replays a picked-up reply (%j)", async (changed) => {
  serve(jo);
  h.sendManagedMailDecision.mockImplementationOnce(async () => {
    h.listMailDrafts.mockResolvedValue([sending]);
    return { ...marked, version: 3, state: "resolved", ...changed };
  });
  mount();
  await sendNow();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Delivery is unconfirmed", {
      id: "toast",
      description: "Check Sent Mail before retrying.",
    }),
  );
  expect(h.toast.success).not.toHaveBeenCalledWith("Reply sent", expect.anything());
  // The card comes back asking about the attempt, never offering another Send.
  expect(await screen.findByRole("heading", { name: lost })).toBeVisible();
  await press(/^Check again: /);
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith(
      "Check Mail",
      expect.objectContaining({ id: "toast" }),
    ),
  );
  expect(screen.queryByRole("button", { name: /^(Send|Cancel send): / })).toBeNull();
  expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
});

it("hands a timed-out send to Mail and offers Send again only once Mail settled it", async () => {
  serve(jo);
  const draft = { ...sending, sendStatus: "reconcile", reconciliationState: "none" };
  h.sendManagedMailDecision.mockImplementationOnce(async () => {
    h.listMailDrafts.mockResolvedValue([draft]);
    throw Error("lost response");
  });
  const first = mount();
  await sendNow();
  await screen.findByRole("heading", { name: lost });
  await press(/Open Sent and Drafts$/);
  await press(/^Open Mail: /);
  expect(h.push.mock.calls).toEqual([["/mail/mailboxes"], ["/mail/mailboxes"]]);
  expect(JSON.stringify(localStorage)).not.toContain("I agree.");
  first.unmount();
  mount();
  await screen.findByRole("heading", { name: lost });
  h.listMailDrafts.mockResolvedValue([{ ...draft, sendStatus: "draft" }]);
  await press(/^Check again: /);
  expect(await screen.findByRole("heading", { name: ask })).toBeVisible();
  expect(h.toast.success).toHaveBeenCalledWith("Ready to send", { id: "toast" });
  expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
});

it("keeps missing evidence locked after remount and never replays Send on a failed read", async () => {
  serve(jo);
  h.sendManagedMailDecision.mockRejectedValueOnce(Error("timeout"));
  const first = mount();
  await sendNow();
  await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
  first.unmount();
  mount();
  await screen.findByRole("heading", { name: lost });
  h.listMailDrafts.mockRejectedValueOnce(Error("offline"));
  await press(/^Check again: /);
  await waitFor(() => expect(h.toast.info).toHaveBeenCalled());
  expect(screen.queryByRole("button", { name: /^Send: / })).toBeNull();
  expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
});

/** A reply this device handed over just before it stopped. */
async function interrupted(refresh?: "fails" | "hangs") {
  serve(marked);
  await replyDelivery("demo", jo.threadId, jo.version).mark();
  const { client } = mount();
  await screen.findByRole("heading", { name: lost });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  if (refresh === "fails") invalidate.mockRejectedValue(Error("offline"));
  if (refresh === "hangs") invalidate.mockReturnValue(new Promise(() => {}));
  return found(/^Cancel send: /);
}

it.each([undefined, "fails", "hangs"] as const)(
  "cancels a send that never left by moving the saved revision on (refresh %s)",
  async (refresh) => {
    const cancel = await interrupted(refresh);
    fireEvent.click(cancel);
    fireEvent.click(cancel);
    expect(await screen.findByRole("heading", { name: ask })).toBeVisible();
    expect(h.updateManagedMailDecision).toHaveBeenCalledExactlyOnceWith("thread", {
      action: "edit",
      expectedVersion: 1,
      candidates: marked.candidates,
    });
    expect(localStorage.length).toBe(0);
    expect(h.toast.success).toHaveBeenCalledWith("Send cancelled", {
      id: "toast",
      description: "Read your reply before sending it again.",
    });
    expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  },
);

it.each(["stale", "unchanged", "admitted", "edited"] as const)(
  "keeps the send guard when Mail reports %s during cancellation",
  async (condition) => {
    const cancel = await interrupted();
    if (condition === "admitted" || condition === "edited")
      h.listMailDrafts.mockResolvedValue([
        condition === "admitted"
          ? sending
          : { ...sending, sendStatus: "draft", reconciliationState: "none", body: "Changed" },
      ]);
    else if (condition === "stale")
      h.updateManagedMailDecision.mockRejectedValueOnce(
        new ApiClientError({ code: "conflict", status: 409, message: "Mail changed" }),
      );
    else h.updateManagedMailDecision.mockResolvedValueOnce(marked);
    fireEvent.click(cancel);
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith("Couldn’t confirm cancellation", {
        id: "toast",
        description: "Check Sent Mail and Drafts before trying again.",
      }),
    );
    expect(h.updateManagedMailDecision).toHaveBeenCalledTimes(
      condition === "admitted" || condition === "edited" ? 0 : 1,
    );
    expect(localStorage.length).toBe(1);
    expect(screen.getByRole("heading", { name: lost })).toBeVisible();
    expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  },
);

it("recovers a confirmed refusal when deleting its device marker fails", async () => {
  serve(jo);
  h.sendManagedMailDecision.mockImplementationOnce(async () => {
    h.listMailDrafts.mockResolvedValue([
      { ...sending, sendStatus: "draft", reconciliationState: "none" },
    ]);
    throw new ApiClientError({
      status: 503,
      code: "service_unavailable",
      details: { retrySafe: true },
      message: "Refused",
    });
  });
  mount();
  await press(/^Send: /);
  await held();
  vi.mocked(storage.deleteItemAsync).mockRejectedValueOnce(Error("offline"));
  await goesOut();
  await press(/^Cancel send: /);
  expect(await screen.findByRole("heading", { name: ask })).toBeVisible();
  expect(localStorage.length).toBe(0);
  expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
});

it.each([
  ["conflict", 409, undefined, "Mail changed", "Check Sent Mail before retrying."],
  ["invalid_request", 400, undefined, "Reply not sent", "Check the recipients and reply fields."],
  ["forbidden", 403, undefined, "Reply not sent", "Check your Mail access."],
  [
    "service_unavailable",
    503,
    { retrySafe: true, partialEffect: false },
    "Reply not sent",
    "Your mail provider declined the reply.",
  ],
  [
    "service_unavailable",
    503,
    { partialEffect: true },
    "Delivery is unconfirmed",
    "Check Sent Mail before retrying.",
  ],
] as const)("says what %s (%j, %j) means", async (code, status, details, title, description) => {
  serve(jo);
  h.sendManagedMailDecision.mockRejectedValueOnce(
    new ApiClientError({ code, status, details, message: "Private server details" }),
  );
  mount();
  await press(/^Send: /);
  await held();
  const reads = h.getManagedMailState.mock.calls.length;
  await goesOut();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(title, { id: "toast", description }),
  );
  // Only a send that surely stayed here can be tried again.
  const question = title === "Reply not sent" ? ask : lost;
  expect(await screen.findByRole("heading", { name: question })).toBeVisible();
  expect(h.getManagedMailState.mock.calls.length).toBeGreaterThan(reads);
  expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
});

it.each(["removed", "superseded"] as const)(
  "never restores a %s decision from a late save",
  async (state) => {
    serve(jo);
    const { client } = mount();
    await screen.findByText(ask);
    vi.spyOn(client, "invalidateQueries").mockRejectedValue(Error("offline"));
    const save = Promise.withResolvers<unknown>();
    h.updateManagedMailDecision.mockReturnValueOnce(save.promise);
    await press(/^Send: /);
    const next = {
      decisions:
        state === "removed" ? [] : [{ ...jo, version: 3, recipients: ["new@example.test"] }],
    };
    await act(async () => client.setQueryData(managedKey, next));
    await waitFor(() => expect(screen.queryByText(ask)).toBeNull());
    await act(async () => save.resolve({ ...marked, version: 2 }));
    expect(client.getQueryData(managedKey)).toEqual(next);
    await goesOut();
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith("Mail changed", expect.anything()),
    );
    expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  },
);

it("keeps changed words for another look when newer mail changes the decision", async () => {
  serve(repair);
  const { client } = mount();
  await press(/^Finish: /);
  fireEvent.change(await screen.findByLabelText("Availability"), { target: { value: "Friday" } });
  h.getManagedMailState.mockResolvedValue({
    decisions: [{ ...repair, version: 2, candidates: jo.candidates }],
  });
  await act(() => client.invalidateQueries({ queryKey: managedKey }));
  expect(await screen.findByText(/^New mail changed this decision\./)).toBeVisible();
  expect(button("Send")).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
  fireEvent.click(button("Close"));
  expect(screen.getByRole("heading", { name: "New mail changed this reply" })).toBeVisible();
  await press(/^Review: /);
  await press("Use my words anyway");
  expect(screen.getByRole("radio", { name: "Write my own" })).toBeChecked();
  expect(button("Send")).toBeEnabled();
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it.each([
  ["In a week", { action: "snooze", days: 7 }, "Hidden for 7 days"],
  ["Already handled", { action: "resolve" }, "Marked as handled"],
  ["Dismiss", { action: "dismiss" }, "Decision dismissed"],
  ["Not this kind", { action: "not_this_kind" }, "Won’t ask about this kind again"],
])("applies %s from the menu", async (option, patch, said) => {
  serve(jo);
  mount();
  await menu(option);
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith(said, expect.objectContaining({ id: "toast" })),
  );
  expect(h.updateManagedMailDecision).toHaveBeenCalledExactlyOnceWith("thread", {
    expectedVersion: 1,
    ...patch,
  });
  await waitFor(() => expect(screen.queryByText(ask)).toBeNull());
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it("puts a reply off until tomorrow, and brings the card back when that failed", async () => {
  serve(jo);
  h.updateManagedMailDecision.mockRejectedValueOnce(new Error("offline"));
  mount();
  await press(/^Not now: /);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t save this decision. Check for updated mail.",
      { id: "toast" },
    ),
  );
  await press(/^Not now: /);
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Hidden until tomorrow", { id: "toast" }),
  );
  expect(h.updateManagedMailDecision.mock.calls).toEqual(
    Array(2).fill(["thread", { action: "snooze", expectedVersion: 1 }]),
  );
  expect(await screen.findByText("No decisions waiting.")).toBeVisible();
});

it("saves changed words before putting a reply off", async () => {
  serve(jo);
  mount();
  await press(letter);
  fireEvent.change(await screen.findByLabelText("Reply text"), { target: { value: "Maybe." } });
  fireEvent.click(button("Close"));
  await press(/^Not now: /);
  await waitFor(() => expect(h.updateManagedMailDecision).toHaveBeenCalledTimes(2));
  expect(h.updateManagedMailDecision.mock.calls.map(([, patch]) => patch)).toEqual([
    expect.objectContaining({ action: "edit", expectedVersion: 1 }),
    { action: "snooze", expectedVersion: 2 },
  ]);
});

it("never offers “Not this kind” for an important decision, and shows why it was refused", async () => {
  serve({ ...jo, consequential: true, urgency: "urgent" });
  const first = mount();
  await press("More decision actions");
  expect(button("Dismiss")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Not this kind" })).toBeNull();
  first.unmount();
  serve(jo);
  h.updateManagedMailDecision.mockRejectedValueOnce(new Error("This sender is always asked."));
  mount();
  await menu("Not this kind");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("This sender is always asked.", { id: "toast" }),
  );
  expect(screen.getByRole("heading", { name: ask })).toBeVisible();
});

it("opens on the preferred thread and reports the shown decision", async () => {
  serve(repair, { ...repair, threadId: "second", title: "Confirm pickup" });
  const onDecision = vi.fn();
  const view = mount({ preferredMailThread: "second", onDecision });
  expect(await screen.findByText(/Confirm pickup/)).toBeVisible();
  expect(screen.getByText("2 of 2")).toBeVisible();
  await waitFor(() =>
    expect(onDecision).toHaveBeenLastCalledWith(
      expect.objectContaining({ label: "Confirm pickup", count: 2 }),
    ),
  );
  await menu("Next one");
  expect(await screen.findByText(new RegExp(repair.title))).toBeVisible();
  view.unmount();
  expect(onDecision).toHaveBeenLastCalledWith(null);
});

it("puts a reply the person already wrote first, and counts it", async () => {
  serve({ ...jo, threadId: "second" }, { ...marked, title: "Lease for Jo" });
  const onDecision = vi.fn();
  mount({ onDecision });
  expect(await screen.findByText(/Lease for Jo/)).toBeVisible();
  expect(screen.getByText("1 of 2")).toBeVisible();
  expect(onDecision).toHaveBeenLastCalledWith(expect.objectContaining({ count: 2 }));
});

it("shows only the reply a link asked for, then says everything is decided", async () => {
  serve({ ...jo, threadId: "second", title: "Unrelated question" }, marked);
  h.updateManagedMailDecision.mockResolvedValue({ ...marked, state: "resolved" });
  mount({ requestedMailReply: { thread: "thread", revision: "1" } });
  const card = await screen.findByRole("heading", { name: ask });
  expect(card).toBeVisible();
  expect(screen.queryByText("1 of 2")).toBeNull();
  await press("More decision actions");
  expect(screen.queryByRole("button", { name: "Next one" })).toBeNull();
  h.getManagedMailState.mockResolvedValue({ decisions: [] });
  fireEvent.click(button("Already handled"));
  expect(await screen.findByText("All decided")).toBeVisible();
});

it.each(["superseded", "closed", "revoked", "missing"] as const)(
  "never substitutes another decision when a Mail target becomes %s",
  async (state) => {
    const other = { ...jo, threadId: "other", title: "Unrelated question" };
    serve(other, marked);
    const { client } = mount({ requestedMailReply: { thread: "thread", revision: "1" } });
    await screen.findByRole("heading", { name: ask });
    if (state === "revoked")
      h.getManagedMailState.mockRejectedValueOnce(
        new ApiClientError({ code: "forbidden", status: 403, message: "denied" }),
      );
    else
      h.getManagedMailState.mockResolvedValue({
        decisions: [
          other,
          ...(state === "missing"
            ? []
            : [
                {
                  ...marked,
                  version: state === "superseded" ? 2 : 1,
                  state: state === "closed" ? "resolved" : "open",
                },
              ]),
        ],
      });
    await act(() => client.invalidateQueries({ queryKey: managedKey }));
    expect(await screen.findByText("This reply is no longer available.")).toBeVisible();
    expect(screen.queryByText(/Unrelated question/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
  },
);

it("names everyone a reply goes to before it can be sent", async () => {
  serve({ ...jo, recipients: ["jo@example.test", "sam@example.test", "lee@example.test"] });
  mount();
  expect(
    await screen.findByRole("heading", {
      name: "Send this reply to jo@example.test and 2 more?",
    }),
  ).toBeVisible();
  expect(button(/^To jo@example\.test, sam@example\.test, lee@example\.test\. /)).toBeEnabled();
  await press(/^Send: /);
  await waitFor(() =>
    expect(h.toast).toHaveBeenLastCalledWith(
      "Sending to jo@example.test and 2 more",
      expect.anything(),
    ),
  );
});

it("keeps the person's own words when another draft is sent and undone", async () => {
  const mine = { ...jo, candidates: [own("My own words."), ...jo.candidates] };
  serve(mine);
  mount();
  await press(/Read or edit it$/);
  fireEvent.click(await screen.findByRole("radio", { name: "Accept" }));
  fireEvent.click(screen.getAllByRole("button", { name: /^Send/ }).at(-1) as HTMLElement);
  await held();
  expect(h.updateManagedMailDecision).toHaveBeenCalledExactlyOnceWith("thread", {
    action: "edit",
    expectedVersion: 1,
    candidates: [
      own("I agree."),
      { ...own("My own words."), id: "earlier_draft", label: "Your earlier draft" },
      ...jo.candidates,
    ],
  });
});

it("never brings the card back between saving a reply and holding it", async () => {
  serve(jo);
  let list: (drafts: never[]) => void = () => undefined;
  h.listMailDrafts.mockReturnValue(new Promise((resolve) => (list = resolve)));
  const { client } = mount();
  await press(/^Send: /);
  await waitFor(() => expect(h.listMailDrafts).toHaveBeenCalled());
  const shown = client.getQueryData<{ decisions: { version: number }[] }>(managedKey);
  expect(shown?.decisions[0]?.version).toBe(1);
  await act(async () => list([]));
  await held();
  expect(screen.queryByRole("heading", { name: ask })).toBeNull();
});

describe("once another session is signed in", () => {
  const signsOut = async () => {
    h.epoch++;
  };
  /** Nothing but progress was said, and the progress went away. */
  const quiet = async () => {
    await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("toast"));
    for (const said of [h.toast.success, h.toast.error, h.toast.info])
      expect(said).not.toHaveBeenCalled();
  };

  it.each([
    ["saved", async () => jo],
    ["failed", () => Promise.reject(new Error("offline"))],
  ])("says nothing about an answer that %s", async (_name, result) => {
    serve(jo);
    h.updateManagedMailDecision.mockImplementationOnce(async () => {
      await signsOut();
      return result();
    });
    mount();
    await press(/^Not now: /);
    await quiet();
    expect(h.updateManagedMailDecision).toHaveBeenCalledOnce();
  });

  it("goes no further once changed words are saved", async () => {
    serve(jo);
    h.updateManagedMailDecision.mockImplementationOnce(async () => {
      await signsOut();
      return { ...jo, version: 2 };
    });
    mount();
    await press(letter);
    fireEvent.change(await screen.findByLabelText("Reply text"), { target: { value: "Maybe." } });
    fireEvent.click(button("Close"));
    await press(/^Not now: /);
    await quiet();
    expect(h.updateManagedMailDecision).toHaveBeenCalledOnce();
  });

  /** A reply handed over earlier from this device, with nothing in Mail to show for it. */
  async function unsettled() {
    serve(marked);
    await replyDelivery("demo", "thread", 1).mark();
    mount();
    await screen.findByRole("heading", { name: lost });
  }

  it("says nothing about a delivery check", async () => {
    await unsettled();
    h.listMailDrafts.mockImplementationOnce(async () => {
      await signsOut();
      return [];
    });
    await press(/Check again/);
    await quiet();
  });

  it.each(["read", "save", "failure"])("stops cancelling a send after the %s", async (step) => {
    await unsettled();
    if (step === "read")
      h.listMailDrafts.mockImplementationOnce(async () => {
        await signsOut();
        return [];
      });
    else
      h.updateManagedMailDecision.mockImplementationOnce(async () => {
        await signsOut();
        if (step === "failure") throw new Error("offline");
        return { ...marked, version: 2 };
      });
    await press(/Cancel send/);
    await quiet();
    expect(h.updateManagedMailDecision).toHaveBeenCalledTimes(step === "read" ? 0 : 1);
  });
});
