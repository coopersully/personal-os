// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { awayZone, useRereadInZone, useShownTimeZone } from "./shown-zone";

const h = vi.hoisted(() => ({
  platform: { OS: "ios" },
  user: { planningTimezone: "America/New_York" },
}));
vi.mock("react-native", () => ({ Platform: h.platform }));
vi.mock("../auth/context", () => ({ useAuth: () => ({ state: { user: h.user } }) }));

const phoneIn = (timeZone: string) =>
  vi
    .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
    .mockReturnValue({ timeZone } as Intl.ResolvedDateTimeFormatOptions);
const zones = () => [
  awayZone(h.user.planningTimezone),
  renderHook(useShownTimeZone).result.current,
];
beforeEach(() => {
  h.platform.OS = "ios";
  vi.restoreAllMocks();
});

it("follows the phone's clock while away and the saved one at home", () => {
  phoneIn("America/Chicago");
  expect(zones()).toEqual(["America/Chicago", "America/Chicago"]);
  phoneIn("America/Detroit");
  expect(zones()).toEqual([undefined, "America/New_York"]);
});

it("keeps the saved zone in the browser", () => {
  h.platform.OS = "web";
  phoneIn("America/Chicago");
  expect(zones()).toEqual([undefined, "America/New_York"]);
});

it("rereads at once when the answer on screen was for another zone, and only then", () => {
  phoneIn("America/New_York");
  const reread = vi.fn();
  const view = renderHook(({ answered }) => useRereadInZone(answered, reread), {
    initialProps: { answered: undefined as string | undefined },
  });
  view.rerender({ answered: "America/New_York" });
  expect(reread).not.toHaveBeenCalled();
  phoneIn("America/Chicago");
  view.rerender({ answered: "America/New_York" });
  // A server that ignores the zone is asked once, not forever.
  view.rerender({ answered: "America/New_York" });
  expect(reread).toHaveBeenCalledOnce();
  view.rerender({ answered: "America/Chicago" });
  expect(reread).toHaveBeenCalledOnce();
});
