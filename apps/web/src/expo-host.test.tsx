// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ prepared: 0 }));
vi.mock("./styles.css", () => ({}));
vi.mock("./web-document.js", () => ({
  prepareWebDocument: () => {
    h.prepared += 1;
  },
}));
vi.mock("./web-root.js", () => ({
  WebRoot: () => <main>shared web ui</main>,
}));

it("prepares the document once and renders the shared web UI", async () => {
  const { ExpoWebHost } = await import("./expo-host.js");
  expect(h.prepared).toBe(1);
  render(<ExpoWebHost />);
  expect(screen.getByText("shared web ui")).toBeInTheDocument();
  expect(h.prepared).toBe(1);
});

it("gives renderer hooks the Expo location and hands their navigations to Expo (NOH-140)", async () => {
  const { RendererContext, RendererLink, useRendererLocation, useRendererNavigate } = await import(
    "./renderer.js"
  );
  const navigate = vi.fn();
  function Probe() {
    const location = useRendererLocation();
    const go = useRendererNavigate();
    return (
      <>
        <p>{`${location.pathname}${location.search}`}</p>
        <button type="button" onClick={() => go("?view=all")}>
          query
        </button>
        <button type="button" onClick={() => go("/mail", { replace: true })}>
          mail
        </button>
        <RendererLink to="/goals">goals</RendererLink>
      </>
    );
  }
  render(
    <RendererContext location="/tasks?view=today" navigate={navigate}>
      <Probe />
    </RendererContext>,
  );
  expect(screen.getByText("/tasks?view=today")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "goals" })).toHaveAttribute("href", "/goals");
  screen.getByRole("button", { name: "query" }).click();
  expect(navigate).toHaveBeenLastCalledWith("/tasks?view=all", { replace: false });
  screen.getByRole("button", { name: "mail" }).click();
  expect(navigate).toHaveBeenLastCalledWith("/mail", { replace: true });
  screen.getByRole("link", { name: "goals" }).click();
  expect(navigate).toHaveBeenLastCalledWith("/goals", { replace: false });
});

it("retires only the Expo export worker and shell caches during development", async () => {
  vi.resetModules();
  const registration = (scriptURL: string | null, slot: "active" | "waiting" | "installing") => ({
    active: null,
    waiting: null,
    installing: null,
    ...(scriptURL ? { [slot]: { scriptURL } } : {}),
    unregister: vi.fn(async () => true),
  });
  const expo = registration("http://localhost/expo-sw.js", "waiting");
  const pwa = registration("http://localhost/sw.js", "active");
  const installing = registration("http://localhost/expo-sw.js", "installing");
  const empty = registration(null, "active");
  const keys = vi.fn(async () => ["nohmi-expo-shell-1", "workbox-precache"]);
  const remove = vi.fn(async () => true);
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistrations: vi.fn(async () => [expo, pwa, installing, empty]) },
  });
  Object.defineProperty(window, "caches", {
    configurable: true,
    value: { keys, delete: remove },
  });
  try {
    await import("./expo-host.js");
    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith("nohmi-expo-shell-1"));
    expect(expo.unregister).toHaveBeenCalledOnce();
    expect(installing.unregister).toHaveBeenCalledOnce();
    expect(pwa.unregister).not.toHaveBeenCalled();
    expect(empty.unregister).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalledWith("workbox-precache");
  } finally {
    Reflect.deleteProperty(navigator, "serviceWorker");
    Reflect.deleteProperty(window, "caches");
  }
}, 30_000);

it("ignores a failed worker lookup without cache access", async () => {
  vi.resetModules();
  const getRegistrations = vi.fn(async () => {
    throw new Error("blocked");
  });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistrations },
  });
  try {
    const { ExpoWebHost } = await import("./expo-host.js");
    await vi.waitFor(() => expect(getRegistrations).toHaveBeenCalled());
    render(<ExpoWebHost />);
    expect(screen.getByText("shared web ui")).toBeInTheDocument();
  } finally {
    Reflect.deleteProperty(navigator, "serviceWorker");
  }
}, 30_000);

it("skips cache cleanup when the browser has no Cache Storage", async () => {
  vi.resetModules();
  const getRegistrations = vi.fn(async () => []);
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistrations },
  });
  try {
    await import("./expo-host.js");
    await vi.waitFor(() => expect(getRegistrations).toHaveBeenCalled());
    expect("caches" in window).toBe(false);
  } finally {
    Reflect.deleteProperty(navigator, "serviceWorker");
  }
}, 30_000);
