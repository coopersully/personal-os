import "./glass.css";
import { focusManager } from "@tanstack/react-query";
import { toast } from "sonner";

type Handler = { postMessage(message: unknown): Promise<number | boolean> };
function bridge() {
  if (typeof window === "undefined") return;
  const handler = (window as Window & { webkit?: { messageHandlers?: { nohmiGlass?: Handler } } })
    .webkit?.messageHandlers?.nohmiGlass;
  return typeof handler?.postMessage === "function" ? handler : undefined;
}

export function hasGlass() {
  return Boolean(bridge());
}

function viewport() {
  return { width: window.innerWidth, height: window.innerHeight };
}

type MenuItem = { label: string; run: () => void; active?: boolean; workspace?: string };

const unavailable = "[inert], [hidden], [aria-hidden=true], [aria-disabled=true], :disabled";

export async function showGlassMenu(anchor: HTMLElement, items: (MenuItem | null)[]) {
  const native = bridge();
  const available = () => anchor.isConnected && !anchor.closest(unavailable);
  if (!native || !available()) return;
  const { left, bottom } = anchor.getBoundingClientRect();
  anchor.setAttribute("aria-expanded", "true");
  let index: number | boolean | undefined;
  try {
    index = await native.postMessage({
      ...viewport(),
      x: Math.max(0, left),
      y: Math.min(window.innerHeight, bottom),
      menu: items.map((item) => item?.label ?? ""),
      workspaces: items.map((item) => item?.workspace ?? ""),
      active: items.findIndex((item) => item?.active),
    });
  } catch {
    if (available()) toast.error("Couldn’t open the menu. Try again.");
  } finally {
    anchor.setAttribute("aria-expanded", "false");
  }
  if (!available()) return;
  const choice = typeof index === "number" ? items[index] : undefined;
  if (choice) return choice.run();
  // AppKit can return focus to the web document when dismissing the menu.
  if (document.activeElement === document.body) anchor.focus({ preventScroll: true });
}

// A title sits directly on the canvas. Each group has its own material so
// the search field and segments never sit on top of another glass view.
const surfaces = [
  "#agent-chat-pane[data-floating]:not([inert])",
  ".chat-composer:not([data-floating] .chat-composer)",
  "#finance-conversation-draft:not([data-floating] *)",
  ".workspace-finder-trigger",
  ".workspace-chrome .segmented-control",
  ".workspace-switcher-floating:not([inert]) .sidebar__workspace-trigger",
  ".workspace-app-bar__identity .sidebar__workspace-trigger",
].join(",");

const actions = [
  "button[data-mac-action]",
  "[data-slot=dialog-footer] button",
  "[data-responsive-slot=footer] button",
].join(",");

const actionLabels = new Set([
  "Add",
  "Choose date",
  "Compose",
  "Create",
  "New event",
  "New goal",
  "New reminder",
  "Cancel",
  "Save",
  "Save changes",
  "Save goal",
  "Save draft",
  "Review and send",
  "Done",
  "Create event",
  "Create task",
  "Create reminder",
  "Create goal",
  "Create List",
  "Create Project",
  "Add transaction",
]);

const userContent = "[data-user-content], [contenteditable]";

