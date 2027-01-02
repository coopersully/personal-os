// @vitest-environment jsdom
import type { MailGlance, MailThreadSummary } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren, ReactNode, Ref } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TestInboxControls } from "../../../test/inbox-controls";
import { useHeaderPage } from "../../components/header-page";
import { WorkspaceHeaderInset, WorkspaceHeroTone } from "../../components/workspace-header-inset";
import { mailViews, UPDATES_VIEW } from "./inbox-controls";
import { MailListFilters } from "./list-controls";
import { inboxScope, type MailScope } from "./logic";
import { MailReader } from "./reader";
import { senderColor } from "./sender-avatar";
import { MailThreadList } from "./thread-list";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  params: {} as Record<string, string>,
  path: "/mail",
  push: vi.fn(),
  navigate: vi.fn(),
  saved: new Map<string, string>(),
  fills: [] as (string | undefined)[],
  scrollTo: vi.fn(),
  scroll: undefined as undefined | ((event: object) => void),
  endReached: undefined as undefined | (() => void),
  refresh: undefined as undefined | (() => void),
  heights: [] as ((event: object) => void)[],
  toast: { error: vi.fn(), loading: vi.fn(), success: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("react-native-svg", async () => ({
  ...(await import("../../../test/svg")),
  Circle: ({ fill }: { fill?: string }) => {
    h.fills.push(fill);
    return null;
  },
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  const { useImperativeHandle } = await import("react");
  native.Platform.OS = "ios";
  type ListProps = Parameters<typeof native.FlatList>[0] & {
    ref?: Ref<object>;
    onScroll?: (event: object) => void;
    onEndReached?: () => void;
  };
  return {
    ...native,
    View: ({
      pointerEvents,
      ...props
    }: Parameters<typeof native.View>[0] & { pointerEvents?: string }) =>
      props.testID === "mail-list-head" ? (
        <div data-testid={props.testID} data-pointer-events={pointerEvents}>
          {props.children}
        </div>
      ) : (
        <native.View {...props} />
      ),
    FlatList: ({ ref, onScroll, onEndReached, ...props }: ListProps) => {
      useImperativeHandle(ref, () => ({ scrollToOffset: h.scrollTo }));
      h.scroll = onScroll;
      h.endReached = onEndReached;
      const header = props.ListHeaderComponent as { props: { onHeight?: (n: number) => void } };
      h.heights = header.props.onHeight ? [header.props.onHeight as never] : [];
      return native.FlatList(props);
    },
    RefreshControl: ({ onRefresh }: { onRefresh: () => void }) => {
      h.refresh = onRefresh;
      return null;
    },
    AppState: { addEventListener: () => ({ remove: vi.fn() }) },
  };
});
vi.mock("../../components/page-bar-backdrop", () => ({ PageBarBackdrop: () => null }));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => h.saved.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void h.saved.set(key, value),
  deleteItemAsync: async () => {},
}));
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("expo-haptics", () => ({ selectionAsync: vi.fn() }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
}));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return {
    usePathname: () => h.path,
    Stack: {
      Screen: ({ options }: { options: { statusBarStyle: string } }) => (
        <i data-testid="status-bar">{options.statusBarStyle}</i>
      ),
    },
    router: { setParams: vi.fn(), push: h.push, navigate: h.navigate },
    useLocalSearchParams: () => h.params,
    useFocusEffect: (effect: () => undefined | (() => void)) => useEffect(effect, [effect]),
  };
});
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "owner", planningTimezone: "UTC" } },
    session: { epoch: () => 0, api: () => h.api },
  }),
}));

