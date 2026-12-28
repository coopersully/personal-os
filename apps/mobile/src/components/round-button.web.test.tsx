// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RoundButton } from "./round-button";
import { WorkspaceClearance } from "./workspace-clearance";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ bottoms: [] as unknown[] }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 34 }),
}));
vi.mock("./icons", () => ({ Icon: () => null }));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  return {
    ...native,
    View: ({ style, ...props }: Parameters<typeof native.View>[0] & { style?: unknown }) => {
      const { bottom } = Object.assign({}, ...[style].flat()) as { bottom?: number };
      if (bottom !== undefined) h.bottoms.push(bottom);
      return <native.View {...props} />;
    },
  };
});
afterEach(() => {
  cleanup();
  h.bottoms = [];
});

it("rests above the fade the browser paints over the bottom of a docked page", () => {
  const button = <RoundButton icon="add" label="Add list" workspace="tasks" onPress={vi.fn()} />;
  render(<WorkspaceClearance.Provider value={56}>{button}</WorkspaceClearance.Provider>);
  expect(h.bottoms).toEqual([56]);
  cleanup();
  // Without a dock it keeps to the bottom edge.
  render(<WorkspaceClearance.Provider value={0}>{button}</WorkspaceClearance.Provider>);
  expect(h.bottoms).toEqual([56, 34]);
});
