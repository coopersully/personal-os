// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import type {
  KnowledgeOverview,
  KnowledgeOverviewMemory,
  KnowledgeQuestion,
  KnowledgeRecord,
  KnowledgeSource,
} from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type PropsWithChildren, type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryScreen } from "./screen";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type Alert = { title: string; buttons: { text: string; onPress?: () => void }[] };
const h = vi.hoisted(() => ({
  api: {
    getKnowledgeOverview: vi.fn(),
    getKnowledgeUsage: vi.fn(),
    searchKnowledge: vi.fn(),
    getKnowledge: vi.fn(),
    getKnowledgeHistory: vi.fn(),
    updateKnowledge: vi.fn(),
    saveKnowledge: vi.fn(),
    listKnowledgeTags: vi.fn(),
  },
  epoch: 1,
  owner: "owner",
  params: {} as { id?: string },
  toast: { loading: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
  alerts: [] as Alert[],
  back: undefined as (() => void) | undefined,
  left: vi.fn(),
  height: 844,
  title: "",
  statusBar: "light",
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: h.owner
      ? { status: "signedIn", user: { id: h.owner } }
      : { status: "signedOut", user: null },
    session: { epoch: () => h.epoch, api: () => h.api },
  }),
}));
vi.mock("../../navigation/leave-to", () => ({ leaveTo: h.left }));
vi.mock("expo-router", () => ({
  router: { back: vi.fn() },
  useLocalSearchParams: () => h.params,
  Stack: {
    Screen: ({ options }: { options?: { title?: string; statusBarStyle?: string } }) => {
      if (options?.statusBarStyle) h.statusBar = options.statusBarStyle;
      if (options?.title) h.title = options.title;
      return null;
    },
  },
  useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  usePreventRemove: (prevent: boolean, callback: () => void) => {
    h.back = prevent ? callback : undefined;
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
  useWindowDimensions: () => ({ width: 375, height: h.height, fontScale: 1, scale: 2 }),
  Alert: {
    alert: (title: string, _message: string, buttons: Alert["buttons"]) => {
      h.alerts.push({ title, buttons });
    },
  },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("./share", () => ({ memoryExportMode: () => "share", shareMemoryPage: vi.fn() }));
vi.mock("../../components/screen", () => ({
  Screen: ({
    children,
    onRefresh,
  }: {
    children: ReactNode;
    onRefresh?: () => Promise<unknown>;
  }) => (
    <main>
      <button type="button" onClick={() => void onRefresh?.().catch(() => {})}>
        Pull
      </button>
      {children}
    </main>
  ),
}));
// The header above the page, with its "…" menu laid open.
vi.mock("../../components/workspace-chrome", async () => {
  const { useHeaderPage } = await import("../../components/header-page");
  function Header() {
    const page = useHeaderPage();
    return (
      <section aria-label={page?.detail?.title ?? "Memory home"}>
        {page?.detail && (
          <button type="button" onClick={page.detail.onBack}>
            Back
          </button>
        )}
        {page?.menu?.map((action) => (
          <button key={action.id} type="button" disabled={action.disabled} onClick={action.onPress}>
            {action.label}
          </button>
        ))}
      </section>
    );
  }
  return {
    WorkspaceChrome: ({ children }: PropsWithChildren) => (
      <>
        <Header />
        {children}
      </>
    ),
  };
});
vi.mock("../../components/editor-header", () => ({
  stackChromeOptions: ({ dark }: { dark: boolean }) => ({
    statusBarStyle: dark ? "light" : "dark",
  }),
  editorDismissOptions: () => ({}),
  editorActionsOptions: () => ({}),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null, icons: {} }));

const ids = ["1", "2", "3", "4", "5"].map((digit) => `7d175d08-e235-49e9-900a-8b103bb68f9${digit}`);
const [sam = "", rent = "", gym = "", doctor = "", proposed = ""] = ids;
const now = Date.parse("2026-11-15T15:00:00.000Z");
const sentence = (value: string): KnowledgeRecord["content"] => ({
  kind: "fact",
  value: { subject: "owner", predicate: value, value: { type: "string", value } },
});
const source = (evidence: KnowledgeSource["evidence"]): KnowledgeSource => ({
  id: gym,
  classification: "agent_recorded_statement",
  evidence,
  actorType: "agent",
  actorId: gym,
});
const record = (over: Partial<KnowledgeRecord> = {}): KnowledgeRecord => ({
  id: sam,
  origin: "inferred",
  revision: 3,
  status: "active",
  ownerHeld: false,
  agentAccess: "allowed",
  core: false,
  tags: ["people"],
  lastConfirmedAt: null,
  schemaVersion: 1,
  claimKey: null,
  content: sentence("Sam is your roommate"),
  acceptance: null,
  author: { actorId: gym, actorType: "agent" },
  requiredReadScopes: [],
  validFrom: null,
  validUntil: null,
  reviewAt: null,
  scope: { workspace: "finances" },
  sensitivity: "standard",
  purposes: [],
  confidence: 0.8,
  sources: [source({ type: "statement", wording: "You split January’s rent." })],
  relatedRecordIds: [],
  createdAt: "2026-11-12T15:00:00.000Z",
  conflictRecordIds: [],
  evidenceAvailable: true,
  supersededBy: null,
  proposalTargetId: null,
  trashedAt: null,
  trashGroupId: null,
  trashVersion: 0,
  ...over,
});
const dot = (
  id: string,
  statement: string,
  over: Partial<KnowledgeOverviewMemory> = {},
): KnowledgeOverviewMemory => ({
  id,
  cluster: "people",
  statement,
  origin: "stated",
  ownerHeld: true,
  sensitive: false,
  core: false,
  uses: 0,
  createdAt: "2026-11-12T15:00:00.000Z",
  ...over,
});
const guess: KnowledgeQuestion = {
  record: record(),
  target: null,
  statement: "Sam is your roommate",
  targetStatement: null,
};
const change: KnowledgeQuestion = {
  record: record({ id: proposed, status: "proposed", proposalTargetId: rent, revision: 1 }),
  target: record({ id: rent, revision: 7, ownerHeld: true, scope: { workspace: null } }),
  statement: "Rent is due on the 3rd.",
  targetStatement: "Rent is due on the 1st",
};
const overview = (over: Partial<KnowledgeOverview> = {}): KnowledgeOverview => ({
  total: 214,
  newThisWeek: 3,
  sensitive: 1,
  clusters: [
    { id: "people", count: 52 },
    { id: "money", count: 1 },
    { id: "health", count: 1 },
  ],
  memories: [
    dot(sam, "Sam is a friend", { ownerHeld: false, origin: "inferred" }),
    dot(rent, "Rent is due on the 1st", { cluster: "money", ownerHeld: false }),
    dot(doctor, "Allergic to peanuts", { cluster: "health", sensitive: true }),
  ],
  questions: [guess, change],
  questionCount: 2,
  ...over,
});
const receipt = (value: KnowledgeRecord) => ({
  receiptId: crypto.randomUUID(),
  recordId: value.id,
  outcome: "readable" as const,
  record: value,
});
const failure = (status: number) =>
  new ApiClientError({ code: "conflict", message: "No", status, details: undefined });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const header = (name: string) => screen.findByLabelText(name, { selector: "section" });
const lastUpdate = () => h.api.updateKnowledge.mock.calls.at(-1)?.[0];
/** Each outcome is one Sonner toast and never words on the page. */
async function told(kind: "success" | "error" | "info", message: string) {
  await waitFor(() => expect(h.toast[kind]).toHaveBeenCalledWith(message, expect.anything()));
  expect(screen.queryByText(message)).toBeNull();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  h.statusBar = "light";
  h.owner = "owner";
  h.height = 844;
  h.epoch = 1;
  h.params = {};
  h.alerts = [];
  h.toast.loading.mockReturnValue("saving");
  h.toast.success.mockReturnValue("saved");
  h.api.getKnowledgeOverview.mockResolvedValue(overview());
  h.api.getKnowledgeUsage.mockResolvedValue({
    surfaced30d: 4,
    applied30d: 4,
    appliedLifetime: 4,
    staleApplied30d: 0,
    corrected30d: 0,
    lastAppliedAt: "2026-11-14T15:00:00.000Z",
    purposes30d: ["bookkeeping"],
  });
  h.api.getKnowledge.mockResolvedValue(record());
  h.api.getKnowledgeHistory.mockResolvedValue({ items: [], nextCursor: null, epoch: 1 });
  h.api.updateKnowledge.mockResolvedValue(receipt(record()));
  h.api.searchKnowledge.mockResolvedValue({
    schemaVersion: 1,
    items: [record()],
    epoch: 1,
    state: "available",
    nextCursor: null,
  });
  h.api.listKnowledgeTags.mockResolvedValue({ tags: [{ name: "people", count: 2 }], aliases: [] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("opens_on_the_sky_and_a_cluster_opens_its_memories", async () => {
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "214 things nohmi knows about you" });
  expect(screen.getByText("3 are new this week")).toBeTruthy();
  expect(h.back).toBeUndefined();
  press("People, 52 memories");
  await screen.findByRole("heading", { name: "People" });
  // Only what the page holds is listed, and it says so.
  expect(
    screen.getByText(/52 memories · The newest 1 are here\. Search finds the rest\./),
  ).toBeTruthy();
  expect(screen.getByText("nohmi’s guess · Added 3 days ago")).toBeTruthy();
  press("Pull");
  await waitFor(() => expect(h.api.getKnowledgeOverview).toHaveBeenCalledTimes(2));
  act(() => h.back?.());
  await screen.findByRole("heading", { name: "214 things nohmi knows about you" });
  press("Money, 1 memory");
  await screen.findByText("From a chat · Added 3 days ago");
  press("Back");
  press("Health notes");
  await screen.findByText("1 memory");
  press("Allergic to peanuts");
  await screen.findByRole("heading", { name: "Sam is your roommate" });
  // Back returns to the list it was opened from.
  act(() => h.back?.());
  await screen.findByRole("heading", { name: "Health notes" });
});

it("a_long_cluster_says_what_the_sky_shows_and_lists_in_steps", async () => {
  const memories = Array.from({ length: 70 }, (_, index) =>
    dot(`${sam.slice(0, -2)}${index + 10}`, `Friend ${index}`),
  );
  h.api.getKnowledgeOverview.mockResolvedValue(
    overview({ clusters: [{ id: "people", count: 70 }], memories }),
  );
  render(<MemoryScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "People, 70 memories" }));
  await screen.findByText("70 memories · The sky shows the newest 18");
  expect(screen.queryByText("Friend 69")).toBeNull();
  press("Show 10 more");
  await screen.findByText("Friend 69");
});

it("private_notes_are_named_by_what_they_hold", async () => {
  h.api.getKnowledgeOverview.mockResolvedValue(
    overview({
      sensitive: 2,
      newThisWeek: 0,
      total: 1,
      memories: [
        dot(doctor, "Allergic to peanuts", { cluster: "health", sensitive: true }),
        dot(rent, "Owes Sam", { cluster: "money", sensitive: true }),
      ],
    }),
  );
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "1 thing nohmi knows about you" });
  expect(screen.getByText("Nothing new this week")).toBeTruthy();
  expect(button("Private notes")).toBeTruthy();
});

it("a_guess_is_confirmed_or_moved_to_trash_with_undo", async () => {
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "Sam is your roommate?" });
  expect(screen.getByText("2 left")).toBeTruthy();
  expect(screen.getByText("From a chat · Finances")).toBeTruthy();
  expect(screen.getByText("“You split January’s rent.”")).toBeTruthy();
  press("Forget it: Sam is your roommate?");
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Moved to Trash", expect.anything()),
  );
  expect(lastUpdate()).toMatchObject({ action: "trash", recordId: sam, expectedRevision: 3 });
  expect(screen.queryByText("Moved to Trash")).toBeNull();
  // The next question takes its place at once, and is the only one left.
  expect(screen.queryByRole("heading", { name: "Sam is your roommate?" })).toBeNull();
  expect(screen.queryByText("2 left")).toBeNull();
  const undo = h.toast.success.mock.calls.at(-1)?.[1].action.onClick;
  await act(async () => undo());
  expect(lastUpdate()).toMatchObject({ action: "restore", recordId: sam, expectedRevision: 3 });
  await screen.findByText("2 left");
  press("That’s right: Sam is your roommate?");
  await told("success", "Memory confirmed");
  expect(lastUpdate()).toMatchObject({ action: "confirm", recordId: sam });
});

