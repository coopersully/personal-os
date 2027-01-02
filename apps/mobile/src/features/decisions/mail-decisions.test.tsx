// @vitest-environment jsdom
import type { MailStewardshipQuestion, TodayGlance } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DecisionStack } from "./decision-stack";
import { useMailDecisionCount } from "./mail-asking";
import { MailDecisions } from "./mail-decisions";
import { useReadyReplies } from "./ready-replies";

const h = vi.hoisted(() => ({
  epoch: 0,
  active: true,
  agentFailed: false,
  refetchAgent: vi.fn(async () => undefined),
  listDecisionDeferrals: vi.fn(),
  listMailRules: vi.fn(),
  getManagedMailState: vi.fn(),
  updateManagedMailDecision: vi.fn(),
  sendManagedMailDecision: vi.fn(),
  listMailDrafts: vi.fn(),
  listMailQuestions: vi.fn(),
  answerMailQuestion: vi.fn(),
  answerMailQuestions: vi.fn(),
  signedIn: true,
  getMailSenderScreening: vi.fn(),
  screenMailSender: vi.fn(),
  push: vi.fn(),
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
  useFinance: () => ({ api: h, owner: "demo", currentSession: () => h.signedIn }),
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
  useMailThreadRead: () => async () => undefined,
  useMailUpkeep: () => ({
    isPending: false,
    isSuccess: !h.agentFailed,
    isError: h.agentFailed,
    errorUpdatedAt: h.agentFailed ? 1 : 0,
    refetch: h.refetchAgent,
    data: h.agentFailed ? undefined : { schedules: h.active ? [{ state: "active" }] : [] },
  }),
}));
vi.mock("../mail/sender-avatar", () => ({ SenderAvatar: () => null }));
vi.mock("../mail/send-storage", () => ({
  getItemAsync: vi.fn(async (key: string) => localStorage.getItem(key)),
  setItemAsync: vi.fn(async (key: string, value: string) => localStorage.setItem(key, value)),
  deleteItemAsync: vi.fn(async (key: string) => localStorage.removeItem(key)),
}));

const reply = {
  threadId: "reply",
  sourceMessageId: "message",
  sourceThreadRevision: "2026-12-18T07:00:00.000Z",
  version: 3,
  state: "open",
  title: "Lease",
  summary: "Jo needs an answer.",
  evidence: "Asked today",
  recipients: ["jo@example.test"],
  candidates: [
    { id: "write_my_own", label: "Own", segments: [{ kind: "freeform", value: "I agree." }] },
  ],
};
const blank = {
  ...reply,
  threadId: "blank",
  candidates: [
    { id: "time", label: "Time", segments: [{ kind: "freeform", label: "When", value: "" }] },
  ],
};
const place = {
  id: "place",
  version: 1,
  kind: "needs_disposition",
  threadId: "filing",
  reason: "It could go two ways.",
  options: [
    { value: "archive", label: "Archive" },
    { value: "keep", label: "Keep in inbox" },
  ],
  suggestion: { answer: "archive", reason: "You archive these." },
  conversation: {
    from: "Trail Club",
    subject: "Winter hikes",
    receivedAt: "2026-12-18T07:00:00.000Z",
  },
} as unknown as MailStewardshipQuestion;
const pat = {
  address: "pat@new.example",
  name: "Pat Rivera",
  threadId: "first-mail",
  subject: "Hello from Pat",
  snippet: "Quick intro",
  receivedAt: "2026-12-18T07:00:00.000Z",
};
const sam = { ...pat, address: "sam@new.example", name: null, subject: " " };

function client(children: React.ReactNode) {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}>{children}</QueryClientProvider>);
  return cache;
}
const heading = (name: string | RegExp) => screen.findByRole("heading", { name });
const press = async (name: string | RegExp) => {
  const target = await screen.findByRole("button", { name });
  await waitFor(() => expect(target).toBeEnabled());
  fireEvent.click(target);
};
const leave = () =>
  act(async () => {
    for (const listener of [...h.leaving]) listener("background");
  });

