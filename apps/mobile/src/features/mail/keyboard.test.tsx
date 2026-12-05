// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MailKeyCommand } from "./browser-state";
import { useMailKeyboard } from "./keyboard";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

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