it("an_undo_that_comes_too_late_says_so", async () => {
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "Sam is your roommate?" });
  for (const status of [409, 500]) {
    h.api.updateKnowledge.mockResolvedValueOnce(receipt(record()));
    h.api.getKnowledgeOverview.mockResolvedValue(overview({ questions: [guess] }));
    fireEvent.click(await screen.findByRole("button", { name: /^Forget it: / }));
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    h.api.updateKnowledge.mockRejectedValueOnce(failure(status));
    await act(async () => h.toast.success.mock.calls.at(-1)?.[1].action.onClick());
    expect(h.toast.error).toHaveBeenLastCalledWith(
      expect.stringMatching(/undo/),
      expect.anything(),
    );
    cleanup();
    h.toast.success.mockClear();
    render(<MemoryScreen />);
  }
});

it("an_agents_change_keeps_or_replaces_what_the_person_said", async () => {
  h.api.getKnowledgeOverview.mockResolvedValue(overview({ questions: [change], questionCount: 1 }));
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "Change it to “Rent is due on the 3rd”?" });
  expect(button(/^You have “Rent is due on the 1st”/)).toBeTruthy();
  press(/^Change it: /);
  await told("success", "Memory changed");
  expect(lastUpdate()).toMatchObject({
    action: "resolve_conflict",
    recordId: proposed,
    keep: "proposed",
    expectedTargetRevision: 7,
  });
  // Nothing is left to ask, so the page shows what is new instead.
  await screen.findByRole("heading", { name: "Newest" });
  expect(screen.queryByRole("heading", { name: "Is this right?" })).toBeNull();
  expect(screen.queryByText("Allergic to peanuts")).toBeNull();
  cleanup();
  render(<MemoryScreen />);
  fireEvent.click(await screen.findByRole("button", { name: /^Keep mine: / }));
  await told("success", "Kept yours");
  expect(lastUpdate()).toMatchObject({ keep: "current" });
});

