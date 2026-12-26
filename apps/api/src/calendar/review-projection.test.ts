import { projectCalendarWork } from "./review-projection.js";

describe("Calendar review projection", () => {
  it("projects no Calendar work when no sources were read", () => {
    expect(projectCalendarWork({ includePreview: false, results: {} })).toEqual([]);
  });
});
