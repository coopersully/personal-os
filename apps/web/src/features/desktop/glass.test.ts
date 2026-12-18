// @vitest-environment jsdom
import { toast } from "sonner";
import { afterEach, expect, it, vi } from "vitest";
import { hasGlass, installGlass, showGlassMenu } from "./glass";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("retains web menus when AppKit is unavailable", () => {
  expect(hasGlass()).toBe(false);
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: {} } });
  expect(hasGlass()).toBe(false);
});

it("restores lost focus on native menu dismissal without stealing it from another control", async () => {
  const postMessage = vi.fn().mockResolvedValue(-1);
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  const trigger = document.body.appendChild(document.createElement("button"));
  const other = document.body.appendChild(document.createElement("input"));
  const run = vi.fn();
  const items = [{ label: "Profile", run }];
  trigger.focus();
  const dismissed = showGlassMenu(trigger, items);
  trigger.blur();
  await dismissed;
  expect(document.activeElement).toBe(trigger);
  const pending = showGlassMenu(trigger, items);
  other.focus();
  await pending;
  expect(document.activeElement).toBe(other);
  expect(run).not.toHaveBeenCalled();
});

it("ignores an AppKit choice when the trigger becomes unavailable", async () => {
  const postMessage = vi.fn().mockResolvedValue(0);
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  const anchor = document.body.appendChild(document.createElement("button"));
  const run = vi.fn();
  const items = [{ label: "Profile", run }];
  const pending = showGlassMenu(anchor, items);
  anchor.setAttribute("aria-disabled", "true");
  await pending;
  await showGlassMenu(anchor, items);
  expect(run).not.toHaveBeenCalled();
  expect(postMessage).toHaveBeenCalledOnce();
  expect(document.activeElement).not.toBe(anchor);
});

it("navigates only for a selection on the still-mounted trigger", async () => {
  const postMessage = vi.fn().mockResolvedValueOnce(-1).mockResolvedValue(1);
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  const button = document.body.appendChild(document.createElement("button"));
  const run = vi.fn();
  const items = [
    { label: "Today", active: true, run: vi.fn() },
    { label: "Tasks", run },
  ];
  expect(hasGlass()).toBe(true);
  await showGlassMenu(button, items);
  expect(postMessage).toHaveBeenCalledWith(
    expect.objectContaining({ menu: ["Today", "Tasks"], active: 0 }),
  );
  expect(run).not.toHaveBeenCalled();
  await showGlassMenu(button, items);
  expect(run).toHaveBeenCalledOnce();
  const collapsed = showGlassMenu(button, items);
  button.setAttribute("inert", "");
  await collapsed;
  expect(run).toHaveBeenCalledOnce();
  button.removeAttribute("inert");
  const pending = showGlassMenu(button, items);
  button.remove();
  await pending;
  expect(run).toHaveBeenCalledOnce();
});

it("sends the visible viewport and composer geometry without its draft", () => {
  const postMessage = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  let render = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    render = callback;
  });
  const composer = document.body.appendChild(document.createElement("div"));
  composer.className = "chat-composer";
  composer.appendChild(document.createElement("textarea")).value = "private draft";
  composer.getBoundingClientRect = () => new DOMRect(800, 640, 280, 50);
  composer.checkVisibility = () => true;
  const dispose = installGlass();
  render();
  expect(postMessage).toHaveBeenCalledWith({
    width: window.innerWidth,
    height: window.innerHeight,
    dark: false,
    frames: [{ x: 800, y: 640, width: 280, height: 50, radius: 24 }],
  });
  dispose?.();
});