it("a_refused_answer_keeps_the_question", async () => {
  h.api.getKnowledgeOverview.mockResolvedValue(overview({ questions: [guess], questionCount: 1 }));
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "Sam is your roommate?" });
  for (const [status, kind, message] of [
    [409, "info", "The decision changed. Check the latest proposal."],
    [403, "error", "Decision access required"],
    [500, "error", "Couldn’t confirm this decision. You can retry."],
  ] as const) {
    h.api.updateKnowledge.mockRejectedValueOnce(failure(status));
    press("That’s right: Sam is your roommate?");
    await told(kind, message);
    expect(screen.getByRole("heading", { name: "Sam is your roommate?" })).toBeTruthy();
  }
});

it("signing_out_drops_the_page_and_an_answer_on_its_way", async () => {
  const view = render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "Sam is your roommate?" });
  let settle: (value: unknown) => void = () => {};
  h.api.updateKnowledge.mockReturnValueOnce(
    new Promise((resolve) => {
      settle = resolve;
    }),
  );
  press("That’s right: Sam is your roommate?");
  h.owner = "";
  h.epoch = 2;
  view.rerender(<MemoryScreen />);
  expect(view.container.textContent).toBe("");
  await act(async () => settle(receipt(record())));
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("loading_failed_and_empty_skies_say_so", async () => {
  h.api.getKnowledgeOverview.mockRejectedValue(failure(500));
  render(<MemoryScreen />);
  expect(screen.getByRole("heading", { name: "What nohmi knows about you" })).toBeTruthy();
  await screen.findByRole("heading", { name: "Memory didn’t load" });
  press("Try again");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Couldn’t load saved memory."));
  expect(screen.queryByText("Couldn’t load saved memory.")).toBeNull();
  h.api.getKnowledgeOverview.mockResolvedValue(
    overview({
      total: 0,
      sensitive: 0,
      newThisWeek: 0,
      clusters: [],
      memories: [],
      questions: [],
      questionCount: 0,
    }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByRole("heading", { name: "nohmi doesn’t know you yet" });
  press("Remember something");
  await screen.findByRole("textbox", { name: "What should nohmi remember?" });
});

it("the_menu_reaches_every_list_and_tags", async () => {
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "214 things nohmi knows about you" });
  for (const [name, query] of [
    ["All memories", {}],
    ["Conflicts", { hasConflict: true }],
    ["Archived", { status: "archived" }],
    ["Trash", { status: "trashed" }],
  ] as const) {
    press(name);
    await header("All memories");
    await waitFor(() => expect(h.api.searchKnowledge).toHaveBeenLastCalledWith(query));
    // The header searches; the list keeps a field only among its filters.
    expect(screen.queryByRole("textbox", { name: "Search memory" })).toBeNull();
    if (name === "All memories") {
      press("Filters");
      expect(screen.getByRole("textbox", { name: "Search memory" })).toBeTruthy();
      press("Hide filters");
      expect(button("Share memory export")).toBeTruthy();
    }
    press("Back");
    await header("Memory home");
  }
  press("Tags");
  await header("Tags");
  press("Back");
  await header("Memory home");
});

