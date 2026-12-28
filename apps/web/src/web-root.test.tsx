// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWebQueryClient } from "./lib/web-query-client.js";
import { isDesktopShell, prepareWebDocument } from "./web-document.js";

vi.mock("./web-pages.js", () => ({ WebPages: () => <main>web pages</main> }));
const petChunk = vi.hoisted(() => ({ fail: false }));
vi.mock("./features/desktop/pet-overlay.js", () => {
  if (petChunk.fail) throw new TypeError("Failed to fetch dynamically imported module");
  return { PetOverlay: () => <div>pet overlay</div> };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }));
vi.mock("./features/tracking/ritual-overlay.js", () => ({
  RitualOverlay: () => <div>ritual overlay</div>,
}));

const { WebRoot } = await import("./web-root.js");
const { RendererContext } = await import("./renderer.js");

function setTauri(present: boolean) {
  if (present)
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  else Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
}

function setSystemDark(dark: boolean) {
  window.matchMedia = ((query: string) => ({
    addEventListener() {},
    addListener() {},
    dispatchEvent: () => false,
    matches: dark && query === "(prefers-color-scheme: dark)",
    media: query,
    onchange: null,
    removeEventListener() {},
    removeListener() {},
  })) as typeof window.matchMedia;
}

beforeEach(() => {
  document.documentElement.className = "";
  document.documentElement.style.colorScheme = "";
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  setTauri(false);
});

describe("prepareWebDocument", () => {
  it("applies the light system theme outside the desktop shell", () => {
    setSystemDark(false);
    prepareWebDocument();
    expect(document.documentElement.classList.contains("desktop")).toBe(false);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("applies the dark system theme and desktop window classes", () => {
    setSystemDark(true);
    setTauri(true);
    window.history.replaceState(null, "", "/#ritual");
    prepareWebDocument();
    const classes = document.documentElement.classList;
    expect(classes.contains("desktop")).toBe(true);
    expect(classes.contains("dark")).toBe(true);
    expect(classes.contains("ritual-window")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");

    window.history.replaceState(null, "", "/#pet");
    prepareWebDocument();
    expect(classes.contains("pet-window")).toBe(true);
  });

  it("keeps window classes to the desktop shell", () => {
    setSystemDark(false);
    window.history.replaceState(null, "", "/#pet");
    prepareWebDocument();
    expect(document.documentElement.classList.contains("pet-window")).toBe(false);
  });
});

describe("createWebQueryClient", () => {
  it("uses the web query defaults", () => {
    const defaults = createWebQueryClient().getDefaultOptions().queries;
    expect(defaults?.retry).toBe(false);
    expect(defaults?.staleTime).toBe(15_000);
  });
});

describe("WebRoot", () => {
  it("renders the web pages in a browser", () => {
    expect(isDesktopShell()).toBe(false);
    render(<WebRoot />);
    expect(screen.getByText("web pages")).toBeInTheDocument();
  });

  it("follows the shell's router when an Expo route already sits in one", () => {
    const router = { location: "/settings?page=pet", navigate: vi.fn() };
    render(
      <RendererContext {...router}>
        <WebRoot router={router} />
      </RendererContext>,
    );
    expect(screen.getByText("web pages")).toBeInTheDocument();
  });

  it("keeps the pet window recoverable when its chunk cannot load", async () => {
    setTauri(true);
    window.history.replaceState(null, "", "/#pet");
    petChunk.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pet = render(<WebRoot />);
    expect(await screen.findByRole("region", { name: "Page unavailable" })).toBeInTheDocument();
    petChunk.fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("pet overlay")).toBeInTheDocument();
    pet.unmount();
  });

  it("renders the desktop overlay windows by hash", async () => {
    setTauri(true);
    window.history.replaceState(null, "", "/#pet");
    const pet = render(<WebRoot />);
    // The pet window's code loads on demand: browsers never fetch it.
    expect(await screen.findByText("pet overlay")).toBeInTheDocument();
    pet.unmount();

    window.history.replaceState(null, "", "/#ritual");
    render(<WebRoot />);
    expect(screen.getByText("ritual overlay")).toBeInTheDocument();
    expect(screen.queryByText("web pages")).not.toBeInTheDocument();
  });
});