it("focuses workspace search on Command-F and leaves dialogs alone", () => {
  vi.stubGlobal("webkit", {
    messageHandlers: { nohmiGlass: { postMessage: vi.fn().mockResolvedValue(true) } },
  });
  document.body.innerHTML =
    '<div class="workspace-app-bar"><div class="workspace-finder"><input value="renters" /></div></div>';
  const field = document.querySelector("input");
  if (!field) throw new Error("Missing search field");
  field.getClientRects = () => [new DOMRect(0, 0, 200, 32)] as unknown as DOMRectList;
  const dispose = installGlass();
  const find = () =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "f", metaKey: true, cancelable: true }),
    );
  expect(find()).toBe(false);
  expect(document.activeElement).toBe(field);
  expect(field.selectionEnd).toBe(7);
  field.blur();
  field.disabled = true;
  expect(find()).toBe(true);
  field.disabled = false;
  field.setAttribute("aria-disabled", "true");
  expect(find()).toBe(true);
  field.removeAttribute("aria-disabled");
  field.setAttribute("inert", "");
  expect(find()).toBe(true);
  field.removeAttribute("inert");
  document.body.appendChild(document.createElement("div")).setAttribute("role", "dialog");
  expect(find()).toBe(true);
  expect(document.activeElement).not.toBe(field);
  dispose?.();
});

it("decorates visible actions once, then releases them when obscured or disabled", async () => {
  let sync = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    sync = callback;
    return 1;
  });
  const postMessage = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  const button = document.body.appendChild(document.createElement("button"));
  button.dataset.macAction = "Create";
  button.getBoundingClientRect = () => new DOMRect(100, 100, 80, 40);
  button.checkVisibility = () => true;
  const original = document.elementFromPoint;
  document.elementFromPoint = () => button;
  const dispose = installGlass();
  try {
    sync();
    expect(button.hasAttribute("data-mac-covered")).toBe(false);
    await Promise.resolve();
    expect(button.hasAttribute("data-mac-covered")).toBe(true);
    expect(postMessage.mock.calls[0]?.[0].frames).toEqual([
      {
        x: 100,
        y: 100,
        width: 80,
        height: 40,
        radius: 20,
        title: "Create",
        primary: true,
        pressed: false,
      },
    ]);
    window.dispatchEvent(new Event("scroll"));
    sync();
    expect(postMessage).toHaveBeenCalledOnce();
    button.className = "floating-actions__button";
    button.style.setProperty("--floating-workspace-accent", "#005be6");
    sync();
    expect(postMessage.mock.lastCall?.[0].frames).toMatchObject([
      { floating: true, tint: 0x005be6 },
    ]);
    document.elementFromPoint = () => document.body;
    sync();
    await Promise.resolve();
    expect(button.hasAttribute("data-mac-covered")).toBe(false);
    expect(postMessage.mock.lastCall?.[0].frames).toEqual([]);
    document.elementFromPoint = () => button;
    button.dataset.macAction = "private input";
    sync();
    expect(postMessage.mock.lastCall?.[0].frames).toEqual([]);
    button.dataset.macAction = "Create";
    button.disabled = true;
    sync();
    expect(button.hasAttribute("data-mac-covered")).toBe(false);
    button.remove();
    sync();
  } finally {
    document.elementFromPoint = original;
    dispose?.();
  }
});

it("keeps labels visible through a resize back to the old dimensions and a refused frame", async () => {
  let render = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    render = callback;
    return 1;
  });
  const replies: ((accepted: boolean) => void)[] = [];
  const postMessage = vi.fn(() => new Promise<boolean>((resolve) => replies.push(resolve)));
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  const original = document.elementFromPoint;
  let x = 10;
  function addButton() {
    const button = document.body.appendChild(document.createElement("button"));
    button.dataset.macAction = "Compose";
    button.getBoundingClientRect = () => new DOMRect(x, 100, 100, 40);
    button.checkVisibility = () => true;
    document.elementFromPoint = () => button;
    return button;
  }
  const button = addButton();
  const dispose = installGlass();
  try {
    render();
    x = 20;
    render();
    x = 10;
    render();
    replies[0]?.(true);
    await Promise.resolve();
    expect(button.hasAttribute("data-mac-covered")).toBe(false);
    button.remove();
    const replacement = addButton();
    render();
    replies[2]?.(true);
    await Promise.resolve();
    expect(replacement.hasAttribute("data-mac-covered")).toBe(true);
    replies[1]?.(false);
    await Promise.resolve();
    expect(replacement.hasAttribute("data-mac-covered")).toBe(true);
    x = 30;
    render();
    expect(replacement.hasAttribute("data-mac-covered")).toBe(false);
    replies[3]?.(false);
    await Promise.resolve();
    render();
    expect(postMessage).toHaveBeenCalledTimes(5);
    replies[4]?.(true);
    await Promise.resolve();
    expect(replacement.hasAttribute("data-mac-covered")).toBe(true);
  } finally {
    dispose?.();
    document.elementFromPoint = original;
  }
});