it("one_memory_says_where_it_came_from_and_takes_an_answer", async () => {
  render(<MemoryScreen />);
  fireEvent.click(await screen.findByRole("button", { name: /Open this memory$/ }));
  await screen.findByRole("heading", { name: "Sam is your roommate" });
  for (const words of [
    "From a chat",
    "“You split January’s rent.” · Added 3 days ago",
    "nohmi guessed this",
    "You haven’t confirmed it",
  ])
    expect(screen.getByText(words)).toBeTruthy();
  await screen.findByText("Used 4 times");
  expect(screen.getByText("Last yesterday · For bookkeeping")).toBeTruthy();
  h.api.getKnowledge.mockResolvedValue(
    record({ revision: 4, ownerHeld: true, lastConfirmedAt: "2026-11-15T14:00:00.000Z" }),
  );
  press("That’s right");
  await told("success", "Memory confirmed.");
  await screen.findByText("You confirmed this");
  expect(screen.queryByRole("button", { name: "That’s right" })).toBeNull();
  press("Forget this");
  expect(h.alerts.at(-1)?.title).toBe("Move “Sam is your roommate” to Trash?");
  act(() =>
    h.alerts
      .at(-1)
      ?.buttons.find(({ text }) => text === "Move to Trash")
      ?.onPress?.(),
  );
  await told("success", "Moved to Trash.");
  await screen.findByRole("heading", { name: "214 things nohmi knows about you" });
});

