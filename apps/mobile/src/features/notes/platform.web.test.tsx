// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { useRef } from "react";
import type { TextInputInstance } from "react-native";
import { afterEach, expect, it, vi } from "vitest";
import type { FieldKeys } from "./field-keys";
import { useFieldKeys } from "./field-keys.web";
import { useFitHeight } from "./fit-height.web";
import { Runner } from "./runner.web";
import { tappedCharacter } from "./tap.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
afterEach(cleanup);

function Field({ host, code = false }: { host: FieldKeys; code?: boolean }) {
  const field = useRef<TextInputInstance>(null);
  const { onKeyPress } = useFieldKeys(field, { id: "a", text: "one", code, host });
  useFitHeight(field, "one");
  return (
    <textarea
      ref={field as never}
      defaultValue="one"
      aria-label="Line"
      onKeyDown={onKeyPress as never}
    />
  );
}
const keys = () => ({
  enter: vi.fn(),
  back: vi.fn(() => true),
  key: vi.fn((_id: string, { key }: { key: string }) => key === "Escape"),
  pasted: vi.fn(() => true),
});
const send = (event: Event) => {
  screen.getByLabelText("Line").dispatchEvent(event);
  return event.defaultPrevented;
};
const press = (key: string, more: KeyboardEventInit = {}) =>
  send(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));

it("gives a browser's keys to the page, and leaves the rest to the field", () => {
  const host = keys();
  render(<Field host={host} />);
  const field = screen.getByLabelText("Line") as HTMLTextAreaElement;
  field.setSelectionRange(0, 0);
  expect(press("Enter")).toBe(true);
  expect(host.enter).toHaveBeenCalledWith("a");
  expect(press("Backspace")).toBe(true);
  expect(press("Escape")).toBe(true);
  expect(press("x")).toBe(false);
  // Shift and Return is a new line inside the block.
  press("Enter", { shiftKey: true });
  expect(host.enter).toHaveBeenCalledTimes(1);
  // Return that picks a word in Japanese or Chinese is not one.
  press("Enter", { isComposing: true });
  // Safari sends it after the word is chosen, marked only by its code.
  press("Enter", { keyCode: 229 });
  expect(host.enter).toHaveBeenCalledTimes(1);
});

it("takes shortcuts from Command on a Mac and Control elsewhere", () => {
  const host = keys();
  const platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  render(<Field host={host} />);
  const last = () => (host.key.mock.lastCall as unknown as [string, { command: boolean }])[1];
  press("e", { ctrlKey: true });
  expect(last().command).toBe(false);
  press("e", { metaKey: true });
  expect(last().command).toBe(true);
  platform.mockReturnValue("Win32");
  press("e", { ctrlKey: true });
  expect(last().command).toBe(true);
  platform.mockRestore();
});

it("keeps Return in code", () => {
  const host = keys();
  render(<Field host={host} code />);
  press("Enter");
  expect(host.enter).not.toHaveBeenCalled();
});

it("hands pasted HTML and words to the page", () => {
  const host = keys();
  render(<Field host={host} />);
  const paste = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), {
    clipboardData: { getData: (type: string) => (type === "text/html" ? "<b>x</b>" : "x") },
  });
  expect(send(paste)).toBe(true);
  expect(host.pasted).toHaveBeenCalledWith("a", { html: "<b>x</b>", text: "x" });
});

it("runs code in a frame of its own, hears only that frame and stops it from leaving", () => {
  const hear = vi.fn();
  render(<Runner html="<p>Hi</p>" height={90} onMessage={hear} />);
  const frame = screen.getByTitle("Result") as HTMLIFrameElement;
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  const data = JSON.stringify({ from: "nohmi-example", type: "height", height: 200 });
  const say = (source: Window | null, words: unknown) =>
    window.dispatchEvent(new MessageEvent("message", { source, data: words }));
  say(window, data);
  say(frame.contentWindow, "junk");
  expect(hear).not.toHaveBeenCalled();
  say(frame.contentWindow, data);
  expect(hear).toHaveBeenCalledWith({ type: "height", height: 200 });
  act(() => void frame.dispatchEvent(new Event("load")));
  expect(screen.getByTitle("Result")).toBeInTheDocument();
  act(() => void frame.dispatchEvent(new Event("load")));
  act(() => void frame.dispatchEvent(new Event("load")));
  expect(hear).toHaveBeenCalledWith(expect.objectContaining({ level: "error" }));
  expect(screen.queryByTitle("Result")).toBeNull();
});

it("finds the letter that was clicked, also in a line with marks", () => {
  document.body.innerHTML = `<div data-words=""><span>one </span><b>two</b></div><p>out</p>`;
  const at = (node: Node | null, offset: number) => {
    Object.assign(document, {
      caretRangeFromPoint: () => (node ? { startContainer: node, startOffset: offset } : null),
    });
    return tappedCharacter({ nativeEvent: { clientX: 1, clientY: 1 } } as never, null);
  };
  expect(at(document.querySelector("b")?.firstChild ?? null, 2)).toBe(6);
  expect(at(document.querySelector("p")?.firstChild ?? null, 1)).toBeNull();
  expect(at(null, 0)).toBeNull();
});
