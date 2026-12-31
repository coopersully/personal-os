// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Search from "../../app/search";
import { takeHeaderRequest } from "../../components/header-page";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type Group = {
  workspace: string;
  status: string;
  items: object[];
  more: boolean;
  partial?: boolean;
};
const h = vi.hoisted(() => ({
  user: { id: "owner" } as { id?: string; workspaces?: string[] },
  params: {} as { q?: string; page?: string },
  scope: [] as string[],
  workspaceApp: null as string | null,
  search: {
    groups: [] as Group[],
    searching: false,
    includeArchived: true,
    retry: vi.fn(),
  },
  archive: null as boolean | null,
  memories: undefined as unknown,
  memoryQuery: {} as { enabled?: boolean; queryFn?: () => unknown },
  searchKnowledge: vi.fn(),
  createTask: vi.fn(),
  trashTask: vi.fn(),
  run: vi.fn(),
  draft: { text: "", change: vi.fn() },
  offerLink: vi.fn(),
  router: { push: vi.fn(), back: vi.fn(), navigate: vi.fn(), replace: vi.fn() },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
}));
vi.mock("expo-router", () => ({
  router: { ...h.router, canGoBack: () => true },
  useLocalSearchParams: () => h.params,
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "f1000000-0000-4000-8000-000000000001" }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34 }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: typeof h.memoryQuery) => {
    h.memoryQuery = options;
    return { data: options.enabled ? h.memories : undefined };
  },
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../navigation/workspace-app", () => ({
  get workspaceApp() {
    return h.workspaceApp;
  },
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { user: h.user },
    session: { api: () => ({ searchKnowledge: h.searchKnowledge }), epoch: () => 1 },
  }),
}));
vi.mock("../manager/conversation-draft", () => ({
  managerDraft: {
    forOwner: () => ({ read: () => ({ text: h.draft.text }), change: h.draft.change }),
  },
}));
vi.mock("../tasks/data", () => ({
  useTaskApi: () => ({ createTask: h.createTask, trashTask: h.trashTask }),
  useTaskAction: () => ({ run: h.run }),
}));
vi.mock("../links/pending", () => ({ offerLink: h.offerLink }));
vi.mock("./data", async () => ({
  nameList: (await import("./failure")).nameList,
  searchWorkspaces: ["tasks", "mail", "finances", "calendar"],
  useWorkspaceSearch: (scope: string[], _query: string, archive: boolean | null) => {
    h.scope = scope;
    h.archive = archive;
    return h.search;
  },
}));

const result = (id: string, kind: string, title: string, preview = "") => ({
  id,
  kind,
  title,
  preview,
  href: "/web-only",
  state: null,
});
const group = (workspace: string, items: object[], more = false, status = "ready"): Group => ({
  workspace,
  status,
  items,
  more,
});
const memory = (id: string, key: string, text: string, sensitivity = "standard") => ({
  id,
  sensitivity,
  content: { kind: "preference", value: { subject: "owner", key, value: { value: text } } },
});
/** What Memory saves for one sentence: a fact titled by its first words. */
const sentence = (text: string) => ({
  subject: "owner",
  predicate: text,
  value: { type: "string", value: text },
});
const names = () =>
  screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  h.user = { id: "owner" };
  h.params = {};
  h.workspaceApp = null;
  Object.assign(h.search, { groups: [], searching: false, includeArchived: true });
  h.memories = undefined;
  h.draft.text = "";
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  takeHeaderRequest();
});

it("says what it can find, then closes", () => {
  render(<Search />);
  expect(
    screen.getByText("Find anything in Tasks, Mail, Finances, Calendar, Memory and Settings."),
  ).toBeVisible();
  expect(h.memoryQuery.enabled).toBe(false);
  press("Close");
  expect(h.router.back).toHaveBeenCalled();
});

it("says when a mail search looked only at subjects and people", () => {
  h.params = { q: "in" };
  const note = /Only email subjects and people were searched/;
  h.search.groups = [group("mail", [])];
  const view = render(<Search />);
  expect(screen.queryByText(note)).toBeNull();
  h.search.groups = [{ ...group("mail", []), partial: true }];
  view.rerender(<Search />);
  expect(screen.getByText(note)).toBeVisible();
});

