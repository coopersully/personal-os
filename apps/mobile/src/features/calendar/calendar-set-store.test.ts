import { afterEach, expect, it, vi } from "vitest";
import { readCalendarSets, saveCalendarSet, writeCalendarSets } from "./calendar-set-store";

const h = vi.hoisted(() => ({ values: new Map<string, string>() }));
vi.mock("./template-storage", () => ({
  read: async (key: string) => h.values.get(key) ?? null,
  write: async (key: string, value: string) => {
    h.values.set(key, value);
  },
}));
afterEach(() => h.values.clear());
it("isolates saved preferences and rejects invalid writes before changing them", async () => {
  await writeCalendarSets("owner-a", [{ name: "Work", selectedIds: ["a", "a"] }]);
  expect(await readCalendarSets("owner-a")).toEqual([{ name: "Work", selectedIds: ["a"] }]);
  expect(await readCalendarSets("owner-b")).toEqual([]);
  await expect(writeCalendarSets("owner-a", [{ name: "", selectedIds: [] }])).rejects.toThrow();
  await expect(
    writeCalendarSets("owner-a", [{ name: "Private diagnosis", selectedIds: [] }]),
  ).rejects.toThrow();
  expect(await readCalendarSets("owner-a")).toHaveLength(1);
});

it("merges concurrent early saves with unread existing labels", async () => {
  await writeCalendarSets("owner-a", [{ name: "Work", selectedIds: ["work"] }]);
  await Promise.all([
    saveCalendarSet("owner-a", { name: "Everyday", selectedIds: ["daily"] }),
    saveCalendarSet("owner-a", { name: "Focus", selectedIds: ["focus"] }),
  ]);
  expect((await readCalendarSets("owner-a")).map((set) => set.name)).toEqual([
    "Work",
    "Everyday",
    "Focus",
  ]);
});
it("refuses to overwrite unreadable preferences", async () => {
  h.values.set("calendar-sets-v1.owner-a", "broken");
  await expect(saveCalendarSet("owner-a", { name: "Everyday", selectedIds: [] })).rejects.toThrow();
  expect(h.values.get("calendar-sets-v1.owner-a")).toBe("broken");
});

it.each([
  ["something that isn’t a list", "{}"],
  ["more sets than there are names", JSON.stringify(Array(6).fill({ name: "Work" }))],
  ["a set that isn’t one", "[null]"],
])("refuses %s", async (_name, raw) => {
  h.values.set("calendar-sets-v1.owner-a", raw);
  await expect(readCalendarSets("owner-a")).rejects.toThrow("Invalid saved set");
});