it("settings_and_evidence_stay_on_their_own_page_through_a_change", async () => {
  h.params = { id: sam };
  render(<MemoryScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Details and access" }));
  await header("Details and access");
  expect(screen.getByText("Sources")).toBeTruthy();
  fireEvent.click(screen.getByRole("switch", { name: /Agents can use this/ }));
  await told("success", "Hidden from agents.");
  await header("Details and access");
  press("Back");
  await screen.findByRole("heading", { name: "Sam is your roommate" });
  press("Dispute memory");
  await told("success", "Memory disputed.");
  // The page reads the changed memory again before it offers anything.
  fireEvent.click(await screen.findByRole("button", { name: "Correct it" }));
  await screen.findByRole("textbox", { name: "What should nohmi remember?" });
  act(() => h.back?.());
  // Opened from search, so Back leaves for search.
  await screen.findByRole("button", { name: "Correct it" });
  press("Back");
  await waitFor(() => expect(h.left).toHaveBeenCalledWith("/memory"));
  expect(h.back).toBeUndefined();
});

it("names_each_source_and_how_sure_it_is", async () => {
  const cases: [Partial<KnowledgeRecord>, string[]][] = [
    [{ sources: [] }, ["From an agent", "Added 3 days ago"]],
    [
      { sources: [], author: { actorId: sam, actorType: "user" }, ownerHeld: true },
      ["From you", "You said this"],
    ],
    [
      {
        sources: [
          {
            ...source({ type: "statement", wording: "Sam. Sam is your roommate" }),
            actorType: "user",
          },
        ],
        origin: "stated",
      },
      ["From you", "Added 3 days ago", "An agent wrote this down"],
    ],
    [
      { sources: [source({ type: "observation", reference: "run-81" })], status: "disputed" },
      ["nohmi noticed", "Added 3 days ago", "This may be wrong", "Disputed"],
    ],
    [
      { sources: [source({ type: "observation", reference: "Two rent payments" })] },
      ["nohmi noticed", "“Two rent payments” · Added 3 days ago"],
    ],
    [
      {
        sources: [source({ type: "domain_record", domain: "goals", id: rent, revision: 1 })],
      },
      ["From a goal"],
    ],
    [{ sources: [source({ type: "signed_inbound_message", id: rent })] }, ["From a text message"]],
    [{ status: "proposed", proposalTargetId: rent }, ["An agent suggested this"]],
  ];
  for (const [over, words] of cases) {
    h.params = { id: sam };
    h.api.getKnowledge.mockResolvedValue(record(over));
    render(<MemoryScreen />);
    await screen.findByRole("heading", { name: "Sam is your roommate" });
    for (const line of words) expect(screen.getByText(line)).toBeTruthy();
    cleanup();
  }
  h.api.getKnowledge.mockResolvedValue(
    record({
      sources: [source({ type: "domain_record", domain: "knowledge", id: rent, revision: 1 })],
    }),
  );
  render(<MemoryScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "From another memory" }));
  await waitFor(() => expect(h.api.getKnowledge).toHaveBeenCalledWith({ id: rent }));
});