it("leaves editor text visible on bridge failure and ignores obsolete acknowledgements", async () => {
  let render = () => {};
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => {
    render = fn;
    return 1;
  });
  let acknowledge = () => {};
  const postMessage = vi
    .fn()
    .mockReturnValueOnce(
      new Promise((resolve) => {
        acknowledge = () => resolve(true);
      }),
    )
    .mockRejectedValueOnce(new Error("resize"))
    .mockResolvedValue(true);
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  document.body.innerHTML = '<div data-slot="dialog-footer"><button>Save changes</button></div>';
  const action = document.querySelector("button");
  if (!action) throw new Error("Missing editor button");
  action.checkVisibility = () => true;
  action.getBoundingClientRect = () => new DOMRect(100, 100, 80, 40);
  const original = document.elementFromPoint;
  document.elementFromPoint = () => action;
  const dispose = installGlass();
  try {
    render();
    action.textContent = "Save a private name";
    render();
    expect(postMessage.mock.lastCall?.[0].frames).toEqual([]);
    acknowledge();
    await Promise.resolve();
    await Promise.resolve();
    expect(action.hasAttribute("data-mac-covered")).toBe(false);
    action.textContent = "Cancel";
    render();
    await Promise.resolve();
    expect(action.hasAttribute("data-mac-covered")).toBe(true);
    // A label can match a known command and still be part of a user's document.
    action.innerHTML = "<span data-user-content>Save</span>";
    render();
    expect(postMessage.mock.lastCall?.[0].frames).toEqual([]);
    expect(action.hasAttribute("data-mac-covered")).toBe(false);
    action.textContent = "Save";
    action.parentElement?.setAttribute("contenteditable", "true");
    render();
    expect(postMessage.mock.lastCall?.[0].frames).toEqual([]);
    action.parentElement?.removeAttribute("contenteditable");
    render();
    expect(postMessage.mock.lastCall?.[0].frames).toMatchObject([{ title: "Save" }]);
  } finally {
    document.elementFromPoint = original;
    dispose?.();
  }
});

it("keeps a rejected native menu on the same page and reports a single Sonner error", async () => {
  const { toast } = await import("sonner");
  const error = vi.spyOn(toast, "error").mockReturnValue("menu-error");
  const postMessage = vi.fn().mockRejectedValue(new Error("viewport changed"));
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  const anchor = document.body.appendChild(document.createElement("button"));
  const run = vi.fn();
  try {
    await showGlassMenu(anchor, [{ label: "Today", run }, null, { label: "Tasks", run }]);
    expect(run).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledExactlyOnceWith("Couldn’t open the menu. Try again.");
    expect(document.body.textContent).toBe("");
  } finally {
    error.mockRestore();
  }
});

