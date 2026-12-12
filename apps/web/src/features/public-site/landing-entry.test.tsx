// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { mountLanding } from "./landing-entry.js";

it("replaces the prerendered markup with the interactive landing page", async () => {
  const container = document.createElement("div");
  container.innerHTML = "<p>prerendered</p>";
  document.body.append(container);
  await act(async () => mountLanding(container));
  await act(() => vi.dynamicImportSettled());
  await waitFor(() =>
    expect(
      screen.getByRole("heading", { name: "a little less to keep in your head." }),
    ).toBeInTheDocument(),
  );
  expect(screen.queryByText("prerendered")).not.toBeInTheDocument();
  expect(await screen.findByRole("tab", { name: "tasks" })).toBeInTheDocument();
});
