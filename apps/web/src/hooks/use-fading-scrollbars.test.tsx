// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { useFadingScrollbars } from "./use-fading-scrollbars.js";

function Page() {
  useFadingScrollbars();
  return (
    <>
      <div data-testid="fading" data-fading-scroll />
      <div data-testid="plain" />
    </>
  );
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("shows a scrollbar while its area moves and hides it a moment after it stops", () => {
  render(<Page />);
  const area = screen.getByTestId("fading");
  fireEvent.scroll(area);
  vi.advanceTimersByTime(600);
  fireEvent.scroll(area);
  vi.advanceTimersByTime(600);
  expect(area).toHaveAttribute("data-scrolling");
  vi.advanceTimersByTime(100);
  expect(area).not.toHaveAttribute("data-scrolling");
});

it("leaves other areas alone and cleans up when the page closes", () => {
  const view = render(<Page />);
  const area = screen.getByTestId("fading");
  fireEvent.scroll(document);
  fireEvent.scroll(screen.getByTestId("plain"));
  expect(screen.getByTestId("plain")).not.toHaveAttribute("data-scrolling");
  fireEvent.scroll(area);
  view.unmount();
  expect(area).not.toHaveAttribute("data-scrolling");
  expect(vi.getTimerCount()).toBe(0);
});
