// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HeaderRoom } from "./header-room";
import { PictureTone, usePictureScroll } from "./picture-chrome";
import { picturePalette } from "./picture-palette";
import { WorkspaceHeaderInset, WorkspaceHeroTone } from "./workspace-header-inset";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native-svg", () => import("../../test/svg"));
vi.mock("react-native", () => import("../../test/native"));
const h = vi.hoisted(() => ({ bar: "", edge: "", tone: vi.fn() }));
vi.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  Stack: {
    Screen: ({
      options,
    }: {
      options: { statusBarStyle: string; scrollEdgeEffects: { top: string } };
    }) => {
      h.bar = options.statusBarStyle;
      h.edge = options.scrollEdgeEffects.top;
      return null;
    },
  },
}));

let scroll: ReturnType<typeof usePictureScroll>;
function Page({ dark }: { dark: boolean | null }) {
  scroll = usePictureScroll();
  const palette = dark === null ? null : dark ? picturePalette.okay : picturePalette.payday;
  return <PictureTone palette={palette} scroll={scroll} />;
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
  expect(h.edge).toBe("hidden");
  act(() => scroll.onLayout({ nativeEvent: { layout: { height: 400 } } }));
  act(() => scroll.onScroll({ nativeEvent: { contentOffset: { y: 273 } } }));
  expect(h.tone.mock.calls.at(-1)?.slice(1)).toEqual(["dark", picturePalette.okay.top]);
  act(() => scroll.onScroll({ nativeEvent: { contentOffset: { y: 274 } } }));
  expect([tone(), h.bar]).toEqual([null, "dark"]);
  expect(h.edge).toBe("hidden");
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

it("hands iPhone's own bar back once the sky has left it", () => {
  render(
    <HeaderRoom value={100}>
      <Page dark />
    </HeaderRoom>,
  );
  act(() => scroll.onLayout({ nativeEvent: { layout: { height: 400 } } }));
  // The page passes under the bar, so the sky leaves it a bar's height before the top of the screen.
  act(() => scroll.onScroll({ nativeEvent: { contentOffset: { y: 260 } } }));
  expect(scroll.visible).toBe(true);
  act(() => scroll.onScroll({ nativeEvent: { contentOffset: { y: 280 } } }));
  expect(scroll.visible).toBe(false);
});
