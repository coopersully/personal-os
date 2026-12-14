// @vitest-environment jsdom

import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type MacWindowControls, useMacWindowCommands, useMacWindowControls } from "./mac-window";

// Render with the root React that @testing-library/react's react-dom expects.
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

const controls: MacWindowControls = {
  ready: true,
  rail: true,
  railOpen: true,
  sidebar: true,
  sidebarOpen: false,
  chat: true,
  chatOpen: true,
  automations: false,
  find: false,
  compose: false,
};

let posted: unknown[];
let accept: boolean;

beforeEach(() => {
  posted = [];
  accept = true;
  Object.assign(window, {
    webkit: {
      messageHandlers: {
        nohmiGlass: {
          postMessage: async (message: unknown) => {
            posted.push(message);
            return accept;
          },
        },
      },
    },
  });
});

afterEach(() => {
  delete (window as { webkit?: unknown }).webkit;
  document.documentElement.classList.remove("mac-titlebar");
  for (const dialog of document.querySelectorAll("[role=dialog]")) dialog.remove();
});

function Controls(props: { value: MacWindowControls }) {
  useMacWindowControls(props.value);
  return null;
}

function Commands(props: { run: (command: string) => boolean }) {
  useMacWindowCommands(props.run);
  return null;
}

const send = (command: string) => {
  const event = new CustomEvent("nohmi-command", { detail: command, cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

it("publishes control flags once per change and marks the native title bar", async () => {
  const view = render(<Controls value={controls} />);
  await act(async () => undefined);
  view.rerender(<Controls value={{ ...controls }} />);
  await act(async () => undefined);
  expect(posted).toEqual([{ controls }]);
  expect(document.documentElement).toHaveClass("mac-titlebar");
  view.rerender(<Controls value={{ ...controls, chatOpen: false }} />);
  await act(async () => undefined);
  expect(posted).toHaveLength(2);
});

it("withdraws the controls when the frame closes", async () => {
  const view = render(<Controls value={controls} />);
  await act(async () => undefined);
  view.unmount();
  await act(async () => undefined);
  expect(posted.at(-1)).toEqual({ controls: { ...controls, ready: false } });
});

it("drops the title bar class when AppKit declines the controls", async () => {
  accept = false;
  render(<Controls value={controls} />);
  await act(async () => undefined);
  expect(document.documentElement).not.toHaveClass("mac-titlebar");
});

it("acknowledges only commands that had an owner", () => {
  const run = vi.fn((command: string) => command === "rail");
  render(<Commands run={run} />);
  expect(send("rail")).toBe(true);
  expect(send("compose")).toBe(false);
  expect(run).toHaveBeenCalledTimes(2);
});

it("ignores commands while a dialog is open or outside the Mac app", () => {
  const run = vi.fn(() => true);
  render(<Commands run={run} />);
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  document.body.append(dialog);
  expect(send("rail")).toBe(false);
  dialog.remove();
  delete (window as { webkit?: unknown }).webkit;
  expect(send("rail")).toBe(false);
  expect(run).not.toHaveBeenCalled();
});
