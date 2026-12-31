// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MobileDataProvider } from "../tasks/data";
import { useFitHeight } from "./fit-height.web";
import { LastPageBanner, lastPagePicture } from "./home-picture";
import { CollectionsPage, PagesPage, RecentPage } from "./list-pages";
import { NoteMap } from "./map";
import { line, notePage, notesServer, refused, uuid } from "./notes.test-support";
import { RecordCard } from "./record-block";
import { setNoteSearch } from "./search";
import { NoteSearchResults } from "./search-results";
import { TreeRow } from "./tree";

const h = vi.hoisted(() => ({
  server: undefined as unknown as ReturnType<typeof import("./notes.test-support").notesServer>,
  user: "",
  width: 390,
  pictures: false,
  titled: true,
  sidebar: true,
  open: vi.fn(),
  push: vi.fn(),
  make: vi.fn(),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  const { useEffect } = await import("react");
  return {
    ...native,
    useWindowDimensions: () => ({ width: h.width, height: 844, fontScale: 1, scale: 3 }),
    // Says how wide it is, as a laid out page does.
    View: ({ onLayout, ...props }: { onLayout?: (event: object) => void }) => {
      useEffect(() => onLayout?.({ nativeEvent: { layout: { width: h.width } } }), []);
      return <native.View {...props} />;
    },
  };
});
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ bottom: 20, top: 0 }),
}));
vi.mock("expo-glass-effect", () => ({
  isLiquidGlassAvailable: () => false,
  GlassView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/dropdown", async () => ({
  ...(await import("../../../test/dropdown")),
  DropdownSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/picture-screen", () => ({
  get hasPictures() {
    return h.pictures;
  },
  PictureScreen: ({ picture, children }: PropsWithChildren<{ picture: { title: string } }>) => (
    <main>
      <h1>{picture.title}</h1>
      {children}
    </main>
  ),
}));
vi.mock("../../components/shell-title", () => ({
  useShellTitle: () => h.titled,
  useShellSidebar: () => h.sidebar,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/header-page", () => ({ useWorkspaceHeader: () => {} }));
vi.mock("../auth/context", () => {
  const session = { api: () => h.server.api, epoch: () => 1 };
  return {
    useOptionalAuth: () => null,
    useAuth: () => ({
      session,
      state: { status: "signedIn", user: { id: h.user, planningTimezone: "UTC" } },
    }),
  };
});
vi.mock("expo-router", () => ({
  router: { push: h.push, back: vi.fn(), replace: vi.fn() },
  useNavigation: () => ({}),
  useLocalSearchParams: () => ({}),
  useUnstableGlobalHref: () => "/notes",
  useFocusEffect: () => {},
}));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("./copy-text", () => ({ copyText: vi.fn() }));
vi.mock("./open", async (real) => ({
  ...(await real<object>()),
  openNote: h.open,
  newNote: h.make,
}));

let owner = 0;
const show = (node: ReactNode) => render(<MobileDataProvider>{node}</MobileDataProvider>);
const press = (name: string | RegExp) =>
  act(async () => void fireEvent.click(await screen.findByRole("button", { name })));
beforeEach(() => {
  vi.clearAllMocks();
  owner += 1;
  Object.assign(h, { width: 390, pictures: false, titled: true, sidebar: true });
  h.user = `home-${owner}`;
  h.server = notesServer();
});
afterEach(() => {
  cleanup();
  setNoteSearch("");
});

const paper = (n: number, title: string) => ({
  id: uuid(n),
  title,
  kind: "page" as const,
  icon: null,
  color: null,
  lines: [
    { width: 0.4, heading: true },
    { width: 0.9, heading: false },
    { width: 0.5, heading: true },
  ],
});
const last = {
  title: "Pick up Lisbon where you left off",
  detail: "You stopped at “Pack light”",
  page: paper(1, "Lisbon"),
  linked: [paper(2, "Books"), paper(3, "Food")],
};

it("draws the last page with what it leads to, at every width", async () => {
  for (const width of [390, 700, 1000, 1300]) {
    h.width = width;
    const view = show(
      <LastPageBanner last={{ ...last, detail: width > 700 ? last.detail : "" }} />,
    );
    expect(screen.getByRole("heading")).toHaveTextContent("Pick up Lisbon");
    await press("Open");
    expect(h.open).toHaveBeenLastCalledWith(uuid(1));
    fireEvent.click(screen.getByText("Books"));
    expect(h.open).toHaveBeenLastCalledWith(uuid(2));
    view.unmount();
  }
  show(<LastPageBanner last={undefined} />);
  expect(screen.queryByRole("heading")).toBeNull();
});

it("opens each sheet of the picture on iPhone", () => {
  expect(lastPagePicture(undefined)).toMatchObject({ title: "Loading notes", waiting: true });
  const spots = lastPagePicture(last).spots?.(390) ?? [];
  expect(spots.map(({ label }) => label)).toEqual(["Open Lisbon", "Open Books", "Open Food"]);
  spots[2]?.onPress();
  expect(h.open).toHaveBeenCalledWith(uuid(3));
});

const days = () => {
  const at = (day: number) => ({ updatedAt: `2026-12-${day}T12:00:00.000Z` });
  h.server.add(notePage(1, { title: "Lisbon", ...at(24), blocks: [line("a", "Pack")] }));
  h.server.add(notePage(2, { title: "Books", ...at(20), pinnedAt: "2026-12-20T12:00:00.000Z" }));
  h.server.add(notePage(3, { title: "Food", updatedAt: "2026-01-10T12:00:00.000Z" }));
};
it("sets the days side by side in a wide window, and brings more when asked", async () => {
  days();
  h.width = 1300;
  h.server.api.listNotes.mockImplementation(async (query) => ({
    pages: [...h.server.pages.values()].slice(0, Number(query.limit) > 100 ? 3 : 2),
    nextOffset: Number(query.limit) > 100 ? null : 2,
  }));
  show(<RecentPage />);
  expect(await screen.findByRole("heading", { name: /Lisbon/ })).toBeVisible();
  // The sidebar has the pinned pages.
  expect(screen.queryByText("Pinned")).toBeNull();
  await press("Show more");
  expect(h.server.api.listNotes.mock.calls.length).toBeGreaterThan(1);
});

it("keeps the pinned pages and the menu in the page when there is no sidebar", async () => {
  days();
  h.sidebar = false;
  const view = show(<RecentPage />);
  expect(await screen.findByText("Pinned")).toBeVisible();
  await press("Notes actions");
  await press("Trash");
  expect(h.push).toHaveBeenCalledWith("/notes/trash");
  view.unmount();
  h.pictures = true;
  h.titled = false;
  show(<RecentPage />);
  expect(await screen.findByRole("heading", { name: /Lisbon/ })).toBeVisible();
});

const asked = (id: string, kind: "group" | "merge", text: string) => ({
  id,
  kind,
  state: "waiting" as const,
  pages: [
    { id: uuid(1), title: "Lisbon trip" },
    { id: uuid(2), title: "Books" },
  ],
  text,
  reason: "Both plan April.",
  at: "2026-12-24T03:35:00.000Z",
});

it("asks what the agent asks, and carries out the answer and its Undo", async () => {
  days();
  h.server.upkeep.questions.push(
    asked("q1", "group", "Put these 2 pages in “Spring”?"),
    asked("q2", "merge", "Combine “Books” into “Lisbon trip”?"),
  );
  show(<RecentPage />);
  expect(await screen.findByText("Put these 2 pages in “Spring”?")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Decisions" })).toBeVisible();
  await press("Put together: Put these 2 pages in “Spring”?");
  expect(h.server.api.answerNoteUpkeep).toHaveBeenCalledWith("q1", true);
  await press("Keep both: Combine “Books” into “Lisbon trip”?");
  await waitFor(() => expect(h.server.api.answerNoteUpkeep).toHaveBeenLastCalledWith("q2", false));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Decisions" })).toBeNull());
});

it("lists what the agent tidied in one folded line, each with Undo", async () => {
  days();
  h.server.upkeep.done.push(
    {
      ...asked("d1", "merge", "Combine?"),
      state: "done" as const,
      kind: "title" as const,
      text: "Named it “Lisbon trip”",
    },
    { ...asked("d2", "group", "Put these 2 pages in “Spring”?"), state: "done" as const },
    { ...asked("d3", "merge", "Combine?"), state: "done" as const },
  );
  show(<RecentPage />);
  await press(/Tidied by your agent/);
  expect(await screen.findByText("Named it “Lisbon trip”")).toBeVisible();
  expect(screen.getByText(/Put these 2 pages in “Spring” ·/)).toBeVisible();
  expect(screen.getByText(/Combined with “Books” ·/)).toBeVisible();
  await press("Undo: Named it “Lisbon trip”");
  expect(h.server.api.undoNoteUpkeep).toHaveBeenCalledWith("d1");
  await waitFor(() => expect(screen.queryByText("Named it “Lisbon trip”")).toBeNull());
});

it("shows twenty of what was tidied, and the rest when asked", async () => {
  days();
  for (let n = 1; n <= 21; n += 1)
    h.server.upkeep.done.push({
      ...asked(`t${n}`, "merge", "Combine?"),
      state: "done" as const,
      kind: "title" as const,
      text: `Named ${n}`,
    });
  show(<RecentPage />);
  await press(/Tidied by your agent/);
  expect(await screen.findByText("Named 20")).toBeVisible();
  expect(screen.queryByText("Named 21")).toBeNull();
  await press("Show more");
  expect(screen.getByText("Named 21")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
});

it("says how to begin, and tries again when the list can't be read", async () => {
  h.sidebar = false;
  let view = show(<RecentPage />);
  expect(await screen.findByText("No notes yet")).toBeVisible();
  await press("Notes actions");
  await press("New collection");
  expect(h.make).toHaveBeenCalledWith({ kind: "collection" });
  view.unmount();
  view = show(<PagesPage />);
  expect(await screen.findByText("No pages yet")).toBeVisible();
  view.unmount();
  h.user = "other";
  h.server.api.listNotes.mockRejectedValue(refused(400));
  view = show(<RecentPage />);
  await press("Retry loading");
  view.unmount();
  h.titled = false;
  h.server = notesServer();
  h.server.add(notePage(4, { kind: "collection", title: "Shelf" }));
  h.server.add(notePage(5, { kind: "collection", title: "Trips" }));
  h.server.add(notePage(6, { title: "Porto", parentId: uuid(5) }));
  h.server.add(notePage(7, { title: "Rome", parentId: uuid(5) }));
  h.user = "third";
  show(<CollectionsPage />);
  expect(await screen.findByText("Shelf")).toBeVisible();
  expect(screen.getByText(/2 pages inside/)).toBeVisible();
  expect(screen.getByText(/Empty collection/)).toBeVisible();
});

it("finds notes from the header, and says when there are none or it could not look", async () => {
  days();
  const opened = vi.fn();
  let view = show(<NoteSearchResults query="" onOpen={opened} />);
  fireEvent.click(await screen.findByText("Food"));
  expect(opened).toHaveBeenCalled();
  view.unmount();
  view = show(<NoteSearchResults query="zebra" onOpen={opened} />);
  expect(await screen.findByText("No notes match")).toBeVisible();
  view.unmount();
  h.server.api.listNotes.mockRejectedValue(refused(400));
  show(<NoteSearchResults query="lisbon" onOpen={opened} />);
  await press("Search again");
});

it("draws the pages around this one once it knows how wide it is", async () => {
  const around = [2, 3, 4, 5, 6].map((n) => notePage(n));
  h.width = 700;
  show(<NoteMap note={notePage(1)} linked={around.slice(0, 3)} leads={around.slice(3)} />);
  await press("Open Page 3");
  expect(h.open).toHaveBeenCalledWith(uuid(3), false);
});

it("gives a browser's field the height of its words", () => {
  const field = document.createElement("textarea");
  Object.defineProperty(field, "scrollHeight", { value: 66 });
  function Field({ text, on = field }: { text: string; on?: HTMLElement | null }) {
    useFitHeight({ current: on } as never, text);
    return null;
  }
  const view = render(<Field text="One" />);
  expect(field.style.height).toBe("66px");
  const row = document.createElement("div");
  row.style.minHeight = "44px";
  row.append(field);
  field.style.height = "";
  fireEvent(window, new Event("resize"));
  expect(field.style.height).toBe("66px");
  expect(row.style.minHeight).toBe("44px");
  view.rerender(<Field text="Two" on={null} />);
  field.style.height = "";
  fireEvent(window, new Event("resize"));
  expect(field.style.height).toBe("");
});

it("searches pages and collections by name, and says when there are none", async () => {
  days();
  h.server.add(notePage(4, { kind: "collection", title: "Shelf" }));
  setNoteSearch("food");
  let view = show(<PagesPage />);
  expect(await screen.findByText("Food")).toBeVisible();
  view.unmount();
  setNoteSearch("shelf");
  view = show(<CollectionsPage />);
  expect(await screen.findByText("Shelf")).toBeVisible();
  view.unmount();
  setNoteSearch("zebra");
  view = show(<PagesPage />);
  expect(await screen.findByText("No notes match")).toBeVisible();
  view.unmount();
  show(<CollectionsPage />);
  expect(await screen.findByText("No collections match")).toBeVisible();
});

it("folds pages under each other in the sidebar", async () => {
  h.server.add(notePage(1, { title: "Trips" }));
  h.server.add(notePage(2, { title: "Lisbon", parentId: uuid(1) }));
  const [trips] = (await h.server.api.listNotes({ parentId: "none" } as never)).pages;
  show(<TreeRow page={trips as never} size="sidebar" />);
  await press("Show pages in Trips");
  expect(await screen.findByRole("link", { name: "Lisbon" })).toBeVisible();
  await press("Fold pages in Trips");
  expect(screen.queryByRole("link", { name: "Lisbon" })).toBeNull();
});

it("opens a page's record in place, and says why another can't be opened", async () => {
  const reference = { kind: "page" as const, id: uuid(2) };
  const card = (record: object) => (
    <RecordCard reference={reference} record={{ ...reference, ...record } as never} />
  );
  const view = show(card({ state: "ok", title: "Books", detail: "Collection" }));
  await press("Open Books");
  expect(h.open).toHaveBeenCalledWith(uuid(2), false);
  view.unmount();
  show(
    <>
      {card({ state: "missing" })}
      {card({ state: "no_access" })}
    </>,
  );
  expect(screen.getByText("Page not found")).toBeVisible();
  expect(screen.getByText("You can’t open this")).toBeVisible();
});