it("usage_is_honest_when_there_is_none_and_quiet_when_it_fails", async () => {
  h.params = { id: sam };
  const none = {
    surfaced30d: 0,
    applied30d: 0,
    appliedLifetime: 0,
    staleApplied30d: 0,
    corrected30d: 0,
    lastAppliedAt: null,
    purposes30d: [],
  };
  h.api.getKnowledgeUsage.mockResolvedValueOnce(none);
  render(<MemoryScreen />);
  await screen.findByText("No agent has needed it");
  cleanup();
  h.api.getKnowledge.mockResolvedValue(
    record({ agentAccess: "blocked", scope: { workspace: null } }),
  );
  h.api.getKnowledgeUsage.mockResolvedValueOnce(none);
  render(<MemoryScreen />);
  await screen.findByText("Agents can’t see it");
  cleanup();
  h.api.getKnowledgeUsage.mockResolvedValueOnce({ ...none, appliedLifetime: 1 });
  render(<MemoryScreen />);
  await screen.findByText("Used 1 time");
  cleanup();
  h.api.getKnowledgeUsage.mockRejectedValueOnce(failure(500));
  render(<MemoryScreen />);
  await screen.findByText("nohmi guessed this");
  expect(screen.queryByText(/Used|Not used/)).toBeNull();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("on_a_short_phone_the_add_button_never_covers_an_answer", async () => {
  h.height = 667;
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "Sam is your roommate?" });
  // In the page, after everything else, instead of floating over it.
  expect(button("Add memory").closest("main")).not.toBeNull();
  expect(
    button(/^That’s right: /).compareDocumentPosition(button("Add memory")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  cleanup();
  h.api.getKnowledgeOverview.mockResolvedValue(overview({ questions: [], questionCount: 0 }));
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "Newest" });
  expect(button("Add memory").closest("main")).toBeNull();
});

async function replaceOlder() {
  const older = () => screen.getByRole("switch", { name: /^Replace/ });
  await waitFor(() => expect(older()).toHaveProperty("disabled", false));
  fireEvent.click(older());
  await waitFor(() => expect(older()).toHaveProperty("disabled", false));
}
const isOn = (name: RegExp) => screen.getByRole("switch", { name }).getAttribute("aria-checked");

