// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  type MacWindowControls,
  runMacCompose,
  useMacCompose,
  useMacComposeAvailable,
  useMacWindowCommands,
  useMacWindowControls,
} from "./mac-window";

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

const toastError = vi.fn();
vi.mock("../../components/action-toast", () => ({
  actionToast: () => ({ error: toastError }),
}));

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
  cleanup();
  toastError.mockClear();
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

it("withdraws the controls and the title bar class when the frame closes", async () => {
  const view = render(<Controls value={controls} />);
  await act(async () => undefined);
  expect(document.documentElement).toHaveClass("mac-titlebar");
  view.unmount();
  await act(async () => undefined);
  expect(posted.at(-1)).toEqual({ controls: { ...controls, ready: false } });
  expect(document.documentElement).not.toHaveClass("mac-titlebar");
});

it("resends the flags when AppKit asks again or a command fails", async () => {
  render(<Controls value={controls} />);
  await act(async () => undefined);
  expect(posted).toHaveLength(1);
  for (const event of ["nohmi-glass-ready", "focus", "nohmi-window-visible"]) {
    await act(async () => {
      window.dispatchEvent(new Event(event));
    });
  }
  expect(posted).toHaveLength(4);
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(posted).toHaveLength(5);
  await act(async () => {
    window.dispatchEvent(new Event("nohmi-command-failed"));
  });
  expect(toastError).toHaveBeenCalledWith("Couldn’t deliver the window command. Try again.");
  expect(posted).toHaveLength(6);
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  document.body.append(dialog);
  await act(async () => {
    window.dispatchEvent(new Event("nohmi-command-failed"));
  });
  expect(toastError).toHaveBeenCalledTimes(1);
  expect(posted).toHaveLength(7);
});

it("publishes once AppKit installs its handler after the page", async () => {
  const handler = (window as unknown as { webkit: unknown }).webkit;
  delete (window as { webkit?: unknown }).webkit;
  render(<Controls value={controls} />);
  await act(async () => undefined);
  expect(posted).toHaveLength(0);
  Object.assign(window, { webkit: handler });
  await act(async () => {
    window.dispatchEvent(new Event("nohmi-glass-ready"));
  });
  expect(posted).toEqual([{ controls }]);
});

it("drops the title bar class when AppKit declines the controls", async () => {
  accept = false;
  render(<Controls value={controls} />);
  await act(async () => undefined);
  expect(document.documentElement).not.toHaveClass("mac-titlebar");
});

it("leaves the title bar unmarked when AppKit cannot receive the controls", async () => {
  let rejected = 0;
  Object.assign(window, {
    webkit: {
      messageHandlers: {
        nohmiGlass: {
          postMessage: async () => {
            rejected++;
            throw new Error("handler gone");
          },
        },
      },
    },
  });
  const view = render(<Controls value={controls} />);
  await act(async () => undefined);
  expect(document.documentElement).not.toHaveClass("mac-titlebar");
  view.unmount();
  await act(async () => undefined);
  // The withdrawal is attempted too, and its rejection stays quiet.
  expect(rejected).toBe(2);
  expect(toastError).not.toHaveBeenCalled();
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

it("offers New Message only while a page registers a composer", () => {
  const writes: string[] = [];
  function Reporter() {
    return <p>{useMacComposeAvailable() ? "compose on" : "compose off"}</p>;
  }
  function Composer({ to }: { to: string | null }) {
    useMacCompose(to === null ? null : () => writes.push(to));
    return null;
  }
  const view = render(
    <>
      <Reporter />
      <Composer to="first" />
    </>,
  );
  expect(view.getByText("compose on")).toBeTruthy();
  // The latest handler runs without re-registering.
  view.rerender(
    <>
      <Reporter />
      <Composer to="second" />
    </>,
  );
  act(() => {
    expect(runMacCompose()).toBe(true);
  });
  expect(writes).toEqual(["second"]);
  view.rerender(
    <>
      <Reporter />
      <Composer to={null} />
    </>,
  );
  expect(view.getByText("compose off")).toBeTruthy();
  expect(runMacCompose()).toBe(false);
});
