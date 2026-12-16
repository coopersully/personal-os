// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SidebarCollapseHandle } from "./sidebar-collapse-handle";

// jsdom has no PointerEvent; a MouseEvent carries the coordinates React reads.
function pointer(target: Element, type: string, clientX: number) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX });
  Object.defineProperty(event, "pointerId", { value: 1 });
  fireEvent(target, event);
}

function renderHandle(props: Partial<Parameters<typeof SidebarCollapseHandle>[0]> = {}) {
  const onResize = vi.fn();
  const view = render(<SidebarCollapseHandle onResize={onResize} width={256} {...props} />);
  return { onResize, handle: screen.getByRole("separator"), view };
}

describe("SidebarCollapseHandle", () => {
  it("collapses, expands, and toggles from the keyboard", () => {
    const { onResize, handle } = renderHandle({ width: 120 });
    expect(handle).toHaveAttribute("aria-valuetext", "Expanded");
    fireEvent.keyDown(handle, { key: "Home" });
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    fireEvent.keyDown(handle, { key: "End" });
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    fireEvent.keyDown(handle, { key: "Enter" });
    fireEvent.keyDown(handle, { key: "Tab" });
    expect(onResize.mock.calls).toEqual([
      [48, true],
      [48, true],
      [256, true],
      [256, true],
      [48, true],
    ]);
  });

  it("expands a collapsed sidebar with Space or a double click", () => {
    const { onResize, handle } = renderHandle({ width: 48 });
    expect(handle).toHaveAttribute("aria-valuetext", "Collapsed");
    fireEvent.keyDown(handle, { key: " " });
    fireEvent.doubleClick(handle);
    expect(onResize.mock.calls).toEqual([
      [256, true],
      [256, true],
    ]);
  });

  it("steps a reversed pane by 24 pixels and collapses below its open minimum", () => {
    const { onResize, handle, view } = renderHandle({
      reversed: true,
      width: 300,
      collapsedWidth: 0,
      expandedWidth: 320,
      minimumOpenWidth: 280,
      label: "Resize chat",
    });
    expect(screen.getByRole("separator", { name: "Resize chat" })).toHaveAttribute(
      "aria-valuetext",
      "300 pixels",
    );
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    view.rerender(
      <SidebarCollapseHandle
        collapsedWidth={0}
        expandedWidth={320}
        minimumOpenWidth={280}
        onResize={onResize}
        reversed
        width={280}
      />,
    );
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    fireEvent.keyDown(handle, { key: "Home" });
    expect(onResize.mock.calls).toEqual([
      [320, true],
      [280, true],
      [0, true],
      [0, true],
    ]);
  });

  it("drags a reversed pane and persists the final width once", () => {
    const { onResize, handle } = renderHandle({ reversed: true, width: 200 });
    let captured = false;
    handle.setPointerCapture = () => {
      captured = true;
    };
    handle.hasPointerCapture = () => captured;
    handle.releasePointerCapture = vi.fn(() => {
      captured = false;
    });
    pointer(handle, "pointerdown", 100);
    pointer(handle, "pointermove", 60);
    fireEvent.pointerUp(handle);
    fireEvent(window, new Event("blur"));
    expect(onResize.mock.calls).toEqual([
      [240, false],
      [240, true],
    ]);
    expect(handle.releasePointerCapture).toHaveBeenCalledWith(1);
  });

  it("finishes a drag without capture when the window loses focus", () => {
    const { onResize, handle } = renderHandle({ width: 200 });
    handle.setPointerCapture = () => {};
    handle.hasPointerCapture = () => false;
    handle.releasePointerCapture = vi.fn();
    pointer(handle, "pointerdown", 100);
    pointer(handle, "pointermove", 500);
    fireEvent(window, new Event("blur"));
    expect(onResize.mock.calls).toEqual([
      [256, false],
      [256, true],
    ]);
    expect(handle.releasePointerCapture).not.toHaveBeenCalled();
  });
});
