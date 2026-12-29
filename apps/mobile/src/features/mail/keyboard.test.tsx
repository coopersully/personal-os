// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MailKeyCommand } from "./browser-state";
import { ComposerFrame } from "./composer-frame.web";
import { guardConversationComposer } from "./composer-guard";
import { holdMailKeys, mailKeysHeld, useMailKeyboard } from "./keyboard";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
type Traversal = { data: { action: { type: string } }; repeat: () => void };
const preventRemove = vi.hoisted(() =>
  vi.fn<(enabled: boolean, handle: (e: Traversal) => void) => void>(),
);
vi.mock("expo-router", () => ({ usePreventRemove: preventRemove }));

function Probe({ enabled, handle }: { enabled: boolean; handle: (c: MailKeyCommand) => boolean }) {
  useMailKeyboard(enabled, handle);
  return <input aria-label="Search mail" />;
}

const press = (key: string, target: EventTarget = document.body) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

afterEach(cleanup);

it("hands j, k and Escape to the reader and keeps keys it did not use", () => {
  const handle = vi.fn((command: MailKeyCommand) => command !== "close");
  const view = render(<Probe enabled handle={handle} />);
  expect(press("j").defaultPrevented).toBe(true);
  expect(press("k").defaultPrevented).toBe(true);
  expect(press("Escape").defaultPrevented).toBe(false);
  expect(handle.mock.calls.map(([command]) => command)).toEqual(["next", "previous", "close"]);
  // Typing in a field never moves the reader.
  press("j", view.getByLabelText("Search mail"));
  expect(press("x").defaultPrevented).toBe(false);
  expect(handle).toHaveBeenCalledTimes(3);
  view.unmount();
  press("j");
  expect(handle).toHaveBeenCalledTimes(3);
});

it("listens only while enabled", () => {
  const handle = vi.fn(() => true);
  render(<Probe enabled={false} handle={handle} />);
  press("j");
  expect(handle).not.toHaveBeenCalled();
});

it("holds the reader's keys while a composer is open, and Escape asks the composer to close", () => {
  const handle = vi.fn(() => true);
  const close = vi.fn();
  const view = render(
    <>
      <Probe enabled handle={handle} />
      <ComposerFrame title="Reply" dismissible={false} onRequestClose={close}>
        <button type="button">Save draft</button>
      </ComposerFrame>
    </>,
  );
  // The composer is an inline region named for what it writes, not an overlay.
  expect(view.getByRole("dialog", { name: "Reply" })).toBeTruthy();
  expect(mailKeysHeld()).toBe(true);
  // Focus anywhere, even outside the composer, never moves the reader while it is open.
  press("j");
  press("k");
  press("j", view.getByRole("button", { name: "Save draft" }));
  expect(handle).not.toHaveBeenCalled();
  const closing = press("Escape");
  expect(closing.defaultPrevented).toBe(true);
  expect(close).toHaveBeenCalledTimes(1);
  expect(handle).not.toHaveBeenCalled();
  // A chord is left to the browser.
  const chord = new KeyboardEvent("keydown", { key: "Escape", metaKey: true, cancelable: true });
  document.body.dispatchEvent(chord);
  expect(close).toHaveBeenCalledTimes(1);

  view.rerender(<Probe enabled handle={handle} />);
  expect(mailKeysHeld()).toBe(false);
  press("j");
  expect(handle).toHaveBeenCalledExactlyOnceWith("next");
});

it("releases a hold once, however often it is released", () => {
  const release = holdMailKeys();
  const other = holdMailKeys();
  release();
  release();
  expect(mailKeysHeld()).toBe(true);
  other();
  expect(mailKeysHeld()).toBe(false);
});