beforeEach(() => {
  h.epoch = 0;
  h.signedIn = true;
  h.active = true;
  h.agentFailed = false;
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-18", deferred: [] });
  h.listMailRules.mockResolvedValue([]);
  h.listMailDrafts.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({ decisions: [] });
  h.listMailQuestions.mockResolvedValue({ items: [], nextCursor: null });
  h.getMailSenderScreening.mockResolvedValue({ next: null, pending: 0 });
});
afterEach(async () => {
  // A send still held belongs to the test that started it.
  h.epoch++;
  await leave();
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

it("asks replies, then questions, then new senders under one count", async () => {
  h.getManagedMailState.mockResolvedValue({ decisions: [reply] });
  h.listMailQuestions.mockResolvedValue({ items: [place], nextCursor: null });
  h.getMailSenderScreening.mockResolvedValue({ next: pat, pending: 2 });
  h.updateManagedMailDecision.mockImplementation(async () => {
    h.getManagedMailState.mockResolvedValue({ decisions: [] });
    return { ...reply, version: 4, state: "resolved" };
  });
  h.answerMailQuestion.mockImplementation(async () => {
    h.listMailQuestions.mockResolvedValue({ items: [], nextCursor: null });
  });
  h.screenMailSender.mockImplementation(async () => {
    h.getMailSenderScreening.mockResolvedValue({ next: sam, pending: 1 });
  });
  client(<MailDecisions />);
  expect(await heading("4 decisions")).toBeVisible();
  expect(await heading("Send this reply to jo@example.test?")).toBeVisible();
  expect(screen.getByText("4 left")).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Let Pat Rivera in?" })).toBeNull();
  await press(/^Not now: /);
  expect(await heading("Archive?")).toBeVisible();
  expect(await heading("3 decisions")).toBeVisible();
  await press("Archive: Archive?");
  expect(await heading("Let Pat Rivera in?")).toBeVisible();
  expect(screen.getByText("It’s their first email to you, from pat@new.example.")).toBeVisible();
  expect(await heading("2 decisions")).toBeVisible();
  await press("Let in: Let Pat Rivera in?");
  expect(h.screenMailSender).toHaveBeenCalledExactlyOnceWith("pat@new.example", "allowed");
  // A sender without a name is asked about by address, and never without words to show.
  expect(await heading("Let sam@new.example in?")).toBeVisible();
  expect(screen.getByText("It’s their first email to you.")).toBeVisible();
  expect(await heading("1 decision")).toBeVisible();
  await press("sam@new.example. Quick intro. Read it");
  expect(h.push).toHaveBeenCalledWith(expect.stringContaining("first-mail"));
});

it("says everything is decided only once every kind has answered", async () => {
  let answer: (value: object) => void = () => undefined;
  h.getMailSenderScreening.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  client(<MailDecisions />);
  await waitFor(() => expect(h.listMailQuestions).toHaveBeenCalled());
  expect(screen.queryByRole("heading")).toBeNull();
  await act(async () => answer({ next: null, pending: 0 }));
  expect(await heading("All decided")).toBeVisible();
  expect(screen.getByText("I’ll ask when something new needs you.")).toBeVisible();
});

it("asks only about new senders while Mail has no agent", async () => {
  h.active = false;
  h.getMailSenderScreening.mockResolvedValue({ next: pat, pending: 1 });
  client(<MailDecisions />);
  expect(await heading("Let Pat Rivera in?")).toBeVisible();
  expect(h.listMailQuestions).not.toHaveBeenCalled();
  expect(h.getManagedMailState).not.toHaveBeenCalled();
});

it("screens a sender out once, undoes it once, and brings the question back", async () => {
  h.getMailSenderScreening.mockResolvedValue({ next: pat, pending: 1 });
  h.active = false;
  h.screenMailSender.mockImplementation(async (_, decision) =>
    h.getMailSenderScreening.mockResolvedValue(
      decision ? { next: null, pending: 0 } : { next: pat, pending: 1 },
    ),
  );
  client(<MailDecisions />);
  const out = await screen.findByRole("button", { name: "Screen out: Let Pat Rivera in?" });
  fireEvent.click(out);
  fireEvent.click(out);
  expect(await heading("All decided")).toBeVisible();
  expect(h.screenMailSender).toHaveBeenCalledExactlyOnceWith("pat@new.example", "blocked");
  expect(h.toast.success).toHaveBeenCalledWith(
    "Sender screened out",
    expect.objectContaining({
      description: "Mail from pat@new.example stays out of Main. It’s still in All.",
    }),
  );
  const [, options] = h.toast.success.mock.calls.at(-1) as unknown as [
    string,
    { action: { onClick: () => void } },
  ];
  await act(async () => {
    options.action.onClick();
    options.action.onClick();
  });
  expect(h.screenMailSender).toHaveBeenLastCalledWith("pat@new.example", null);
  expect(h.screenMailSender).toHaveBeenCalledTimes(2);
  expect(await heading("Let Pat Rivera in?")).toBeVisible();
});

it("asks again when a sender's answer did not save", async () => {
  h.active = false;
  h.getMailSenderScreening.mockResolvedValue({ next: pat, pending: 1 });
  h.screenMailSender.mockRejectedValue(new Error("offline"));
  client(<MailDecisions />);
  await press("Let in: Let Pat Rivera in?");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t let them in", expect.anything()),
  );
  expect(await heading("Let Pat Rivera in?")).toBeVisible();
});

it("never says everything is decided while the rest of the senders wait for an answer to save", async () => {
  h.active = false;
  h.getMailSenderScreening.mockResolvedValue({ next: pat, pending: 5 });
  let save: () => void = () => undefined;
  h.screenMailSender.mockReturnValue(new Promise<void>((resolve) => (save = resolve)));
  client(<MailDecisions />);
  await press("Let in: Let Pat Rivera in?");
  expect(await heading("4 decisions")).toBeVisible();
  // The card's place stays until the next sender is known, so the page doesn't jump.
  expect(screen.getByLabelText("Loading the next decision")).toBeInTheDocument();
  h.getMailSenderScreening.mockResolvedValue({ next: sam, pending: 4 });
  await act(async () => save());
  expect(await heading("Let sam@new.example in?")).toBeVisible();
  expect(screen.queryByLabelText("Loading the next decision")).toBeNull();
});

const problem = (title: string) =>
  waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(title, expect.anything()));

