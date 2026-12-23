import { ApiClientError } from "@personal-os/api-client";
import { expect, it } from "vitest";
import { decisionSourceFailure, sourceSettled } from "./source-feedback";

const forbidden = new ApiClientError({ code: "forbidden", message: "Forbidden", status: 403 });
const busy = new ApiClientError({ code: "unavailable", message: "Busy", status: 503 });
const source = (workspace: "calendar" | "tasks" | "finances", error: unknown = null, at = 1) => ({
  workspace,
  isError: error !== null,
  error,
  errorUpdatedAt: error ? at : 0,
});

it("names failed and denied decision sources apart and retries only the failed ones", () => {
  expect(decisionSourceFailure([source("calendar"), source("tasks")])).toEqual({
    announced: false,
    message: "",
    signature: "",
    retryable: [],
  });
  expect(
    decisionSourceFailure([source("calendar", busy, 5), source("tasks", new Error("offline"), 6)]),
  ).toEqual({
    announced: false,
    message: "Couldn’t load calendar and tasks decisions.",
    signature: "calendar:5 tasks:6",
    retryable: ["calendar", "tasks"],
  });
  expect(
    decisionSourceFailure([source("finances", forbidden, 7), source("tasks", busy, 8)]),
  ).toEqual({
    announced: false,
    message:
      "Couldn’t load tasks decisions. This account doesn’t have access to finances decisions.",
    signature: "finances:7 tasks:8",
    retryable: ["tasks"],
  });
});

it("settles a denied source so the other workspaces can still show an empty queue", () => {
  expect(sourceSettled({ isSuccess: false, error: forbidden })).toBe(true);
  expect(sourceSettled({ isSuccess: false, error: busy })).toBe(false);
  expect(sourceSettled({ isSuccess: true, error: null })).toBe(true);
});
