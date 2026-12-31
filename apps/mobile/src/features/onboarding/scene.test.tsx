// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Foot, Scene, useScene } from "./scene";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type Layout = (event: { nativeEvent: { layout: { height: number } } }) => void;
const h = vi.hoisted(() => ({
  window: { width: 390, height: 844 },
  platform: { OS: "ios" },
  behavior: undefined as string | undefined,
  layout: undefined as unknown,
  chevron: "",
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: h.platform,
  useWindowDimensions: () => h.window,
  KeyboardAvoidingView: ({ children, behavior }: PropsWithChildren<{ behavior?: string }>) => {
    h.behavior = behavior;
    return <div>{children}</div>;
  },
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("sonner-native", () => ({ toast: vi.fn() }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/chevron", () => ({
  Chevron: ({ color }: { color: string }) => {
    h.chevron = color;
    return null;
  },
}));
vi.mock("../../components/keyboard-scroll-view", () => ({
  KeyboardScrollView: ({ children, onLayout }: PropsWithChildren<{ onLayout: Layout }>) => {
    h.layout = onLayout;
    return <div>{children}</div>;
  },
}));
beforeEach(() => {
  h.window = { width: 390, height: 844 };
  h.platform.OS = "ios";
});
afterEach(cleanup);

const bands = { mode: "pick", kept: ["mail", "tasks"] } as const;
let renders = 0;
let tell: ReturnType<typeof useScene>["settle"] = () => {};
function Page({ onBack }: { onBack: () => void }) {
  const scene = useScene();
  tell = scene.settle;
  renders += 1;
  return (
    <>
      <output>{`${scene.dark ? "graphite" : "sheet"} ${scene.wordsTop}`}</output>
      <Foot onBack={onBack}>
        <b>on</b>
      </Foot>
    </>
  );
}

it("lights the way back for the ground it is on, and settles once", () => {
  const back = vi.fn();
  render(
    <Scene page="name" at={2} total={4} bands={bands}>
      <Page onBack={back} />
    </Scene>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("graphite");
  expect(h.behavior).toBe("padding");
  const onGraphite = h.chevron;
  act(() => tell({ sheet: 300, words: 200 }));
  expect(screen.getByRole("status")).toHaveTextContent("sheet");
  expect(h.chevron).not.toBe(onGraphite);
  const before = renders;
  act(() => tell({ sheet: 300, words: 200 }));
  // The same page says the same thing, so nothing is drawn again.
  expect(renders).toBe(before);
  act(() => tell({ sheet: 300, words: 220 }));
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(back).toHaveBeenCalledOnce();
});

it("keeps the headers where they are while the keyboard takes room", () => {
  render(
    <Scene page="workspaces" at={3} total={4} bands={bands}>
      <Page onBack={() => {}} />
    </Scene>,
  );
  const size = (height: number) =>
    act(() => (h.layout as Layout)({ nativeEvent: { layout: { height } } }));
  const before = renders;
  size(300);
  expect(renders).toBe(before);
  size(700);
  expect(screen.getByText("on")).toBeVisible();
});

it("has a way out only in a replay, and one phone-sized stage in a big window", () => {
  h.platform.OS = "web";
  h.window = { width: 1280, height: 900 };
  const close = vi.fn();
  const view = render(
    <Scene page="name" at={2} total={4} bands={bands} close={close}>
      <Page onBack={() => {}} />
    </Scene>,
  );
  // The stage has no notch above it.
  expect(screen.getByRole("status")).toHaveTextContent("graphite 82");
  expect(h.behavior).toBeUndefined();
  fireEvent.click(screen.getByRole("button", { name: "Close setup" }));
  expect(close).toHaveBeenCalledOnce();
  view.rerender(
    <Scene page="name" at={2} total={4} bands={bands}>
      <Page onBack={() => {}} />
    </Scene>,
  );
  expect(screen.queryByRole("button", { name: "Close setup" })).toBeNull();
});