it("says what couldn't be read instead of saying everything is decided", async () => {
  h.agentFailed = true;
  client(<MailDecisions />);
  await problem("Couldn’t check Mail’s agent");
  expect(screen.queryByRole("heading")).toBeNull();
});

it("says so when questions or new senders couldn't be read", async () => {
  h.listMailQuestions.mockRejectedValue(new Error("offline"));
  h.getMailSenderScreening.mockRejectedValue(new Error("offline"));
  client(<MailDecisions />);
  await problem("Couldn’t load these questions");
  await problem("Couldn’t check for new senders");
  expect(screen.queryByRole("heading")).toBeNull();
});

it("shows a rule a link named while Mail's agent is off", async () => {
  h.active = false;
  client(<MailDecisions rule="rule" />);
  await waitFor(() => expect(h.listMailRules).toHaveBeenCalled());
  expect(h.listMailQuestions).not.toHaveBeenCalled();
});

it("keeps the question being read in front when a reply arrives behind it", async () => {
  h.listMailQuestions.mockResolvedValue({ items: [place], nextCursor: null });
  const cache = client(<MailDecisions />);
  expect(await heading("Archive?")).toBeVisible();
  h.getManagedMailState.mockResolvedValue({ decisions: [reply] });
  await act(async () => cache.invalidateQueries({ queryKey: ["mail", "demo", "managed"] }));
  expect(await heading("2 decisions")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Archive?" })).toBeVisible();
  expect(screen.queryByRole("heading", { name: /^Send this reply/ })).toBeNull();
  await press("Later: Archive?");
  expect(await heading("Send this reply to jo@example.test?")).toBeVisible();
});

it("says what was left for later, and asks it again when asked to", async () => {
  h.listMailQuestions.mockResolvedValue({ items: [place], nextCursor: null });
  client(<MailDecisions />);
  await press("Later: Archive?");
  expect(await heading("1 left for later")).toBeVisible();
  expect(screen.queryByText("All decided")).toBeNull();
  await press("Answer now");
  expect(await heading("Archive?")).toBeVisible();
});

it("counts what Mail asks for the badge, over every page of questions", async () => {
  h.getManagedMailState.mockResolvedValue({ decisions: [reply, blank] });
  h.listMailQuestions.mockImplementation(async ({ cursor }) =>
    cursor
      ? { items: [{ ...place, id: "later" }], nextCursor: null }
      : { items: [place], nextCursor: "next" },
  );
  h.getMailSenderScreening.mockResolvedValue({ next: pat, pending: 3 });
  const Badge = () => <p>{useMailDecisionCount().count} waiting</p>;
  client(<Badge />);
  expect(await screen.findByText("7 waiting")).toBeVisible();
});

const row = (recordId: string) => ({
  kind: "mail_thread",
  recordId,
  id: `mail_thread:${recordId}`,
});
const glance = {
  agentConnected: true,
  needsYou: [row("reply"), row("blank")],
} as unknown as TodayGlance;
function Today({ day = glance }: { day?: TodayGlance }) {
  const { replies, asked } = useReadyReplies(day);
  return (
    <>
      <p>Asked: {asked.join(" ")}</p>
      <DecisionStack decisions={replies} decide={(card, side) => card.decide(side)} />
    </>
  );
}

it("offers Today only replies it lists whose words are all there", async () => {
  h.getManagedMailState.mockResolvedValue({
    decisions: [reply, blank, { ...reply, threadId: "unlisted" }],
  });
  client(<Today />);
  expect(await heading("Send this reply to jo@example.test?")).toBeVisible();
  expect(screen.getByText("Asked: mail_thread:reply")).toBeVisible();
  await press(/Read or edit it$/);
  expect(h.push).toHaveBeenCalledWith("/mail/decisions?thread=reply&revision=3");
});

it("reads no replies for Today while no agent is connected", async () => {
  client(<Today day={{ ...glance, agentConnected: false }} />);
  await act(async () => undefined);
  expect(h.getManagedMailState).not.toHaveBeenCalled();
});

it("sends a reply from Today after its ten seconds, and keeps it off the page meanwhile", async () => {
  h.getManagedMailState.mockResolvedValue({ decisions: [reply] });
  h.sendManagedMailDecision.mockImplementation(async () => {
    h.getManagedMailState.mockResolvedValue({ decisions: [] });
    return { ...reply, version: 4, state: "resolved" };
  });
  client(<Today />);
  await press(/^Send: /);
  await waitFor(() =>
    expect(h.toast).toHaveBeenLastCalledWith("Sending to jo@example.test", expect.anything()),
  );
  expect(screen.queryByRole("heading")).toBeNull();
  // The letter row stays off Today too, as long as the reply is on its way.
  expect(screen.getByText("Asked: mail_thread:reply")).toBeVisible();
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  await leave();
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Reply sent", expect.anything()),
  );
  expect(h.sendManagedMailDecision).toHaveBeenCalledExactlyOnceWith("reply", {
    candidateId: "write_my_own",
    expectedVersion: 3,
    body: "I agree.",
  });
});

