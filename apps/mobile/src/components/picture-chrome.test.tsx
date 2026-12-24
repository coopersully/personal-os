// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PictureTone, usePictureScroll } from "./picture-chrome";
import { WorkspaceHeaderInset, WorkspaceHeroTone } from "./workspace-header-inset";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
const h = vi.hoisted(() => ({ bar: "", tone: vi.fn() }));
vi.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  Stack: {
    Screen: ({ options }: { options: { statusBarStyle: string } }) => {
      h.bar = options.statusBarStyle;
      return null;
    },
  },
}));

let scroll: ReturnType<typeof usePictureScroll>;
function Page({ dark }: { dark: boolean | null }) {
  scroll = usePictureScroll();
  return <PictureTone dark={dark} visible={scroll.visible} />;
}
const report = { current: h.tone };
const page = (dark: boolean | null) => (
  <WorkspaceHeaderInset.Provider value={100}>
    <WorkspaceHeroTone.Provider value={report}>
      <Page dark={dark} />
    </WorkspaceHeroTone.Provider>
  </WorkspaceHeaderInset.Provider>
);
const tone = () => h.tone.mock.calls.at(-1)?.[1];
beforeEach(() => h.tone.mockClear());
afterEach(cleanup);

it("follows the sky until it leaves the header, then the app", () => {
  const view = render(page(true));
  expect([tone(), h.bar]).toEqual(["dark", "light"]);
  act(() => scroll.onLayout({ nativeEvent: { layout: { height: 400 } } }));
  act(() => scroll.onScroll({ nativeEvent: { contentOffset: { y: 299 } } }));
  expect(tone()).toBe("dark");
  act(() => scroll.onScroll({ nativeEvent: { contentOffset: { y: 300 } } }));
  expect([tone(), h.bar]).toEqual([null, "dark"]);
  act(() => scroll.onScroll({ nativeEvent: { contentOffset: { y: 0 } } }));
  view.rerender(page(false));
  expect([tone(), h.bar]).toEqual(["light", "dark"]);
  view.rerender(page(null));
  expect([tone(), h.bar]).toEqual([null, "dark"]);
});

it("lets go of the header when the page leaves", () => {
  const view = render(page(true));
  view.unmount();
  expect(tone()).toBeNull();
});