// Never forward editable text, document contents, or a destructive action.
// Drop back to the real button for keyboard focus, overlays and disabled states.
function actionFor(element: Element, rect: DOMRect) {
  if (
    element.matches(":focus-visible, [data-variant=destructive]") ||
    element.closest(unavailable) ||
    element.closest(userContent) ||
    element.querySelector(userContent) ||
    !element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  )
    return;
  const label = element.getAttribute("data-mac-action");
  const title = label ?? element.textContent?.trim();
  if (!title || !actionLabels.has(title)) return;
  const floating = element.classList.contains("floating-actions__button");
  const accent = floating
    ? getComputedStyle(element).getPropertyValue("--floating-workspace-accent").trim()
    : "";
  return {
    title,
    ...(floating ? { floating: true } : {}),
    ...(/^#[0-9a-f]{6}$/i.test(accent) ? { tint: Number.parseInt(accent.slice(1), 16) } : {}),
    primary:
      (Boolean(label) && title !== "Choose date") ||
      (element.getAttribute("data-variant") === "default" && title !== "Cancel"),
    pressed: element.matches(":active"),
  };
}

function focusSearch(event: KeyboardEvent) {
  if (
    !event.metaKey ||
    event.altKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.key.toLowerCase() !== "f" ||
    event.defaultPrevented ||
    event.isComposing ||
    document.querySelector('[role="dialog"], [role="alertdialog"]')
  )
    return;
  if (findInWorkspace()) event.preventDefault();
}

function findInWorkspace() {
  const global = document.querySelector<HTMLButtonElement>(".app-shell [data-nohmi-search]");
  if (global && !global.closest(unavailable)) {
    global.click();
    return true;
  }
  const finder = document.querySelector<HTMLElement>(".workspace-app-bar .workspace-finder");
  // The compact combobox keeps a hidden form input beside its visible trigger.
  const target = finder?.querySelector<HTMLInputElement | HTMLButtonElement>(
    ".page-finder[data-expanded=false] > button, .workspace-finder-trigger, input:not([type=hidden], [aria-hidden=true])",
  );
  if (!target?.getClientRects().length || target.closest(unavailable)) return;
  target.focus();
  target.click();
  if (target instanceof HTMLInputElement) target.select();
  return true;
}

const modal = '[role="dialog"], [role="alertdialog"]';
const compose = 'button[data-mac-action="Compose"]:enabled';

export function onWindowCommand(run: (command: string) => boolean) {
  const receive = (event: Event) => {
    if (!hasGlass() || document.querySelector(modal) || !(event instanceof CustomEvent)) return;
    // AppKit treats cancellation as acknowledgement. Ignore commands whose
    // owner disappeared after the last availability update.
    if (!event.defaultPrevented && typeof event.detail === "string" && run(event.detail)) {
      event.preventDefault();
    }
  };
  window.addEventListener("nohmi-command", receive);
  return () => window.removeEventListener("nohmi-command", receive);
}

// React owns keyboard focus, accessibility and all actions. AppKit decorates
// the current geometry only. Batch layout reads once per animation frame.
export function installGlass() {
  const native = bridge();
  if (!native) {
    window.addEventListener("nohmi-glass-ready", installGlass, { once: true });
    return;
  }
  const root = document.documentElement;
  root.classList.add("mac-glass");
  let pending = 0;
  let current: { key: string; buttons: Set<Element>; accepted: boolean } | undefined;
  const schedule = () => {
    if (!pending) pending = requestAnimationFrame(sync);
  };
  // Tell AppKit only which actions exist. Never send the document, title or selection.
  let lastFlags = "";
  const syncCommands = (shell: HTMLElement | null) => {
    if (!shell && !lastFlags) return;
    const pane = shell?.querySelector("#agent-chat-pane");
    const controls = {
      ready: !!shell && !document.querySelector(modal),
      rail: !!shell?.querySelector(".workspace-rail-container"),
      railOpen: shell?.dataset.railCollapsed !== "true",
      sidebar: !!shell?.dataset.sidebarState,
      sidebarOpen: shell?.dataset.sidebarState === "expanded",
      chat: !!pane,
      chatOpen: !!pane && !pane.hasAttribute("inert"),
      automations: !!shell?.querySelector("[data-workspace-automations]"),
      find: !!shell?.querySelector("[data-nohmi-search], .workspace-app-bar .workspace-finder"),
      compose: !!shell?.querySelector(compose),
    };
    const key = JSON.stringify(controls);
    if (lastFlags === key) return;
    lastFlags = key;
    void native
      .postMessage({ controls })
      .then((accepted) => {
        if (key === lastFlags) root.classList.toggle("mac-titlebar", accepted === true);
      })
      .catch(() => {
        if (key === lastFlags) root.classList.remove("mac-titlebar");
      });
  };
  const releaseCommands = onWindowCommand((command) => {
    if (command === "find") return !!findInWorkspace();
    if (command !== "compose") return false;
    const button = document.querySelector<HTMLButtonElement>(compose);
    if (!button || button.closest(unavailable)) return false;
    button.click();
    return true;
  });
  // Preserve authored and Radix tooltips. Supply the platform hover label for
  // icon-only controls, including those mounted later in a dialog or menu.
  let hint: { element: HTMLElement; label: string } | undefined;
  function clearHint() {
    if (hint && hint.element.title === hint.label) hint.element.removeAttribute("title");
    hint = undefined;
  }
  function hover(event: PointerEvent) {
    const target =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("button,a,[role=button]")
        : null;
    if (hint && hint.element === target) return;
    clearHint();
    if (
      !target ||
      target.matches("[title],[data-action-tooltip],[data-slot=tooltip-trigger],[aria-describedby]")
    )
      return;
    if (
      !target.matches('[data-size^="icon"],[data-sidebar="menu-action"]') &&
      (!target.querySelector("svg,img") || target.innerText?.trim())
    )
      return;
    const label =
      target.getAttribute("aria-label") ||
      target.querySelector(".sr-only")?.textContent ||
      target.querySelector("img")?.alt;
    if (label) {
      target.title = label;
      hint = { element: target, label };
    }
  }
  document.addEventListener("pointerover", hover, true);
  document.addEventListener("pointerleave", clearHint);
  const sizes = new ResizeObserver(schedule);
  const observed = new Set<Element>();
  let workspace: Element | null = null;
  const covered = new Set<Element>();
  function cover(buttons: Set<Element>) {
    for (const button of covered) {
      if (!buttons.has(button)) {
        button.removeAttribute("data-mac-covered");
        covered.delete(button);
      }
    }
    for (const button of buttons) {
      if (!covered.has(button) && button.isConnected) {
        button.setAttribute("data-mac-covered", "");
        covered.add(button);
      }
    }
  }
  async function sync() {
    pending = 0;
    if (!window.innerWidth || !window.innerHeight) return;
    // A fixed action can move without changing its size while chat is dragged.
    // Observe its containing block, so native drawing follows each layout frame.
    syncCommands(document.querySelector(".app-shell[data-workspace]"));
    const container = document.querySelector(".app-shell > .workspace");
    if (container !== workspace) {
      if (workspace) sizes.unobserve(workspace);
      if (container) sizes.observe(container);
      workspace = container;
    }
    const targets = new Set(document.querySelectorAll(`${surfaces},${actions}`));
    for (const element of observed) {
      if (!targets.has(element)) {
        sizes.unobserve(element);
        observed.delete(element);
      }
    }
    const floatingChat = document.querySelector<HTMLElement>(
      "#agent-chat-pane[data-floating]:not([inert])",
    );
    if (floatingChat && !floatingChat.hasAttribute("data-dragging")) {
      // Reserve space only for visible actions in this pane's horizontal lane.
      // Hit testing would miss a button that the pane currently covers.
      const chat = floatingChat.getBoundingClientRect();
      const overlaps = [...targets].some((element) => {
        if (!element.matches(".floating-actions__button") || element.closest("[inert], [hidden]"))
          return false;
        const rect = element.getBoundingClientRect();
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          rect.bottom > innerHeight - 72 &&
          rect.top < innerHeight &&
          rect.right > chat.left &&
          rect.left < chat.right &&
          element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
        );
      });
      floatingChat.toggleAttribute("data-action-clearance", overlaps);
    }
    const frames = [];
    const buttons = new Set<Element>();
    for (const element of targets) {
      if (!observed.has(element)) {
        sizes.observe(element);
        observed.add(element);
      }
      const rect = element.getBoundingClientRect();
      const { x, y, width, height } = rect;
      if (
        !width ||
        !height ||
        rect.bottom <= 0 ||
        rect.top >= window.innerHeight ||
        frames.length >= 32 ||
        !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      )
        continue;
      const button = element.matches(actions);
      const action = button ? actionFor(element, rect) : undefined;
      if (!action && button) continue;
      if (action) buttons.add(element);
      frames.push({
        x,
        y,
        width,
        height,
        radius: Math.min(width / 2, height / 2, 24),
        ...action,
      });
    }
    const payload = { ...viewport(), frames, dark: root.classList.contains("dark") };
    const key = JSON.stringify(payload);
    if (current?.key === key) {
      current.buttons = buttons;
      if (current.accepted) cover(buttons);
      return;
    }
    // A resize can return to identical geometry before the first reply.
    // Only the newest request may hide the current web labels.
    const request = { key, buttons, accepted: false };
    current = request;
    cover(new Set());
    try {
      request.accepted = (await native?.postMessage(payload)) === true;
    } catch {
      // The native view may have gone away during a resize. Keep the web action.
    }
    if (current !== request) return;
    if (request.accepted) cover(request.buttons);
    else current = undefined;
  }
  const mutations = new MutationObserver(() => {
    // Commands must still follow route changes when frame callbacks are paused.
    if (document.hidden || !document.hasFocus()) {
      syncCommands(document.querySelector(".app-shell[data-workspace]"));
    }
    schedule();
  });
  let lastResume = -Infinity;
  const resume = () => {
    if (document.hidden) return;
    cancelAnimationFrame(pending);
    // Invalidate both acknowledgements, even if the window has the same size.
    current = undefined;
    lastFlags = "";
    void sync();
    schedule();
    const now = performance.now();
    if (now - lastResume < 250) return;
    lastResume = now;
    // Resize subscribers include virtual rows and the bottom-following transcript.
    window.dispatchEvent(new Event("resize"));
    focusManager.onFocus();
  };
  mutations.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
    attributeFilter: [
      "class",
      "style",
      "inert",
      "hidden",
      "disabled",
      "aria-current",
      "aria-disabled",
      "aria-hidden",
      "data-user-content",
      "contenteditable",
      "data-variant",
      "data-state",
      "data-mac-action",
      "data-floating",
      "data-sidebar-state",
      "data-rail-collapsed",
      "data-corner",
      "data-dragging",
    ],
  });
  const events = [
    "resize",
    "scroll",
    "transitionend",
    "animationend",
    "pointerdown",
    "pointerup",
    "pointercancel",
    "focusin",
    "focusout",
  ];
  for (const event of events) window.addEventListener(event, schedule, true);
  const commandFailed = () => {
    root.classList.remove("mac-titlebar");
    toast.error("Couldn’t deliver the window command. Try again.", { id: "window-command" });
    resume();
  };
  window.addEventListener("nohmi-command-failed", commandFailed);
  const returns = ["focus", "pageshow", "nohmi-window-visible"];
  for (const event of returns) window.addEventListener(event, resume);
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("keydown", focusSearch);
  schedule();
  return () => {
    cancelAnimationFrame(pending);
    mutations.disconnect();
    sizes.disconnect();
    for (const event of events) window.removeEventListener(event, schedule, true);
    for (const event of returns) window.removeEventListener(event, resume);
    window.removeEventListener("nohmi-command-failed", commandFailed);
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("keydown", focusSearch);
    current = undefined;
    lastFlags = "";
    document.removeEventListener("pointerover", hover, true);
    document.removeEventListener("pointerleave", clearHint);
    clearHint();
    releaseCommands();
    root.classList.remove("mac-glass", "mac-titlebar");
    cover(new Set());
  };
}