it("hides a reply until tomorrow from Today, and keeps it when that did not save", async () => {
  h.getManagedMailState.mockResolvedValue({ decisions: [reply] });
  h.updateManagedMailDecision.mockRejectedValueOnce(new Error("offline"));
  client(<Today />);
  await press(/^Not now: /);
  await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
  expect(await heading("Send this reply to jo@example.test?")).toBeVisible();
  h.updateManagedMailDecision.mockImplementation(async () => {
    h.getManagedMailState.mockResolvedValue({ decisions: [] });
  });
  await press(/^Not now: /);
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Hidden until tomorrow"));
  expect(h.updateManagedMailDecision).toHaveBeenLastCalledWith("reply", {
    action: "snooze",
    expectedVersion: 3,
  });
  await waitFor(() => expect(screen.queryByRole("heading")).toBeNull());
});

it("says nothing about an answer once another session is signed in", async () => {
  h.getManagedMailState.mockResolvedValue({ decisions: [reply] });
  h.updateManagedMailDecision.mockImplementation(async () => {
    h.epoch++;
  });
  client(<Today />);
  await press(/^Not now: /);
  await waitFor(() => expect(h.updateManagedMailDecision).toHaveBeenCalled());
  await act(async () => undefined);
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("sorts every suggestion at once, and says how many had changed", async () => {
  const questions = ["one", "two", "three"].map((id) => ({ ...place, id, threadId: id }));
  h.listMailQuestions.mockResolvedValue({ items: questions, nextCursor: null });
  h.answerMailQuestions.mockResolvedValueOnce({ answered: [questions[0]] });
  client(<MailDecisions />);
  await press("Accept all 3 suggestions");
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith(
      "1 of 3 conversations sorted",
      expect.objectContaining({
        description: "The rest changed since they loaded. Check what still waits.",
      }),
    ),
  );
  expect(await heading("2 decisions")).toBeVisible();
});

it.each(["sorted", "failed"])(
  "says nothing about conversations that %s for someone else",
  async (end) => {
    const questions = ["one", "two"].map((id) => ({ ...place, id, threadId: id }));
    h.listMailQuestions.mockResolvedValue({ items: questions, nextCursor: null });
    h.answerMailQuestions.mockImplementationOnce(async () => {
      h.signedIn = false;
      if (end === "failed") throw new Error("offline");
      return { answered: questions };
    });
    client(<MailDecisions />);
    await press("Accept all 2 suggestions");
    await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalled());
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(h.toast.error).not.toHaveBeenCalled();
  },
);