it("moves focus to the first empty field on open and back to its trigger on close, trapping nothing", () => {
  const Frame = ({ open }: { open: boolean }) => (
    <>
      <button type="button">Reply</button>
      {open && (
        <ComposerFrame title="Reply" dismissible onRequestClose={vi.fn()}>
          <input aria-label="To" defaultValue="maya@example.test" />
          <textarea aria-label="Message" />
        </ComposerFrame>
      )}
      <button type="button">After</button>
    </>
  );
  const view = render(<Frame open={false} />);
  const trigger = view.getByRole("button", { name: "Reply" });
  trigger.focus();
  view.rerender(<Frame open />);
  expect(document.activeElement).toBe(view.getByLabelText("Message"));
  // Nothing holds focus inside: another control can take it.
  view.getByRole("button", { name: "After" }).focus();
  expect(document.activeElement).toBe(view.getByRole("button", { name: "After" }));
  view.rerender(<Frame open={false} />);
  expect(document.activeElement).toBe(trigger);
});

it("focuses the first field when every field is filled, and restores nothing that left the page", () => {
  const view = render(
    <>
      <button type="button">Gone</button>
    </>,
  );
  view.getByRole("button", { name: "Gone" }).focus();
  view.rerender(
    <ComposerFrame title="Draft" dismissible onRequestClose={vi.fn()}>
      <input aria-label="Subject" defaultValue="Hello" />
    </ComposerFrame>,
  );
  expect(document.activeElement).toBe(view.getByLabelText("Subject"));
  view.rerender(<p>closed</p>);
  expect(document.activeElement).toBe(document.body);
});

it.each(["RESET", "GO_BACK", "POP", "REPLACE"])(
  "resumes %s exactly once after any required Mail confirmation",
  (type) => {
    const repeat = vi.fn();
    const confirm = vi.fn<() => void>();
    const release = guardConversationComposer((proceed) => confirm.mockImplementation(proceed));
    try {
      render(
        <ComposerFrame title="Reply" dismissible={false} onRequestClose={vi.fn()}>
          <textarea aria-label="Message" defaultValue="Unsaved text" />
        </ComposerFrame>,
      );
      const entry = preventRemove.mock.lastCall;
      if (!entry) throw Error("The navigation guard was not installed");
      const [enabled, handle] = entry;
      expect(enabled).toBe(true);
      act(() => handle({ data: { action: { type } }, repeat }));
      if (type !== "REPLACE") {
        expect(repeat).not.toHaveBeenCalled();
        act(() => confirm());
      }
      expect(repeat).toHaveBeenCalledTimes(1);
      expect(preventRemove.mock.lastCall?.[0]).toBe(false);
    } finally {
      release();
    }
  },
);

it("leaves focus and Escape with Mail search even during delayed composer focus", () => {
  vi.useFakeTimers();
  const close = vi.fn();
  try {
    const view = render(
      <>
        <input aria-label="Search mail" />
        <ComposerFrame title="New" dismissible={false} onRequestClose={close}>
          <input aria-label="To" />
        </ComposerFrame>
      </>,
    );
    const search = view.getByLabelText("Search mail");
    const to = view.getByLabelText("To");
    expect(to).toHaveFocus();
    search.focus();
    act(() => {
      vi.runOnlyPendingTimers();
    });
    expect(search).toHaveFocus();
    expect(press("Escape", search).defaultPrevented).toBe(false);
    expect(close).not.toHaveBeenCalled();
    to.focus();
    expect(press("Escape", to).defaultPrevented).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("restores composer focus when a closing menu drops it on the document", () => {
  vi.useFakeTimers();
  try {
    const view = render(
      <ComposerFrame title="New" dismissible onRequestClose={vi.fn()}>
        <textarea aria-label="Message" />
      </ComposerFrame>,
    );
    const message = view.getByLabelText("Message");
    message.blur();
    expect(document.activeElement).toBe(document.body);
    act(() => {
      vi.runOnlyPendingTimers();
    });
    expect(message).toHaveFocus();
  } finally {
    vi.useRealTimers();
  }
});