it("uses glass for the switcher and floating pane without coating the rail, toolbar or nested editor", async () => {
  const postMessage = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  const frame = vi.fn().mockReturnValue(1);
  vi.stubGlobal("requestAnimationFrame", frame);
  document.body.innerHTML = `
    <div class="workspace-rail-container"><nav class="workspace-rail">
      <div class="workspace-rail__destinations"><a class="workspace-rail__link" aria-current="page">Tasks</a></div>
    </nav></div>
    <div class="workspace-app-bar__actions"><button>Account</button></div>
    <div class="workspace-switcher-floating"><button class="sidebar__workspace-trigger"></button></div>
    <aside id="agent-chat-pane" data-floating><div class="chat-composer">Private draft</div></aside>`;
  for (const element of document.body.querySelectorAll("*")) {
    element.checkVisibility = () => true;
    element.getBoundingClientRect = () =>
      element.id === "agent-chat-pane"
        ? new DOMRect(600, 200, 320, 420)
        : new DOMRect(element.matches(".sidebar__workspace-trigger") ? 8 : 80, 15, 34, 34);
  }
  const dispose = installGlass();
  try {
    await frame.mock.lastCall?.[0]();
    expect(postMessage.mock.lastCall?.[0].frames).toEqual([
      { x: 8, y: 15, width: 34, height: 34, radius: 17 },
      { x: 600, y: 200, width: 320, height: 420, radius: 24 },
    ]);
    document
      .querySelector(".workspace-rail__link")
      ?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    expect(frame).toHaveBeenCalledOnce();
  } finally {
    dispose?.();
  }
});

it("resumes a suspended frame immediately with current panes, including after occlusion with identical geometry", async () => {
  const { focusManager } = await import("@tanstack/react-query");
  const refocus = vi.spyOn(focusManager, "onFocus");
  const frame = vi.fn().mockReturnValue(77);
  const cancel = vi.fn();
  vi.stubGlobal("requestAnimationFrame", frame);
  vi.stubGlobal("cancelAnimationFrame", cancel);
  const postMessage = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  document.body.innerHTML =
    '<main class="app-shell" data-workspace="today"><nav class="workspace-rail-container"></nav><button data-nohmi-search></button><aside id="agent-chat-pane" inert></aside><textarea>Unsent</textarea></main>';
  const dispose = installGlass();
  const shell = document.querySelector("main") as HTMLElement;
  const search = vi.fn();
  shell.querySelector("button")?.addEventListener("click", search);
  try {
    await frame.mock.lastCall?.[0]();
    expect(document.documentElement).toHaveClass("mac-titlebar");
    const icon = document.createElement("button");
    icon.dataset.size = "icon";
    icon.setAttribute("aria-label", "Edit cards");
    shell.append(icon);
    icon.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(icon.title).toBe("Edit cards");
    document.dispatchEvent(new Event("pointerleave"));
    expect(icon.hasAttribute("title")).toBe(false);
    shell.dataset.sidebarState = "expanded";
    shell.dataset.railCollapsed = "true";
    shell.querySelector("aside")?.removeAttribute("inert");
    window.dispatchEvent(new Event("nohmi-window-visible"));
    expect(cancel).toHaveBeenCalledWith(77);
    expect(postMessage).toHaveBeenCalledWith({
      controls: {
        ready: true,
        sidebar: true,
        sidebarOpen: true,
        rail: true,
        railOpen: false,
        chat: true,
        chatOpen: true,
        automations: false,
        find: true,
        compose: false,
      },
    });
    expect(refocus).toHaveBeenCalledOnce();
    expect(JSON.stringify(postMessage.mock.calls)).not.toContain("Unsent");
    expect(shell.querySelector("textarea")?.value).toBe("Unsent");
    window.dispatchEvent(new CustomEvent("nohmi-command", { detail: "find" }));
    expect(search).toHaveBeenCalledOnce();
    postMessage.mockClear();
    window.dispatchEvent(new Event("focus"));
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ frames: [] }));
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    window.dispatchEvent(new CustomEvent("nohmi-command", { detail: "find" }));
    expect(search).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("pageshow"));
    expect(postMessage).toHaveBeenCalledWith({
      controls: expect.objectContaining({ ready: false }),
    });
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    postMessage.mockClear();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(postMessage).not.toHaveBeenCalled();
  } finally {
    dispose?.();
    vi.restoreAllMocks();
  }
  postMessage.mockClear();
  window.dispatchEvent(new Event("nohmi-window-visible"));
  expect(postMessage).not.toHaveBeenCalled();
});