it("puts the best match first, then what else is about it", () => {
  h.params = { q: "dinner" };
  h.search.groups = [
    group("tasks", [result("t1", "Task", "Book the dinner")], true),
    group("calendar", [result("e1", "Event", "Dinner with Dana")]),
    group("finances", [result("p1", "Transaction", "Corner Diner", "USD -42.00")]),
    group("mail", [result("m1", "Mailbox", " ")]),
  ];
  render(<Search />);
  expect(names().slice(0, 5)).toEqual([
    "Close",
    "Dinner with Dana",
    "Book the dinner",
    "Corner Diner, −$42",
    "Untitled mailbox",
  ]);
  expect(screen.getByText("Open")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Also about this" })).toBeVisible();
  expect(screen.getByText("There’s more. Keep typing to narrow it.")).toBeVisible();
  press("Dinner with Dana");
  expect(h.router.push).toHaveBeenLastCalledWith({
    pathname: "/calendar-event",
    params: { id: "e1" },
  });
  press("Untitled mailbox");
  expect(h.router.navigate).toHaveBeenLastCalledWith("/mail/mailboxes");
});

it("opens a conversation through the shared link reader", () => {
  const id = "f1000000-0000-4000-8000-0000000001a8";
  h.params = { q: "plans" };
  h.search.groups = [group("mail", [result(id, "Conversation", "Plans")])];
  render(<Search />);
  press("Plans");
  expect(h.offerLink).toHaveBeenCalledWith({ kind: "conversation", id });
});

it("finds memories, and keeps a private one's words off the page", async () => {
  h.params = { q: "tea" };
  h.memories = {
    items: [memory("k1", "Drinks", "Green tea"), memory("k2", "Health", "Secret", "sensitive")],
  };
  render(<Search />);
  await h.memoryQuery.queryFn?.();
  expect(h.searchKnowledge).toHaveBeenCalledWith({ text: "tea", limit: 5 });
  expect(screen.queryByText(/Secret/)).toBeNull();
  expect(screen.getByText("Drinks: Green tea")).toBeTruthy();
  press(/Private memory/);
  expect(h.router.push).toHaveBeenLastCalledWith({ pathname: "/memory", params: { id: "k2" } });
});

it("keeps a private sentence off the page, though its title repeats it", () => {
  h.params = { q: "tuesday" };
  const text = "Therapy is on Tuesday";
  h.memories = {
    items: [
      {
        id: "k3",
        sensitivity: "sensitive",
        content: { kind: "fact", value: sentence(text) },
      },
    ],
  };
  render(<Search />);
  expect(screen.queryByText(/Therapy/)).toBeNull();
  press("Private memory, Memory");
  expect(h.router.push).toHaveBeenLastCalledWith({ pathname: "/memory", params: { id: "k3" } });
});

it("says when a memory it finds has been replaced", () => {
  h.params = { q: "roommate" };
  h.memories = {
    items: [
      memory("k1", "Roommate", "Alex"),
      { ...memory("k2", "Roommate", "Sam"), status: "superseded" },
      { ...memory("k3", "Rent", "Secret", "sensitive"), status: "superseded" },
    ],
  };
  render(<Search />);
  expect(names().slice(1, 4)).toEqual([
    "Roommate: Alex, Memory",
    "Roommate: Sam, Memory · Replaced",
    "Rent, Private memory · Replaced",
  ]);
});

it("finds settings pages, after records that match as well", () => {
  h.params = { q: "notifications" };
  h.search.groups = [group("tasks", [result("t1", "Task", "Notifications")])];
  const view = render(<Search />);
  expect(names().slice(1, 3)).toEqual(["Notifications", "Notifications, Settings · App"]);
  press("Notifications, Settings · App");
  expect(h.router.push).toHaveBeenLastCalledWith("/settings/notifications");
  h.params = { q: "budgets" };
  h.search.groups = [];
  view.rerender(<Search key="keywords" />);
  press("Finances settings, Settings · Workspaces");
  expect(h.router.push).toHaveBeenLastCalledWith("/settings/finances");
  h.params = { q: "s" };
  view.rerender(<Search key="letter" />);
  expect(screen.queryByText(/^Settings ·/)).toBeNull();
});

it("offers a Finances account only its own settings", () => {
  h.user = { id: "owner", workspaces: ["finances"] };
  h.params = { q: "workspaces" };
  render(<Search />);
  expect(names().filter((name) => name?.includes("Settings ·"))).toEqual([
    "Finances settings, Settings · Workspaces",
  ]);
});

it("adds a task that can be undone", async () => {
  render(<Search />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: " Buy milk " } });
  press("Add task “Buy milk”");
  const [label, add, , , feedback, undo] = h.run.mock.calls[0] ?? [];
  expect(label).toBe("Adding the task…");
  await add();
  expect(h.createTask).toHaveBeenCalledWith(expect.objectContaining({ title: "Buy milk" }));
  expect(feedback()).toEqual({ message: "Added “Buy milk”" });
  await undo({ id: "t1", revision: 3 });
  expect(h.trashTask).toHaveBeenCalledWith("t1", { expectedRevision: 3 });
});

