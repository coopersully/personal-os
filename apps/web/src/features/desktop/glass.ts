import "./glass.css";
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
  ".workspace-rail-container:not([inert]) .workspace-rail",
  ".workspace-app-bar__actions:has(button)",
  ".workspace-finder-trigger",
  ".workspace-app-bar .workspace-finder-input",
  ".workspace-chrome .segmented-control",
  ".workspace-switcher-floating:not([inert]) .sidebar__workspace-trigger",
  ".workspace-app-bar__identity .sidebar__workspace-trigger",
  ".chat-composer",
  "#finance-conversation-draft",
].join(",");

const actions = [
  "button[data-mac-action]",
  "[data-slot=dialog-footer] button",
  "[data-responsive-slot=footer] button",
].join(",");

const actionLabels = new Set([
  "Add",
  "Choose date",
  "Open agent chat",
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
      (Boolean(label) && title !== "Choose date" && title !== "Open agent chat") ||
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
  const finder = document.querySelector<HTMLElement>(".workspace-app-bar .workspace-finder");
  // The compact combobox keeps a hidden form input beside its visible trigger.
  const target = finder?.querySelector<HTMLInputElement | HTMLButtonElement>(
    ".workspace-finder-trigger, input:not([type=hidden], [aria-hidden=true])",
  );
  if (!target?.getClientRects().length || target.closest(unavailable)) return;
  event.preventDefault();
  target.focus();
  target.click();
  if (target instanceof HTMLInputElement) target.select();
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
    const container = document.querySelector(".app-shell > .workspace");
    if (container !== workspace) {
      if (workspace) sizes.unobserve(workspace);
      if (container) sizes.observe(container);
      workspace = container;
    }
    const targets = new Set(document.querySelectorAll(`${surfaces},${actions}`));
    const rail = document.querySelector(
      ".workspace-rail-container:not([inert]) .workspace-rail__destinations",
    );
    const selection =
      rail?.querySelector(".workspace-rail__link:hover") ??
      rail?.querySelector(".workspace-rail__link:focus-visible") ??
      rail?.querySelector(".workspace-rail__link[aria-current=page]");
    if (selection) targets.add(selection);
    for (const element of observed) {
      if (!targets.has(element)) {
        sizes.unobserve(element);
        observed.delete(element);
      }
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
      const lens = element.classList.contains("workspace-rail__link");
      if (action) buttons.add(element);
      frames.push({
        x,
        y,
        width,
        height,
        radius: Math.min(width / 2, height / 2, 24),
        ...(lens ? { lens: true } : {}),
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
  // Only entering or leaving a destination changes the lens. Never measure
  // every surface on pointermove, even during a long drag.
  const trackRail = (event: PointerEvent) => {
    if (event.target instanceof Element && event.target.closest(".workspace-rail__link"))
      schedule();
  };
  window.addEventListener("pointerover", trackRail, true);
  window.addEventListener("pointerout", trackRail, true);
  const mutations = new MutationObserver(schedule);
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
  window.addEventListener("keydown", focusSearch);
  schedule();
  return () => {
    cancelAnimationFrame(pending);
    window.removeEventListener("pointerover", trackRail, true);
    window.removeEventListener("pointerout", trackRail, true);
    mutations.disconnect();
    sizes.disconnect();
    for (const event of events) window.removeEventListener(event, schedule, true);
    window.removeEventListener("keydown", focusSearch);
    current = undefined;
    root.classList.remove("mac-glass");
    cover(new Set());
  };
}
