import { afterEach, expect, it, vi } from "vitest";
import {
  budgetPlanOptions,
  cashflowOptions,
  financeReferenceOptions,
  newRecordOptions,
  pictureOptions,
  taskBrowserOptions,
} from "./own-header";

const platform = vi.hoisted(() => ({ OS: "ios" }));
vi.mock("react-native", () => ({ Platform: platform }));
afterEach(() => {
  platform.OS = "ios";
});

const cases = [
  ["a new record", newRecordOptions, { kind: "project" }, true],
  ["a new record without params", newRecordOptions, undefined, true],
  ["a saved record", newRecordOptions, { id: "a" }, false],
  ["the budget being changed", budgetPlanOptions, { view: "edit" }, true],
  ["a new bucket", budgetPlanOptions, { view: "bucket" }, true],
  ["the buckets", budgetPlanOptions, { view: "buckets", month: "2026-12" }, true],
  ["a saved bucket", budgetPlanOptions, { view: "bucket", id: "a" }, false],
  ["the budget's history", budgetPlanOptions, { view: "history" }, false],
  [
    "a budget to review",
    financeReferenceOptions,
    { kind: "budget_plan", id: "a", versionId: "b" },
    true,
  ],
  [
    "a budget link without its version",
    financeReferenceOptions,
    { kind: "budget_plan", id: "a" },
    false,
  ],
  ["a review case", financeReferenceOptions, { kind: "review_case", id: "a" }, false],
  ["a new bill", cashflowOptions, { view: "add-bill" }, true],
  ["the bills", cashflowOptions, { view: "bills" }, false],
  ["a project", taskBrowserOptions, { projectId: "a" }, true],
  ["a project being arranged", taskBrowserOptions, { projectId: "a", arrange: "1" }, false],
  ["a list", taskBrowserOptions, { listId: "a" }, false],
  ["your week", pictureOptions, undefined, true],
] as const;

it.each(cases)("decides the bar of %s before it mounts", (_, options, params, own) => {
  const base = { title: "Title", presentation: "modal" };
  expect(options(base)({ route: { params } })).toEqual(
    own ? { ...base, headerShown: false } : base,
  );
  platform.OS = "web";
  expect(options(base)({ route: { params } })).toEqual(base);
});