it("asks the agent without writing over a message already started", () => {
  h.params = { q: "rent" };
  render(<Search />);
  press("Ask about “rent”");
  expect(h.draft.change).toHaveBeenCalledWith("rent", null, []);
  expect(h.router.push).toHaveBeenLastCalledWith("/agent-chat");
  h.draft.text = "Started";
  press("Ask about “rent”");
  expect(h.draft.change).toHaveBeenCalledOnce();
});

it("hands the words to the page it was opened from", () => {
  h.params = { q: "milk", page: "Tasks" };
  render(<Search />);
  press("Show only “milk” in Tasks");
  expect(takeHeaderRequest()).toEqual({ filter: "milk" });
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  expect(takeHeaderRequest()).toEqual({ filter: "milk" });
  expect(h.router.back).toHaveBeenCalledTimes(2);
});

it("leaves Return alone when there is no page to filter", () => {
  h.params = { q: "milk" };
  render(<Search />);
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  expect(takeHeaderRequest()).toBeNull();
});

it("says when nothing matches, what failed, and whether the archive counts", () => {
  h.params = { q: "zebra" };
  h.search.groups = [group("tasks", []), group("mail", [], false, "failed")];
  const view = render(<Search />);
  expect(screen.getByText("No matches in Tasks.")).toBeVisible();
  press("Search Mail again");
  expect(h.search.retry).toHaveBeenCalled();
  press("Include archive");
  expect(h.archive).toBe(false);
  Object.assign(h.search, { searching: true });
  view.rerender(<Search key="again" />);
  expect(screen.getByRole("progressbar")).toBeVisible();
  expect(screen.queryByText(/No matches/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Search Mail again" })).toBeNull();
  expect(h.memoryQuery.enabled).toBe(false);
});

it("keeps a Finances account's search in Finances", () => {
  h.user = { id: "owner", workspaces: ["finances"] };
  h.params = { q: "rent" };
  h.memories = { items: [memory("k1", "Home", "Rent")] };
  h.search.groups = [group("finances", [])];
  render(<Search />);
  expect(h.scope).toEqual(["finances"]);
  expect(h.memoryQuery.enabled).toBe(false);
  expect(screen.queryByRole("heading", { name: "Do" })).toBeNull();
});

it("finds an app's own settings by the name it shows", () => {
  h.workspaceApp = "mail";
  h.params = { q: "settings" };
  render(<Search />);
  expect(screen.getByRole("button", { name: /^Settings/ })).toBeVisible();
});

it("promises only what the Notes app can find", () => {
  h.workspaceApp = "notes";
  h.params = {};
  render(<Search />);
  expect(screen.getByText("Type to filter your notes.")).toBeVisible();
});

it("stays inside an app that is one workspace", () => {
  h.workspaceApp = "mail";
  h.params = { q: "mail" };
  render(<Search />);
  expect(h.scope).toEqual(["mail"]);
  expect(h.memoryQuery.enabled).toBe(false);
  expect(screen.getByRole("button", { name: /^Settings/ })).toBeVisible();
  // Its own name goes without saying.
  expect(screen.queryByText(/Mail/)).toBeNull();
  expect(screen.queryByRole("button", { name: /Notifications|Add task/ })).toBeNull();
});
