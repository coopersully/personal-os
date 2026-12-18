import { beforeEach, expect, it, vi } from "vitest";
import { leaveTo } from "./leave-to";

const h = vi.hoisted(() => ({ canGoBack: vi.fn(), back: vi.fn(), replace: vi.fn() }));
vi.mock("expo-router", () => ({ router: h }));

beforeEach(() => vi.clearAllMocks());

it("goes back when there is history", () => {
  h.canGoBack.mockReturnValue(true);
  leaveTo("/settings/rituals");
  expect(h.back).toHaveBeenCalledOnce();
  expect(h.replace).not.toHaveBeenCalled();
});

it("opens the parent when the screen is the first page", () => {
  h.canGoBack.mockReturnValue(false);
  leaveTo("/settings/rituals");
  expect(h.replace).toHaveBeenCalledWith("/settings/rituals");
  expect(h.back).not.toHaveBeenCalled();
});
