// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("./web-root.js", () => ({ WebRoot: () => <main>web app</main> }));

it("mounts the signed-in application into the container", async () => {
  const { mountApp } = await import("./app-entry.js");
  const container = document.createElement("div");
  document.body.append(container);
  await act(async () => mountApp(container));
  expect(screen.getByText("web app")).toBeInTheDocument();
});
