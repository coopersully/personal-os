// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Runner } from "./runner.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
afterEach(cleanup);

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
