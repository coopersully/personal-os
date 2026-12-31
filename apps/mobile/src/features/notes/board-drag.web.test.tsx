// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useBoardDrag } from "./board-drag.web";

const move = vi.fn();
const open = vi.fn();
/** The app gives a View its data this way, and an element takes it as attributes. */
function Column({ drag }: { drag: ReturnType<typeof useBoardDrag> }) {
  const { dataSet } = drag.column("done") as { dataSet: { board: string; column: string } };
  return <div data-board={dataSet.board} data-column={dataSet.column} data-testid="done" />;
}
function Board() {
  const drag = useBoardDrag(move);
  const { onPointerDown } = drag.card("p1") as { onPointerDown: (event: never) => void };
  return (
    <>
      <div data-testid="card" onPointerDown={(event) => onPointerDown(event as never)}>
        <button type="button" onClick={open}>
          Open
        </button>
        <button type="button" aria-label="Move Dune">
          …
        </button>
      </div>
      <Column drag={drag} />
      <div data-board="another" data-column="done" data-testid="another" />
      <output>{drag.over}</output>
    </>
  );
}
const pointer = (
  type: string,
  target: Element | Window,
  more: MouseEventInit = {},
  touch = false,
) =>
  act(() => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...more });
    Object.defineProperty(event, "pointerType", { value: touch ? "touch" : "mouse" });
    target.dispatchEvent(event);
  });
beforeEach(() => {
  vi.clearAllMocks();
  document.elementFromPoint = (x) => (x > 50 ? screen.getByTestId("done") : null);
});
afterEach(cleanup);

it("carries a card to another column, and does not open it", () => {
  render(<Board />);
  pointer("pointerdown", screen.getByText("Open"));
  pointer("pointermove", window, { clientX: 100 });
  expect(screen.getByRole("status")).toHaveTextContent("done");
  expect(document.querySelectorAll("[aria-hidden]")).toHaveLength(1);
  pointer("pointerup", window);
  fireEvent.click(screen.getByText("Open"));
  expect(move).toHaveBeenCalledExactlyOnceWith("p1", "done");
  expect(open).not.toHaveBeenCalled();
  expect(document.querySelector("[aria-hidden]")).toBeNull();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it("leaves clicks, fingers, the menu and Escape alone", () => {
  const view = render(<Board />);
  const card = screen.getByText("Open");
  pointer("pointerdown", card);
  pointer("pointermove", window, { clientX: 3 });
  pointer("pointerup", window);
  fireEvent.click(card);
  expect(open).toHaveBeenCalledOnce();
  pointer("pointerdown", card, {}, true);
  pointer("pointermove", window, { clientX: 100 });
  pointer("pointerdown", screen.getByRole("button", { name: "Move Dune" }));
  pointer("pointermove", window, { clientX: 100 });
  expect(document.querySelector("[aria-hidden]")).toBeNull();
  pointer("pointerdown", card);
  fireEvent.keyDown(window, { key: "Escape" });
  pointer("pointermove", window, { clientX: 100 });
  fireEvent.keyDown(window, { key: "a" });
  fireEvent.keyDown(window, { key: "Escape" });
  expect(document.querySelector("[aria-hidden]")).toBeNull();
  // Dropped where there is no column.
  pointer("pointerdown", card);
  pointer("pointermove", window, { clientX: 20 });
  pointer("pointerup", window);
  // Dropped on a board of another collection.
  document.elementFromPoint = () => screen.getByTestId("another");
  pointer("pointerdown", card);
  pointer("pointermove", window, { clientX: 100 });
  pointer("pointerup", window);
  // The board goes away in the middle of it.
  pointer("pointerdown", card);
  pointer("pointermove", window, { clientX: 100 });
  act(() => view.unmount());
  expect(document.querySelector("[aria-hidden]")).toBeNull();
  expect(move).not.toHaveBeenCalled();
});