const summary = (id: string, patch: Partial<MailThreadSummary> = {}): MailThreadSummary => ({
  accountId: "personal",
  from: { name: "Maya Chen", address: "maya@example.test" },
  id,
  mailboxIds: ["personal-inbox"],
  messageCount: 1,
  provider: "google",
  receivedAt: "2026-11-09T12:00:00.000Z",
  snippet: "Can you confirm?",
  starred: false,
  subject: "Board packet",
  unread: false,
  updatedAt: "2026-11-09T12:00:00.000Z",
  ...patch,
});
const need = (threadId: string, name: string, patch = {}) => ({
  threadId,
  accountId: "personal",
  from: { name, address: `${threadId}@example.test` },
  subject: `Question ${threadId}`,
  waitingSince: "2026-11-09T12:00:00.000Z",
  reason: "An agent's private reason",
  draftReady: false,
  ...patch,
});
const wait = (threadId: string, name: string | null) => ({
  threadId,
  accountId: "personal",
  person: { name, address: name ? `${threadId}@example.test` : "" },
  subject: `Refund ${threadId}`,
  since: "2026-11-05T12:00:00.000Z",
});
const glance = (patch: Partial<MailGlance> = {}): MailGlance => ({
  version: 1,
  accounts: [{ id: "personal", label: "Personal", email: "me@example.test" }],
  needsReply: [need("one", "Maya Chen", { subject: "Board packet", draftReady: true })],
  waitingOn: [wait("w1", "Rosa Tran"), wait("w2", null)],
  nextNewSender: null,
  counts: { needReply: 1, waiting: 2, newSenders: 0, handledToday: 5 },
  checkedAt: "2026-11-09T12:00:00.000Z",
  generatedAt: "2026-11-09T13:00:00.000Z",
  ...patch,
});
let client: QueryClient;
const tone = { current: vi.fn() };
beforeEach(() => {
  vi.clearAllMocks();
  h.fills = [];
  h.params = {};
  h.path = "/mail";
  h.saved.clear();
  h.toast.loading.mockReturnValue("toast-1");
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.api = {
    getMailGlance: vi.fn().mockResolvedValue(glance()),
    listMailThreadSummaries: vi.fn().mockResolvedValue([
      summary("one"),
      summary("notice", {
        unread: true,
        from: { name: "Harbor", address: "no-reply@example.test" },
        subject: "New sign-in from a tablet",
      }),
    ]),
    getMailSetupContext: vi.fn().mockResolvedValue({
      accounts: [{ accountId: "personal", label: "Personal", mailboxes: [] }],
    }),
    getManagedMailState: vi.fn().mockResolvedValue({
      profile: {},
      lists: [{ id: "trips", title: "Trips", enabled: true, kind: "custom", messages: [] }],
      decisions: [],
      latestStatus: { writtenAt: "2026-11-09T12:00:00Z", message: "Two things sorted." },
    }),
    getManagedMailHostSetup: vi.fn().mockResolvedValue({ schedules: [] }),
    getMailRuleSummary: vi.fn().mockResolvedValue({
      needReply: 2,
      waiting: 0,
      filedToday: 0,
      handledToday: 0,
      checkedAt: null,
    }),
    getMailSenderScreening: vi.fn().mockResolvedValue({ next: null, pending: 0 }),
    getMailRecap: vi.fn().mockResolvedValue({ counts: {}, items: [] }),
    getMailThread: vi.fn(),
    listMailMessages: vi.fn().mockResolvedValue([]),
    listMailDrafts: vi.fn().mockResolvedValue([]),
    getMailThreadStewardship: vi.fn().mockResolvedValue({
      agentSeenAt: null,
      disposition: null,
      obligations: [],
      questions: [],
    }),
  };
});
afterEach(() => {
  cleanup();
  client.clear();
});
/** The header above the page: its "…" rows, or the X in their place. */
function Header() {
  const page = useHeaderPage();
  const rows = page?.close ? [page.close] : (page?.menu ?? []);
  return (
    <header>
      {rows.map(({ label, onPress }) => (
        <button key={label} type="button" onClick={onPress}>
          {label}
        </button>
      ))}
    </header>
  );
}
const wrap = (node: ReactNode) => (
  <QueryClientProvider client={client}>
    <WorkspaceHeroTone.Provider value={tone}>
      <WorkspaceHeaderInset.Provider value={100}>
        <Header />
        {node}
      </WorkspaceHeaderInset.Provider>
    </WorkspaceHeroTone.Provider>
  </QueryClientProvider>
);
const inbox = (scope: MailScope = inboxScope, grouped = false) =>
  wrap(
    <TestInboxControls>
      <MailThreadList scope={scope} grouped={grouped} />
    </TestInboxControls>,
  );
