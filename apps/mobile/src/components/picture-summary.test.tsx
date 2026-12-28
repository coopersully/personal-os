// @vitest-environment jsdom
/** A summary over a page that opens on a drawing. */
import { act, cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { HeaderPage } from "./header-page";
import { picturePalette } from "./picture-palette";
import { PictureScreen } from "./picture-screen";
import { onSky, type SummaryWords, usePictureSummary } from "./picture-summary";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  header: undefined as HeaderPage | undefined,
  held: undefined as boolean | undefined,
  scroll: undefined as ((event: unknown) => void) | undefined,
  problem: undefined as ((shown: boolean) => void) | undefined,
}));
vi.mock("expo-router", () => ({ Stack: { Screen: () => null }, useFocusEffect: () => {} }));
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: { OS: "ios" },
}));
vi.mock("react-native-svg", () => import("../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../features/auth/context", () => ({ useAuth: () => ({ state: { user: { id: "a" } } }) }));
vi.mock("./icons", () => ({ Icon: () => null }));
vi.mock("./summary-backdrop", () => ({ SummaryBackdrop: () => null }));
vi.mock("./header-page", () => ({
  useWorkspaceHeader: (page: HeaderPage) => {
    h.header = page;
  },
}));
vi.mock("./screen", () => ({
  Screen: ({
    children,
    held,
    onScroll,
  }: PropsWithChildren<{ held?: boolean; onScroll?: typeof h.scroll }>) => {
    h.held = held;
    h.scroll = onScroll;
    return <main>{children}</main>;
  },
}));
vi.mock("./feedback-places", () => ({
  PageProblems: ({ onChange }: { onChange?: (shown: boolean) => void }) => {
    h.problem = onChange;
    return null;
  },
}));

const words: SummaryWords = {
  id: "2026-12-09",
  title: "3 left today",
  line: "Next is the report.",
  time: "9:41 AM",
  action: { label: "Open task", onPress: () => {} },
};
function Page({ words }: { words: SummaryWords | null }) {
  const summary = usePictureSummary({
    workspace: "tasks",
    words,
    menu: [{ id: "arrange", label: "Arrange", icon: "views", onPress: () => {} }],
  });
  return (
    <PictureScreen
      summary={summary}
      picture={{
        palette: picturePalette.fog,
        title: "To-do",
        detail: summary.words ? undefined : "On the sky",
        art: null,
        artHeight: 210,
      }}
    >
      <p>Rows</p>
    </PictureScreen>
  );
}
const show = async (value: SummaryWords | null) => {
  render(<Page words={value} />);
  await act(async () => {});
};
const summary = () => screen.queryByText("3 left today");
const menu = () => h.header?.menu?.map(({ label }) => label);
afterEach(cleanup);

it("holds the page still under the summary, whose page keeps its own name", async () => {
  await show(words);
  expect(summary()).toBeVisible();
  expect(screen.getByRole("heading", { name: "To-do" })).toBeVisible();
  expect(screen.getByText("Next is the report.")).toBeVisible();
  expect(h.held).toBe(true);
  act(() => h.header?.close?.onPress());
  expect(summary()).toBeNull();
  expect(h.held).toBe(false);
  expect(h.header?.close).toBeUndefined();
  expect(menu()).toEqual(["Show summary", "Arrange"]);
});

it("never covers a problem the page has to show", async () => {
  await show(words);
  act(() => h.problem?.(true));
  expect(summary()).toBeNull();
  expect(screen.getByText("On the sky")).toBeVisible();
  expect(h.header?.menu?.[0]?.disabled).toBe(true);
  act(() => h.problem?.(false));
  expect(summary()).toBeVisible();
});

it("doesn't cover a page again that was scrolled in the meantime, until it is asked to", async () => {
  await show(words);
  act(() => h.problem?.(true));
  act(() => h.scroll?.({ nativeEvent: { contentOffset: { y: 300 } } }));
  act(() => h.problem?.(false));
  expect(summary()).toBeNull();
  act(() => h.header?.menu?.[0]?.onPress());
  expect(summary()).toBeVisible();
});

it("offers no summary while there is nothing to say", async () => {
  await show(null);
  expect(summary()).toBeNull();
  expect(menu()).toEqual(["Arrange"]);
});

it("reads as sentences when the words are on the sky", () => {
  expect(onSky("Nothing else today", "Enjoy it.")).toBe("Nothing else today. Enjoy it.");
  expect(onSky("Is this one dinner or two?")).toBe("Is this one dinner or two?");
});
