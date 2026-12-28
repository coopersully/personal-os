import { minuteToTimelinePixels } from "./calendar-timeline.js";

describe("calendar timeline scrolling", () => {
  it("converts minutes to the dense 48px-per-hour timeline scale", () => {
    expect(minuteToTimelinePixels(90)).toBe(72);
  });
});