it("asks about mail with no subject, and about mail it can no longer show", async () => {
  const about = place.conversation as NonNullable<MailStewardshipQuestion["conversation"]>;
  h.listMailQuestions.mockResolvedValue({
    items: [
      { ...place, conversation: { ...about, subject: " " } },
      { ...place, id: "gone", threadId: "gone", conversation: undefined, reason: "Which one?" },
    ],
    nextCursor: null,
  });
  client(<MailDecisions />);
  expect(await screen.findByText("No subject")).toBeVisible();
  await press("Later: Archive?");
  await waitFor(() => expect(screen.queryByText("No subject")).toBeNull());
  expect(await heading("Archive?")).toBeVisible();
});

it("is one section of the Overview page, and nothing at all once nothing is asked", async () => {
  h.active = false;
  h.getMailSenderScreening.mockResolvedValue({ next: pat, pending: 1 });
  h.screenMailSender.mockImplementation(async () =>
    h.getMailSenderScreening.mockResolvedValue({ next: null, pending: 0 }),
  );
  client(<MailDecisions section />);
  expect(await heading("Decisions")).toBeVisible();
  expect(screen.queryByRole("heading", { name: "1 decision" })).toBeNull();
  await press("Let in: Let Pat Rivera in?");
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Decisions" })).toBeNull());
  expect(screen.queryByText("All decided")).toBeNull();
});
