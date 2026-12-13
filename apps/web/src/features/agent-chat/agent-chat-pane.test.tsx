// @vitest-environment jsdom
import { useState } from "react";
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AgentChatPane } from "./agent-chat-pane.js";

function TestPane({ workspace = "tasks" }: { workspace?: string }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  return (
    <>
      <nav ref={setTarget} />
      <AgentChatPane
        workspace={workspace}
        content={<textarea aria-label="Message the manager" />}
        triggerTarget={target}
        userId="owner"
        timeZone="UTC"
        demo={false}
      />
    </>
  );
}
const pane = <TestPane />;
function chatWidth() {
  return screen.getByRole("separator", { name: "Resize agent chat" });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("saves the right pane width and collapsed state across reopening the workspace", async () => {
  const browser = userEvent.setup();
  const view = render(pane);
  const handle = chatWidth();
  handle.focus();
  await browser.keyboard("{ArrowLeft}");
  expect(handle).toHaveAttribute("aria-valuenow", "344");
  await browser.keyboard("{ArrowRight}{Home}{ArrowRight}");
  expect(handle).toHaveAttribute("aria-valuenow", "240");
  await browser.keyboard("{End}{ArrowLeft}");
  expect(handle).toHaveAttribute("aria-valuenow", "560");
  await browser.click(screen.getByRole("button", { name: "Hide agent chat" }));
  view.unmount();
  render(pane);
  expect(screen.queryByRole("textbox")).toBeNull();
  await browser.click(screen.getByRole("button", { name: "Open agent chat" }));
  expect(chatWidth()).toHaveAttribute("aria-valuenow", "560");
  expect(screen.getByRole("textbox", { name: "Message the manager" })).toBeVisible();
});

it("previews a dragged width, saves it on blur, and ignores pointer motion after release", () => {
  render(pane);
  const handle = chatWidth();
  Object.assign(handle, {
    setPointerCapture: vi.fn(),
    hasPointerCapture: () => true,
    releasePointerCapture: vi.fn(),
  });
  vi.stubGlobal("PointerEvent", MouseEvent);
  fireEvent.pointerDown(handle, { clientX: 600 });
  fireEvent.pointerMove(handle, { clientX: 525 });
  expect(handle).toHaveAttribute("aria-valuenow", "395");
  expect(localStorage.getItem("agent-chat-width")).toBeNull();
  fireEvent.blur(window);
  expect(localStorage.getItem("agent-chat-width")).toBe("395");
  fireEvent.pointerMove(handle, { clientX: 400 });
  expect(handle).toHaveAttribute("aria-valuenow", "395");
  fireEvent.doubleClick(handle);
  expect(handle).toHaveAttribute("aria-valuenow", "240");
});

it("keeps chat usable when browser preference storage is blocked", async () => {
  const denied = () => {
    throw new DOMException("Access denied", "SecurityError");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(denied);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(denied);
  const browser = userEvent.setup();
  render(pane);
  expect(chatWidth()).toHaveAttribute("aria-valuenow", "320");
  fireEvent.keyDown(chatWidth(), { key: "ArrowLeft" });
  expect(chatWidth()).toHaveAttribute("aria-valuenow", "344");
  await browser.click(screen.getByRole("button", { name: "Hide agent chat" }));
  await browser.click(screen.getByRole("button", { name: "Open agent chat" }));
  expect(screen.getByRole("textbox")).toBeVisible();
});

it("shares the Mac corner, size and visibility between workspaces and after remount", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  const browser = userEvent.setup();
  const view = render(pane);
  await browser.type(screen.getByRole("textbox"), "Unsent");
  await browser.click(screen.getByRole("button", { name: "Float agent chat" }));
  const move = screen.getByRole("button", { name: "Move agent chat" });
  expect(move.closest("aside")).toHaveAttribute("data-corner", "bottom-right");
  move.focus();
  await browser.keyboard("{ArrowLeft}{ArrowUp}");
  screen.getByRole("button", { name: "Resize floating chat" }).focus();
  await browser.keyboard("{ArrowRight}");
  for (const workspace of ["calendar", "settings", "mail", "finances", "tasks"]) {
    view.rerender(<TestPane workspace={workspace} />);
    expect(move.closest("aside")).toHaveAttribute("data-corner", "top-left");
    expect(screen.getByRole("textbox")).toHaveValue("Unsent");
  }
  await browser.click(screen.getByRole("button", { name: "Minimize agent chat" }));
  view.unmount();
  render(<TestPane workspace="mail" />);
  await browser.click(screen.getByRole("button", { name: "Open agent chat" }));
  expect(screen.getByRole("button", { name: "Move agent chat" }).closest("aside")).toHaveAttribute(
    "data-corner",
    "top-left",
  );
  expect(JSON.parse(localStorage.getItem("agent-chat-floating-layout") ?? "{}")).toMatchObject({
    right: false,
    bottom: false,
    width: 288,
  });
});

it("collapses Mac chat by dragging or pressing Home and restores the draft and width", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  vi.stubGlobal("PointerEvent", MouseEvent);
  const user = userEvent.setup();
  render(pane);
  const handle = chatWidth();
  await user.type(screen.getByRole("textbox"), "Unsent");
  fireEvent.keyDown(handle, { key: "ArrowLeft" });
  Object.assign(handle, {
    setPointerCapture: vi.fn(),
    hasPointerCapture: () => true,
    releasePointerCapture: vi.fn(),
  });
  fireEvent.pointerDown(handle, { clientX: 600 });
  fireEvent.pointerMove(handle, { clientX: 955 });
  fireEvent.pointerUp(handle, { clientX: 955 });
  const opener = screen.getByRole("button", { name: "Open agent chat" });
  expect(opener).toHaveFocus();
  expect(screen.queryByRole("textbox")).toBeNull();
  await user.click(opener);
  expect(chatWidth()).toHaveAttribute("aria-valuenow", "344");
  expect(screen.getByRole("textbox")).toHaveValue("Unsent");
  chatWidth().focus();
  await user.keyboard("{Home}");
  expect(screen.getByRole("button", { name: "Open agent chat" })).toHaveFocus();
  expect(localStorage.getItem("agent-chat-hidden")).toBe("true");
});

it("keeps a draft while floating, minimizing and docking the Mac conversation", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  const browser = userEvent.setup();
  render(pane);
  await browser.type(screen.getByRole("textbox"), "Unsent");
  await browser.click(screen.getByRole("button", { name: "Float agent chat" }));
  expect(screen.getByRole("complementary")).toHaveAttribute("data-floating");
  expect(screen.queryByRole("separator")).toBeNull();
  expect(screen.queryByRole("button", { name: "Hide agent chat" })).toBeNull();
  expect(screen.getByRole("button", { name: "Dock agent chat" })).toBeVisible();
  await browser.click(screen.getByRole("button", { name: "Minimize agent chat" }));
  const open = screen.getByRole("button", { name: "Open agent chat" });
  expect(open).toHaveFocus();
  expect(open).toHaveAttribute("data-mac-action", "Open agent chat");
  await browser.click(open);
  await browser.click(screen.getByRole("button", { name: "Dock agent chat" }));
  expect(chatWidth()).toBeVisible();
  expect(screen.getByRole("textbox")).toHaveValue("Unsent");
});
