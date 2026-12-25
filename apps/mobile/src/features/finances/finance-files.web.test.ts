// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { csvByteLimit } from "./csv-import";
import { pickCsv } from "./finance-files";

vi.mock("react-native", () => ({ Platform: { OS: "web" }, Share: {} }));
// The module's web build has no file chooser: picking there always answers "canceled".
vi.mock("expo-file-system", () => ({
  File: { pickFileAsync: async () => ({ result: null, canceled: true }) },
}));
afterEach(() => vi.restoreAllMocks());

/** Answers the browser's file chooser with a file, or by closing it. */
function answer(file: File | null) {
  return vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (
    this: HTMLInputElement,
  ) {
    if (file) Object.defineProperty(this, "files", { value: [file] });
    this.dispatchEvent(new Event(file ? "change" : "cancel"));
  });
}
const csv = (text: string) =>
  Object.assign(new File([text], "statement.csv", { type: "text/csv" }), {
    text: async () => text,
  });

it("reads a CSV chosen in the browser", async () => {
  const opened = answer(csv("Date,Amount\n2026-11-01,5"));
  const picked = pickCsv();
  // A browser opens its chooser only during the press itself.
  expect(opened).toHaveBeenCalledOnce();
  expect(await picked).toEqual({ name: "statement.csv", text: "Date,Amount\n2026-11-01,5" });
});

it("leaves the form as it was when the browser's chooser is closed", async () => {
  answer(null);
  expect(await pickCsv()).toBeNull();
});

it("never reads a file that is too large to import", async () => {
  const file = csv("Date,Amount");
  Object.defineProperty(file, "size", { value: csvByteLimit + 1 });
  answer(file);
  expect(await pickCsv()).toEqual({ name: "statement.csv", text: null });
});
