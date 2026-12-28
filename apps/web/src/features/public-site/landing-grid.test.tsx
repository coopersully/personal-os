// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LandingGrid } from "./landing-grid.js";

const play = vi.fn();
beforeEach(() => {
  play.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal(
    "Audio",
    class {
      play = play;
      constructor(readonly src: string) {}
    },
  );
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => true,
    releasePointerCapture: vi.fn(),
    setPointerCapture: vi.fn(),
  });
  vi.stubGlobal("scrollBy", vi.fn());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const show = () =>
  render(
    <LandingGrid>
      <section key="Charlie" className="site-step">
        <button type="button">Try it</button>
      </section>
      <section key="Alpha" className="site-tile" />
      <section key="Bravo" className="site-policy" />
      text without a place of its own
    </LandingGrid>,
  );
const order = () => screen.getAllByRole("group").map((piece) => piece.getAttribute("aria-label"));
const piece = (name: string) => screen.getByRole("group", { name });
const choose = async (name: string, action: string) => {
  fireEvent.contextMenu(piece(name));
  await userEvent.click(await screen.findByRole("menuitem", { name: action }));
};

describe("moving blocks from the menu", () => {
  it("moves one block at a time and puts everything back", async () => {
    show();
    expect(order()).toEqual(["Charlie", "Alpha", "Bravo"]);
    await choose("Alpha", "Move earlier");
    expect(order()).toEqual(["Alpha", "Charlie", "Bravo"]);
    await choose("Alpha", "Move later");
    expect(order()).toEqual(["Charlie", "Alpha", "Bravo"]);
    await choose("Alpha", "Sort by name");
    expect(order()).toEqual(["Alpha", "Bravo", "Charlie"]);
    await choose("Alpha", "Reset grid");
    expect(order()).toEqual(["Charlie", "Alpha", "Bravo"]);
    await choose("Bravo", "Sort by size");
    expect(order()).toEqual(["Alpha", "Bravo", "Charlie"]);
  });

  it("keeps a locked block in place while the others move around it", async () => {
    show();
    await choose("Alpha", "Lock block");
    fireEvent.contextMenu(piece("Alpha"));
    const menu = within(await screen.findByRole("menu"));
    expect(menu.getByRole("menuitem", { name: "Move earlier" })).toHaveAttribute("data-disabled");
    expect(menu.getByRole("menuitem", { name: "Move later" })).toHaveAttribute("data-disabled");
    await userEvent.keyboard("{Escape}");
    await choose("Charlie", "Move later");
    expect(order()).toEqual(["Bravo", "Alpha", "Charlie"]);
    await choose("Bravo", "Sort by name");
    expect(order()).toEqual(["Bravo", "Alpha", "Charlie"]);
    await choose("Alpha", "Unlock block");
    await choose("Alpha", "Move earlier");
    expect(order()).toEqual(["Alpha", "Bravo", "Charlie"]);
  });

  it("opens the menu from the keyboard", async () => {
    show();
    fireEvent.keyDown(piece("Bravo"), { key: "a" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.keyDown(piece("Bravo"), { key: "F10", shiftKey: true });
    expect(await screen.findByRole("menu")).toBeInTheDocument();
  });
});

describe("holding a block to move it", () => {
  const press = (name: string, more: object = {}) =>
    fireEvent.pointerDown(piece(name), {
      button: 0,
      clientX: 10,
      clientY: 10,
      isPrimary: true,
      pointerId: 1,
      pointerType: "mouse",
      ...more,
    });
  const hold = (name: string, more?: object) => {
    press(name, more);
    act(() => void vi.advanceTimersByTime(650));
  };
  const over = (name: string | null) => {
    document.elementsFromPoint = () => (name ? [document.body, piece(name)] : []);
  };
  beforeEach(() => {
    vi.useFakeTimers();
    over(null);
  });

  it("swaps with the block it is dropped on", () => {
    show();
    hold("Charlie", { pointerType: "touch" });
    expect(piece("Charlie")).toHaveAttribute("data-lifted");
    over("Bravo");
    fireEvent.pointerMove(piece("Charlie"), { clientX: 40, clientY: 2_000, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(40));
    expect(piece("Bravo")).toHaveAttribute("data-drop");
    expect(window.scrollBy).toHaveBeenCalled();
    fireEvent.pointerMove(piece("Charlie"), { clientX: 40, clientY: 5, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(40));
    fireEvent.pointerUp(piece("Charlie"), { clientX: 40, clientY: 5, pointerId: 1 });
    expect(order()).toEqual(["Bravo", "Alpha", "Charlie"]);
    expect(piece("Charlie")).not.toHaveAttribute("data-lifted");
  });

  it("leaves the order alone when it is dropped nowhere or Escape is pressed", () => {
    show();
    hold("Charlie");
    fireEvent.pointerUp(piece("Charlie"), { clientX: 40, clientY: 40, pointerId: 1 });
    hold("Charlie");
    fireEvent.keyDown(window, { key: "a" });
    expect(piece("Charlie")).toHaveAttribute("data-lifted");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(piece("Charlie")).not.toHaveAttribute("data-lifted");
    expect(order()).toEqual(["Charlie", "Alpha", "Bravo"]);
  });

  it("treats a moving finger as scrolling, and only stops scrolling once a block is lifted", () => {
    show();
    const scroll = () => fireEvent.touchMove(window, { cancelable: true });
    press("Alpha");
    expect(scroll()).toBe(true);
    fireEvent.pointerMove(piece("Alpha"), { clientX: 10, clientY: 60, pointerId: 2 });
    fireEvent.pointerMove(piece("Alpha"), { clientX: 10, clientY: 60, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(650));
    expect(piece("Alpha")).not.toHaveAttribute("data-lifted");
    hold("Alpha");
    expect(scroll()).toBe(false);
  });

  it("ignores other buttons, a second finger and the controls inside a block", () => {
    show();
    hold("Alpha", { button: 2 });
    hold("Alpha", { isPrimary: false });
    expect(piece("Alpha")).not.toHaveAttribute("data-lifted");
    fireEvent.pointerDown(screen.getByRole("button", { name: "Try it" }), {
      button: 0,
      isPrimary: true,
      pointerId: 1,
      pointerType: "mouse",
    });
    act(() => void vi.advanceTimersByTime(650));
    expect(piece("Charlie")).not.toHaveAttribute("data-lifted");
  });
});
