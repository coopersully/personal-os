// @vitest-environment jsdom
import { fireEvent, render } from "@testing-library/react";
import { useChatScroll } from "./use-chat-scroll";

function Thread({ first, last, target }: { first: string; last: string; target?: string }) {
  const ref = useChatScroll<HTMLDivElement>(first, last, false, target);
  return <div ref={ref} role="log" />;
}
it("follows new messages but preserves reading and deep-link positions", () => {
  const view = render(<Thread first="b" last="c" />);
  const log = view.getByRole("log");
  let height = 600;
  const scrollTo = vi.fn();
  Object.defineProperties(log, {
    scrollHeight: { get: () => height },
    clientHeight: { value: 200 },
    scrollTo: { value: scrollTo },
  });
  const media = vi
    .spyOn(window, "matchMedia")
    .mockReturnValue({ matches: false } as MediaQueryList);
  try {
    view.rerender(<Thread first="b" last="d" />);
    expect(scrollTo).toHaveBeenCalledWith({ top: 600, behavior: "smooth" });
    log.scrollTop = 120;
    fireEvent.scroll(log);
    height = 800;
    view.rerender(<Thread first="a" last="d" />);
    expect(log.scrollTop).toBe(320);
    view.rerender(<Thread first="a" last="e" />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    log.scrollTop = 600;
    fireEvent.scroll(log);
    view.rerender(<Thread first="a" last="f" target="b" />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    media.mockReturnValue({ matches: true } as MediaQueryList);
    view.rerender(<Thread first="a" last="g" />);
    expect(log.scrollTop).toBe(800);
  } finally {
    media.mockRestore();
  }
});

it("keeps the tail through a resize scroll before observer delivery and respects manual scrolling", () => {
  let resize = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  try {
    const view = render(<Thread first="a" last="b" />);
    const log = view.getByRole("log");
    let height = 440;
    let top = 0;
    Object.defineProperties(log, {
      scrollHeight: { value: 1000 },
      clientHeight: { get: () => height },
      scrollTop: {
        get: () => top,
        set: (value: number) => {
          top = Math.min(1000 - height, value);
        },
      },
    });
    resize();
    expect(top).toBe(560);
    height = 240;
    fireEvent.scroll(log);
    resize();
    expect(top).toBe(760);
    log.scrollTop = 150;
    fireEvent.scroll(log);
    height = 300;
    resize();
    expect(top).toBe(150);
    view.unmount();
  } finally {
    vi.unstubAllGlobals();
  }
});

function Bubbles({ last, mine }: { last?: string; mine: boolean }) {
  const ref = useChatScroll<HTMLDivElement>("a", last);
  return (
    <div ref={ref} role="log">
      <p className="chat-bubble" data-mine={String(mine)}>
        {last}
      </p>
    </div>
  );
}

it.each([
  [true, "bottom right"],
  [false, "bottom left"],
])("animates a new bubble from its sender's corner (mine=%s)", (mine, origin) => {
  const view = render(<Bubbles last="b" mine={mine} />);
  const log = view.getByRole("log");
  const animate = vi.fn();
  Object.defineProperty(log, "scrollTo", { value: vi.fn() });
  const bubble = view.container.querySelector(".chat-bubble");
  if (!bubble) throw new Error("The chat bubble was not rendered.");
  Object.defineProperty(bubble, "animate", { value: animate });
  const media = vi
    .spyOn(window, "matchMedia")
    .mockReturnValue({ matches: false } as MediaQueryList);
  try {
    view.rerender(<Bubbles last="c" mine={mine} />);
    expect(animate).toHaveBeenCalledWith(
      [expect.objectContaining({ transformOrigin: origin }), expect.any(Object)],
      expect.any(Object),
    );
  } finally {
    media.mockRestore();
  }
});

it("leaves an empty thread and a deep-linked thread where they are on resize", () => {
  let resize = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  try {
    const empty = render(<Bubbles mine={false} />);
    const log = empty.getByRole("log");
    log.scrollTop = 0;
    Object.defineProperties(log, {
      scrollHeight: { value: 900 },
      clientHeight: { value: 0 },
    });
    resize();
    expect(log.scrollTop).toBe(0);
    empty.unmount();
    const linked = render(<Thread first="a" last="b" target="a" />);
    const target = linked.getByRole("log");
    Object.defineProperties(target, {
      scrollHeight: { value: 900 },
      clientHeight: { value: 300 },
    });
    target.scrollTop = 10;
    resize();
    expect(target.scrollTop).toBe(10);
  } finally {
    vi.unstubAllGlobals();
  }
});
