// @vitest-environment jsdom
import type { MailBrief, MailMessage, MailThreadSummary } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MailReader } from "./reader";

vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  sheet: undefined as undefined | { found: object; close: () => void; saved: () => void },
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  native.Platform.OS = "ios";
  return native;
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("sonner-native", () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }));
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("expo-haptics", () => ({ selectionAsync: vi.fn() }));
vi.mock("expo-router", () => ({ router: { navigate: vi.fn() } }));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("./composer", () => ({ MailComposer: () => <p>Composer</p> }));
vi.mock("./message-body", () => ({
  MailMessageBody: ({ source }: { source: string }) => <p>{source}</p>,
}));
// The device may be away from home. Keep the calendar clock fixed for these Chicago examples.
vi.mock("../calendar/data", () => ({ useCalendarScope: () => ({ timeZone: "America/Chicago" }) }));
vi.mock("../calendar/event-editor", () => ({
  FoundEventSheet: (props: NonNullable<typeof h.sheet>) => {
    h.sheet = props;
    return <p>Check the event</p>;
  },
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "owner", planningTimezone: "America/Chicago" } },
    session: { epoch: () => 0, api: () => h.api },
  }),
}));

const text = "The whole email, every word of it.";
const thread: MailThreadSummary = {
  accountId: "personal",
  from: { name: "Rosa Tran", address: "rosa@example.test" },
  id: "one",
  mailboxIds: ["inbox"],
  messageCount: 1,
  provider: "google",
  receivedAt: "2026-12-24T12:00:00.000Z",
  snippet: "",
  starred: false,
  subject: "Glow pickleball",
  unread: false,
  updatedAt: "2026-12-24T12:00:00.000Z",
};
const message: MailMessage = {
  attachments: [],
  bodyText: text,
  cc: [],
  from: thread.from,
  id: "m1",
  messageId: null,
  receivedAt: thread.receivedAt,
  references: [],
  replyTo: [],
  threadId: "one",
  to: [{ name: null, address: "me@example.test" }],
};
const event = {
  allDay: false,
  endsAt: null,
  location: "12 Oak St",
  onCalendar: false,
  source: "text" as const,
  startsAt: "2026-12-27T01:00:00.000Z",
  timezone: "America/Chicago",
  title: "Glow pickleball",
};
const brief = (patch: Partial<MailBrief> = {}): MailBrief => ({
  event: null,
  messageId: "m1",
  next: "done",
  opening: "The whole email…",
  summary: null,
  threadId: "one",
  ...patch,
});
const archive = vi.fn();
const open = (props: Partial<Parameters<typeof MailReader>[0]> = {}) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MailReader
        thread={thread}
        compose
        close={vi.fn()}
        actions={[
          { id: "archive", label: "Archive", icon: "archive", onPress: archive },
          { id: "snooze", label: "Snooze", icon: "clock", onPress: vi.fn() },
        ]}
        {...props}
      />
    </QueryClientProvider>,
  );
/** The bottom buttons, left to right. */
const buttons = () => {
  const labels = ["Reply", "Forward", "Got it", "Add to calendar"];
  return screen
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? "")
    .filter((label) => labels.includes(label));
};

beforeEach(() => {
  h.sheet = undefined;
  archive.mockReset();
  h.api = {
    getMailBrief: vi.fn().mockResolvedValue(brief()),
    getMailSetupContext: vi.fn().mockResolvedValue({
      accounts: [
        { accountId: "personal", email: "me@example.test", label: "Personal", mailboxes: [] },
      ],
    }),
    getMailThreadStewardship: vi.fn().mockResolvedValue({
      agentSeenAt: null,
      disposition: null,
      obligations: [],
      questions: [],
    }),
    listMailMessages: vi.fn().mockResolvedValue([message]),
  };
});
afterEach(cleanup);