async function remember(text: string) {
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "214 things nohmi knows about you" });
  press("Add memory");
  fireEvent.change(await screen.findByRole("textbox", { name: "What should nohmi remember?" }), {
    target: { value: text },
  });
}

it("remembers_a_sentence_with_what_it_is_about", async () => {
  const saved = record({ id: gym, content: sentence("Sam is my roommate") });
  h.api.saveKnowledge.mockResolvedValue(receipt(saved));
  await remember("Sam is my roommate");
  expect(h.title).toBe("Remember something");
  // Its page is light, so the clock is dark again after Memory's night sky.
  expect(h.statusBar).toBe("dark");
  press("Money");
  press("A person");
  fireEvent.click(screen.getByRole("switch", { name: /Private/ }));
  // Offered because it opens the same way, and left alone unless it is chosen.
  expect(screen.getByText("Replace “Sam is a friend”")).toBeTruthy();
  press("Remember");
  await told("success", "Memory saved.");
  expect(h.api.saveKnowledge).toHaveBeenCalledWith(
    expect.objectContaining({ tags: ["people"], sensitivity: "sensitive", core: false }),
  );
  expect(h.api.updateKnowledge).not.toHaveBeenCalled();
});

it("replaces_the_memory_it_corrects_only_when_asked", async () => {
  const saved = record({ id: gym });
  h.api.saveKnowledge.mockResolvedValue(receipt(saved));
  await remember("Sam is my roommate");
  press("A place");
  press("A place");
  await replaceOlder();
  press("Remember");
  await told("success", "Memory saved.");
  expect(h.api.saveKnowledge).toHaveBeenCalledWith(expect.objectContaining({ tags: ["personal"] }));
  expect(lastUpdate()).toMatchObject({
    action: "supersede",
    recordId: sam,
    expectedRevision: 3,
    replacementId: gym,
  });
  cleanup();
  h.toast.info.mockClear();
  h.api.updateKnowledge.mockRejectedValueOnce(failure(409));
  await remember("Sam is my roommate");
  await replaceOlder();
  press("Remember");
  await told("info", "Memory saved.");
  cleanup();
  h.toast.success.mockClear();
  h.api.updateKnowledge.mockClear();
  // Already gone: there is nothing to replace.
  h.api.getKnowledge.mockResolvedValueOnce(record()).mockResolvedValue({ state: "purged" });
  await remember("Sam is my roommate");
  await replaceOlder();
  press("Remember");
  await told("success", "Memory saved.");
  expect(h.api.updateKnowledge).not.toHaveBeenCalled();
});

it("a_replacement_keeps_the_limits_of_the_memory_it_replaces", async () => {
  h.api.saveKnowledge.mockResolvedValue(receipt(record({ id: gym })));
  h.api.getKnowledge.mockResolvedValue(
    record({ sensitivity: "sensitive", purposes: ["bookkeeping"] }),
  );
  await remember("Sam is my roommate");
  expect(isOn(/Private/)).toBe("false");
  await replaceOlder();
  expect(isOn(/Private/)).toBe("true");
  expect(screen.getByRole("switch", { name: /Private/ })).toHaveProperty("disabled", true);
  expect(screen.getByText("The memory it replaces is private")).toBeTruthy();
  // Leaving it alone after all gives the person's own choices back.
  await replaceOlder();
  expect(isOn(/Private/)).toBe("false");
  await replaceOlder();
  press("Remember");
  await told("success", "Memory saved.");
  expect(h.api.saveKnowledge).toHaveBeenCalledWith(
    expect.objectContaining({
      sensitivity: "sensitive",
      core: false,
      scope: { workspace: "finances" },
      purposes: ["bookkeeping"],
    }),
  );
});

