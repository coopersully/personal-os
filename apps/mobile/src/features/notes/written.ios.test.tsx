// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { type BlockHost, BlockRow } from "./block-row";
import { line } from "./notes.test-support";
import { goToHeading } from "./outline";

const h = vi.hoisted(() => ({ layout: null as null | ((event: object) => void) }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    Platform: { OS: "ios", select: (by: { default?: unknown }) => by.default },
    View: (props: { onLayout?: (event: object) => void; children?: ReactNode }) => {
      if (props.onLayout) h.layout = props.onLayout;
      return <native.View {...(props as object)} />;
    },
    Text: ({ children, style }: { children?: ReactNode; style?: object }) => (
      <span style={{ ...style }}>{children}</span>
    ),
    // The iPhone's field takes its words as children, so they can have a look.
    TextInput: ({
      children,
      value,
      onChangeText,
    }: {
      children?: ReactNode;
      value?: string;
      onChangeText: (words: string) => void;
    }) => (
      <button
        type="button"
        data-testid="field"
        data-value={value}
        onClick={({ currentTarget }) => onChangeText(currentTarget.title)}
      >
        {children}
      </button>
    ),
  };
});
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-router", () => ({ router: {} }));
vi.mock("expo-crypto", () => ({ randomUUID: vi.fn() }));
vi.mock("../auth/context", () => ({ useAuth: vi.fn() }));
vi.mock("../../components/hold-menu", () => ({
  useHoldMenu: () => ({ props: {}, menu: null, held: false }),
}));
vi.mock("../../components/row-actions", () => ({ RowActions: () => null }));
vi.mock("../../components/action-toast", () => ({ actionToast: vi.fn() }));
vi.mock("../../components/motion", () => ({ Pop: () => null }));
vi.mock("./code-block", () => ({ CodeFoot: () => null, codeText: {} }));
vi.mock("./collection", () => ({ CollectionOnPage: () => null }));
vi.mock("./picture", () => ({ PictureBlock: () => null }));
vi.mock("./record-block", () => ({ RecordCard: () => null, isCollection: () => false }));
vi.mock("./table-block", () => ({ TableBlockView: () => null }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
afterEach(cleanup);

const tops = { current: new Map<string, number>() };
const row = (block: ReturnType<typeof line>, type?: BlockHost["type"]) => (
  <BlockRow
    block={block}
    pageId="p"
    number={undefined}
    folded={false}
    field
    caret={null}
    first={false}
    picked={null}
    example={undefined}
    records={undefined}
    readOnly={false}
    host={{ menu: () => [], type } as unknown as BlockHost}
    tops={tops}
  />
);

it("shows how words will look while they are written", () => {
  const view = render(row(line("a", "Keep it **slow**")));
  const field = screen.getByTestId("field");
  expect(field.textContent).toBe("Keep it **slow**");
  expect(screen.getByText("slow")).toHaveStyle({ fontWeight: "700" });
  expect(screen.getAllByText("**")[0]).not.toHaveStyle({ fontWeight: "700" });
  // Code is written as it is.
  view.rerender(row(line("a", "a ** b", { type: "code", language: "js" })));
  expect(screen.getByTestId("field")).toHaveAttribute("data-value", "a ** b");
});

it("shows a full line as it was when more is typed", () => {
  const type = vi.fn();
  render(row(line("a", "x"), type));
  const field = screen.getByTestId("field");
  const write = (words: string) => {
    screen.getByTestId("field").title = words;
    fireEvent.click(screen.getByTestId("field"));
  };
  write("xy");
  expect(screen.getByTestId("field")).toBe(field);
  // More than a line holds. The field is made again, with the words that were kept.
  write("x".repeat(20_001));
  expect(type).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId("field")).not.toBe(field);
  expect(screen.getByTestId("field").textContent).toBe("x");
});

it("goes to a heading where it is now", () => {
  render(row(line("h", "Where to stay", { type: "heading", level: 2 })));
  h.layout?.({ nativeEvent: { layout: { y: 640 } } });
  const scroll = vi.fn();
  const go = (id: string) =>
    goToHeading({ id, root: { current: null }, tops: tops.current, scroll });
  go("h");
  go("gone");
  expect(scroll.mock.calls).toEqual([[640]]);
});
