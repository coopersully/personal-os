// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MailKeyCommand } from "./browser-state";
import { ComposerFrame } from "./composer-frame.web";
import { holdMailKeys, mailKeysHeld, useMailKeyboard } from "./keyboard";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
vi.mock("expo-router", () => ({ usePreventRemove: () => () => {} }));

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
