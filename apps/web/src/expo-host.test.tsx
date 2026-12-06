// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ prepared: 0 }));
vi.mock("./styles.css", () => ({}));
vi.mock("./web-root.js", () => ({
  prepareWebDocument: () => {
    h.prepared += 1;
  },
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
    "./expo-host.js"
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
