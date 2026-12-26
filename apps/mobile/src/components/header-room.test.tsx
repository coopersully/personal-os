// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { HeaderHeight } from "./header-height";
import { belowSystemHeader, HeaderRoom, useHeaderRoom } from "./header-room";
import { WorkspaceHeaderInset } from "./workspace-header-inset";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ platform: { OS: "ios" } }));
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: h.platform,
}));
vi.mock("./page-bar-backdrop", () => ({
  PageBarBackdrop: ({ edge, solidFrom }: { edge: string; solidFrom: number }) => (
    <i data-testid="backdrop">{`${edge} ${solidFrom}`}</i>
  ),
}));
afterEach(() => {
  cleanup();
  h.platform.OS = "ios";
});

function Page() {
  const room = useHeaderRoom();
  return <p>{`up ${-room.up.marginTop}, top ${room.top}`}</p>;
}
const layout = belowSystemHeader(({ name, children }: { name: string; children: ReactElement }) => (
  <section aria-label={name}>{children}</section>
));
const screenBelow = (height?: number) => (
  <HeaderHeight value={height}>{layout({ name: "Goal", children: <Page /> })}</HeaderHeight>
);

it("lets a scrolled page pass behind iPhone's bar, which adds the space on top itself", () => {
  const { rerender } = render(screenBelow(116));
  expect(screen.getByRole("region", { name: "Goal" })).toHaveTextContent("up 116, top 0");
  // A page with no system bar has nothing to reach under.
  rerender(screenBelow());
  expect(screen.getByText("up 0, top 0")).toBeVisible();
});

it("has the page add that space in a browser, where no system bar lies over it", () => {
  h.platform.OS = "web";
  const { rerender } = render(screenBelow(116));
  expect(screen.getByText("up 0, top 0")).toBeVisible();
  rerender(
    <HeaderRoom value={56}>
      <Page />
    </HeaderRoom>,
  );
  expect(screen.getByText("up 56, top 56")).toBeVisible();
});

it("leaves a page alone that already runs under the workspace header", () => {
  render(
    <HeaderRoom value={116}>
      <WorkspaceHeaderInset value={109}>
        <Page />
      </WorkspaceHeaderInset>
    </HeaderRoom>,
  );
  expect(screen.getByText("up 0, top 0")).toBeVisible();
});

it("blurs behind iPhone's bar, and only there", async () => {
  const { systemHeaderBackground } = await import("./header-backdrop");
  const bar = (height: number) => (
    <HeaderHeight value={height}>{systemHeaderBackground.headerBackground?.()}</HeaderHeight>
  );
  const { rerender } = render(bar(100));
  expect(screen.getByTestId("backdrop")).toHaveTextContent("top 0.2");
  // A page that hides the bar has no blur left behind.
  rerender(bar(0));
  expect(screen.queryByTestId("backdrop")).toBeNull();
  vi.resetModules();
  h.platform.OS = "android";
  expect((await import("./header-backdrop")).systemHeaderBackground).toEqual({});
});
