import { expect, it } from "vitest";
import { askInboxView, takeInboxView } from "./inbox-visit";

it("hands a view to the inbox once", () => {
  expect(takeInboxView()).toBeUndefined();
  askInboxView("updates:receipt");
  expect(takeInboxView()).toBe("updates:receipt");
  expect(takeInboxView()).toBeUndefined();
});