it("a_memory_that_cannot_be_replaced_safely_is_left_alone", async () => {
  h.api.saveKnowledge.mockResolvedValue(receipt(record({ id: gym })));
  await remember("Sam is my roommate");
  h.api.getKnowledge.mockResolvedValueOnce(record({ agentAccess: "blocked" }));
  await replaceOlder();
  await told("info", "That memory is hidden from agents.");
  expect(isOn(/^Replace/)).toBe("false");
  h.api.getKnowledge.mockResolvedValueOnce({ state: "purged" });
  await replaceOlder();
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenLastCalledWith("That memory is already gone."),
  );
  expect(screen.queryByText("That memory is already gone.")).toBeNull();
  h.api.getKnowledge.mockRejectedValueOnce(failure(500));
  await replaceOlder();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t read the memory to replace."),
  );
  expect(screen.queryByText("Couldn’t read the memory to replace.")).toBeNull();
  expect(isOn(/^Replace/)).toBe("false");
  press("Remember");
  await told("success", "Memory saved.");
  expect(h.api.updateKnowledge).not.toHaveBeenCalled();
});

it("other_kinds_of_memory_stay_under_more_options", async () => {
  await remember("I like tea");
  expect(screen.queryByText(/^Replace/)).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "What should nohmi remember?" }), {
    target: { value: " " },
  });
  expect(button("Remember")).toHaveProperty("disabled", true);
  press("More options");
  expect(button(/^Memory type, /)).toBeTruthy();
  expect(button(/^Workspace, /)).toBeTruthy();
});

/** The words of the menu that holding a row opens, in order. */
function held(row: HTMLElement) {
  fireEvent.contextMenu(row);
  const menu = screen.getByRole("dialog");
  return within(menu)
    .getAllByRole("button")
    .map((item) => item.textContent)
    .filter(Boolean);
}

it("a_held_memory_is_confirmed_against_its_newest_revision", async () => {
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "214 things nohmi knows about you" });
  press("People, 52 memories");
  await screen.findByRole("heading", { name: "People" });
  h.api.getKnowledge.mockResolvedValue(record({ revision: 9 }));
  expect(held(button(/^Sam is a friend/))).toEqual(["That’s right", "Correct it", "Move to Trash"]);
  press("That’s right");
  await told("success", "Memory confirmed.");
  expect(lastUpdate()).toMatchObject({ action: "confirm", recordId: sam, expectedRevision: 9 });
  await waitFor(() => expect(h.api.getKnowledgeOverview).toHaveBeenCalledTimes(2));
});

it("a_held_memory_opens_its_editor_or_goes_to_trash_after_asking", async () => {
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "214 things nohmi knows about you" });
  press("Health notes");
  await screen.findByText("1 memory");
  // The person already said this one, so there is nothing to confirm.
  expect(held(button("Allergic to peanuts"))).toEqual(["Correct it", "Move to Trash"]);
  press("Move to Trash");
  await waitFor(() => expect(h.alerts).toHaveLength(1));
  expect(h.api.updateKnowledge).not.toHaveBeenCalled();
  await act(async () => h.alerts[0]?.buttons.find(({ text }) => text !== "Cancel")?.onPress?.());
  await told("success", "Moved to Trash.");
  expect(lastUpdate()).toMatchObject({ action: "trash", expectedRevision: 3 });
  fireEvent.contextMenu(button("Allergic to peanuts"));
  press("Correct it");
  expect(await screen.findByRole("textbox", { name: /remember|Memory/i })).toBeTruthy();
});

it("a_held_memory_that_changed_or_is_gone_says_so", async () => {
  render(<MemoryScreen />);
  await screen.findByRole("heading", { name: "214 things nohmi knows about you" });
  press("People, 52 memories");
  await screen.findByRole("heading", { name: "People" });
  const confirmIt = () => {
    fireEvent.contextMenu(button(/^Sam is a friend/));
    press("That’s right");
  };
  h.api.updateKnowledge.mockRejectedValueOnce(failure(409));
  confirmIt();
  await told("error", "This memory changed. Look at it again before trying.");
  h.api.getKnowledge.mockResolvedValueOnce(record({ trashedAt: "2026-11-14T15:00:00.000Z" }));
  confirmIt();
  await waitFor(() => expect(h.toast.info).toHaveBeenCalledWith("That memory is already gone."));
  h.api.getKnowledge.mockRejectedValueOnce(new Error("offline"));
  confirmIt();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t read this memory. Try again."),
  );
  expect(h.api.updateKnowledge).toHaveBeenCalledOnce();
});
