import {
  mainTab,
  type NoteField,
  type NoteSummary,
  type NoteTab,
  type NoteView,
} from "@personal-os/domain";
import { expect, it, vi } from "vitest";
import { notePage } from "./notes.test-support";
import {
  addTab,
  byDay,
  changeTab,
  dateFields,
  filterWords,
  firstFilter,
  holdsWords,
  monthAfter,
  monthDays,
  newTab,
  removeTab,
  returnTab,
  tabsOf,
} from "./view-logic";

vi.mock("expo-router", () => ({ router: {} }));
vi.mock("../auth/context", () => ({ useAuth: vi.fn() }));
vi.mock("../../lib/use-date-in", () => ({ useDateIn: vi.fn() }));
vi.mock("../shell/leave-page", () => ({ leavePage: vi.fn() }));

const status: NoteField = {
  id: "s",
  name: "Status",
  type: "select",
  options: [
    { id: "a", name: "Open" },
    { id: "b", name: "Done" },
  ],
};
const day: NoteField = { id: "d", name: "Due", type: "date" };
const pages: NoteField = { id: "p", name: "Pages", type: "number" };
const names = (view: Partial<NoteView>) => tabsOf(view).map(({ name }) => name);

it("reads a view an older app kept, and one never kept, as one list", () => {
  expect(tabsOf(undefined)).toMatchObject([{ id: mainTab, name: "List", sortBy: "edited" }]);
  expect(tabsOf({ layout: "board", groupBy: "s" })).toMatchObject([
    { name: "Board", groupBy: "s", filters: [], dateBy: null },
  ]);
});

it("adds, changes and removes views without losing the others", () => {
  const board = newTab("board");
  const two = addTab(undefined, board);
  expect(names(two)).toEqual(["List", "Board"]);
  // A name nobody gave follows the layout. One somebody gave stays.
  const table = changeTab(two, board.id, { layout: "table" });
  expect(names(table)).toEqual(["List", "Table"]);
  const named = changeTab(table, board.id, { name: "Everything" });
  expect(names(changeTab(named, board.id, { layout: "shelf" }))).toEqual(["List", "Everything"]);
  expect(names(changeTab(two, mainTab, { layout: "calendar" }))).toEqual(["Calendar", "Board"]);
  const first = changeTab(two, mainTab, { name: "All" });
  expect(first).toMatchObject({ name: "All", layout: "list" });
  expect(names(changeTab(first, mainTab, { layout: "table" }))).toEqual(["All", "Board"]);
  expect(names(removeTab(two, board.id))).toEqual(["List"]);
  // The next one takes the first one's place, name and all.
  const left = removeTab(named, mainTab);
  expect(tabsOf(left)).toMatchObject([{ id: mainTab, name: "Everything", layout: "table" }]);
  expect(left.tabs).toEqual([]);
  // A view that is gone changes the first one.
  expect(changeTab(undefined, "gone", { sortBy: "title" }).sortBy).toBe("title");
});

it("adds a view once, keeps the last one, and puts a removed one back in its place", () => {
  const [board, table] = [newTab("board"), newTab("table")];
  const three = addTab(addTab(undefined, board), table);
  expect(names(addTab(three, table))).toEqual(["List", "Board", "Table"]);
  expect(names(removeTab(undefined, mainTab))).toEqual(["List"]);
  const middle = returnTab(removeTab(three, board.id), board, 1, "");
  expect(names(middle)).toEqual(["List", "Board", "Table"]);
  // The first one takes its place back from the one that stood in for it, which keeps its id.
  const first = tabsOf(three)[0] as NoteTab;
  const back = returnTab(removeTab(three, mainTab), first, 0, board.id);
  expect(tabsOf(back).map(({ id }) => id)).toEqual([mainTab, board.id, table.id]);
  expect(names(returnTab(back, first, 0, board.id))).toEqual(["List", "Board", "Table"]);
});

it("says what a filter asks", () => {
  const fields = [status, day, pages];
  const says = (filter: Parameters<typeof filterWords>[0]) => filterWords(filter, fields);
  expect(says({ field: "s", op: "none", value: ["a", "b"] })).toBe("Status is not Open or Done");
  expect(says({ field: "d", op: "in", value: "week" })).toBe("Due is this week");
  expect(says({ field: "d", op: "before", value: "2026-12-25" })).toBe(
    "Due is before Dec 25, 2026",
  );
  expect(says({ field: "p", op: "over", value: 1200 })).toBe("Pages is over 1,200");
  expect(says({ field: "title", op: "contains", value: "trip" })).toBe("Name has trip");
  expect(says({ field: "p", op: "empty" })).toBe("Pages is empty");
  expect(says({ field: "gone", op: "empty" })).toBe("");
});

it("starts a filter with its likeliest question", () => {
  expect(firstFilter(status)).toEqual({ field: "s", op: "any", value: ["a"] });
  expect(firstFilter({ ...status, options: [] })).toEqual({ field: "s", op: "filled" });
  expect(firstFilter(day)).toEqual({ field: "d", op: "in", value: "month" });
  expect(firstFilter({ ...day, type: "checkbox" })).toEqual({ field: "d", op: "yes" });
  expect(firstFilter(pages)).toBeNull();
});

it("lays out a month in whole weeks", () => {
  const december = monthDays("2026-12");
  expect([december[0], december.at(-1), december.length]).toEqual(["2026-11-29", "2027-01-02", 35]);
  // Saturday the first, 31 days: six weeks.
  expect(monthDays("2026-08")).toHaveLength(42);
  expect([monthAfter("2026-12", 1), monthAfter("2027-01", -1)]).toEqual(["2027-01", "2026-12"]);
  expect(monthAfter("2028-02", 1)).toBe("2028-03");
});

it("puts pages under their days, and finds them by what they say", () => {
  const some: NoteSummary[] = [
    notePage(1, { title: "One", properties: { d: "2026-12-25", s: "b" } }),
    notePage(2, { title: "Two", properties: { d: "2026-12-25" } }),
    notePage(3, { title: "Three" }),
  ];
  expect(byDay(some, "d", String).get("2026-12-25")).toHaveLength(2);
  expect(byDay(some, "created", (instant) => instant.slice(0, 4)).size).toBe(1);
  expect(dateFields([status, day]).map(({ id }) => id)).toEqual(["d", "created", "edited"]);
  expect(some.filter((page) => holdsWords(page, [status], "done ONE"))).toHaveLength(1);
});