const overview = () => inbox(inboxScope, true);
/** The drawing is there once its letter can be opened. */
const letter = () => screen.findByRole("button", { name: /^Open / });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const heading = (name: string) => screen.findByRole("heading", { name });

/** Opens one folded category of the Overview page. */
const unfold = async (title: string) =>
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${title}, \\d+$`) }));

it("opens the Inbox page on the letter waiting longest, with only the list below it", async () => {
  h.api.getMailGlance?.mockResolvedValue(
    glance({ filed: [{ filing: "receipt", count: 2, senders: ["Pharmacy"] }] }),
  );
  render(inbox());
  expect(await heading("Inbox")).toBeTruthy();
  await letter();
  expect(await screen.findByRole("button", { name: /^Unread\. Harbor/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: "All" })).toBeTruthy();
  for (const name of ["Needs a reply", "Waiting on", "Account notices", "Updates this week"])
    expect(screen.queryByRole("heading", { name })).toBeNull();
  expect(screen.queryByText(/private reason/)).toBeNull();
  // The Overview page has these counts, so their read is not made.
  expect(h.api.getMailRuleSummary).not.toHaveBeenCalled();
  expect(screen.getByTestId("status-bar").textContent).toBe("light");
  expect(tone.current).toHaveBeenLastCalledWith(expect.any(String), "dark", undefined);

  fireEvent.click(button("Open Board packet from Maya Chen"));
  expect(within(await screen.findByRole("dialog")).getByText("Board packet")).toBeTruthy();
  expect(h.api.getMailThread).not.toHaveBeenCalled();
});

it("groups the same mail on the Overview page, with no list of its own", async () => {
  render(overview());
  expect(await heading("Overview")).toBeTruthy();
  // Every category starts folded to its title and count.
  expect(await screen.findByRole("button", { name: "Needs a reply, 1" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(screen.queryByRole("button", { name: /^Maya Chen/ })).toBeNull();
  await unfold("Needs a reply");
  await unfold("Waiting on");
  expect(button("Maya Chen. Board packet · draft ready. Nov 9")).toBeTruthy();
  expect(button("Rosa Tran. Refund w1 · 4 days")).toBeTruthy();
  // A message to several people is named by its subject.
  expect(button("Refund w2. 4 days")).toBeTruthy();
  await unfold("Account notices");
  expect(button("Harbor. New sign-in from a tablet. Nov 9")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Unread\. Harbor/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
  expect(screen.getByTestId("status-bar").textContent).toBe("dark");
  await unfold("Handled today");
  fireEvent.click(button("See everything handled today"));
  await waitFor(() => expect(h.api.getMailRecap).toHaveBeenCalled());
});

it("opens a kind of filed mail from Overview on the Inbox page", async () => {
  h.api.getMailGlance?.mockResolvedValue(
    glance({
      filed: [
        { filing: "build", count: 25, senders: ["App Store Connect"] },
        { filing: "receipt", count: 2, senders: ["Pizza place", "Pharmacy"] },
      ],
    }),
  );
  render(overview());
  await unfold("Updates this week");
  expect(screen.getByText("27")).toBeTruthy();
  expect(button("Receipts. 2. Pizza place, Pharmacy")).toBeTruthy();
  fireEvent.click(button("Builds and testing. 25. App Store Connect"));
  expect(h.navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      pathname: "/mail",
      params: expect.objectContaining({ mailView: "build" }),
    }),
  );
  cleanup();

  h.params = { mailView: "build" };
  render(inbox());
  expect(await heading("Builds and testing")).toBeTruthy();
  await waitFor(() =>
    expect(h.api.listMailThreadSummaries).toHaveBeenLastCalledWith(
      expect.objectContaining({ rules: "filed", filing: "build" }),
    ),
  );
});

it("shows the whole Inbox again after a visit from Overview, and keeps a list picked there", async () => {
  h.params = { mailView: "receipt" };
  const { rerender } = render(inbox());
  const go = async (path: string) => {
    h.path = path;
    rerender(inbox());
    await act(async () => {});
  };
  expect(await heading("Receipts")).toBeTruthy();
  h.params = {};
  // Writing a message is part of the visit.
  await go("/mail/compose");
  await go("/mail");
  expect(await heading("Receipts")).toBeTruthy();
  await go("/mail/overview");
  await go("/mail");
  expect(await heading("Inbox")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Updates" }));
  expect(await heading("Updates")).toBeTruthy();
  await go("/mail/overview");
  await go("/mail");
  expect(await heading("Updates")).toBeTruthy();
});

it("reads a conversation outside the loaded pages, and only the latest tap opens", async () => {
  let first: (thread: MailThreadSummary) => void = () => {};
  h.api.getMailGlance?.mockResolvedValue(
    glance({
      needsReply: [
        need("f1000000-0000-4000-8000-00000000000a", "Ana Ruiz", { subject: "Question a" }),
        need("f1000000-0000-4000-8000-00000000000b", "Ben Ode"),
      ],
      counts: { needReply: 2, waiting: 0, newSenders: 0, handledToday: 0 },
      waitingOn: [],
    }),
  );
  h.api.getMailThread?.mockImplementation((id: string) =>
    id === "f1000000-0000-4000-8000-00000000000a"
      ? new Promise((resolve) => {
          first = resolve;
        })
      : Promise.resolve(
          summary("f1000000-0000-4000-8000-00000000000b", {
            subject: "Second letter",
            accountId: "f1000000-0000-4000-8000-00000000000c",
            mailboxIds: [],
          }),
        ),
  );
  render(overview());
  await unfold("Needs a reply");
  expect(screen.queryByRole("heading", { name: "Waiting on" })).toBeNull();
  expect(screen.queryByText("Handled today")).toBeNull();
  fireEvent.click(button(/^Ana Ruiz\. /));
  fireEvent.click(button(/^Ben Ode\. /));
  expect(await screen.findByRole("heading", { name: "Second letter" })).toBeTruthy();
  await act(async () =>
    first(
      summary("f1000000-0000-4000-8000-00000000000a", {
        subject: "First letter",
        accountId: "f1000000-0000-4000-8000-00000000000c",
        mailboxIds: [],
      }),
    ),
  );
  expect(screen.queryByRole("heading", { name: "First letter" })).toBeNull();
});

it("opens a waiting conversation and an account notice from their rows", async () => {
  h.api.getMailThread?.mockRejectedValue(new Error("offline"));
  render(overview());
  await unfold("Waiting on");
  await unfold("Account notices");
  fireEvent.click(await screen.findByRole("button", { name: "Rosa Tran. Refund w1 · 4 days" }));
  await waitFor(() => expect(h.api.getMailThread).toHaveBeenCalledWith("w1"));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  fireEvent.click(
    await screen.findByRole("button", { name: "Harbor. New sign-in from a tablet. Nov 9" }),
  );
  const reader = within(await screen.findByRole("dialog"));
  expect(reader.getByText("New sign-in from a tablet")).toBeTruthy();
});

it("offers the rest of a long group as its own view", async () => {
  h.api.getMailGlance?.mockResolvedValue(
    glance({
      needsReply: ["a", "b", "c", "d"].map((id) => need(id, id)),
      waitingOn: ["e", "f", "g", "h"].map((id) => wait(id, id)),
      counts: { needReply: 9, waiting: 7, newSenders: 0, handledToday: 0 },
    }),
  );
  render(overview());
  await unfold("Needs a reply");
  fireEvent.click(button("Show all 9 that need a reply"));
  await unfold("Waiting on");
  fireEvent.click(button("Show all 7 waiting on others"));
  expect(h.navigate).toHaveBeenCalledTimes(2);
  expect(h.navigate).toHaveBeenLastCalledWith(
    expect.objectContaining({
      pathname: "/mail",
      params: expect.objectContaining({ mailView: "all", mailSearch: expect.any(String) }),
    }),
  );
});

it("remembers which categories the person opened", async () => {
  render(overview());
  await unfold("Waiting on");
  cleanup();
  render(overview());
  expect(await screen.findByRole("button", { name: /^Rosa Tran/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Maya Chen/ })).toBeNull();
  await unfold("Waiting on");
  expect(screen.queryByRole("button", { name: /^Rosa Tran/ })).toBeNull();
});

it("puts what is asked over the groups and what was decided under them", async () => {
  render(
    wrap(
      <TestInboxControls>
        <MailThreadList grouped scope={inboxScope} above={<p>Asked</p>} below={<p>Decided</p>} />
      </TestInboxControls>,
    ),
  );
  await screen.findByRole("button", { name: /^Needs a reply/ });
  const text = screen.getByTestId("mail-list-head").textContent ?? "";
  const places = ["Overview", "Asked", "Needs a reply", "Handled today", "Decided"].map((words) =>
    text.indexOf(words),
  );
  expect(places).not.toContain(-1);
  expect(places).toEqual([...places].sort((a, b) => a - b));
});

it("draws a closed letter when nobody waits, and claims nothing before the first check", async () => {
  const quiet = {
    needsReply: [],
    waitingOn: [],
    counts: { needReply: 0, waiting: 0, newSenders: 0, handledToday: 3 },
  };
  h.api.listMailThreadSummaries?.mockResolvedValue([]);
  h.api.getMailGlance?.mockResolvedValue(glance(quiet));
  render(overview());
  expect(await screen.findByText("Nobody is waiting on you")).toBeTruthy();
  cleanup();
  render(inbox());
  expect(await screen.findByText("Nothing needs you")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
  cleanup();
  client.clear();
  h.api.getMailGlance?.mockResolvedValue(
    glance({ ...quiet, checkedAt: null, counts: { ...quiet.counts, handledToday: 0 } }),
  );
  render(inbox());
  expect(await screen.findByText("The first check hasn’t finished yet.")).toBeTruthy();
});

it("keeps a plain title when the glance fails or no inbox is connected", async () => {
  h.api.getMailGlance?.mockRejectedValue(new Error("offline"));
  render(inbox());
  await waitFor(() => expect(screen.getByTestId("status-bar").textContent).toBe("dark"));
  expect(screen.getByRole("heading", { name: "Inbox" })).toBeTruthy();
  expect(tone.current).toHaveBeenLastCalledWith(expect.any(String), null, undefined);
  cleanup();
  render(overview());
  expect(await screen.findByText("Couldn’t sort your mail.")).toBeTruthy();
  h.api.getMailGlance?.mockResolvedValue(glance());
  fireEvent.click(button("Try again"));
  expect(await screen.findByRole("button", { name: /^Needs a reply/ })).toBeTruthy();
  cleanup();
  client.clear();
  h.api.getMailGlance?.mockResolvedValue(glance({ accounts: [] }));
  render(overview());
  fireEvent.click(await screen.findByRole("button", { name: "Connect a mailbox" }));
  expect(h.push).toHaveBeenCalledWith("/settings/connections");
});

it("leaves the drawing out of filters, lists and other folders", async () => {
  render(inbox());
  await letter();
  fireEvent.click(button("Updates"));
  expect(await heading("Updates")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
  expect(h.scrollTo).toHaveBeenLastCalledWith({ offset: 0, animated: false });
  fireEvent.click(button("Trips"));
  expect(await heading("Trips")).toBeTruthy();
  fireEvent.click(button("All"));
  await letter();
  cleanup();
  render(inbox({ kind: "starred" }));
  expect(await heading("Starred")).toBeTruthy();
});

it("moves nothing when a selection starts or is cancelled", async () => {
  h.api.getManagedMailHostSetup?.mockResolvedValue({ schedules: [{ state: "active" }] });
  render(inbox());
  await letter();
  await screen.findByText("Two things sorted.");
  const row = await screen.findByRole("button", { name: /^Maya Chen\. Board packet\. Can/ });
  const head = () => screen.getByTestId("mail-list-head").textContent;
  const before = head();
  act(() => h.scroll?.({ nativeEvent: { contentOffset: { y: 270 } } }));
  h.scrollTo.mockClear();
  fireEvent.contextMenu(row);
  fireEvent.click(button("Select"));
  expect(await screen.findByText("1 selected")).toBeTruthy();
  // The page above the rows is all still there, so the list has nothing to correct.
  expect(head()).toBe(before);
  expect(screen.getByTestId("status-bar").textContent).toBe("dark");
  fireEvent.click(button("Cancel selection"));
  expect(screen.queryByText("1 selected")).toBeNull();
  expect(head()).toBe(before);
  expect(screen.getByTestId("status-bar").textContent).toBe("light");
  expect(h.scrollTo).not.toHaveBeenCalled();
});

it("puts the page above the rows out of reach during a selection", async () => {
  render(inbox());
  await letter();
  const reach = () => screen.getByTestId("mail-list-head").dataset.pointerEvents;
  expect(reach()).toBe("auto");
  fireEvent.contextMenu(
    await screen.findByRole("button", { name: /^Maya Chen\. Board packet\. Can/ }),
  );
  fireEvent.click(button("Select"));
  expect(reach()).toBe("none");
});

it("gives a sender the same color on the letter as in the list", async () => {
  const { colorRoles } = await import("@personal-os/design-tokens/native");
  const from = { name: "Maya Chen", address: " Maya@Example.test " };
  const theme = { ...colorRoles.light, dark: false } as never;
  expect(senderColor(from.address, theme)).toBe(senderColor("maya@example.test", theme));
  h.api.getMailGlance?.mockResolvedValue(
    glance({ needsReply: [need("one", "Maya Chen", { from })] }),
  );
  render(inbox());
  await letter();
  const { useTheme } = await import("../../theme");
  const { renderHook } = await import("@testing-library/react");
  const t = renderHook(() => useTheme()).result.current;
  expect(h.fills).toContain(senderColor(from.address, t));
});

it("holds the rows still when the page above them changes height off screen", async () => {
  render(inbox());
  await letter();
  const scrollTo = (y: number) => act(() => h.scroll?.({ nativeEvent: { contentOffset: { y } } }));
  const height = (value: number) => act(() => h.heights[0]?.(value as never));
  height(600);
  scrollTo(1000);
  h.scrollTo.mockClear();
  height(900);
  expect(h.scrollTo).toHaveBeenLastCalledWith({ offset: 1300, animated: false });
  // A second change before the list reports its new place builds on the first.
  height(840);
  expect(h.scrollTo).toHaveBeenLastCalledWith({ offset: 1240, animated: false });
  // With the changed part still in view, nothing is scrolled away.
  scrollTo(200);
  h.scrollTo.mockClear();
  height(700);
  expect(h.scrollTo).not.toHaveBeenCalled();
});

it("takes account notices from the first page only", async () => {
  const notice = (id: string, name: string) =>
    summary(id, {
      unread: true,
      from: { name, address: "no-reply@example.test" },
      subject: "New sign-in from a tablet",
    });
  const page = Array.from({ length: 50 }, (_, index) => summary(`row-${index}`));
  h.api.listMailThreadSummaries
    ?.mockResolvedValueOnce(page)
    .mockResolvedValueOnce([notice("late", "Harbor")]);
  render(inbox());
  await letter();
  await screen.findAllByRole("button", { name: /^Maya Chen\. Board packet\. Can/ });
  act(() => h.endReached?.());
  await screen.findByRole("button", { name: /^Unread\. Harbor/ });
  expect(screen.queryByRole("heading", { name: "Account notices" })).toBeNull();
});

it("lays the agent's summary over the list, with an X where the menu was", async () => {
  h.api.getManagedMailHostSetup?.mockResolvedValue({ schedules: [{ state: "active" }] });
  render(inbox());
  expect(await screen.findByText("Two things sorted.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "One person needs you" })).toBeTruthy();
  // The drawing stays, and can still be opened.
  expect(button("Open Board packet from Maya Chen")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Show summary" })).toBeNull();
  fireEvent.click(button("Dismiss summary"));
  expect(screen.queryByText("Two things sorted.")).toBeNull();
  expect(screen.queryByRole("button", { name: "Dismiss summary" })).toBeNull();
  await letter();

  fireEvent.click(button("Show summary"));
  expect(screen.getByText("Two things sorted.")).toBeTruthy();
  expect(h.scrollTo).toHaveBeenLastCalledWith({ offset: 0, animated: false });
  fireEvent.click(button("Reply to Maya Chen"));
  expect(await screen.findByRole("dialog")).toBeTruthy();
});

it("sums up the counts once a day without an agent, and only when someone waits", async () => {
  const view = render(inbox());
  expect(await heading("One person needs you")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "View summary history" })).toBeNull();
  fireEvent.click(button("Dismiss summary"));
  expect(button("Add an agent")).toBeTruthy();
  view.unmount();
  render(inbox());
  await letter();
  await screen.findByRole("button", { name: "Add an agent" });
  expect(screen.queryByRole("heading", { name: "One person needs you" })).toBeNull();
  cleanup();
  client.clear();
  h.saved.clear();
  h.api.getMailGlance?.mockResolvedValue(
    glance({ needsReply: [], counts: { ...glance().counts, needReply: 0 } }),
  );
  render(inbox());
  fireEvent.click(await screen.findByRole("button", { name: "Show summary" }));
  await screen.findByRole("button", { name: "Add an agent" }).catch(() => null);
  expect(await heading("Nobody is waiting on you")).toBeTruthy();
});

it("rereads the glance on a pull and reports a failure once with Sonner", async () => {
  render(inbox());
  await letter();
  h.api.getMailGlance?.mockRejectedValue(new Error("offline"));
  act(() => h.refresh?.());
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  // What was known stays on screen.
  expect(button(/^Open /)).toBeTruthy();
  expect(screen.queryByText(/Couldn’t refresh/)).toBeNull();
});

it("moves through the people who need a reply in order", async () => {
  const older = "019e2fc7-3e3f-7b75-91df-a7c91a944a10";
  h.api.getMailGlance?.mockResolvedValue(
    glance({
      needsReply: [need("one", "Maya Chen"), need(older, "Rosa Tran")],
      counts: { needReply: 2, waiting: 2, newSenders: 0, handledToday: 5 },
    }),
  );
  h.api.getMailThread?.mockResolvedValue(
    summary(older, { accountId: older, mailboxIds: [], subject: "An older question" }),
  );
  h.api.getMailSetupContext?.mockResolvedValue({
    accounts: [
      {
        accountId: "personal",
        label: "Personal",
        mailboxes: [{ id: "personal-inbox", role: "inbox", name: "INBOX" }],
      },
    ],
  });
  h.api.updateMailThread = vi.fn().mockResolvedValue(summary("one", { mailboxIds: [] }));
  render(overview());
  await unfold("Needs a reply");
  fireEvent.click(await screen.findByRole("button", { name: /^Maya Chen. Question one/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Got it" }));
  expect(await screen.findByRole("heading", { name: "An older question" })).toBeTruthy();
  expect(h.api.getMailThread).toHaveBeenCalledWith(older);
});

it("stays inside a search when done with one of its results", async () => {
  h.params = { mailSearch: "board" };
  h.api.getMailGlance?.mockResolvedValue(
    glance({ needsReply: [need("one", "Maya Chen"), need("elsewhere", "Rosa Tran")] }),
  );
  h.api.listMailThreadSummaries?.mockResolvedValue([
    summary("one"),
    summary("three", { subject: "Board dinner" }),
  ]);
  h.api.getMailSetupContext?.mockResolvedValue({
    accounts: [
      {
        accountId: "personal",
        label: "Personal",
        mailboxes: [{ id: "personal-inbox", role: "inbox", name: "INBOX" }],
      },
    ],
  });
  h.api.updateMailThread = vi.fn().mockResolvedValue(summary("one", { mailboxIds: [] }));
  render(inbox());
  fireEvent.click(await screen.findByRole("button", { name: /^Maya Chen. Board packet/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Got it" }));
  expect(await screen.findByRole("heading", { name: "Board dinner" })).toBeTruthy();
});

it("closes a conversation with an X after its actions, at the top right", async () => {
  const close = vi.fn();
  const unread = { id: "unread", label: "Mark as unread", icon: "mail" as const, onPress: vi.fn() };
  render(wrap(<MailReader thread={summary("one")} close={close} actions={[unread]} />));
  const x = button("Close");
  expect(within(x).getByTestId("icon-cancel")).toBeTruthy();
  expect(button("Mark as unread").compareDocumentPosition(x)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  fireEvent.click(x);
  expect(close).toHaveBeenCalledOnce();
});

it("keeps the filter strip usable from edge to edge", () => {
  const choose = vi.fn();
  render(wrap(<MailListFilters views={mailViews} lists={[]} choose={choose} />));
  fireEvent.click(button("Updates"));
  expect(choose).toHaveBeenCalledWith(UPDATES_VIEW);
});
