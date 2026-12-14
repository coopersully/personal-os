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
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "Drag to a corner or use arrow keys",
  );
  await browser.keyboard("{ArrowLeft}{ArrowUp}");
  screen.getByRole("button", { name: "Resize floating chat" }).focus();
  await browser.keyboard("{ArrowRight}");
  for (const workspace of ["calendar", "settings", "mail", "finances", "tasks"]) {
    view.rerender(<TestPane workspace={workspace} />);
    expect(move).toHaveTextContent(
      workspace === "mail" ? "Mail" : workspace === "finances" ? "Finances" : "Coordinator",
    );
    expect(move.closest("aside")).toHaveAttribute("data-corner", "top-left");
    expect(screen.getByRole("textbox")).toHaveValue("Unsent");
  }
  await browser.click(screen.getByRole("button", { name: "Hide agent chat" }));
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
  expect(screen.queryByRole("button", { name: "Minimize agent chat" })).toBeNull();
  expect(screen.getByRole("button", { name: "Dock agent chat" })).toBeVisible();
  await browser.click(screen.getByRole("button", { name: "Hide agent chat" }));
  const open = screen.getByRole("button", { name: "Open agent chat" });
  expect(open).toHaveFocus();
  expect(open).not.toHaveAttribute("data-mac-action");
  await browser.click(open);
  await browser.click(screen.getByRole("button", { name: "Dock agent chat" }));
  expect(chatWidth()).toBeVisible();
  expect(screen.getByRole("textbox")).toHaveValue("Unsent");
});

it("discards interrupted Mac drags and resizes on return without losing the saved corner or draft", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  class TestPointer extends MouseEvent {
    pointerId = 5;
    isPrimary = true;
  }
  vi.stubGlobal("PointerEvent", TestPointer);
  const user = userEvent.setup();
  localStorage.setItem("agent-chat-floating-layout", "bad saved layout");
  render(pane);
  expect(screen.getByText("Coordinator")).toBeVisible();
  await user.type(screen.getByRole("textbox"), "draft");
  await user.click(screen.getByRole("button", { name: "Float agent chat" }));
  const chat = screen.getByRole("complementary");
  chat.getBoundingClientRect = () => new DOMRect(602, 307, 344, 420);
  const move = screen.getByRole("button", { name: "Move agent chat" });
  const resize = screen.getByRole("button", { name: "Resize floating chat" });
  move.setPointerCapture = resize.setPointerCapture = vi.fn();
  const start = { clientX: 700, clientY: 390, button: 0 };
  const end = { clientX: 55, clientY: 60, button: 0 };
  fireEvent.pointerDown(move, { ...start, button: 1 });
  expect(chat).not.toHaveAttribute("data-dragging");
  fireEvent.pointerDown(move, start);
  fireEvent.pointerDown(resize, start);
  fireEvent.pointerMove(move, end);
  expect(chat.style.translate).not.toBe("");
  fireEvent.blur(window);
  fireEvent.pointerUp(move, end);
  expect(chat).not.toHaveAttribute("data-dragging");
  expect(chat.style.translate).toBe("");
  expect(chat).toHaveAttribute("data-corner", "bottom-right");
  fireEvent.pointerDown(resize, start);
  fireEvent.pointerMove(resize, end);
  expect(chat.style.getPropertyValue("--pip-width")).toBe("640px");
  fireEvent(window, new Event("nohmi-window-visible"));
  expect(chat.style.getPropertyValue("--pip-width")).toBe("");
  fireEvent.pointerMove(move, end);
  fireEvent.pointerDown(move, start);
  fireEvent.pointerUp(move, start);
  expect(chat).toHaveAttribute("data-corner", "bottom-right");
  chat.animate = vi.fn().mockReturnValue({ cancel: vi.fn() });
  fireEvent.pointerDown(move, start);
  fireEvent.pointerMove(move, end);
  fireEvent.pointerUp(move, end);
  expect(chat).toHaveAttribute("data-corner", "top-left");
  expect(chat.animate).toHaveBeenCalledOnce();
  fireEvent.pointerDown(resize, start);
  fireEvent.pointerMove(resize, end);
  fireEvent.pointerUp(resize, end);
  expect(JSON.parse(localStorage.getItem("agent-chat-floating-layout") ?? "{}")).toMatchObject({
    width: 288,
    height: 280,
    right: false,
    bottom: false,
  });
  fireEvent.pointerDown(move, start);
  fireEvent.lostPointerCapture(move, start);
  expect(chat).not.toHaveAttribute("data-dragging");
  fireEvent.pointerDown(move, start);
  fireEvent.keyDown(move, { key: "Escape" });
  expect(chat).not.toHaveAttribute("data-dragging");
  fireEvent.keyDown(move, { key: "Tab" });
  fireEvent.keyDown(move, { key: "ArrowRight" });
  fireEvent.keyDown(move, { key: "ArrowDown" });
  expect(chat).toHaveAttribute("data-corner", "bottom-right");
  expect(screen.getByRole("textbox")).toHaveValue("draft");
});

it("restores the Mac channel from the window, preserves a draft and ignores commands behind a dialog", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  const browser = userEvent.setup();
  document.documentElement.classList.add("mac-titlebar");
  const main = document.body.appendChild(document.createElement("main"));
  main.tabIndex = -1;
  main.id = "main-content";
  try {
    render(<TestPane workspace="mail" />);
    const command = (detail: string) =>
      fireEvent(window, new CustomEvent("nohmi-command", { detail }));
    expect(screen.getByRole("heading", { name: "Mail chat" })).toHaveTextContent("Mail");
    await browser.type(screen.getByRole("textbox"), "held locally");
    const modal = document.body.appendChild(document.createElement("div"));
    modal.setAttribute("role", "dialog");
    command("chat");
    expect(screen.getByRole("textbox")).toHaveValue("held locally");
    modal.remove();
    command("chat");
    expect(main).toHaveFocus();
    command("find");
    expect(screen.queryByRole("textbox")).toBeNull();
    command("chat");
    expect(screen.getByRole("button", { name: "Chat information" })).toHaveFocus();
    expect(screen.getByRole("textbox")).toHaveValue("held locally");
  } finally {
    main.remove();
    document.documentElement.classList.remove("mac-titlebar");
  }
});
