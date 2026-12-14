// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { tourTitles, WorkspaceTour } from "./workspace-tour";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  View: ({ children, accessibilityLabel }: PropsWithChildren<{ accessibilityLabel?: string }>) =>
    accessibilityLabel ? <img alt={accessibilityLabel} /> : <div>{children}</div>,
}));
vi.mock("react-native-reanimated", async () => ({
  default: { View: (await import("../../../test/native")).View },
  useReducedMotion: () => true,
}));
vi.mock("../../components/action-toast", () => ({ actionToast: () => ({}) }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("./context", () => ({ useOptionalAuth: () => null }));
afterEach(cleanup);

it("previews every workspace before bringing the same day together in Today", () => {
  expect(tourTitles).toEqual([
    "Meet nohmi",
    "Tasks",
    "Calendar",
    "Mail",
    "Finances",
    "Today at a glance",
  ]);
  const view = render(<WorkspaceTour page={0} />);
  for (const [page, description] of [
    /My agent replies/,
    /Picnic prep gains/,
    /Saturday’s agenda/,
    /Maya’s inbox/,
    /Finance review backlog/,
    /Today brings/,
  ].entries()) {
    view.rerender(<WorkspaceTour page={page} />);
    expect(screen.getByRole("img", { name: description })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Replay example" })).toBeNull();
  }
});
