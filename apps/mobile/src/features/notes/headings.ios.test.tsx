// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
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
const row = (block: ReturnType<typeof line>) => (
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
    host={{ menu: () => [] } as unknown as BlockHost}
    tops={tops}
  />
);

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