it("keeps the title bar usable while rendering is paused and restores the web fallback on rejection", async () => {
  const frame = vi.fn().mockReturnValue(55);
  vi.stubGlobal("requestAnimationFrame", frame);
  const postMessage = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const dispose = installGlass();
  try {
    document.body.innerHTML =
      '<main class="app-shell" data-workspace="mail"><button data-mac-action="Compose"></button></main>';
    const compose = vi.fn();
    document.querySelector("button")?.addEventListener("click", compose);
    await vi.waitFor(() => expect(document.documentElement).toHaveClass("mac-titlebar"));
    const deliver = (detail: string) =>
      !window.dispatchEvent(new CustomEvent("nohmi-command", { detail, cancelable: true }));
    expect(deliver("chat")).toBe(false);
    expect(deliver("find")).toBe(false);
    expect(deliver("compose")).toBe(true);
    expect(compose).toHaveBeenCalledOnce();
    const failure = vi.spyOn(toast, "error").mockReturnValue("error");
    postMessage.mockClear();
    window.dispatchEvent(new Event("nohmi-command-failed"));
    expect(document.documentElement).not.toHaveClass("mac-titlebar");
    expect(failure).toHaveBeenCalledOnce();
    expect(postMessage).toHaveBeenCalledWith({
      controls: expect.objectContaining({ ready: true, compose: true }),
    });
    await vi.waitFor(() => expect(document.documentElement).toHaveClass("mac-titlebar"));
    expect(compose).toHaveBeenCalledOnce();
    postMessage.mockRejectedValueOnce(new Error("unloaded"));
    document.body.replaceChildren();
    expect(deliver("compose")).toBe(false);
    expect(compose).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(document.documentElement).not.toHaveClass("mac-titlebar"));
    expect(postMessage).toHaveBeenLastCalledWith({
      controls: expect.objectContaining({ ready: false, chat: false, sidebar: false }),
    });
  } finally {
    dispose?.();
    vi.restoreAllMocks();
  }
});

it("re-measures floating action clearance on return without moving a chat being dragged", async () => {
  vi.stubGlobal("webkit", {
    messageHandlers: { nohmiGlass: { postMessage: vi.fn().mockResolvedValue(true) } },
  });
  vi.stubGlobal("requestAnimationFrame", vi.fn().mockReturnValue(44));
  document.body.innerHTML =
    '<aside id="agent-chat-pane" data-floating></aside><div><button class="floating-actions__button" data-mac-action="Create"></button></div>';
  const pane = document.querySelector("aside") as HTMLElement;
  const action = document.querySelector("button") as HTMLButtonElement;
  pane.checkVisibility = () => true;
  pane.getBoundingClientRect = () => new DOMRect(600, 60, 320, 420);
  action.checkVisibility = () => true;
  const original = document.elementFromPoint;
  document.elementFromPoint = () => action;
  const dispose = installGlass();
  function check(x: number, y: number, size: number, expected: boolean) {
    action.getBoundingClientRect = () => new DOMRect(x, y, size, size);
    window.dispatchEvent(new Event("nohmi-window-visible"));
    expect(pane.hasAttribute("data-action-clearance")).toBe(expected);
  }
  try {
    check(822, innerHeight - 54, 44, true);
    pane.dataset.dragging = "resize";
    check(5, 5, 44, true);
    delete pane.dataset.dragging;
    check(5, 5, 44, false);
    check(822, innerHeight - 54, 0, false);
    check(822, innerHeight + 1, 44, false);
    check(930, innerHeight - 54, 44, false);
    check(420, innerHeight - 54, 44, false);
    check(822, innerHeight - 54, 44, true);
    action.hidden = true;
    check(822, innerHeight - 54, 44, false);
    action.hidden = false;
    action.checkVisibility = () => false;
    check(822, innerHeight - 54, 44, false);
  } finally {
    dispose?.();
    document.elementFromPoint = original;
  }
});

