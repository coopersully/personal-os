// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import { render, screen } from "@testing-library/react";
import {
  calendarDragGrabOffset,
  createRangeMinuteAtPointer,
  FatalState,
  startCalendarDrag,
  timelineMinuteAtPointer,
} from "./app";

const event = (values: Record<string, unknown> = {}) =>
  ({
    allDay: false,
    blocks: [],
    calendarId: "calendar",
    conferenceUrl: null,
    endsAt: "2026-09-07T11:00:00.000Z",
    id: "event",
    location: null,
    provider: "local",
    startsAt: "2026-09-07T10:00:00.000Z",
    title: "Planning",
    url: null,
    ...values,
  }) as never;

it("bounds pointer-derived quarter-hour positions", () => {
  const timeline = document.createElement("div");
  timeline.getBoundingClientRect = () => ({ height: 1152, top: Number.NaN }) as DOMRect;
  expect(timelineMinuteAtPointer({ clientY: Number.NaN }, timeline)).toBe(0);
  timeline.getBoundingClientRect = () => ({ height: 1152, top: 100 }) as DOMRect;
  expect(timelineMinuteAtPointer({ clientY: 676 }, timeline)).toBe(720);
  expect(createRangeMinuteAtPointer({ clientY: -100 }, timeline)).toBe(0);
  expect(calendarDragGrabOffset({ getData: () => "not-a-number" } as never, "missing")).toBe(0);
  expect(calendarDragGrabOffset({ getData: () => "-20" } as never, "missing")).toBe(0);
  expect(calendarDragGrabOffset({ getData: () => "25" } as never, "missing")).toBe(25);
});

it("records bounded drag metrics and reuses the stable grab offset", () => {
  const element = document.createElement("button");
  element.style.setProperty("--calendar-color", "#112233");
  element.getBoundingClientRect = () => ({ height: 60, left: 10, top: 20, width: 180 }) as DOMRect;
  const values = new Map<string, string>();
  const dataTransfer = {
    effectAllowed: "none",
    getData: (type: string) => values.get(type) ?? "",
    setData: (type: string, value: string) => values.set(type, value),
    setDragImage: () => {},
  };
  const setDragged = vi.fn();
  startCalendarDrag(
    {
      clientX: Number.NaN,
      clientY: Number.NaN,
      currentTarget: element,
      dataTransfer,
    } as never,
    event(),
    setDragged,
  );
  expect(calendarDragGrabOffset(dataTransfer as never, "event")).toBe(0);
  expect(setDragged).toHaveBeenCalledWith("event");
});

it.each([
  [403, "Access denied"],
  [404, "Page not found"],
  [503, "Back soon"],
  [500, "Server error"],
])("maps API status %s to its bounded error page", (status, title) => {
  render(
    <FatalState error={new ApiClientError({ code: "failure", message: "Failure", status })} />,
  );
  expect(screen.getByRole("heading", { name: title })).toBeVisible();
});
