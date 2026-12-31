// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { scrollerOf, swipe } from "../../../test/scroll";
import { Pager } from "./pager";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  ScrollView: (await import("../../../test/scroll")).ScrollView,
}));
vi.mock("../../components/motion", () => ({ motionIsStill: () => false }));

const width = 390;
const onIndex = vi.fn();
const pager = (index: number) => (
  <Pager testID="pager" index={index} onIndex={onIndex}>
    {(page) => <p>{`page ${page}`}</p>}
  </Pager>
);
const element = () => screen.getByTestId("pager");

afterEach(() => {
  cleanup();
  onIndex.mockReset();
});

it("draws the page and its neighbors, and reads only the page aloud", () => {
  render(pager(12));
  expect(screen.getAllByText(/^page/).map((page) => page.textContent)).toEqual([
    "page 11",
    "page 12",
    "page 13",
  ]);
  const read = (name: string) => !screen.getByText(name).closest('[aria-hidden="true"]');
  expect(["page 11", "page 12", "page 13"].map(read)).toEqual([false, true, false]);
});

it("names a page once, past halfway, and stays where the finger left it", () => {
  const { rerender } = render(pager(12));
  act(() => swipe(element(), width * 0.4));
  expect(onIndex).not.toHaveBeenCalled();
  act(() => swipe(element(), width * 0.2));
  act(() => swipe(element(), width * 0.4));
  expect(onIndex.mock.calls).toEqual([[13]]);
  const { at } = scrollerOf(element());
  const left = at.x;
  rerender(pager(13));
  expect(at.x).toBe(left);
});

it("glides to a neighbor and jumps to a far page without choosing the days between", () => {
  const { rerender } = render(pager(12));
  act(() => scrollerOf(element()).onContentSizeChange?.());
  const start = scrollerOf(element()).at.x as number;
  rerender(pager(13));
  expect(scrollerOf(element()).at).toMatchObject({ x: start + width, animated: true });
  rerender(pager(40));
  expect(scrollerOf(element()).at).toMatchObject({ x: start + 28 * width, animated: false });
  const scroll = (x: number) =>
    act(() => scrollerOf(element()).onScroll?.({ nativeEvent: { contentOffset: { x, y: 0 } } }));
  scroll(start + 20 * width);
  scroll(start + 28 * width);
  expect(onIndex).not.toHaveBeenCalled();
  // Once it has arrived, the row listens again.
  scroll(start + 29 * width);
  expect(onIndex).toHaveBeenCalledWith(41);
});

it("ignores the last scroll of a row that was replaced", () => {
  const { rerender } = render(pager(12));
  const old = scrollerOf(element());
  rerender(pager(9000));
  act(() => {
    old.onScrollBeginDrag?.();
    old.onScroll?.({ nativeEvent: { contentOffset: { x: 0, y: 0 } } });
  });
  expect(onIndex).not.toHaveBeenCalled();
});