describe("summary first", () => {
  it("shows the summary and the full email only when asked", async () => {
    h.api.getMailBrief?.mockResolvedValue(brief({ summary: "Rosa invites you to pickleball." }));
    open();
    expect(await screen.findByText("Rosa invites you to pickleball.")).toBeTruthy();
    expect(screen.getByText("Summary of the email from Rosa Tran")).toBeTruthy();
    expect(screen.queryByText(text)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show full email" }));
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show full email" })).toBeNull();
  });

  it("starts on the email's own first lines when it needs the person and nobody summarized it", async () => {
    open({ needsYou: true });
    expect(await screen.findByText("The whole email…")).toBeTruthy();
    expect(screen.getByText("Rosa Tran wrote")).toBeTruthy();
    expect(screen.queryByText(text)).toBeNull();
  });

  it.each([
    ["other mail with no summary", brief(), {}],
    ["a short email", brief({ opening: "See you!" }), { needsYou: true }],
    ["a link to one message", brief({ summary: "Short." }), { sourceMessageId: "m1" }],
  ])("opens %s in full", async (_name, value, props) => {
    h.api.getMailBrief?.mockResolvedValue(value);
    open(props);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show full email" })).toBeNull();
  });

  it("shows the email when the summary fails or takes too long, and never swaps it away", async () => {
    h.api.getMailBrief?.mockRejectedValueOnce(new Error("older server"));
    open();
    expect(await screen.findByText(text)).toBeTruthy();
    cleanup();
    let answer: (value: MailBrief) => void = () => {};
    h.api.getMailBrief?.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    open();
    expect(await screen.findByText(text, undefined, { timeout: 3_000 })).toBeTruthy();
    await act(async () => answer(brief({ summary: "Late." })));
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText("Late.")).toBeNull();
  });
});

describe("a newer message", () => {
  const newer = { ...message, bodyText: "Moved to Sunday.", id: "m2" };
  it("never describes it with the last one's summary, and reads the summary again", async () => {
    h.api.listMailMessages?.mockResolvedValue([message, newer]);
    h.api.getMailBrief?.mockResolvedValue(brief({ event, summary: "Saturday at 7." }));
    open();
    expect(await screen.findByText("Moved to Sunday.", undefined, { timeout: 3_000 })).toBeTruthy();
    expect(screen.queryByText("Saturday at 7.")).toBeNull();
    expect(screen.queryByText("Not on your calendar")).toBeNull();
    expect(h.api.getMailBrief).toHaveBeenCalledTimes(2);
  });
  it("reads the messages again when the summary is the newer one", async () => {
    h.api.listMailMessages?.mockResolvedValueOnce([message]).mockResolvedValue([message, newer]);
    h.api.getMailBrief?.mockResolvedValue(brief({ messageId: "m2", summary: "Now Sunday." }));
    open();
    expect(await screen.findByText("Now Sunday.")).toBeTruthy();
    expect(h.api.listMailMessages).toHaveBeenCalledTimes(2);
  });
});

describe("the main button", () => {
  it("adds the event, then goes back to Got it", async () => {
    h.api.getMailBrief?.mockResolvedValue(brief({ event, next: "add_to_calendar" }));
    open();
    await screen.findByText("Not on your calendar");
    expect(screen.getByText(/^Saturday, Dec(?:ember)? 26$/)).toBeTruthy();
    expect(screen.getByText("7:00 PM")).toBeTruthy();
    expect(screen.getByText("12 Oak St")).toBeTruthy();
    await waitFor(() => expect(buttons()).toEqual(["Reply", "Got it", "Add to calendar"]));
    fireEvent.click(screen.getByRole("button", { name: "Add to calendar" }));
    expect(screen.getByText("Check the event")).toBeTruthy();
    expect(h.sheet?.found).toEqual(event);
    act(() => {
      h.sheet?.saved();
      h.sheet?.close();
    });
    expect(screen.queryByText("Check the event")).toBeNull();
    expect(screen.getByText("On your calendar")).toBeTruthy();
    expect(buttons()).toEqual(["Reply", "Got it"]);
    expect(archive).not.toHaveBeenCalled();
  });

  it("puts Reply last when the email asks something, with the event still one tap away", async () => {
    h.api.getMailBrief?.mockResolvedValue(brief({ event, next: "reply" }));
    open();
    await waitFor(() => expect(buttons()).toEqual(["Got it", "Reply"]));
    fireEvent.click(screen.getByRole("button", { name: /Not on your calendar$/ }));
    expect(screen.getByText("Check the event")).toBeTruthy();
    // Forward keeps a place when Reply has no room for its menu.
    act(() => h.sheet?.close());
    fireEvent.click(screen.getByRole("button", { name: "Conversation actions" }));
    expect(screen.getByRole("button", { name: "Forward" })).toBeTruthy();
  });

  it("offers nothing to add for an event already on the calendar", async () => {
    h.api.getMailBrief?.mockResolvedValue(
      brief({ event: { ...event, endsAt: "2026-12-27T03:00:00.000Z", onCalendar: true } }),
    );
    open();
    expect(await screen.findByText("On your calendar")).toBeTruthy();
    expect(screen.getByText("7:00 PM – 9:00 PM")).toBeTruthy();
    await waitFor(() => expect(buttons()).toEqual(["Reply", "Got it"]));
  });
});
