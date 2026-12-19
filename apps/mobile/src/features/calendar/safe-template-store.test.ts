import { afterEach, expect, it, vi } from "vitest";
import { readTemplate, writeTemplate } from "./safe-template-store";

const h = vi.hoisted(() => ({ values: new Map<string, string>(), fail: false }));
vi.mock("./template-storage", () => ({
  read: async (key: string) => h.values.get(key) ?? null,
  write: async (key: string, value: string) => {
    if (h.fail) throw new Error("storage unavailable");
    h.values.set(key, value);
  },
}));
afterEach(() => {
  h.values.clear();
  h.fail = false;
});
it("isolates safe templates by owner and strips all additional private properties", async () => {
  const candidate = {
    calendarId: "local",
    durationMinutes: 45,
    reminderMinutes: [10],
    title: "Secret",
    location: "Secret",
    notes: "Secret",
  };
  await writeTemplate("owner-a", candidate);
  expect(await readTemplate("owner-a")).toEqual({
    calendarId: "local",
    durationMinutes: 45,
    reminderMinutes: [10],
  });
  expect(await readTemplate("owner-b")).toBeNull();
  expect([...h.values.values()].join()).not.toContain("Secret");
});
it("exposes storage failure without destroying an earlier safe template", async () => {
  await writeTemplate("owner-a", { calendarId: "local", durationMinutes: 45, reminderMinutes: [] });
  h.fail = true;
  await expect(
    writeTemplate("owner-a", { calendarId: "other", durationMinutes: 60, reminderMinutes: [] }),
  ).rejects.toThrow("storage unavailable");
  expect(await readTemplate("owner-a")).toMatchObject({ calendarId: "local" });
});
