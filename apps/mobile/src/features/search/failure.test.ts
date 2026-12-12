import { expect, it } from "vitest";
import { searchFailureMessage } from "./failure";

const slot = (
  workspace: "tasks" | "mail" | "finances" | "calendar",
  answered = true,
  denied = false,
) => ({
  workspace,
  answered,
  denied,
});

it("names failed and denied workspaces apart, once per pass", () => {
  expect(searchFailureMessage([])).toBe("");
  expect(searchFailureMessage([slot("mail")])).toBe("Couldn’t search mail. Try again shortly.");
  expect(searchFailureMessage([slot("mail"), slot("calendar", false)])).toBe(
    "Couldn’t search mail and calendar. Check your connection and try again.",
  );
  // A workspace outside the account's access is not a transient failure: no retry advice.
  expect(searchFailureMessage([slot("finances", true, true)])).toBe(
    "This account doesn’t have access to search finances.",
  );
  expect(
    searchFailureMessage([
      slot("tasks", false),
      slot("mail", true, true),
      slot("finances", true, true),
    ]),
  ).toBe(
    "Couldn’t search tasks. Check your connection and try again. This account doesn’t have access to search mail and finances.",
  );
});
