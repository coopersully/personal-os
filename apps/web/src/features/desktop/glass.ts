import "./glass.css";
import { toast } from "sonner";

type Handler = { postMessage(message: unknown): Promise<number | boolean> };
function bridge() {
  if (typeof window === "undefined") return;
  return (window as Window & { webkit?: { messageHandlers?: { nohmiGlass?: Handler } } }).webkit
    ?.messageHandlers?.nohmiGlass;
}

export function hasGlass() {
  return Boolean(bridge());
}

function viewport() {
  return { width: window.innerWidth, height: window.innerHeight };
}

type MenuItem = { label: string; run: () => void; active?: boolean };

export async function showGlassMenu(anchor: HTMLElement, items: (MenuItem | null)[]) {
  const { left, bottom } = anchor.getBoundingClientRect();
  const index = await bridge()
    ?.postMessage({
      ...viewport(),
      x: Math.max(0, left),
      y: Math.min(window.innerHeight, bottom),
      menu: items.map((item) => item?.label ?? ""),
      active: items.findIndex((item) => item?.active),
    })
    .catch(() => {
      if (anchor.isConnected) toast.error("Couldn’t open the menu. Try again.");
    });
  if (typeof index === "number" && anchor.isConnected) items[index]?.run();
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

const editorLabels = new Set([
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

// Never forward editable text, document contents, or a destructive action.
// Drop back to the real button for keyboard focus, overlays and disabled states.
function actionFor(element: Element, rect: DOMRect) {
  if (
    element.matches(
      ":disabled, :focus-visible, [aria-disabled=true], [data-variant=destructive]",
    ) ||
    element.closest("[inert], [aria-hidden=true]") ||
    !element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  )
    return;
  const label = element.getAttribute("data-mac-action");
  const title = label ?? element.textContent?.trim();
  if (!title || title.length > 40 || (!label && !editorLabels.has(title))) return;
  return {
    title,
    primary:
      Boolean(label) || (element.getAttribute("data-variant") === "default" && title !== "Cancel"),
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
  const input = finder?.querySelector<HTMLInputElement>("input");
  const target = input ?? finder?.querySelector<HTMLButtonElement>(".workspace-finder-trigger");
  if (!target?.getClientRects().length) return;
  event.preventDefault();
  target.focus();
  target.click();
  input?.select();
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
  let pendingKey = "";
  let displayedKey = "";
  const schedule = () => {
    if (!pending) pending = requestAnimationFrame(sync);
  };
  const sizes = new ResizeObserver(schedule);
  const observed = new Set<Element>();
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
  function sync() {
    pending = 0;
    if (!window.innerWidth || !window.innerHeight) return;
    const targets = new Set(document.querySelectorAll(`${surfaces},${actions}`));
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
      const action = element.matches(actions) ? actionFor(element, rect) : undefined;
      if (!action && element.matches(actions)) continue;
      if (action) buttons.add(element);
      frames.push({ x, y, width, height, radius: Math.min(width / 2, height / 2, 24), ...action });
    }
    const payload = { ...viewport(), frames, dark: root.classList.contains("dark") };
    const key = JSON.stringify(payload);
    if (key === pendingKey) {
      if (key === displayedKey) cover(buttons);
      return;
    }
    pendingKey = key;
    // Keep visible web labels until AppKit confirms the matching frames.
    // Late replies must never hide a replacement button or undo a newer layout.
    void native
      ?.postMessage(payload)
      .then((accepted) => {
        if (key !== pendingKey || accepted !== true) return;
        displayedKey = key;
        cover(buttons);
      })
      .catch(() => {
        if (key !== pendingKey) return;
        pendingKey = displayedKey = "";
        cover(new Set());
      });
  }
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
      "aria-disabled",
      "aria-hidden",
      "data-state",
      "data-mac-action",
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
    mutations.disconnect();
    sizes.disconnect();
    for (const event of events) window.removeEventListener(event, schedule, true);
    window.removeEventListener("keydown", focusSearch);
    pendingKey = "";
    root.classList.remove("mac-glass");
    cover(new Set());
  };
}
