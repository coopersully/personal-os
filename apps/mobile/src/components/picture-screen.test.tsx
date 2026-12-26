// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HeaderHeight } from "./header-height";
import { HeaderRoom } from "./header-room";
import { picturePalette } from "./picture-palette";
import { PictureScreen } from "./picture-screen";
import { WorkspaceHeaderInset } from "./workspace-header-inset";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type Options = { headerBackground?: () => ReactNode; headerStyle?: { backgroundColor: string } };
const h = vi.hoisted(() => ({
  platform: { OS: "ios" },
  options: null as unknown,
  page: {} as Record<string, unknown>,
}));
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: h.platform,
}));
vi.mock("expo-router", () => ({
  Stack: {
    Screen: ({ options }: { options: unknown }) => {
      h.options = options;
      return null;
    },
  },
  useFocusEffect: () => {},
}));
vi.mock("./summary-overlay", () => ({ SummaryOverlay: () => null }));
vi.mock("./screen", () => ({
  Screen: ({ children, ...props }: PropsWithChildren<Record<string, unknown>>) => {
    h.page = props;
    return <main>{children}</main>;
  },
}));
vi.mock("./picture", () => ({
  pictureOverlap: 26,
  pictureWidth: 390,
  summaryArtHeight: 200,
  Picture: ({ inset }: { inset: number }) => <p>{`drawing below ${inset}`}</p>,
}));
vi.mock("./page-bar-backdrop", () => ({
  PageBarBackdrop: ({ color }: { color: string }) => <i data-testid="blur">{color}</i>,
}));
const palette = picturePalette.payday;
const payday = <PictureScreen picture={{ palette } as never}>Bills</PictureScreen>;
const options = () => h.options as Options;
const blur = () => {
  const { container, unmount } = render(
    <HeaderHeight value={116}>{options().headerBackground?.()}</HeaderHeight>,
  );
  const color = container.textContent;
  unmount();
  return color;
};
const scrollTo = (y: number) =>
  act(() =>
    (h.page.onScroll as (event: unknown) => void)({ nativeEvent: { contentOffset: { y } } }),
  );

beforeEach(() => {
  h.platform.OS = "ios";
  h.options = null;
});
afterEach(cleanup);

it("draws behind iPhone's bar, which blurs the drawing in its own color once it scrolls", () => {
  render(<HeaderRoom value={116}>{payday}</HeaderRoom>);
  expect(screen.getByText("drawing below 116")).toBeVisible();
  expect(h.page.underHeader).toBe(true);
  // Never a flat block of color over the drawing.
  expect(options().headerStyle).toBeUndefined();
  expect(blur()).toBe("");
  scrollTo(40);
  expect(blur()).toBe(palette.top);
});

it("keeps Android's bar in the drawing's color, since nothing passes behind it", () => {
  h.platform.OS = "android";
  render(payday);
  expect(options().headerStyle).toEqual({ backgroundColor: palette.top });
});

it("leaves the bar alone inside a workspace, which draws its own", () => {
  render(<WorkspaceHeaderInset value={109}>{payday}</WorkspaceHeaderInset>);
  expect(screen.getByText("drawing below 109")).toBeVisible();
  expect(options()?.headerBackground).toBeUndefined();
});
