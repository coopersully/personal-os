import { invoke } from "@tauri-apps/api/core";

type Frame = [number, number, number, number, number, number];
type Result = { available: boolean; index?: number };

export function presentGlass(layout: object) {
  return invoke<Result>("desktop_glass", { layout });
}

const selectors = [
  ".workspace-rail",
  ".workspace-app-bar",
  ".workspace-app-tabs",
  ".workspace-finder-input",
  ".workspace-finder-trigger",
  ".workspace-app-bar [data-slot=input-group]",
  ".sidebar__workspace-trigger",
  ".floating-actions__button",
  ".workspace-primary-actions button",
  ".chat-composer",
  ".mac-sections",
  ".mac-menu",
  "[data-slot=dialog-footer] button",
  "[data-slot=sheet-footer] button",
  "[data-slot=drawer-footer] button",
  "[role=dialog] button[type=submit]",
  ".event-sheet__header button",
].join(",");

function shape(element: HTMLElement): Frame | null {
  if (element.closest("[inert], [aria-hidden=true]")) return null;
  const { left, top, width, height } = element.getBoundingClientRect();
  if (
    !width ||
    !height ||
    top >= innerHeight ||
    left >= innerWidth ||
    top + height <= 0 ||
    left + width <= 0
  )
    return null;
  const rail = element.matches(".workspace-rail");
  const bar = element.matches(".workspace-app-bar");
  const inset = rail ? 6 : bar ? 4 : 0;
  const radius = rail ? 26 : bar || element.matches(".chat-composer") ? 20 : 24;
  const accent =
    element.matches(
      ".floating-actions__button, button[data-variant=default], button[type=submit]",
    ) && !element.matches(":disabled");
  return [
    left + inset,
    top + inset,
    width - 2 * inset,
    height - 2 * inset,
    radius,
    Number(accent),
  ].map(Math.round) as Frame;
}

// Keep opaque panes opaque except immediately above the AppKit materials.
// Use a background, never a mask on the control or its interactive children.
export function backdrop(color: string, left: number, top: number, frames: Frame[]) {
  const holes = frames
    .map(
      ([x, y, w, h, r]) =>
        `<rect x="${x - left}" y="${y - top}" width="${w}" height="${h}" rx="${r}" fill="black"/>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><mask id="m"><rect width="100%" height="100%" fill="white"/>${holes}</mask><rect width="100%" height="100%" fill="${color}" mask="url(#m)"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export function installGlass(onAvailability: (ready: boolean) => void) {
  const root = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-transparency: reduce)");
  let active = true;
  let pending = false;
  let dirty = false;
  let raf = 0;
  let last = "";
  let lastDark = false;
  let previous = new Set<HTMLElement>();
  const painted = new Map<HTMLElement, string>();
  const resize = new ResizeObserver(schedule);
  const observed = new Set<HTMLElement>();
  const changes = new MutationObserver(schedule);
  function clear() {
    for (const element of painted.keys()) {
      element.style.removeProperty("--mac-backdrop");
      element.removeAttribute("data-mac-backdrop");
    }
    painted.clear();
    root.removeAttribute("data-mac-glass");
  }
  function paint(panes: Map<HTMLElement, Frame[]>) {
    for (const old of painted.keys()) {
      if (panes.has(old)) continue;
      old.style.removeProperty("--mac-backdrop");
      old.removeAttribute("data-mac-backdrop");
      painted.delete(old);
    }
    for (const [pane, frames] of panes) {
      const color = painted.get(pane) ?? getComputedStyle(pane).backgroundColor;
      if (color === "rgba(0, 0, 0, 0)" || color === "transparent") continue;
      const { left, top } = pane.getBoundingClientRect();
      painted.set(pane, color);
      pane.style.setProperty(
        "--mac-backdrop",
        backdrop(color, Math.round(left), Math.round(top), frames),
      );
      pane.setAttribute("data-mac-backdrop", "");
    }
    root.setAttribute("data-mac-glass", "");
  }
  function schedule() {
    if (!active || raf) return;
    if (pending) {
      dirty = true;
      return;
    }
    raf = requestAnimationFrame(sync);
  }
  async function sync() {
    raf = 0;
    const dark = root.classList.contains("dark");
    const elements = new Set(
      reduce.matches ? [] : document.querySelectorAll<HTMLElement>(selectors),
    );
    for (const old of observed)
      if (!elements.has(old)) {
        resize.unobserve(old);
        observed.delete(old);
      }
    const frames: Frame[] = [];
    const panes = new Map<HTMLElement, Frame[]>();
    for (const element of elements) {
      if (!observed.has(element)) {
        resize.observe(element);
        observed.add(element);
      }
      const frame = shape(element);
      if (!frame || frames.length >= 64) continue;
      frames.push(frame);
      for (let pane: HTMLElement | null = element; pane; pane = pane.parentElement) {
        const holes = panes.get(pane) ?? [];
        holes.push(frame);
        panes.set(pane, holes);
      }
    }
    const key = JSON.stringify([dark, frames, reduce.matches]);
    const unchanged =
      previous.size === panes.size && [...panes.keys()].every((pane) => previous.has(pane));
    if (last === key && unchanged) return;
    previous = new Set(panes.keys());
    pending = true;
    try {
      const result = await presentGlass({ dark, frames });
      if (!active) return;
      if (last && lastDark !== dark) clear();
      lastDark = dark;
      last = key;
      const enabled = result.available && !reduce.matches;
      if (enabled) paint(panes);
      else clear();
      onAvailability(enabled);
    } catch {
      if (!active) return;
      clear();
      onAvailability(false);
    } finally {
      pending = false;
      if (dirty) {
        dirty = false;
        schedule();
      }
    }
  }
  changes.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class", "style", "inert", "aria-hidden", "disabled"],
  });
  changes.observe(root, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("resize", schedule);
  document.addEventListener("scroll", schedule, true);
  document.addEventListener("transitionend", schedule, true);
  reduce.addEventListener("change", schedule);
  schedule();
  return () => {
    active = false;
    cancelAnimationFrame(raf);
    resize.disconnect();
    changes.disconnect();
    window.removeEventListener("resize", schedule);
    document.removeEventListener("scroll", schedule, true);
    document.removeEventListener("transitionend", schedule, true);
    reduce.removeEventListener("change", schedule);
    clear();
    void presentGlass({ frames: [] }).catch(() => {});
  };
}
