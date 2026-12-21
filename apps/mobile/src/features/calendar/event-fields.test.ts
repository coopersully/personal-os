import { expect, it } from "vitest";
import { parseEventReminderMinutes } from "./event-fields";

it("clears and validates local reminder lists without empty-entry coercion", () => {
  expect(parseEventReminderMinutes("")).toEqual([]);
  expect(parseEventReminderMinutes("10, 30, 10")).toEqual([10, 30]);
  for (const input of ["10,,20", "-1", "0.5", "40321", "1e2", "1,2,3,4,5,6,7,8,9,10,11"])
    expect(parseEventReminderMinutes(input)).toBeNull();
});