it("adds only missing icon hints and respects authored changes during a hover", () => {
  vi.stubGlobal("webkit", {
    messageHandlers: { nohmiGlass: { postMessage: vi.fn().mockResolvedValue(true) } },
  });
  vi.stubGlobal("requestAnimationFrame", vi.fn().mockReturnValue(1));
  const dispose = installGlass();
  const hover = (element: EventTarget) =>
    element.dispatchEvent(new Event("pointerover", { bubbles: true }));
  try {
    document.body.innerHTML = `<button data-size="icon" aria-label="Compose"></button>
 <button><svg></svg><span class="sr-only">Archive</span></button>
 <button><img alt="Profile"></button>
 <button title="Custom" aria-label="Other"></button>
 <button data-action-tooltip data-size="icon" aria-label="Search"></button>
 <button>Plain</button><button><svg></svg></button>`;
    const [compose, archive, profile, custom, ...others] = Array.from(
      document.querySelectorAll("button"),
    );
    if (!compose || !archive || !profile || !custom) throw Error("Missing controls");
    hover(compose);
    hover(compose);
    expect(compose.title).toBe("Compose");
    hover(archive);
    expect(compose).not.toHaveAttribute("title");
    expect(archive.title).toBe("Archive");
    archive.title = "Changed";
    hover(profile);
    expect(archive.title).toBe("Changed");
    expect(profile.title).toBe("Profile");
    hover(custom);
    expect(custom.title).toBe("Custom");
    for (const button of others) {
      hover(button);
      expect(button).not.toHaveAttribute("title");
    }
    hover(compose);
    hover(document);
    expect(compose).not.toHaveAttribute("title");
    hover(profile);
    document.dispatchEvent(new Event("pointerleave"));
    expect(profile).not.toHaveAttribute("title");
  } finally {
    dispose?.();
  }
});

it("drops a native menu failure silently once its trigger is gone", async () => {
  const error = vi.spyOn(toast, "error");
  let reject!: (reason: Error) => void;
  const postMessage = vi.fn(
    () =>
      new Promise<number>((_, fail) => {
        reject = fail;
      }),
  );
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  const anchor = document.body.appendChild(document.createElement("button"));
  const run = vi.fn();
  try {
    const pending = showGlassMenu(anchor, [{ label: "Today", run }]);
    anchor.remove();
    reject(new Error("window closed"));
    await pending;
    expect(error).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(anchor.getAttribute("aria-expanded")).toBe("false");
  } finally {
    error.mockRestore();
  }
});

it("waits for the native bridge before decorating the window", () => {
  document.documentElement.classList.remove("mac-glass");
  expect(installGlass()).toBeUndefined();
  expect(document.documentElement).not.toHaveClass("mac-glass");
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("webkit", {
    messageHandlers: { nohmiGlass: { postMessage: vi.fn().mockResolvedValue(true) } },
  });
  window.dispatchEvent(new Event("nohmi-glass-ready"));
  expect(document.documentElement).toHaveClass("mac-glass");
});

it("follows the workspace container and skips frames for a zero-size window", async () => {
  const observed = new Set<Element>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(element: Element) {
        observed.add(element);
      }
      unobserve(element: Element) {
        observed.delete(element);
      }
      disconnect() {
        observed.clear();
      }
    },
  );
  let render: () => Promise<void> = async () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: () => Promise<void>) => {
    render = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const postMessage = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  document.body.innerHTML =
    '<main class="app-shell" data-workspace="tasks"><section class="workspace" id="first"></section></main>';
  const dispose = installGlass();
  try {
    await render();
    const first = document.getElementById("first") as Element;
    expect(observed.has(first)).toBe(true);
    const second = document.createElement("section");
    second.className = "workspace";
    first.replaceWith(second);
    await render();
    expect(observed.has(first)).toBe(false);
    expect(observed.has(second)).toBe(true);
    second.remove();
    await render();
    expect(observed.has(second)).toBe(false);
    postMessage.mockClear();
    vi.stubGlobal("innerWidth", 0);
    await render();
    expect(postMessage).not.toHaveBeenCalled();
  } finally {
    dispose?.();
  }
});
